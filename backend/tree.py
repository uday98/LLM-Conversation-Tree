import uuid
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class Message:
    role: str   # "user" or "assistant"
    content: str

    def to_dict(self) -> dict:
        # Plain dict so it can be sent directly to the Anthropic messages API.
        return {"role": self.role, "content": self.content}


@dataclass
class Node:
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    parent_id: Optional[str] = None
    children: list = field(default_factory=list)       # IDs of child nodes, not objects
    messages: list = field(default_factory=list)        # Only messages local to this node
    local_summary: Optional[str] = None
    cumulative_summary: Optional[str] = None            # Compressed summary of root → this node
    metadata: dict = field(default_factory=dict)
    injected_context: Optional[str] = None              # Set when a branch is created with extra context

    def to_dict(self) -> dict:
        # Full serialisation for the API response and frontend consumption.
        return {
            "id": self.id,
            "parent_id": self.parent_id,
            "children": self.children,
            "messages": [m.to_dict() for m in self.messages],
            "local_summary": self.local_summary,
            "cumulative_summary": self.cumulative_summary,
            "metadata": self.metadata,
            "injected_context": self.injected_context,
        }

    def last_message_preview(self) -> str:
        # Short string shown on the canvas node card.
        # An empty node is either the permanent root or a branch placeholder that
        # will be filled by the next message — label them differently so the user
        # knows which one they are looking at.
        if not self.messages:
            if self.injected_context:
                return f"[Injected] {self.injected_context[:50]}"
            if self.parent_id is None:
                return "[start]"
            return "Send a message to fill this branch"
        last = self.messages[-1]
        return last.content[:50]

    def last_message_role(self) -> str:
        # Role of the most recent message — used to colour-code nodes on the canvas.
        if not self.messages:
            return "system" if self.injected_context else "none"
        return self.messages[-1].role


class ConversationTree:
    def __init__(self):
        # Flat lookup: node_id → Node. The whole tree lives in this one dict.
        self.nodes: dict[str, Node] = {}
        self.root_id: Optional[str] = None

    def add_node(self, parent_id: Optional[str] = None) -> Node:
        # Create a new node and wire it into the tree.
        # If parent_id is None this becomes the root; otherwise it is appended
        # to the parent's children list so the tree structure stays consistent.
        node = Node(parent_id=parent_id)
        self.nodes[node.id] = node
        if parent_id is None:
            self.root_id = node.id
        else:
            parent = self.nodes[parent_id]
            parent.children.append(node.id)
        return node

    def get_path_to_root(self, node_id: str) -> list[Node]:
        # Walk up the tree from node_id to the root by following parent_id links,
        # then reverse so the result reads root → … → node_id (chronological order).
        path = []
        current_id = node_id
        while current_id is not None:
            node = self.nodes[current_id]
            path.append(node)
            current_id = node.parent_id
        path.reverse()
        return path

    def _estimate_tokens(self, text: str) -> int:
        # Rough token estimate: ~4 characters per token.
        # Avoids a tokeniser dependency for the MVP.
        return max(1, len(text) // 4)

    def build_context(self, node_id: str) -> list[dict]:
        # Assemble the flat message list that will be sent to the Anthropic API.
        # node_id is the PARENT node — the new user message is appended by the caller.
        path = self.get_path_to_root(node_id)

        # Count how many tokens the full path would use.
        total_tokens = 0
        for node in path:
            if node.injected_context:
                total_tokens += self._estimate_tokens(node.injected_context)
            for msg in node.messages:
                total_tokens += self._estimate_tokens(msg.content)

        messages: list[dict] = []

        if total_tokens <= 3000 or len(path) <= 3:
            # Path is short enough — include every message in full.
            for node in path:
                self._append_node_messages(messages, node, use_summary=False)
        else:
            # Path is too long. Compress early nodes to their summaries,
            # but always keep the last 3 nodes in full so recent context is intact.
            early_nodes = path[:-3]
            recent_nodes = path[-3:]
            for node in early_nodes:
                self._append_node_messages(messages, node, use_summary=True)
            for node in recent_nodes:
                self._append_node_messages(messages, node, use_summary=False)

        return messages

    def _append_node_messages(
        self, messages: list[dict], node: Node, use_summary: bool
    ) -> None:
        # Add one node's contribution to the running message list.
        # Injected context always appears first (before that node's own messages).
        if node.injected_context:
            messages.append({
                "role": "user",
                "content": f"[INJECTED CONTEXT]: {node.injected_context}",
            })

        if use_summary and node.cumulative_summary:
            # Replace the node's full messages with a single compressed summary turn.
            messages.append({
                "role": "user",
                "content": f"[Summary of earlier conversation]: {node.cumulative_summary}",
            })
        else:
            # Include every message stored on this node verbatim.
            for msg in node.messages:
                messages.append(msg.to_dict())

    def branch_from(
        self, node_id: str, injected_context: Optional[str] = None
    ) -> Node:
        # Create a new empty child node branching off node_id.
        # The original node is never touched — immutability is a hard requirement.
        # injected_context, if provided, will be prepended as a system-style message
        # whenever build_context reaches this new node.
        new_node = self.add_node(parent_id=node_id)
        if injected_context:
            new_node.injected_context = injected_context
        return new_node

    def to_dict(self) -> dict:
        # Full tree serialisation used by the GET /api/tree endpoint.
        return {
            "root_id": self.root_id,
            "nodes": {nid: node.to_dict() for nid, node in self.nodes.items()},
        }
