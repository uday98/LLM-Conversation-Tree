# Report 3 — Time and Space Complexity

Repo root: `D:\ML\Practice\Claude Coding\conversation-tree`
All file references are relative to that path.

**Variables used throughout:**

| Symbol | Meaning |
|--------|---------|
| `N` | nodes in a tree |
| `M` | messages in one node (currently always 0 or 2) |
| `d` | depth of a node (root → node) |
| `C` | total characters of message text in a tree |
| `S` | siblings of one node |
| `T` | trees held in the process |

---

## Summary

Nothing here is a problem at today's scale — a handful of nodes and a few thousand characters.
Two items become real as a conversation grows, and one of them is already costing frame budget
during every reply:

| # | Location | Current | Impact | Fix risk |
|---|----------|---------|--------|----------|
| C1 | `NodeSidebar.tsx:98`, `:96` | `O(d·M)` **per animation frame** | Live now — jank during every typewriter reveal | LOW |
| C2 | `main.py:63-78` + `App.tsx:78` | `O(C)` per mutation → `O(N·C)` per session | Grows quadratically with conversation length | MEDIUM |
| C3 | `TreeCanvas.tsx:422-425` | `O(S)` per new node | Only on branch-heavy trees | LOW |
| C4 | `TreeCanvas.tsx:346-354` | `O(N·d)` on split toggle | Only on toggle; fine below ~1000 nodes | LOW |
| C5 | `main.py:20` | Unbounded `O(T)` memory | Grows forever — see `06-security.md` S3 | MEDIUM |

---

## Backend

### `get_path_to_root` — `O(d)` time, `O(d)` space

`tree.py:80-90`. Follows `parent_id` upward, appends, reverses. Optimal — you cannot find an
ancestor chain faster than walking it. The `reverse()` is `O(d)` and does not change the class.

**No action.**

### `build_context` — `O(d·M)` time, `O(d·M)` space

`tree.py:97-126`. Walks the path, then iterates every message on every node. Called once per
`send_message`.

The token-estimation pre-pass (`:103-108`) walks the same messages a second time — two passes
instead of one, same complexity class, and `_estimate_tokens` is `O(len(text))` so the pre-pass
is genuinely `O(C_path)`.

Worth noting: **that entire pre-pass currently has no observable effect**, because the branch it
selects produces identical output either way (see `05-dead-code.md` D1). It is `O(C_path)` of
work per message send, discarded.

**Action:** none on complexity grounds. It becomes meaningful work once Feature 8 lands. If you
wanted, the sum could be folded into the single append pass, but that is a micro-optimization on
a path already dominated by a multi-second network call.

### `_build_edges` — `O(N)` time, `O(N)` space

`main.py:44-49`. Visits each node once, each child once; total children across a tree is `N-1`.
Optimal.

**No action.**

### `get_tree_data` — `O(C)` time and payload, and this is C2

`main.py:63-78` serializes **every node with its full message text** on every call.

That is `O(C)` — proportional to the entire conversation's character count, not to what changed.
Combined with the frontend calling it after every mutation (`App.tsx:78`, `:93`, `:108`), a
session of `N` sends transfers `O(N·C)` bytes total. Since `C` itself grows with `N`, that is
**quadratic in the length of the conversation**.

Concretely: at 100 exchanges averaging 2 KB each, `C ≈ 200 KB`, and the 100th send re-downloads
all 200 KB to learn about one new node. Cumulative transfer for the session is ~10 MB to convey
~200 KB of actual content.

**Fix — cheapest first:**

1. **Stop refetching what you already have.** `sendMessage` and `branchNode` already return the
   new node (`main.py:110`, `:136`). `App.tsx` could merge that node into `treeData` and skip
   `refreshTree` entirely. This is the highest-value change: `O(C)` per mutation → `O(1)`.
   **Risk: MEDIUM** — the client becomes responsible for keeping `treeData` consistent, which
   is exactly the invariant `CLAUDE.md` currently guarantees by always refetching.
2. **Or** add a `?since=<version>` parameter returning only changed nodes. More work, keeps the
   server authoritative.
3. **Or** cheapest of all: leave it, and revisit if conversations get long. At 10–20 exchanges
   this is invisible.

The `**node.to_dict()` spread also copies every message dict a second time per call — same
class, but it doubles the constant.

### Space: `trees` is unbounded — `O(T · C)`

`main.py:20`. Nothing is ever evicted, and `App.tsx:30-43` creates a tree on every page load.
Memory grows monotonically for the process lifetime.

Covered as a security finding (`06-security.md` S3) since the exploitable framing dominates;
listed here because it is also simply a space leak under normal use.

---

## Frontend

### C1 — `buildPathMessages` runs on every animation frame

**This is the one costing real time today.**

`NodeSidebar.tsx:98`:

```tsx
const messages = buildPathMessages(treeData, selectedNodeId)
```

Called unconditionally in the component body — so on **every render**, with no memoization.

Now consider what `useTypewriter` does (`NodeSidebar.tsx:28-51`): it calls `setRevealed(...)`
inside a `requestAnimationFrame` loop, once per frame, for the entire duration of the reveal. A
1,000-character reply at `TYPEWRITER_MS_PER_CHAR = 15` runs for 15 seconds ≈ **900 frames**.

Each of those 900 frames re-runs:

- `buildPathMessages` — `O(d·M)` array rebuild, producing a brand-new array identity;
- the `.map()` over every historical message (`:205`);
- **a full `ReactMarkdown` parse of every historical bubble** (`:223`), because each gets a new
  render with no memo boundary.

So the per-frame cost is `O(d·M + C_path)` — dominated by re-parsing markdown for the entire
conversation history, 60 times a second, to animate one bubble.

At 3 exchanges this is imperceptible. At 30 it will visibly drop frames, and the typewriter will
stutter — the exact opposite of the smooth reveal it was built for.

**Fix — two changes, both LOW risk:**

```tsx
// 1. Stop rebuilding the path array every frame
const messages = useMemo(
  () => buildPathMessages(treeData, selectedNodeId),
  [treeData, selectedNodeId]
)

// 2. Stop re-parsing history markdown every frame
const MessageBubble = React.memo(function MessageBubble({ role, content, isInjected }) { ... })
```

(2) matters more than (1) — the markdown re-parse is the expensive part. Extracting a memoized
bubble component also serves `01-modularity.md` (MOD1), which recommends the same extraction for
different reasons.

**Verification:** React DevTools Profiler during a long reply — historical bubbles should show
zero renders per frame after the fix, versus one each before.

### C3 — sibling fan-out is `O(S)` inside a per-node placement

`TreeCanvas.tsx:422-425`:

```tsx
const siblings = parentId ? treeData.nodes[parentId]?.children ?? [] : []
const placedSiblings = siblings.filter(...).length
```

Runs inside `place()`, which is called per newly-placed display node. Worst case — one parent
with `S` children, all placed in one pass — is `O(S²)` for that subtree.

In practice only one node is created per user action, so this is `O(S)` once. It would only
matter on a first render of an imported tree with a very wide fan-out, and that path uses dagre
instead.

**Fix:** none needed. If it ever matters, count placed siblings once into a `Map` before the
loop rather than filtering per call.

**Risk: LOW** — noted, not recommended.

`place()` itself is well-behaved: it memoizes into `positionsRef` on every path
(`:397`, `:407`, `:416`, `:430`), so each display id is computed once — `O(N)` amortized for the
pass, with recursion depth bounded by `M` (messages in one node), not by tree depth.

### C4 — split-toggle migration is `O(N·d)`

`TreeCanvas.tsx:346-354`. `ancestorShift` walks to the root for each node, so the migration is
`O(N·d)` — `O(N²)` for a purely linear conversation, which is the common shape here.

Only runs when `showUserNodes` changes. At `N = 1000` linear that is ~1M pointer hops — a few
milliseconds, once, on a deliberate user action.

**Fix:** if it ever matters, compute shifts top-down in one pass (each node's shift is its
parent's shift plus the parent's extra rows), turning it into `O(N)`. Not worth doing now.

**Risk: LOW** — noted, not recommended.

### `getAncestorPath` — `O(d)`, correctly memoized

`TreeCanvas.tsx:67-79`, memoized at `:201-204` on `[selectedNodeId, treeData.nodes]`. Correct —
this is the pattern C1 is missing.

### `dagre.layout` — roughly `O(V·E)`, correctly gated

`TreeCanvas.tsx:52-63`. The most expensive operation in the frontend, and it runs only on first
render or explicit Auto-arrange (`:322`). Everything else uses the `O(N)` incremental placement.
Correctly scoped.

### `layoutGraph` return — `O(N)` new objects

`:59-62` maps to fresh objects rather than mutating. Correct for React; the allocation is
intentional.

---

## Space summary

| Structure | Space | Bounded? |
|-----------|-------|----------|
| `trees` (`main.py:20`) | `O(T·C)` | **No** — see C5 / `06-security.md` S3 |
| `ConversationTree.nodes` | `O(N + C)` | By conversation length |
| `positionsRef` (`TreeCanvas.tsx:178`) | `O(N)` | Yes — but see note |
| React Flow `nodes`/`edges` | `O(N)` | Yes |
| `metaById` (`TreeCanvas.tsx:242`) | `O(N)` | Yes, rebuilt per `buildGraph` |

**`positionsRef` note:** entries are added but never removed. After a split toggle, migration
replaces the map wholesale (`:379`), but the placeholder-fill path (`:404-409`) intentionally
leaves the stale bare-id entry behind. That is bounded by `N` and harmless — worth knowing it is
deliberate, not a leak. Documented in `05-dead-code.md` context.

---

## Recommended order

1. **C1** — the only one costing time today, LOW risk, two small changes. Do this first.
2. **C2** — do the cheap half (merge the returned node, skip the refetch) if conversations are
   getting long. Otherwise defer.
3. **C5** — needs Feature 16 first; see `06-security.md` S3.
4. **C3, C4** — recorded for completeness. No action recommended.
