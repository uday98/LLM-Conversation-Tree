import uuid
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional

from tree import ConversationTree, Message, Node
from llm import call_claude

app = FastAPI(title="Conversation Tree API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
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


def serialize_node(node: Node) -> dict:
    # The wire shape for a node: its full data plus the two display fields the
    # frontend needs (preview text and role colour). Was spelled out inline at
    # three call sites; extracted so all three can't drift apart.
    return {
        **node.to_dict(),
        "preview": node.last_message_preview(),
        "last_role": node.last_message_role(),
    }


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
        "nodes": {nid: serialize_node(node) for nid, node in tree.nodes.items()},
        "edges": _build_edges(tree),
    }


@app.post("/api/node/{node_id}/message")
def send_message(node_id: str, req: MessageRequest):
    tree = get_tree(req.tree_id)
    if node_id not in tree.nodes:
        raise HTTPException(status_code=404, detail=f"Node {node_id!r} not found")

    target = tree.nodes[node_id]

    # A non-root node with no messages is a branch placeholder waiting for its first
    # exchange — fill it in place instead of hanging another child off it. The root
    # is exempt: it stays empty permanently as the "start" node.
    # Branching from an empty node is rejected below, so an empty non-root node is
    # guaranteed to have no children and filling it cannot rewrite a child's context.
    is_empty_branch = target.parent_id is not None and not target.messages
    child = target if is_empty_branch else tree.add_node(parent_id=node_id)

    # Call Claude BEFORE storing anything. When filling in place `child` is `target`,
    # which build_context walks over — appending first would put the user message in
    # the context and call_claude would append it a second time (see llm.py).
    # Passing node_id unchanged is correct for both cases: for a new child it walks
    # root → parent, and when filling it also picks up the placeholder's own
    # injected_context, which building from parent_id would silently skip.
    assistant_text = call_claude(tree, node_id, req.content)

    child.messages.append(Message(role="user", content=req.content))
    child.messages.append(Message(role="assistant", content=assistant_text))

    child.metadata["model"] = "claude-sonnet-4-6"

    return {"node": serialize_node(child)}


@app.post("/api/node/{node_id}/branch")
def branch_node(node_id: str, req: BranchRequest):
    tree = get_tree(req.tree_id)
    if node_id not in tree.nodes:
        raise HTTPException(status_code=404, detail=f"Node {node_id!r} not found")

    # Branching from an empty node is meaningless — it would produce a second
    # placeholder under the first. This also keeps the invariant that an empty
    # non-root node never has children, which send_message relies on.
    # Covers Inject too: the frontend routes it through this same endpoint.
    if not tree.nodes[node_id].messages:
        raise HTTPException(
            status_code=400,
            detail="Cannot branch from an empty node — send a message here first.",
        )

    new_node = tree.branch_from(node_id, injected_context=req.injected_context)
    return {"node": serialize_node(new_node)}
