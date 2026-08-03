# Code Health Audit — Index

```
Repo root: D:\ML\Practice\Claude Coding\conversation-tree
All file references in these reports are relative to that path.
```

**Audited:** entire repo — 4 backend files, 9 frontend source files, 4 config files.
**Method:** every source file read in full; every dead-code and unused-field claim verified by
grep before being written down.
**Scope:** analysis only. No source file was modified in producing these reports.

---

## The reports

| # | Report | Read it for |
|---|--------|-------------|
| 1 | `01-modularity.md` | File responsibilities, coupling, what to split out of the two god components |
| 2 | `02-data-models.md` | Field-by-field backend↔frontend consistency, type looseness |
| 3 | `03-complexity.md` | Time/space complexity per structure, with the one live performance bug |
| 4 | `04-architecture.md` | Structural issues + a 4-stage refactoring plan |
| 5 | `05-dead-code.md` | What is dead, and why each one is or isn't worth deleting |
| 6 | `06-security.md` | Severity-classified findings and fixes |

---

## Three findings that matter more than the rest

**1. The deployed backend is an unauthenticated proxy to a paid API key.**
Wildcard CORS, no auth, no rate limit, no cap on request size — on a public URL that spends real
money per request. Anyone with the hostname can drain the Anthropic balance. → `06-security.md`
S1, S2

**2. Token compression is fully written and can never run.**
`build_context` branches to a compression path that requires `cumulative_summary`, and nothing
in the codebase ever assigns that field. Both branches produce identical output. `CLAUDE.md`
documents compression as a working design rule, which makes it a *false safety claim* — long
conversations have no overflow strategy at all. → `05-dead-code.md` D1

**3. There are no tests, and the code depends on invariants only comments enforce.**
"An empty non-root node never has children." "Call Claude before storing anything." Each is load-
bearing, each is one careless edit from silently breaking. → `04-architecture.md` A7

---

## Consolidated priority

### Critical — before the service is public again

| Item | Where | Fix | Risk |
|------|-------|-----|------|
| Set an Anthropic spend cap | Anthropic console | No code. Holds even if every other control fails. | — |
| No length cap on `content` | `backend/main.py:25-27` | `Field(max_length=20_000)` | LOW |
| Wildcard CORS | `backend/main.py:14` | Real origin from env | LOW |
| No auth / no rate limit | all endpoints | Shared header secret + per-IP limit | MEDIUM |

### High — do soon

| Item | Where | Report | Risk |
|------|-------|--------|------|
| Add pytest + ruff + CI | repo-wide | `04` A7 | LOW |
| Typewriter re-parses all markdown every frame | `NodeSidebar.tsx:98`, `:205-226` | `03` C1 | LOW |
| `CLAUDE.md` claims compression works | `CLAUDE.md` | `05` D1 | LOW |
| Context overflow has no defined behavior | `tree.py:97-126` | `04` A3 | LOW |
| Model string duplicated in two files | `llm.py:9`, `main.py:108` | `04` A6 | LOW |
| Unbounded `trees` dict | `main.py:20` | `06` S3 | MEDIUM |

### Medium

| Item | Where | Report | Risk |
|------|-------|--------|------|
| `serialize_node` duplicated 3× | `main.py:70`, `:111`, `:137` | `01` MOD3 | LOW |
| Extract pure functions from god components | `TreeCanvas.tsx`, `NodeSidebar.tsx` | `01` Batch B | LOW |
| Extract `MessageBubble` (+ memo boundary) | `NodeSidebar.tsx:205-256` | `01` MOD1c / `03` C1 | MEDIUM |
| `TreeStore` seam | `main.py:20` | `04` A1 | MEDIUM |
| `config.py` | four files | `04` A6 | LOW |
| Add `created_at` timestamps | `tree.py:17` | `02` M7 | LOW |
| Full-tree refetch per mutation | `App.tsx:78` | `03` C2 | MEDIUM |
| axios advisory | `package.json` | `06` S5 / Feature 17 | LOW |

### Low

| Item | Where | Report | Risk |
|------|-------|--------|------|
| Delete `local_summary` | `tree.py:22`, `types.ts:13` | `02` M1 / `05` D2 | LOW |
| Delete `ConversationTree.to_dict()` | `tree.py:162` | `05` D4 | LOW |
| Remove unused imports | `llm.py:5` | `05` D5 | LOW |
| Tighten `list` / `role` types | `tree.py:8`, `:20-21` | `02` M4 | LOW |
| Annotate `last_role` | `tree.py:54` | `02` M5 | LOW |
| Stop echoing input in errors | `main.py:40`, `:85`, `:123` | `06` S6 | LOW |
| Guard `response.content[0]` | `llm.py:30` | `06` S7 | LOW |
| Document single-worker constraint | `Procfile`, `CLAUDE.md` | `04` A2 | LOW |
| Comment inert `color_override` | `TreeCanvas.tsx:249` | `05` D3 | LOW |

### Out of scope — flagged, not planned

| Item | Why | Report |
|------|-----|--------|
| Real streaming (SSE) | Rewrites transport + the component that just shipped | `04` A4 |
| Feature 8 summarization | The correct fix for compression, but a full feature | `04` A3 |
| `AsyncAnthropic` migration | Touches the whole request path | `04` A5 |
| API restructure + versioning | Coordinated breaking change | `04` A8 |
| Centralize theme / design tokens | ~20 colour literals across 4 files — **do it as Feature 14's first step** | `01` MOD6 |
| Move `build_context` out of `tree.py` | Most delicate backend code — do it with Feature 8 | `01` MOD4 |

---

## Suggested batching

Per the audit's application rules — one issue per commit, test after each, and anything touching
more than two files is a refactor rather than an audit fix.

**Batch 1 — Security floor.** Spend cap, `max_length`, real CORS origin. Small, independent,
removes the urgent exposure. *Do the spend cap first; it needs no code.*

**Batch 2 — Safety net.** pytest + ruff + CI. Purely additive, and it makes every later batch
safer. Start by promoting the throwaway verification script from the empty-branch-fill work into
a real test — it already caught one bug.

**Batch 3 — Honest docs.** Correct the compression claim in `CLAUDE.md`, add the overflow guard,
document the single-worker constraint. All LOW risk, and they stop the codebase from lying about
its own guarantees.

**Batch 4 — The live performance bug.** `useMemo` on `buildPathMessages` plus a memoized
`MessageBubble`. Two changes, one visible improvement, and it doubles as the modularity
extraction MOD1c.

**Batch 5 — Seams.** `config.py`, then `TreeStore`. No behavior change; unblocks persistence and
eviction.

**Batch 6 — Cleanup.** All the LOW-priority deletions and annotations, batched by file.

**Then reassess.** Feature 16 (reconnect) should land before TTL eviction, or eviction becomes
user-hostile.

---

## Relationship to the existing backlog

These findings do not replace `FEATURES.md`; several sharpen entries already there.

| Existing | What the audit adds |
|----------|---------------------|
| Feature 8 (Summarization) | Now known to be **load-bearing**, not optional — it is the only thing that makes the already-written compression path execute. → `05` D1 |
| Feature 13 / 15 (Injected context) | Unchanged; audit confirms the injection delivery issue. |
| Feature 16 (Reconnect on restart) | **Promote.** It is a prerequisite for TTL eviction (`06` S3), not just a UX nicety. |
| Feature 17 (Dependency advisories) | Narrowed — only `axios` is in the runtime attack surface; the other three are build-time. → `06` S5 |
| Feature 14 (UI customization) | **Blocked** until colours are centralized. MOD6 is its first step, not a separate task. → `01` MOD6 |
| Feature 11 (Per-node model) | Should also promote `metadata["model"]` to a typed field and fix the duplicated model string. → `02` M3, `04` A6 |

Converting these into numbered features is a separate decision — nothing in `FEATURES.md` or
`BRANCHES.md` was modified by this audit.
