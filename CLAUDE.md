# Conversation Tree — Architecture Reference

## What This Project Does

A tree-structured AI chat interface. Instead of a linear conversation, every message
creates a child node. Users can branch from any past node to explore a different
direction, and inject extra context at any point to spawn a new branch.
The original branch is never modified — branching always creates something new.

---

## Directory Layout

```
conversation-tree/
├── backend/
│   ├── tree.py       Core data model — Node, Message, ConversationTree
│   ├── llm.py        Anthropic API call + context assembly
│   ├── main.py       FastAPI app — all HTTP endpoints live here
│   ├── .env          ANTHROPIC_API_KEY (not committed)
│   ├── start.bat     Start the backend server
│   └── stop.bat      Kill the backend server (port 8000)
└── frontend/
    ├── src/
    │   ├── main.tsx               React entry point
    │   ├── App.tsx                Root component — owns all state
    │   ├── types.ts               Shared TypeScript interfaces
    │   ├── api/client.ts          Typed wrappers around every API endpoint
    │   └── components/
    │       ├── TreeCanvas.tsx     React Flow canvas + dagre auto-layout
    │       ├── NodeSidebar.tsx    Conversation history, branch/inject buttons
    │       └── ChatInput.tsx      Textarea + send button
    ├── start.bat     Start the Vite dev server (port 5173)
    └── stop.bat      Kill the frontend dev server
```

---

## Entry Points

| Entry point | What happens |
|-------------|-------------|
| `backend/main.py` | FastAPI application object (`app`). Uvicorn loads this. |
| `frontend/src/main.tsx` | React mounts `<App />` into `#root`. |
| `App.tsx useEffect` | On first render, calls `POST /api/tree/create` to bootstrap the session. |

---

## Backend: Key Classes and Functions

### `tree.py` — the data model

**`Message`** — a single chat turn. Has `role` ("user" or "assistant") and `content`.
Stored as a plain dataclass; serialised to dict with `to_dict()`.

**`Node`** — one node in the conversation tree. Stores:
- `id` — UUID, primary key
- `parent_id` — points to the node this was branched from (`None` for root)
- `children` — list of child node IDs (not objects — IDs only)
- `messages` — only the messages that happened *at this node*, not the full history
- `injected_context` — optional string set when a branch is created with injected context
- `cumulative_summary` — optional compressed summary of everything from root to here
  (used when the path gets too long to send in full)

**`ConversationTree`** — the in-memory store for a session. A flat `dict[id → Node]`
plus a pointer to `root_id`.

Key methods:
- `add_node(parent_id)` — creates a node, registers it, wires the parent's children list
- `get_path_to_root(node_id)` — walks up `parent_id` links and returns `[root, …, node]`
- `build_context(node_id)` — assembles the flat message list to send to Claude.
  Compresses early nodes to summaries if the path exceeds ~3000 tokens.
- `branch_from(node_id, injected_context)` — creates a child node, optionally attaches
  injected context. Never touches the original node.

### `llm.py` — talking to Claude

**`call_claude(tree, node_id, user_content)`**
1. Calls `tree.build_context(node_id)` to get the full history up to the parent node.
2. Appends the new user message at the end.
3. Sends the whole list to `claude-sonnet-4-6` via the Anthropic SDK.
4. Returns the assistant's reply as a plain string.

**`get_client()`** — lazy singleton. Creates the `Anthropic` client once and reuses it.
The API key is loaded from `.env` with `override=True` so it wins over any empty
OS-level environment variable (a known pitfall with Claude Code's environment).

### `main.py` — HTTP layer

In-memory store: `trees: dict[str, ConversationTree]`. One entry per browser session.
State is lost when the server restarts (MVP — no persistence).

| Endpoint | What it does |
|----------|-------------|
| `POST /api/tree/create` | Creates a new `ConversationTree` with an empty root node. Returns `tree_id` and `root_node_id`. |
| `GET /api/tree/{tree_id}` | Returns every node + edge list for React Flow to render. |
| `POST /api/node/{node_id}/message` | Creates a child node, stores the user message, calls Claude, stores the reply. Returns the new child node. |
| `POST /api/node/{node_id}/branch` | Creates an empty child node, optionally with `injected_context`. Returns the new node. No LLM call. |

---

## Frontend: Key Components and State

### State — lives entirely in `App.tsx`

```
treeId          string | null   ID of the active ConversationTree on the backend
treeData        TreeData | null Full snapshot of all nodes + edges (refreshed after every mutation)
selectedNodeId  string | null   Which node the sidebar is showing
loading         boolean         True while waiting for a Claude response
```

`treeData` is always a fresh fetch from `GET /api/tree/{tree_id}` — the frontend
never mutates it locally. Every write goes to the backend first, then a re-fetch
updates the React state.

### `TreeCanvas.tsx`

Converts `treeData` into React Flow nodes and edges, runs them through `dagre`
for automatic top-down layout, and renders the interactive graph.
Each node is a custom `ConvNode` component showing the role label and a 50-char
preview of the last message. Clicking a node calls `onSelectNode` in App.

### `NodeSidebar.tsx`

Receives `treeData` and `selectedNodeId`. Reconstructs the full conversation path
from root → selected node by walking `parent_id` links entirely on the frontend
(no extra API call needed — all node data is already in `treeData`).
Renders the Branch and Inject Context buttons. Hosts `ChatInput` at the bottom.

### `api/client.ts`

Thin axios wrappers. Vite proxies any request to `/api/*` to `localhost:8000`,
so no hardcoded URLs exist in the frontend code.

---

## Data Flow Summary

```
Browser                          FastAPI (Python)              Anthropic
──────                           ────────────────              ────────
App mounts
  → POST /tree/create  ────────► create empty tree + root
  ← { tree_id, root_id } ◄──────

  → GET /tree/{id}  ───────────► read all nodes
  ← { nodes, edges } ◄──────────
  TreeCanvas renders root node

User types message, hits Enter
  → POST /node/{id}/message ──► add_node(parent=selected)
                                 build_context(selected)  ──► claude-sonnet-4-6
                                                          ◄── assistant text
                                 store user + assistant msgs
  ← { node } ◄────────────────

  → GET /tree/{id}  ───────────► read updated tree
  ← { nodes, edges } ◄──────────
  TreeCanvas adds new node + edge
  Sidebar scrolls to new reply
```

---

## Key Design Rules (from the spec)

- **Never mutate a node.** Inject and branch always create a new child.
- **Nodes store only local messages.** Full history is reconstructed by walking the tree.
- **Token compression is required.** `build_context` compresses early nodes to summaries
  when the root-to-node path exceeds ~3000 tokens.
- **In-memory only.** `trees` dict in `main.py` is the entire persistence layer.
