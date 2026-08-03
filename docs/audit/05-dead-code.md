# Report 5 — Dead Code

Repo root: `D:\ML\Practice\Claude Coding\conversation-tree`
All file references are relative to that path.

---

## Summary

Six items. Five are trivial. One is not dead in the ordinary sense and is the most important
finding in this entire audit: **the token-compression feature is fully written, fully wired, and
can never execute**, because the field it depends on is never assigned.

Every claim below was verified by grepping the whole repo for the identifier before it was
written down.

| # | Item | Location | Kind of dead | Recommendation |
|---|------|----------|--------------|----------------|
| D1 | Token compression path | `backend/tree.py:112-126`, `139-144` | **Dead in effect** — unreachable branch | **Do not delete.** Fix it. |
| D2 | `Node.local_summary` | `backend/tree.py:22` | Never read, never written | Delete |
| D3 | `metadata.color_override` | `frontend/src/components/TreeCanvas.tsx:249` | Read, never written | Keep, document |
| D4 | `ConversationTree.to_dict()` | `backend/tree.py:162-167` | Never called | Delete or adopt |
| D5 | Unused imports in `llm.py` | `backend/llm.py:5` | Imported, never used | Delete |
| D6 | `ChatInput.placeholder` prop | `frontend/src/components/ChatInput.tsx:6` | Never passed | Keep |

---

## D1 — Token compression is unreachable (the important one)

**Where:** `backend/tree.py:97-148`

`build_context` sums an estimated token count over the path, then branches:

```python
if total_tokens <= 3000 or len(path) <= 3:
    for node in path:
        self._append_node_messages(messages, node, use_summary=False)
else:
    early_nodes = path[:-3]
    recent_nodes = path[-3:]
    for node in early_nodes:
        self._append_node_messages(messages, node, use_summary=True)   # <- compression
    ...
```

And `_append_node_messages` honours `use_summary` like this (`tree.py:139`):

```python
if use_summary and node.cumulative_summary:
    messages.append({... node.cumulative_summary ...})
else:
    for msg in node.messages:
        messages.append(msg.to_dict())
```

**The problem:** `cumulative_summary` is **never assigned anywhere in the codebase.** Grep
returns exactly four hits — the field declaration (`tree.py:23`), the serializer
(`tree.py:35`), and the two reads above (`tree.py:139`, `:143`). No assignment. No summarization
routine exists; that is Feature 8, still unbuilt.

So `node.cumulative_summary` is always `None`, the `and` short-circuits, and **every call takes
the `else` branch regardless of `use_summary`.** The two branches of `build_context` produce
byte-identical output. The compression is a no-op.

**Everything that follows from this:**

- `_estimate_tokens` (`tree.py:92-95`) computes a value whose only consumer is a branch
  selection that changes nothing. Its result has no observable effect.
- The `3000` threshold and the `len(path) <= 3` guard are inert.
- `CLAUDE.md` states as a design rule: *"Token compression is required. `build_context`
  compresses early nodes to summaries when the root-to-node path exceeds ~3000 tokens."* This is
  **currently false**, and it is the kind of false that is dangerous — it reads as a solved
  problem.
- **Real consequence:** a long conversation sends every message on the path, verbatim, forever.
  There is no mitigation before the model's context limit is hit. The failure will arrive as an
  API error on a long branch, and the documented safeguard will not be there.

**Why this is not "delete the dead code":** the branch is dead only because its dependency was
never built. Deleting it would erase the design and make the gap invisible. The code is
*correct*; it is waiting on Feature 8.

**Recommended action — three steps, in order:**

1. **Correct `CLAUDE.md` now.** Change the design rule to state that compression is *scaffolded
   but inactive pending Feature 8*. This is a doc-only edit and removes a false safety claim.
   **Risk: LOW.**
2. **Make the gap loud.** Either log a warning when the threshold is crossed but no summary
   exists, or raise a clear error. Silent degradation is the actual defect here.
   **Risk: LOW.**
3. **Build Feature 8** (summarization) to populate `cumulative_summary`, at which point all of
   this activates as designed. **Risk: HIGH — out of scope for an audit.**

Cross-referenced from `02-data-models.md` (M2) and `04-architecture.md` (A3).

---

## D2 — `Node.local_summary` is entirely unused

**Where:** `backend/tree.py:22`, serialized at `:34`, declared in `frontend/src/types.ts:13`

Grep returns three hits total — the declaration, the serializer line, and the TypeScript type.
It is never assigned, never read, and never referenced by any frontend component. Unlike
`cumulative_summary`, no code path even *wants* it.

It appears to be speculative scaffolding for a per-node summary that was never specified.
Feature 8 describes `is_summary` and `summarizes_range` — different fields entirely — so this
one is not reserved for anything planned.

**Fix:** delete the field, its serializer line, and the `types.ts` declaration. Three lines
across two files.

**Risk: LOW.** It is transmitted over the API today, so this changes the response shape — but
nothing consumes it, so nothing can break. Verify by grepping `local_summary` after removal.

---

## D3 — `color_override` is read but never written

**Where:** `frontend/src/components/TreeCanvas.tsx:249` reads
`n.metadata?.color_override`, threading it into `roleBg` (`:40`) and `roleBorder` (`:44`).

The read is live, the plumbing is complete, and it always evaluates to `undefined` — because
nothing in the backend or frontend ever writes that key. `backend/main.py:108` writes exactly
one metadata key, `"model"`. There is no colour-picker UI.

This is the second half of **Feature 1** ("a user-defined color override is available per
node"), which was implemented only up to the role-based defaults.

**Fix:** keep it. The `?? ROLE_BG[role]` fallback means the dead read costs nothing at runtime,
and the plumbing is exactly what a future colour picker needs. Add a comment noting it is
inert pending UI, so the next reader does not spend time hunting for the writer.

**Risk: LOW** (comment only). Deleting it would be equally safe but throws away finished work.

---

## D4 — `ConversationTree.to_dict()` is never called

**Where:** `backend/tree.py:162-167`

```python
def to_dict(self) -> dict:
    return {
        "root_id": self.root_id,
        "nodes": {nid: node.to_dict() for nid, node in self.nodes.items()},
    }
```

Grep for `to_dict()` finds five call sites — all of them `node.to_dict()` or `msg.to_dict()`
(`main.py:71`, `:112`, `:138`; `tree.py:33`, `:148`). The tree-level method is called by
nothing.

The reason is visible in `backend/main.py:66-78`: `get_tree_data` builds the same structure
inline, and adds the two computed display fields (`preview`, `last_role`) that `to_dict()` does
not produce. The method was superseded and left behind.

**Fix — pick one:**

- **Delete it** (simplest, LOW risk), or
- **Adopt it** — have `get_tree_data` call `tree.to_dict()` and layer the display fields on top.
  This removes duplicated serialization structure between the two files.

The second is slightly better but is really a modularity change; see `01-modularity.md` (MOD3)
where extracting a shared `serialize_node` helper handles the same duplication more directly.
If that extraction happens, delete this method as part of it.

**Risk: LOW** either way.

---

## D5 — Unused imports in `llm.py`

**Where:** `backend/llm.py:5`

```python
from tree import ConversationTree, Node, Message
```

Only `ConversationTree` is used (the type hint at `:21`). `Node` and `Message` are never
referenced in the file.

**Fix:** `from tree import ConversationTree`.

**Risk: LOW.** Worth noting the repo has no linter configured — `ruff` or `flake8` would have
caught this automatically. See `04-architecture.md` (A8) on missing tooling.

---

## D6 — `ChatInput.placeholder` is never passed

**Where:** `frontend/src/components/ChatInput.tsx:6`, `:9`, `:42`

The prop is declared optional and has a sensible default at the point of use:

```tsx
placeholder={placeholder ?? 'Message… (Enter to send, Shift+Enter for newline)'}
```

The only consumer, `NodeSidebar.tsx:262`, never passes it.

**Fix:** none. This is a deliberately optional prop on a reusable component with a working
default — it is a small API surface, not dead code. Removing it would make the component less
reusable to save nothing. Listed only for completeness, so its absence from a future audit is
not read as an oversight.

**Risk: N/A — no action.**

---

## Not dead, though it may look it

Two things worth explicitly clearing, since a future audit will otherwise re-flag them:

- **`Node.preview`** — narrower than it used to be, not dead. `TreeCanvas.tsx:263` now uses the
  full message content for nodes that have messages, so `preview` only supplies the labels for
  *empty* nodes (`[start]`, `Send a message to fill this branch`, `[Injected] …`). Deleting it
  would break those labels. See `02-data-models.md` (M6).
- **`TreeData.tree_id`** — sent by the backend (`main.py:67`), declared in `types.ts:20`, and
  unread by the frontend, which uses its own `treeId` state from `createTree()`. It is
  redundant rather than harmful, and is the natural thing to read if the reconnect logic in
  Feature 16 is built. Leave it.
