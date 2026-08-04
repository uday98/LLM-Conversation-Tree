# Branch Strategy

Each branch group is independently testable and merges cleanly into main.
Heavy backend features are deferred to Branch E so they don't block UI work.

| Branch | Features | Touches | Status |
|--------|----------|---------|--------|
| `feature/branch-a` | 1 (Node coloring) + 2 (Path highlighter) | `TreeCanvas.tsx` only | Merged |
| `feature/branch-b` | 3 (Token count badge) | `tree.py`, `llm.py`, `main.py`, `TreeCanvas.tsx`, `NodeSidebar.tsx` | Pending |
| `feature/branch-c` | 4 (Tag system) | `tree.py`, `main.py` (new endpoints), `NodeSidebar.tsx`, new tag sidebar | Pending |
| `feature/branch-d` | 10 (Branch diff view) | New component, `App.tsx` | Pending |
| `feature/branch-e` | 7 (Undo) + 8 (Summarization) + 9 (Snapshots) | Core backend (`tree.py`, `llm.py`, `main.py`), new frontend panels | Pending — do last |
| `fix/empty-branch-fill` | Issue 1 — empty branch nodes fill in place instead of spawning children | `main.py`, `tree.py`, `NodeSidebar.tsx` | Merged |
| `feature/user-turn-nodes` | Issue 2 — "User turns" canvas toggle splitting each exchange into user + assistant cards | `App.tsx`, `TreeCanvas.tsx` | Merged |
| `fix/preserve-node-layout` | Issue 3 — manual node positions survive selection/branch/inject/toggle; Auto-arrange button | `App.tsx`, `TreeCanvas.tsx` | Merged (into `feature/user-turn-nodes`, then `main`) |
| `feature/chat-markdown-typewriter` | Markdown rendering + typewriter reveal for assistant replies | `NodeSidebar.tsx`, `App.tsx`, `package.json` | Merged |
| _unnamed_ | 15 (Injected context overhaul, includes 13) | `tree.py`, `llm.py`, `main.py`, `App.tsx`, `NodeSidebar.tsx` | Pending — own branch, scope not settled |
| _unnamed_ | 16 (Reconnect on backend restart) | `App.tsx` | Pending |
| _unnamed_ | 17 (Dependency vulnerabilities — `npm audit fix`) | `package.json`, `package-lock.json` | Pending |
| `chore/audit-1` | Code health audit reports (`docs/audit/`) + modularity fixes (Report 1, all 4 batches) | `main.py`, `tree.py`, most of `frontend/src` — see `docs/audit/01-modularity.md` | In progress — modularity done, security/data-model/complexity/architecture/dead-code batches still to come |

## Conflict Notes

- Branches A, B, C, D can be developed independently and merged in any order.
- Branch E must come after A–D are merged — it touches `tree.py` and `main.py` heavily.
- Features 1 and 2 share `TreeCanvas.tsx` — done together on Branch A to avoid merge conflicts.
- Features 5 and 6 are already implemented in `main` (marked ✅ in FEATURES.md).
- Feature 15 subsumes Feature 13 — do them together on one branch, not separately.
- Branch B and `feature/user-turn-nodes` both touch `TreeCanvas.tsx`. Merge the user-turn
  work into `main` first; Branch B's token badge then slots into the existing `ConvNode`.
  Note `ConvNode` now lives in its own file, `frontend/src/components/ConvNode.tsx`
  (extracted by `chore/audit-1`'s modularity batch) — not inside `TreeCanvas.tsx` anymore.
- `chore/audit-1` touches nearly every frontend file (extractions into `hooks/`, `lib/`, and
  several new `components/` files). Merge it into `main` before starting Branch B or C to
  avoid rebasing new feature work across a large mechanical diff.

## Reverting a merged feature

Every feature merges with `--no-ff`, so each one is a single merge commit and can be backed
out on its own without disturbing anything else:

```bash
git log --oneline --merges main        # find the feature's merge commit
git revert -m 1 <merge-commit-sha>     # back it out as a new commit
```

This does not rewrite history, so it stays safe after pushing. Do the revert on its own
branch and merge it back with `--no-ff` like any other change, so both the addition and the
removal stay visible in `main`.
