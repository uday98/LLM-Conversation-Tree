import uuid
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class Message:
    role: str   # "user" or "assistant"
    content: str

    def to_dict(self) -> dict:
        return {"role": self.role, "content": self.content}


@dataclass
class Node:
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    parent_id: Optional[str] = None
    children: list = field(default_factory=list)       # list of child node IDs
    messages: list = field(default_factory=list)        # list of Message objects (local only)
    local_summary: Optional[str] = None
    cumulative_summary: Optional[str] = None
    metadata: dict = field(default_factory=dict)
    injected_context: Optional[str] = None

    def to_dict(self) -> dict:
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
        if not self.messages:
            if self.injected_context:
                return f"[Injected] {self.injected_context[:50]}"
            return "[empty]"
        last = self.messages[-1]
        return last.content[:50]

    def last_message_role(self) -> str:
        if not self.messages:
            return "system" if self.injected_context else "none"
        return self.messages[-1].role


class ConversationTree:
    def __init__(self):
        self.nodes: dict[str, Node] = {}
        self.root_id: Optional[str] = None

    def add_node(self, parent_id: Optional[str] = None) -> Node:
        node = Node(parent_id=parent_id)
        self.nodes[node.id] = node
        if parent_id is None:
            self.root_id = node.id
        else:
            parent = self.nodes[parent_id]
            parent.children.append(node.id)
        return node

    def get_path_to_root(self, node_id: str) -> list[Node]:
        path = []
        current_id = node_id
        while current_id is not None:
            node = self.nodes[current_id]
            path.append(node)
            current_id = node.parent_id
        path.reverse()
        return path

    def _estimate_tokens(self, text: str) -> int:
        return max(1, len(text) // 4)

    def build_context(self, node_id: str) -> list[dict]:
        path = self.get_path_to_root(node_id)

        total_tokens = 0
        for node in path:
            if node.injected_context:
                total_tokens += self._estimate_tokens(node.injected_context)
            for msg in node.messages:
                total_tokens += self._estimate_tokens(msg.content)

        messages: list[dict] = []

        if total_tokens <= 3000 or len(path) <= 3:
            for node in path:
                self._append_node_messages(messages, node, use_summary=False)
        else:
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
        if node.injected_context:
            messages.append({
                "role": "user",
                "content": f"[INJECTED CONTEXT]: {node.injected_context}",
            })

        if use_summary and node.cumulative_summary:
            messages.append({
                "role": "user",
                "content": f"[Summary of earlier conversation]: {node.cumulative_summary}",
            })
        else:
            for msg in node.messages:
                messages.append(msg.to_dict())

    def branch_from(
        self, node_id: str, injected_context: Optional[str] = None
    ) -> Node:
        new_node = self.add_node(parent_id=node_id)
        if injected_context:
            new_node.injected_context = injected_context
        return new_node

    def to_dict(self) -> dict:
        return {
            "root_id": self.root_id,
            "nodes": {nid: node.to_dict() for nid, node in self.nodes.items()},
        }
