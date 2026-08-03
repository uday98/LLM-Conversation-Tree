# Report 4 — Architecture

Repo root: `D:\ML\Practice\Claude Coding\conversation-tree`
All file references are relative to that path.

---

## Where the architecture is genuinely good

Worth stating first, because most of this report is criticism and the criticism is not
proportional to the quality.

- **The tree model is right.** A flat `dict[id → Node]` with `parent_id` links, and history
  reconstructed by walking upward, is the correct shape for a branching conversation. It makes
  branching `O(1)` and immutability natural. This is the hardest decision in the project and it
  was made well.
- **Immutability is honoured.** `branch_from` never mutates the source node (`tree.py:150-160`).
  The one place that mutates in-place — filling an empty placeholder (`main.py:94-95`) — is
  guarded by an invariant that makes it provably safe, and the reasoning is written down at the
  call site.
- **The layering is real.** `tree.py` (model) → `llm.py` (external I/O) → `main.py` (HTTP) is a
  clean dependency direction with no cycles.
- **The client is a projection, not a second source of truth.** `treeData` is always replaced
  wholesale from the server. Costly (see `03-complexity.md` C2) but eliminates an entire class
  of sync bugs.

The issues below are about what happens next, not about undoing any of this.

---

## Findings

| # | Issue | Severity | Risk to fix |
|---|-------|----------|-------------|
| A1 | Persistence is a module-global dict — no store abstraction | High | MEDIUM |
| A2 | Cannot run more than one worker or replica | High | — (consequence of A1) |
| A3 | Context assembly has no working overflow strategy | High | HIGH |
| A4 | No streaming; the typewriter simulates it | Medium | HIGH |
| A5 | Blocking SDK call caps concurrency at the threadpool size | Medium | MEDIUM |
| A6 | Configuration scattered as literals across four files | Medium | LOW |
| A7 | No tests, no CI, no linter, no type checker | High | LOW |
| A8 | API shape is inconsistent and unversioned | Low | MEDIUM |

---

## A1 — Persistence is a module-global dict

**Where:** `main.py:20` — `trees: dict[str, ConversationTree] = {}`, reached directly from
`get_tree` (`:37-41`) and `create_tree` (`:54-60`).

This is the single most consequential structural decision, and nearly every other item in this
audit routes through it:

- Eviction has nowhere to live (`06-security.md` S3).
- Swapping to Redis or SQLite means editing every endpoint rather than one class.
- Restarts drop all state, which is what Feature 16 exists to paper over.
- Multi-worker deployment is impossible (A2).

The dict itself is fine for an MVP. The problem is that there is **no seam** — no interface
between "the app needs a tree" and "trees live in a dict".

**Fix — introduce the seam without changing behavior:**

```python
# backend/store.py
class TreeStore:
    def create(self) -> tuple[str, ConversationTree]: ...
    def get(self, tree_id: str) -> ConversationTree | None: ...
    def touch(self, tree_id: str) -> None: ...      # for TTL later

class InMemoryTreeStore(TreeStore):
    """Current behavior, unchanged. Swap for RedisTreeStore later."""
```

`main.py` depends on `TreeStore`; the dict moves inside `InMemoryTreeStore`. Identical behavior
today, one-file change to persist tomorrow.

**Risk: MEDIUM** — touches every endpoint, but mechanically and without logic changes.
**Do this before the eviction work**, or eviction logic ends up scattered.

---

## A2 — Single-process only

`backend/Procfile` runs one uvicorn process with no `--workers`, which is currently the *only*
thing keeping the app correct.

Add `--workers 4` and the app breaks immediately and confusingly: each worker gets its own
`trees` dict, requests round-robin between them, and roughly 3 in 4 requests 404 with "Tree not
found" — intermittently, which is the worst way for a bug to present. The same applies to
scaling to two Railway replicas.

**Fix:** none needed today, but this constraint must be written down — it is an invisible
tripwire. Add a comment to `Procfile` and a line to `CLAUDE.md`. The real fix is A1 plus a
shared store.

**Risk: LOW** to document.

---

## A3 — Context assembly has no working overflow strategy

`build_context` (`tree.py:97-126`) is *designed* to compress long paths and **cannot**, because
`cumulative_summary` is never written. Fully argued in `05-dead-code.md` (D1).

The architectural point: there is currently **no defined behavior** for a conversation that
outgrows the model's context window. Not a degraded one — none. The path is sent verbatim until
the API rejects it, and the user sees an opaque 500.

Three strategies exist and only the first is partly built:

1. Summarize old nodes (Feature 8) — scaffolded, non-functional.
2. Sliding window — drop oldest, keep last N. Trivial to implement, would work today.
3. Hard limit with a clear error before the API call.

**Fix:** implement (3) now as a floor — check the estimated total against a ceiling and return a
clear 413 rather than letting the API fail. `_estimate_tokens` already exists for this. Then
build (1) properly as Feature 8.

**Risk: LOW** for (3), **HIGH** for (1).

---

## A4 — No streaming

`llm.py:25-29` uses `messages.create`, which blocks until the full reply is generated. The
typewriter in `NodeSidebar.tsx:28-51` then animates text that already arrived.

The user-visible cost: total time to first character is the **entire generation time** plus
nothing, then a 15 ms/char animation on top. A 1,000-character reply is ~5 s of silence followed
by 15 s of animation — 20 s to read something that could have started appearing at 0.5 s.

The typewriter is a good UI decision built on the wrong transport. `client.messages.stream` plus
SSE would make the animation real and remove the artificial second delay entirely.

**Fix:** `messages.stream` in `llm.py`, an SSE endpoint in `main.py`, `EventSource` in the
client, and `useTypewriter` becomes "append what arrives" instead of "reveal what we have".

**Risk: HIGH** — changes the transport, the endpoint contract, and the component that just
shipped. A dedicated feature, not an audit fix. Note it would *simplify* `useTypewriter` rather
than complicate it.

---

## A5 — Blocking call caps concurrency

`send_message` (`main.py:82`) is `def`, not `async def`, so FastAPI runs it in the threadpool —
correct, since the Anthropic client is synchronous. But each in-flight generation occupies a
threadpool worker for its entire duration (seconds). Starlette's default is 40, so ~40
concurrent generations saturate the server and the 41st request queues.

Fine for single-user. A real ceiling the moment it is shared.

**Fix:** `AsyncAnthropic` and `async def` throughout, which moves the wait onto the event loop
where it costs a socket rather than a thread.

**Risk: MEDIUM** — mechanical (`await` the client call, `async def` the two endpoints) but
touches the request path end to end.

---

## A6 — Configuration scattered as literals

| Value | Location |
|-------|----------|
| `"claude-sonnet-4-6"` | `llm.py:9` **and** `main.py:108` — duplicated |
| `max_tokens=2048` | `llm.py:27` |
| `3000` token threshold | `tree.py:112` |
| last-`3`-nodes window | `tree.py:112`, `:119-120` |
| `allow_origins=["*"]` | `main.py:14` |
| `TYPEWRITER_MS_PER_CHAR = 15` | `NodeSidebar.tsx:7` |

The model string being written in two places is a live bug waiting to happen: change `llm.py`
and `main.py` keeps recording the old name in `metadata["model"]`, so the stored provenance
silently lies.

**Fix:** `backend/config.py` reading from env with these as defaults; `main.py:108` records
`llm.MODEL` rather than a literal.

**Risk: LOW.** The model-string deduplication alone is worth doing immediately.

---

## A7 — No tests, no CI, no linter, no type checker

Neither `backend/requirements.txt` nor `frontend/package.json` contains a test framework, and
there is no CI configuration in the repo.

This matters more here than in a typical project of this size, because the codebase has
accumulated **non-obvious invariants that are currently enforced only by comments**:

- "an empty non-root node never has children" (`main.py:92-93`) — filling in place is safe
  *because* of this, and nothing checks it holds.
- "call Claude BEFORE storing anything" (`main.py:97-99`) — reordering two adjacent lines
  silently duplicates the user turn in the API request.
- Split/collapse position migration round-trips exactly (`TreeCanvas.tsx:332-337`).
- `node.messages` is always `[]` or `[user, assistant]` (`App.tsx:60-62`) — the frontend indexes
  `messages[length-1]` on this assumption.

Each is precisely the kind of thing a five-line test locks down permanently, and precisely the
kind of thing a future refactor breaks silently.

**Fix — smallest useful version:**

- `pytest` + the existing invariants as tests. The backend is pure and dependency-light; a
  stubbed `call_claude` makes the whole tree module testable without network. *(A throwaway
  script of exactly this shape was used to verify the empty-branch-fill work — it caught a real
  bug. That script should have become a permanent test.)*
- `ruff` for Python (would have caught `05-dead-code.md` D5's unused imports for free).
- `tsc --noEmit` already works; wire it plus `pytest` into a GitHub Action.

**Risk: LOW** — purely additive, touches no source file. **Highest value-per-risk item in this
audit.**

---

## A8 — API shape is inconsistent and unversioned

| Endpoint | `tree_id` location |
|----------|--------------------|
| `GET /api/tree/{tree_id}` | path |
| `POST /api/node/{node_id}/message` | **body** |
| `POST /api/node/{node_id}/branch` | **body** |

The same identifier lives in two different places depending on verb. Node routes are also not
nested under their tree, so `/api/node/{id}` reads as globally unique when it is only unique
within a tree — and the handler must then check membership manually (`main.py:84`, `:122`).

No version prefix either, so any breaking change breaks deployed clients with no migration path.

**Fix:** `/api/v1/tree/{tree_id}/node/{node_id}/message`, with `tree_id` uniformly in the path.

**Risk: MEDIUM** — coordinated frontend/backend change. Worth doing before any third party
depends on the API; not urgent while the only client ships together with the server.

---

## Refactoring plan

Ordered so each stage stands alone and nothing later depends on a stage being skipped.

### Stage 1 — Safety net (do first, blocks nothing)
`pytest` + `ruff` + CI (**A7**), and pin the model string in one place (**A6**, partial).
*Purely additive. Everything after this is safer because of it.*

### Stage 2 — Config and store seams
`config.py` (**A6**), then `TreeStore` (**A1**), then document the single-worker constraint
(**A2**).
*No behavior change. Unblocks eviction and persistence.*

### Stage 3 — Correctness floors
Context overflow guard (**A3** option 3), then Feature 16 (reconnect), then TTL eviction
(`06-security.md` S3, which needs both Stage 2 and Feature 16).

### Stage 4 — Scale and UX (each its own feature branch)
`AsyncAnthropic` (**A5**), API restructure (**A8**), streaming (**A4**), Feature 8
summarization (**A3** option 1).

**Do not start Stage 4 before Stage 1.** Streaming and summarization both rewrite code whose
invariants are currently guarded only by comments.
