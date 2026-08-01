# LLM-Conversation-Tree — Proposed Features

Ordered from lowest to highest complexity and risk. Start from the top.

---

## Feature 1 — Node Coloring by Role

User and LLM nodes get distinct default colors. A user-defined color override is available per node.

Add a `role` field (`"user"` | `"assistant"`) to each node's data. Apply a distinct background color to each role via the custom node renderer. Add an optional `color_override` field that, if set, replaces the default role color. No backend changes needed — the role is already implicit in the node type.

---

## Feature 2 — Context Path Highlighter

When a node is selected, the full ancestor path from root to that node is highlighted in the React Flow canvas. Everything off-path is dimmed to 0.3 opacity. On deselect, all nodes restore to normal.

Compute the ancestor chain by walking `parent_id` links from the selected node to the root. Apply a `selected` style to all nodes on this path and a dimmed style to all others. This is a pure frontend operation using existing node and edge data — no backend changes needed.

---

## Feature 3 — Token Count Display per Node

Each node shows its token count as a small badge. The conversation panel shows the cumulative token count for the currently selected path, with a warning color above a configurable threshold (default 80,000).

Add a `token_count` field to each node returned by the backend. Compute it using the Anthropic token counting method at node creation time. In the frontend, display it as a badge on each node. In the conversation panel, sum token counts along the current path and display a running total.

---

## Feature 4 — Tag System

Any node can have one or more string tags. A tag sidebar lists all tags with node counts. Clicking a tag highlights all matching nodes in the graph using the same dimming pattern as Feature 2.

Add a `tags: list[str]` field to the node model in the backend. Expose three endpoints: `POST /nodes/{id}/tags` to add a tag, `DELETE /nodes/{id}/tags/{tag}` to remove one, `GET /tags` to list all tags with counts. In the frontend, add a tag input on the node detail panel and a tag sidebar. Store tags as a simple JSON array on the node — no separate tags table yet.

**Note on per-turn tagging — may pull this feature earlier.** A node holds a whole exchange, so a `tags` field on the node applies to the user message and the assistant reply *together*. Tagging your own message separately from the assistant's reply requires splitting the exchange into two real nodes in the backend, which rewrites `build_context`, `get_path_to_root`, and every path walk. The "User turns" canvas toggle is **visual only** and does not provide this — it splits cards for display while the data model keeps one node per exchange. If per-turn tagging is wanted, that data model split has to land *before* this feature, moving it earlier than its position in this list implies.

---

## Feature 5 — Conversation Panel Scoped to Selected Path ✅ DONE

A linear chat view showing only the messages along the path from root to the selected node, in order. This is the normal conversation window — a clean reading view of the active branch.

Walk the `parent_id` chain from the selected node to root, reverse it, and render each node's content as a chat bubble styled by role. The panel updates whenever the selected node changes. Reads from existing frontend state — no new API calls needed if full node data is already loaded.

---

## Feature 6 — Branch Creation with Context Injection ✅ DONE

Right-clicking any node opens a context menu with a "Branch from here" option. This opens a modal with an optional text field to inject a synthetic message before the new branch starts.

On confirm, POST to the backend with `parent_id` and optional `injected_message`. The backend creates a new child node. If `injected_message` is provided, it is prepended to the context array assembled for that node before any LLM call. Store the injected message on the node with a flag `is_injected: true` and render it distinctly in the conversation panel (e.g. italicized, different background). This touches context assembly logic — the most sensitive part of the backend.

---

## Feature 7 — Undo for Structural Operations

An operation log records every structural action: node deletion, branch deletion, context injection, node move. Each action has a defined inverse. Undo walks the log backwards one step at a time.

Implement the operation log as an append-only list in backend state. Each entry has `action_type`, `payload`, and `inverse_payload`. Define inverse operations for: node deletion (restore node + edges), branch deletion (restore full subtree), context injection (remove injected node). Expose `POST /undo` which pops the last operation and applies its inverse. Add an undo button in the frontend that calls this endpoint and refreshes the graph. Do not implement redo in this pass. Attempt this only after fully understanding the existing delete implementation.

---

## Feature 8 — Summarization at Nodes with Explicit Surfacing

When a path's token count exceeds a threshold, the user is offered the option to summarize a range of ancestor nodes into a single summary node. The summary node is visually distinct. A toggle in the conversation panel switches between raw and summarized context.

Add `is_summary: bool` and `summarizes_range: [node_id, node_id]` fields to the node model. Add a backend endpoint `POST /nodes/{id}/summarize` that takes a range of ancestor node IDs, calls the LLM with those messages requesting compression, stores the result as a new summary node inserted into the chain, and marks summarized nodes as `archived: true`. Summary nodes render with a distinct style and a toggle to expand archived nodes. The conversation panel hides archived nodes by default and shows them on toggle. Attempt this only after Features 1–6 are stable.

---

## Feature 9 — Tree-Level Snapshots (Commits)

A commit saves the entire tree state with a user-written message and an LLM-generated summary of what the tree contains — what was explored, what was concluded, what is unresolved, what artifacts were produced.

Add a `snapshots` store in the backend. A snapshot captures: timestamp, commit message, full serialized tree (nodes + edges), and an LLM-generated summary. The summary prompt serializes the tree as an indented outline and asks the model to answer those four questions. Expose `POST /snapshots` and `GET /snapshots`. In the frontend, add a commit button that opens a commit message modal and a snapshot history panel that lists commits chronologically. Build this after the core tree is stable.

---

## Feature 10 — Branch Diff View

Select any two nodes and view a side-by-side comparison of what the LLM said under each context path, with their shared ancestor shown above.

Add a diff view mode to the frontend. The user selects two nodes via shift-click. The frontend computes the lowest common ancestor (LCA) by walking both parent chains until they intersect. Display three panels: the shared ancestor path, branch A's divergent path, branch B's divergent path. Each panel reuses the conversation panel component from Feature 5. No backend changes needed if all node data is already client-side.

---

## Feature 11 — Per-Node Model Switching

Each node records which model produced it, and the user picks the model per message instead of always using one hardcoded default. Different branches of the same tree can then run on different models, and the canvas can show which model answered where.

The model is currently fixed at `MODEL = "claude-sonnet-4-6"` in `llm.py`. The hook already exists: `send_message` writes `child.metadata["model"]`, but with a hardcoded literal. Make the model an optional field on `MessageRequest`, thread it through `call_claude`, fall back to the current default when absent, and store the model actually used in `metadata`. Add a model picker next to the chat input and a small model badge on the node card.

---

## Feature 12 — Routing

Automatically choose the model (and potentially the branch target) for a message rather than always using the selected node's default — e.g. route cheap follow-ups to a smaller model and hard reasoning to a larger one.

Depends on Feature 11 for per-node model selection and on Feature 3 for token counts to make routing decisions against. Scope still to be defined.

---

## Feature 13 — Deliver Injected Context as a System Prompt

Injected context currently only works for *information*, not for *behaviour*. Confirmed by testing: injecting "You are a pirate. Speak only in pirate dialect." and then asking a question produces a reply that explicitly declines — "I don't follow instructions embedded in user messages that try to redefine my behavior."

The cause is in `_append_node_messages` in `tree.py`, which emits the injection as a **user-role** message prefixed `[INJECTED CONTEXT]:`. The model correctly treats user-role text as data rather than instructions, so persona and behaviour injections get ignored while factual injections ("assume the database is Postgres") still work.

Fix: pass injected context as the API's `system` parameter instead of as a user turn. `build_context` must then return the system string alongside the message list rather than just a list, and `call_claude` must forward it to `messages.create(system=...)`. Where a path contains several injections, concatenate them in root-to-node order. This changes the return shape of `build_context`, the most sensitive function in the backend — schedule it with Branch E's context work, not before.

---

## Feature 14 — UI Customization

Let the user customize the interface rather than using the fixed dark theme and fixed layout. Scope still to be defined — candidates include a light/dark theme toggle, adjustable canvas/sidebar split, configurable node size and preview length, and font size controls.

Feature 1's `color_override` field is the existing precedent for user-controlled styling. Purely frontend; no backend work anticipated.

---

## Feature 15 — Injected Context Overhaul

**Own branch. Do not fold into another feature.** Injected context has several problems beyond the system-prompt delivery issue already captured as Feature 13. Feature 13 is the backend half of this and should be done as part of this work, not separately.

Known issues, to be confirmed and extended before implementation starts:

1. **Behaviour injections are ignored.** The full write-up is Feature 13 — injection is delivered as a user-role turn, so the model treats it as data and declines to change behaviour.
2. **Inject is really "branch with a note".** The button reads as "add context to this node", but `handleInjectContext` in `App.tsx` calls the same `POST /node/{id}/branch` endpoint as the Branch button and creates a new empty child. Users expect injection to apply to where they are, not to spawn a placeholder they then have to fill.
3. **Cannot inject onto a fresh branch.** Branch and Inject are both disabled on empty nodes (correctly — branching from an empty node is blocked), which means you cannot branch and then add context to that branch without first sending a message.
4. **The node badge loses the role.** `ConvNode` renders `⚡ injected` *instead of* the role label rather than alongside it, so an injected node no longer shows whether it is a user or assistant turn.
5. **Only one injection per node.** `injected_context` is a single optional string on `Node`, so a second injection at the same point requires another branch.

Scope, ordering, and which of these are actually worth fixing are all still open — settle that at the start of the branch rather than assuming this list is complete or correct.

---

## Feature 16 — Reconnect When the Backend Restarts Mid-Session

`trees` in `main.py` is in-memory only (by design, per `CLAUDE.md`) — restarting the backend
drops every tree. The frontend has no handling for this: it keeps the now-dead `treeId` from
`App.tsx` state, and every subsequent request 404s with `Tree '...' not found`, surfaced through
the generic error banner with no path back to a working session short of a manual page reload.

Found while verifying `feature/chat-markdown-typewriter` — restarted the backend mid-session to
pick up a dependency change, then every action failed with that 404 until the page was reloaded
by hand.

Fix direction: on a 404 from any tree-scoped endpoint, `App.tsx` should treat it as "the backend
forgot this session" and transparently call `createTree()` again rather than showing a dead-end
error — the in-memory design means the old tree is unrecoverable regardless, so silently
starting fresh is strictly better than a manual reload. Needs a decision on whether to just
recreate silently or tell the user their tree was lost first, since the old conversation history
is gone either way.

---

## Feature 17 — Dependency Vulnerabilities

`npm install` surfaces 5 pre-existing high-severity advisories, none introduced by any feature
branch — all in transitive/direct deps already in `package.json` before this tracking started:
`axios`, `vite`, `postcss`, `@babel/core`. `npm audit fix` resolves them but can bump majors
(vite in particular), which has its own blast radius and deserves a dedicated look rather than
riding along with an unrelated feature commit.
