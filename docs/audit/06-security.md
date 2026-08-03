# Report 6 — Security

Repo root: `D:\ML\Practice\Claude Coding\conversation-tree`
All file references are relative to that path.

---

## Summary

One finding is urgent rather than schedulable: **the backend is an unauthenticated proxy to a
paid Anthropic API key.** Everything else on this list is ordinary hardening.

The severity is driven by a combination, not by any single line. Wildcard CORS on its own is
mild. No auth on a localhost toy is fine. No length cap on a field is usually cosmetic. Put all
three on a public URL that spends real money per request, and they compose into: *anyone who
learns the URL can spend the owner's Anthropic balance until it runs out.*

| # | Severity | Location | Problem |
|---|----------|----------|---------|
| S1 | **CRITICAL** | `backend/main.py:12-17` + all endpoints | Unauthenticated public proxy to a paid API key |
| S2 | **CRITICAL** | `backend/main.py:25-27` | No length cap on `content` — unbounded cost per request |
| S3 | **HIGH** | `backend/main.py:20`, `54-60` | Unbounded in-memory store, no eviction — memory-exhaustion DoS |
| S4 | **MODERATE** | `backend/main.py:63` | `tree_id` is a bearer capability passed in the URL path |
| S5 | **MODERATE** | `frontend/package.json` | 5 dependency advisories (already Feature 17) |
| S6 | **LOW** | `backend/main.py:40`, `85`, `123` | Error messages echo user-supplied identifiers |
| S7 | **LOW** | `backend/llm.py:30` | Unchecked `response.content[0]` — malformed response → 500 |
| S8 | **LOW** | `frontend/src/components/NodeSidebar.tsx:223` | Markdown rendering is safe *today*, fragile to one future flag |

---

## S1 — CRITICAL: unauthenticated public proxy to a paid API key

**Where:** `backend/main.py:12-17` sets `allow_origins=["*"]`. No endpoint in the file performs
any authentication or authorization check.

**Why it matters:** `POST /api/node/{id}/message` calls `call_claude`, which spends the
`ANTHROPIC_API_KEY` loaded in `backend/llm.py:7`. There is nothing between an anonymous
internet request and that spend — no API key of your own, no session, no origin restriction, no
rate limit, no quota.

An attacker needs only the Railway hostname. They do not need to defeat anything, because there
is nothing to defeat. A trivial script can loop `POST /api/tree/create` → `POST
/api/node/{root}/message` with 2048-token completions until the balance is gone.

Two aggravating details:

- Wildcard CORS is not itself the vulnerability — CORS is a *browser* policy and does nothing to
  stop `curl`. It is listed here because it signals the intended posture (open to all origins)
  and because it removes the accidental friction a same-origin policy would have provided
  against casual browser-based abuse.
- The Railway URL is not a secret. It is in the browser's network tab of anyone who has ever
  loaded the frontend, and Railway subdomains are enumerable.

**Fix — in the order they should be applied:**

1. **Shared secret now.** Add a `Depends` that requires a header (e.g. `X-App-Key`) matched
   against an env var, applied to every route. Frontend sends it from `VITE_APP_KEY`. This is
   not real auth — the key ships in the client bundle and is extractable — but it stops
   drive-by and automated abuse immediately, and it is ~15 lines.
2. **Replace wildcard CORS** with the actual deployed frontend origin from an env var. Keep
   `localhost:5173` for dev.
3. **Rate limit** per IP (`slowapi` or equivalent) on the two mutating endpoints.
4. **Set a spend cap in the Anthropic console.** This is the only control that holds if the
   others are bypassed, and it is the single highest-value action on this page because it does
   not depend on any code being correct.

**Risk of the fix:** LOW for 2–4. MEDIUM for 1 — it touches every route and requires a
coordinated frontend change, so it will briefly break the deployed app until both sides ship.

**If the Railway deployment is currently down or was never made public, S1 drops from CRITICAL
to a pre-deployment blocker.** It should still be fixed before the service is exposed again.

---

## S2 — CRITICAL: no length cap on `content`

**Where:** `backend/main.py:25-27`

```python
class MessageRequest(BaseModel):
    tree_id: str
    content: str
```

`content: str` accepts a string of any size. `call_claude` forwards it to the Anthropic API
verbatim. A single request carrying a multi-megabyte body converts directly into a very large
input-token bill, and the string is then retained in `tree.nodes` for the process lifetime.

This is severity-CRITICAL only because it multiplies S1 — with auth in place it would be
MODERATE. Rated alongside S1 because the two share a fix window.

**Fix:** constrain at the model boundary, which is where Pydantic is already doing validation
work for free:

```python
from pydantic import BaseModel, Field

class MessageRequest(BaseModel):
    tree_id: str
    content: str = Field(min_length=1, max_length=20_000)
```

Do the same for `BranchRequest.injected_context`. FastAPI returns a 422 automatically; no
handler changes needed.

**Risk:** LOW. The only behavior change is that oversized input is now rejected instead of
billed. Pick the cap deliberately — 20k characters is roughly 5k tokens.

---

## S3 — HIGH: unbounded store, no eviction

**Where:** `backend/main.py:20` (`trees: dict[str, ConversationTree] = {}`) and `:54-60`
(`create_tree` inserts, nothing ever removes).

Two compounding problems:

1. **No attacker needed.** `frontend/src/App.tsx:30-43` calls `createTree()` on every mount, so
   every page load and every refresh leaks a tree that is never collected. Normal use grows
   memory monotonically.
2. **With an attacker**, `POST /api/tree/create` is an unauthenticated allocation primitive.

There is no TTL, no LRU, no cap on tree count, and no cap on nodes per tree. The process grows
until the container is OOM-killed.

**Fix:** the store needs a lifecycle. Minimum viable version — a `last_accessed` timestamp per
tree and a periodic sweep dropping anything older than N hours, plus a hard ceiling on
`len(trees)` that rejects creation past the limit. This is the same seam described in Report 4
(`04-architecture.md`, A5 — extract a `TreeStore`); doing that extraction first makes this a
change to one class rather than scattered logic.

**Risk:** MEDIUM. Eviction is a real behavior change — an idle user's tree can now disappear,
which is exactly the 404 that Feature 16 (reconnect on backend restart) already needs to handle.
**Do Feature 16 first**, then eviction becomes safe rather than user-hostile.

---

## S4 — MODERATE: `tree_id` is a bearer capability in the URL

**Where:** `backend/main.py:63` — `GET /api/tree/{tree_id}`

Anyone holding a `tree_id` has full read and write access to that conversation. There is no
ownership check, because there are no users. The `tree_id` *is* the credential.

UUID4 gives ~122 bits of entropy, so guessing is not a practical attack. The exposure is
**leakage**: because it sits in the URL path rather than a header or body, it lands in places
URLs routinely land — reverse-proxy and Railway access logs, browser history, `Referer` headers
on any outbound link, and any error-reporting tool that captures request URLs.

Note the inconsistency: the two `POST` routes take `tree_id` in the *body*, where it does not
leak. Only the `GET` puts it in the path.

**Fix:** short term, accept it — this is a single-user MVP and the entropy is sound. Document
it as a known property rather than leaving it implicit. Medium term, once S1's auth exists,
`tree_id` stops being a credential and becomes a mere identifier, which dissolves the issue.
Avoid logging full request URLs in the meantime.

**Risk:** LOW to document. The real fix rides along with S1.

---

## S5 — MODERATE: dependency advisories

Five advisories across `axios`, `vite`, `postcss`, and `@babel/core`, surfaced by `npm audit`.
All pre-date the current work; none were introduced by `react-markdown`.

Already tracked as **Feature 17** in `FEATURES.md` — not duplicated here. The audit's only
addition: `axios` is the one that matters most, since it is the sole dependency handling
attacker-influenced data at runtime. `vite`, `postcss`, and `@babel/core` are build-time and
are not part of the deployed attack surface.

**Fix:** `npm audit fix` for `axios` alone first, verify, then consider the rest separately.

**Risk:** LOW for axios. MEDIUM for the build chain (possible major bumps).

---

## S6 — LOW: error messages echo user input

**Where:** `backend/main.py:40`, `:85`, `:123`

```python
detail=f"Tree {tree_id!r} not found"
detail=f"Node {node_id!r} not found"
```

The supplied identifier is reflected into the response. This is **not** XSS — FastAPI returns
`application/json`, and the frontend renders `detail` into a React text node
(`frontend/src/App.tsx:68`), which escapes by default.

It is listed only as information disclosure hygiene: it confirms to a caller exactly which
identifier was rejected, which is mild oracle behavior, and `!r` on unvalidated input is a habit
worth not forming.

**Fix:** drop the interpolation — `detail="Tree not found"`. The ID is already in the request;
the caller does not need it echoed.

**Risk:** LOW. Note the frontend surfaces `detail` verbatim, so error text changes are visible
to users.

---

## S7 — LOW: unchecked response indexing

**Where:** `backend/llm.py:30` — `return response.content[0].text`

Assumes the first content block exists and is a text block. If the API returns an empty
`content` list or a non-text first block, this raises `IndexError` or `AttributeError`, which
FastAPI converts to an opaque 500 with a stack trace in the server log.

Not exploitable — it is a robustness gap that presents as a confusing failure. Listed here
because "unhandled exception path on the request-handling hot path" is worth closing.

**Fix:**

```python
blocks = [b for b in response.content if getattr(b, "type", None) == "text"]
if not blocks:
    raise HTTPException(502, "Model returned no text content")
return blocks[0].text
```

**Risk:** LOW.

---

## S8 — LOW: markdown rendering is safe today, one flag from unsafe

**Where:** `frontend/src/components/NodeSidebar.tsx:223`, `:247`

`react-markdown` does **not** render raw HTML by default — it builds an AST and emits React
elements, so model output cannot inject script. The current configuration is correct and this
is not a live vulnerability.

It is recorded because the failure mode is a one-line change made in good faith later: adding
`rehype-raw` or `dangerouslySetInnerHTML` to support HTML in replies would turn every assistant
message into an XSS vector, and model output is attacker-influenceable via injected context
(`Feature 15`).

**Fix:** none required. Add a comment at the `ReactMarkdown` call sites recording that raw-HTML
plugins must not be added without sanitization.

**Risk:** LOW (comment only).

---

## Things explicitly checked and found clean

Worth stating so the absence is known rather than assumed:

| Check | Result |
|-------|--------|
| Hardcoded secrets in source | **Clean.** Key is loaded from env (`backend/llm.py:7`); `backend/.env` is gitignored (`.gitignore:24`) |
| Secrets committed to git | **Clean.** `.env` never tracked; `git ls-files` confirms |
| Shell / subprocess injection | **Clean.** No `os.system`, `subprocess`, or `eval` anywhere in the backend |
| SQL injection | **N/A.** No database |
| Path traversal / file reads from user input | **Clean.** No `open()` on request-derived paths |
| Secrets or message content in logs | **Clean.** No logging of request bodies; `uvicorn.log` is gitignored |
| `dangerouslySetInnerHTML` in frontend | **Clean.** Not present |

---

## Recommended order

1. **Set an Anthropic spend cap** — no code, immediate, and holds even if everything else fails.
2. **S2** — add `Field(max_length=...)`. Five minutes, LOW risk, no coordination needed.
3. **S1 steps 2–4** — real CORS origin, rate limit.
4. **S1 step 1** — shared secret. Needs frontend and backend to ship together.
5. **Feature 16** (reconnect on 404), then **S3** eviction — in that order.
6. **S5** axios only, then S6/S7/S8 whenever convenient.
