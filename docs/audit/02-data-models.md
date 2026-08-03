# Report 2 — Data Models

Repo root: `D:\ML\Practice\Claude Coding\conversation-tree`
All file references are relative to that path.

---

## The model as it exists

Two dataclasses in `backend/tree.py`, mirrored by two interfaces in `frontend/src/types.ts`.

```python
@dataclass
class Message:                      # tree.py:7
    role: str
    content: str

@dataclass
class Node:                         # tree.py:17
    id: str
    parent_id: Optional[str]
    children: list                  # ids, not objects
    messages: list                  # local to this node only
    local_summary: Optional[str]
    cumulative_summary: Optional[str]
    metadata: dict
    injected_context: Optional[str]
```

The API adds two computed fields at serialization time — `preview` and `last_role`
(`main.py:72-73`) — which exist only on the wire, not on the model.

---

## Field-by-field: is it used, and by whom?

| Field | Written by | Read by | Verdict |
|-------|-----------|---------|---------|
| `id` | `Node.__init__` | Everything | Fine |
| `parent_id` | `add_node` | Path walks both sides | Fine |
| `children` | `add_node` | `_build_edges`, sibling fan-out (`TreeCanvas.tsx:422`) | Fine |
| `messages` | `send_message` | Everything | Fine |
| `local_summary` | **Nothing** | **Nothing** | **Dead — delete** (M1) |
| `cumulative_summary` | **Nothing** | `_append_node_messages:139` | **Read-only — feature broken** (M2) |
| `metadata` | `send_message` writes `"model"` only | `TreeCanvas.tsx:249` reads `color_override` | Half-inert (M3) |
| `injected_context` | `branch_from` | `build_context`, sidebar, canvas badge | Fine |
| `preview` (computed) | `last_message_preview` | Empty-node labels only | Narrowed (M6) |
| `last_role` (computed) | `last_message_role` | Canvas colour | Misnamed (M5) |

---

## M1 — `local_summary` is dead on both sides

Declared at `tree.py:22`, serialized at `:34`, typed at `types.ts:13`. Never assigned, never
read, not reserved for any planned feature.

**Fix:** delete all three lines.
**Risk: LOW** — changes the response shape, but nothing consumes it.

Full reasoning in `05-dead-code.md` (D2).

---

## M2 — `cumulative_summary` is read but never written, and that breaks compression

This is the most consequential data-model problem in the codebase, and it does not present as a
data-model problem — it presents as a feature that silently does nothing.

`build_context` (`tree.py:112-126`) selects a compression branch for long paths. That branch
calls `_append_node_messages(..., use_summary=True)`, which requires
`node.cumulative_summary` to be non-`None` (`tree.py:139`). **Nothing ever assigns it.** Both
branches therefore emit identical output, and long conversations are sent to the API in full
with no compression.

**Fix:** three steps — correct the false claim in `CLAUDE.md`, make the unsummarized-overflow
case log loudly instead of degrading silently, then build Feature 8 to populate the field.

**Risk: LOW** for the first two, **HIGH** for the third (out of audit scope).

Argued in full in `05-dead-code.md` (D1); architectural consequences in `04-architecture.md`
(A3).

---

## M3 — `metadata` is an untyped escape hatch used for two unrelated things

`metadata: dict` (`tree.py:24`) currently carries:

- `"model"` — written by `send_message` (`main.py:108`), read by nothing.
- `"color_override"` — read by `TreeCanvas.tsx:249`, written by nothing.

So it holds one write-only key and one read-only key, and neither round-trips. Its type is bare
`dict` in Python and `Record<string, string>` in TypeScript (`types.ts:14`) — the TS type is a
lie the moment anyone stores a non-string.

The deeper issue: `metadata` is where fields go to avoid being designed. `model` is a real
first-class property of an exchange (Feature 11 will make it user-selectable); `color_override`
is a real display property (Feature 1's unfinished half). Neither is incidental.

**Fix:** when Feature 11 lands, promote `model` to a typed `Optional[str]` field on `Node` and
let `metadata` keep only genuinely open-ended data. Until then, tighten the TS type to
`Record<string, unknown>` so it stops over-promising.

**Risk: LOW** for the type change; **MEDIUM** for promoting the field (touches serializer and
frontend).

---

## M4 — Collection and literal types are looser in Python than in TypeScript

The backend is the source of truth but is the less precisely typed of the two:

| Backend | Frontend | Problem |
|---------|----------|---------|
| `children: list` (`tree.py:20`) | `children: string[]` | Element type unstated |
| `messages: list` (`tree.py:21`) | `messages: Message[]` | Element type unstated |
| `role: str` (`tree.py:8`) | `role: 'user' \| 'assistant'` | Backend accepts any string |

The frontend is strict about `role`; the backend will accept `Message(role="banana", ...)`
without complaint. Nothing currently does this — `main.py:105-106` only ever writes `"user"` and
`"assistant"` — so this is latent, not live.

**Fix:**

```python
from typing import Literal

Role = Literal["user", "assistant"]

@dataclass
class Message:
    role: Role
    content: str

@dataclass
class Node:
    children: list[str] = field(default_factory=list)
    messages: list[Message] = field(default_factory=list)
```

**Risk: LOW.** Annotations only — Python does not enforce them at runtime, so behavior is
unchanged. Value is in editor/`mypy` checking. Note the repo has no type checker configured
(see `04-architecture.md`, A8), so this is currently documentation with upside later.

---

## M5 — `last_role` is not a role

`last_message_role()` (`tree.py:54-58`) returns one of four values:

```python
if not self.messages:
    return "system" if self.injected_context else "none"
return self.messages[-1].role
```

`"system"` and `"none"` are **not** valid `Message.role` values. The field is typed
`last_role: string` in `types.ts:16` — loose enough that nothing breaks — and
`TreeCanvas.tsx:26-38` keys its colour maps on all four, so the behavior is intentional and
correct.

The problem is purely naming: the field claims to be a message role and is actually a *display
category*. A reader who tightens `Message.role` to a `Literal` (per M4) and then assumes
`last_role` shares that type will be wrong.

**Fix:** rename to `display_role`, or keep the name and annotate it — in `tree.py` and
`types.ts` — as `"user" | "assistant" | "system" | "none"`, explicitly noting the last two are
not message roles.

**Risk: LOW** to annotate. **MEDIUM** to rename (wire-format change touching both sides).
Annotating is the better value-per-risk.

---

## M6 — `preview` is now a fallback, and its truncation is vestigial

`last_message_preview()` (`tree.py:40-52`) truncates to 50 characters. That was the canvas label
until the markdown/typewriter work changed `TreeCanvas.tsx:263` to use full message content and
let CSS ellipsis handle width.

So today `preview` supplies only the *empty-node* labels: `[start]`, `Send a message to fill
this branch`, and `[Injected] …`. For any node with messages, the computed value is transmitted
and discarded.

The `last.content[:50]` line (`tree.py:52`) is now unreachable in terms of observable effect —
that value is never displayed anywhere.

**Fix:** two options.

- **Minimal (LOW):** leave the field, add a comment that the 50-char path is vestigial and only
  the empty-node labels matter.
- **Cleaner (MEDIUM):** rename to `empty_label` and return `None` for nodes with messages,
  making the contract explicit and shrinking the payload slightly. Requires the frontend
  fallback at `TreeCanvas.tsx:263` to follow.

**Risk:** as marked. Do not simply delete `preview` — the empty-node labels depend on it.

---

## M7 — No timestamps anywhere

Neither `Node` nor `Message` records when it was created. Consequences:

- **Sibling order is insertion order**, preserved only because `children` is a list. Any future
  store that does not preserve list order (a dict keyed by id, a database without an ORDER BY)
  silently scrambles branch ordering.
- Cannot expire idle trees by age — directly blocks the eviction fix in `06-security.md` (S3).
- Cannot show "when did this branch happen" in any UI.

**Fix:** add `created_at: datetime` to `Node` (and optionally `Message`), defaulted via
`field(default_factory=lambda: datetime.now(timezone.utc))`, serialized as ISO-8601.

**Risk: LOW.** Purely additive — new field, nothing reads it until something wants to. Worth
doing *before* the eviction work rather than after, since S3 needs it.

---

## M8 — `tree_id` lives outside the tree

`ConversationTree` (`tree.py:61`) has `nodes` and `root_id` but no `id`. The identity of a tree
exists only as a key in the `trees` dict (`main.py:20`), so a `ConversationTree` passed to a
function cannot say what it is.

`to_dict()` (`tree.py:162`) consequently cannot include it, which is part of why
`get_tree_data` builds its response inline instead (see `05-dead-code.md`, D4).

**Fix:** give `ConversationTree` an `id` assigned at construction. Enables `to_dict()` to be
complete and removes the need for callers to thread the id separately.

**Risk: LOW.** Additive; the dict key can remain as-is.

---

## Consistency check: nothing is missing or mistyped across the boundary

Both directions verified:

- **Fields the frontend reads that the backend does not send:** none.
- **Type mismatches:** none that break. Every id is a string on both sides; `children` is a
  string array on both. The looseness in M4 and M5 is one-directional (backend looser than
  frontend), so the frontend's stricter types are satisfied by what actually arrives.
- **Optional fields accessed without null guards:** none unguarded. `parent_id` is `?? null`-ed
  at `NodeSidebar.tsx:58` and `TreeCanvas.tsx:76`; `metadata` uses `?.` at
  `TreeCanvas.tsx:249`; `treeData.nodes[id]` lookups are guarded at `NodeSidebar.tsx:64` and
  `TreeCanvas.tsx:221`.

The boundary is in good shape. The problems above are all *within* the model — dead fields,
loose types, and one feature that cannot run — rather than disagreements between the two sides.

---

## Suggested order

1. **M7** (timestamps) — additive, unblocks eviction.
2. **M1** (delete `local_summary`) — trivial.
3. **M2** step 1 (correct `CLAUDE.md`) — removes a false safety claim.
4. **M4**, **M5** annotate, **M3** TS type — all LOW, batchable as one "tighten types" pass.
5. **M6**, **M8** — whenever the surrounding code is next touched.
