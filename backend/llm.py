import os
from pathlib import Path
from anthropic import Anthropic
from dotenv import load_dotenv
from tree import ConversationTree, Node, Message

load_dotenv(dotenv_path=Path(__file__).parent / ".env", override=True)

MODEL = "claude-sonnet-4-6"

_client: Anthropic | None = None


def get_client() -> Anthropic:
    global _client
    if _client is None:
        _client = Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])
    return _client


def call_claude(tree: ConversationTree, node_id: str, user_content: str) -> str:
    context = tree.build_context(node_id)
    context.append({"role": "user", "content": user_content})

    response = get_client().messages.create(
        model=MODEL,
        max_tokens=2048,
        messages=context,
    )
    return response.content[0].text
