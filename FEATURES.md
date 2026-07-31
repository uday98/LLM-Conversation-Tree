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
