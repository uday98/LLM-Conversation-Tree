import uuid
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional

from tree import ConversationTree, Message
from llm import call_claude

app = FastAPI(title="Conversation Tree API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory store: tree_id -> ConversationTree
trees: dict[str, ConversationTree] = {}


# ── Request / Response models ───────────────────────────────────────────────

class MessageRequest(BaseModel):
    tree_id: str
    content: str


class BranchRequest(BaseModel):
    tree_id: str
    injected_context: Optional[str] = None


# ── Helpers ─────────────────────────────────────────────────────────────────

def get_tree(tree_id: str) -> ConversationTree:
    tree = trees.get(tree_id)
    if tree is None:
        raise HTTPException(status_code=404, detail=f"Tree {tree_id!r} not found")
    return tree


def _build_edges(tree: ConversationTree) -> list[dict]:
    edges = []
    for node in tree.nodes.values():
        for child_id in node.children:
            edges.append({"source": node.id, "target": child_id})
    return edges


# ── Endpoints ────────────────────────────────────────────────────────────────

@app.post("/api/tree/create")
def create_tree():
    tree_id = str(uuid.uuid4())
    tree = ConversationTree()
    root = tree.add_node()
    trees[tree_id] = tree
    return {"tree_id": tree_id, "root_node_id": root.id}


@app.get("/api/tree/{tree_id}")
def get_tree_data(tree_id: str):
    tree = get_tree(tree_id)
    return {
        "tree_id": tree_id,
        "root_id": tree.root_id,
        "nodes": {
            nid: {
                **node.to_dict(),
                "preview": node.last_message_preview(),
                "last_role": node.last_message_role(),
            }
            for nid, node in tree.nodes.items()
        },
        "edges": _build_edges(tree),
    }


@app.post("/api/node/{node_id}/message")
def send_message(node_id: str, req: MessageRequest):
    tree = get_tree(req.tree_id)
    if node_id not in tree.nodes:
        raise HTTPException(status_code=404, detail=f"Node {node_id!r} not found")

    parent_node = tree.nodes[node_id]

    # Create a child node that holds this exchange
    child = tree.add_node(parent_id=node_id)

    # Store the user message
    child.messages.append(Message(role="user", content=req.content))

    # Build context from root → parent, then call Claude with the user message
    assistant_text = call_claude(tree, node_id, req.content)

    # Store assistant reply in the same child node
    child.messages.append(Message(role="assistant", content=assistant_text))

    child.metadata["model"] = "claude-sonnet-4-6"

    return {
        "node": {
            **child.to_dict(),
            "preview": child.last_message_preview(),
            "last_role": child.last_message_role(),
        }
    }


@app.post("/api/node/{node_id}/branch")
def branch_node(node_id: str, req: BranchRequest):
    tree = get_tree(req.tree_id)
    if node_id not in tree.nodes:
        raise HTTPException(status_code=404, detail=f"Node {node_id!r} not found")

    new_node = tree.branch_from(node_id, injected_context=req.injected_context)
    return {
        "node": {
            **new_node.to_dict(),
            "preview": new_node.last_message_preview(),
            "last_role": new_node.last_message_role(),
        }
    }
