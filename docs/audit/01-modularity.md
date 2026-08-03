# Report 1 — Modularity

Repo root: `D:\ML\Practice\Claude Coding\conversation-tree`
All file references are relative to that path.

---

## Single responsibility, file by file

The test applied: *can this file's job be stated in one sentence without using "and"?*

| File | Lines | Responsibility | Verdict |
|------|-------|----------------|---------|
| `backend/tree.py` | 168 | Data model **and** LLM context assembly | **Two jobs** (MOD4) |
| `backend/llm.py` | 31 | Call the Anthropic API | Clean |
| `backend/main.py` | 143 | HTTP routing **and** response shaping | Minor (MOD3) |
| `frontend/src/App.tsx` | 236 | State ownership **and** header chrome | Minor (MOD5) |
| `frontend/src/components/TreeCanvas.tsx` | 487 | Colours, layout, placement, node rendering, split logic | **Five jobs** (MOD2) |
| `frontend/src/components/NodeSidebar.tsx` | 306 | Typewriter, path building, inject UI, message list, CSS | **Five jobs** (MOD1) |
| `frontend/src/components/ChatInput.tsx` | 79 | Textarea with submit | Clean |
| `frontend/src/api/client.ts` | 36 | Typed API wrappers | Clean |
| `frontend/src/types.ts` | 25 | Shared interfaces | Clean |

Four files are clean. The two largest components own five concerns each.

---

## Internal coupling

Import graph is shallow and acyclic — no module imports more than two internal modules:

```
main.py    → tree.py, llm.py
llm.py     → tree.py           (only ConversationTree; Node/Message unused — 05-dead-code.md D5)
tree.py    → (nothing internal)

App.tsx           → types, api/client, TreeCanvas, NodeSidebar
NodeSidebar.tsx   → types, ChatInput
TreeCanvas.tsx    → types
```

**No cycles, no module importing 4+ internal modules.** Coupling is not the problem here; file
size is.

---

## Priority 1 — Mechanical moves (no logic changes)

| # | Action | Why |
|---|--------|-----|
| MOD1a | Move `useTypewriter` from `NodeSidebar.tsx:28-51` → `frontend/src/hooks/useTypewriter.ts` | Generic hook, no sidebar knowledge |
| MOD1b | Move `buildPathMessages` from `NodeSidebar.tsx:53-73` → `frontend/src/lib/path.ts` | Pure function over `TreeData` |
| MOD2a | Move `ROLE_BG`, `ROLE_BORDER`, `roleBg`, `roleBorder` from `TreeCanvas.tsx:26-48` → `frontend/src/lib/roles.ts` | Pure lookup tables |
| MOD2b | Move `layoutGraph` from `TreeCanvas.tsx:52-63` → `frontend/src/lib/layout.ts` | Pure dagre wrapper |
| MOD2c | Move `getAncestorPath` from `TreeCanvas.tsx:67-79` → `frontend/src/lib/path.ts` (with MOD1b) | Same concern as `buildPathMessages` — both walk `parent_id` |
| MOD5 | Move the header bar from `App.tsx:143-200` → `frontend/src/components/Header.tsx` | 58 lines of inline-styled chrome inside the state container |

All are cut-and-paste plus an import. **Risk: LOW.**

MOD2c is worth doing *with* MOD1b specifically: `getAncestorPath` and `buildPathMessages` are
the same traversal written twice, in two files, by two different authors' hands. Co-locating
them makes that visible and invites merging them later.

---

## Priority 2 — Extractions needing a new file, no new logic

| # | Action | Why |
|---|--------|-----|
| MOD1c | Extract `MessageBubble` from `NodeSidebar.tsx:205-256` → `components/MessageBubble.tsx` | Three near-identical bubble bodies (history, pending user, pending assistant) |
| MOD1d | Extract the inject panel from `NodeSidebar.tsx:157-196` → `components/InjectPanel.tsx` | Self-contained; owns `injectOpen`/`injectText` |
| MOD1e | Move the markdown CSS from `NodeSidebar.tsx:265-288` → `frontend/src/markdown.css` | 24 lines of stylesheet inside a `<style>` tag in JSX |
| MOD2d | Extract `ConvNode` from `TreeCanvas.tsx:97-149` → `components/ConvNode.tsx` | Standalone presentational component |
| MOD3 | Extract `serialize_node(node) -> dict` in `backend/main.py` | The `{**node.to_dict(), "preview":…, "last_role":…}` shape is written **three times** (`:70-74`, `:111-115`, `:137-141`) |

**Risk: LOW** for MOD3 and MOD1e. **MEDIUM** for MOD1c/1d and MOD2d — component extraction
changes prop plumbing, so behavior must be re-verified even though the logic is identical.

**MOD1c pays double.** The three bubble bodies differ only in role and content, and extracting
them creates the natural place for the `React.memo` boundary that `03-complexity.md` (C1) needs
to stop re-parsing every historical markdown bubble on every animation frame. Same edit, two
problems solved.

**MOD3 detail** — the duplication today:

```python
# main.py:70-74, :111-115, :137-141 — three copies
{**node.to_dict(), "preview": node.last_message_preview(), "last_role": node.last_message_role()}
```

One helper removes all three. This is also where `ConversationTree.to_dict()`
(`05-dead-code.md` D4) should either be adopted or deleted.

---

## Priority 3 — Flagged only, not planned

These change import paths across multiple files or move logic between layers. Recorded so they
are visible; **not** recommended as audit fixes.

| # | Issue | Why it is out of scope |
|---|-------|------------------------|
| MOD4 | `build_context` (`tree.py:97-148`) is prompt-assembly logic living inside the data structure | Moving it to `context.py` changes `llm.py`'s call path and touches the most delicate code in the backend. Do it with Feature 8, when that code changes anyway. |
| MOD6 | Inline styles everywhere; no shared theme | ~20 colour literals duplicated across `TreeCanvas.tsx`, `NodeSidebar.tsx`, `App.tsx`, `ChatInput.tsx`. Centralising them touches every component. **This blocks Feature 14** (UI customization) — a theme toggle is not buildable until colours have one home. Do it *as* Feature 14's first step. |
| MOD7 | Path-walking duplicated across the language boundary | `get_path_to_root` (`tree.py:80`), `buildPathMessages` (`NodeSidebar.tsx:53`), `getAncestorPath` (`TreeCanvas.tsx:67`) implement the same traversal three times in two languages. The frontend copies avoid a round trip and are justified; they must stay in sync by hand. Accepted, not fixed. |
| MOD8 | No test files anywhere | Neither `package.json` nor `requirements.txt` has a test framework. Adding one is not a modularity fix — see `04-architecture.md` (A7). |

---

## Boundary violations

Checked specifically for frontend encoding backend rules or vice versa. **One found, and it is
deliberate:**

`NodeSidebar.tsx:101-103`

```tsx
// The backend rejects branching from an empty node — it would just produce a
// second placeholder under the first. Disable the buttons so that never happens.
const isEmpty = !node?.messages?.length
```

The frontend replicates a backend invariant (`main.py:129-133`). This is correct UX — disabling
a button beats surfacing a 400 — and the comment names the coupling explicitly. **Accepted.**
The rule is enforced server-side, so the frontend copy is an optimisation, not the guard.

No other violations: the frontend never assumes node-creation semantics, and the backend holds
no display logic beyond `preview`/`last_role`, which are explicitly presentation fields computed
at the serialization boundary.

---

## Recommended batching

The Application Rules cap an audit fix at 2 files. Grouped accordingly:

**Batch A — backend tidy (1 file):** MOD3.
**Batch B — extract pure functions (3 new files, mechanical):** MOD1a, MOD1b, MOD2a, MOD2b, MOD2c.
**Batch C — component extraction (do with `03-complexity.md` C1):** MOD1c + the `React.memo`
boundary, then MOD1d, MOD2d separately.
**Batch D — cosmetic:** MOD1e, MOD5.

Do **A** and **B** first — they are pure moves with no behavioral surface. **C** carries the
most value (it fixes a live performance problem) but needs the browser re-verified afterward.
