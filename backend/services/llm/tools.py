"""The neutral tool-calling format, translated by each provider.

Messages extend the plain {"role", "content"} dicts:

- an assistant turn that calls tools:
  {"role": "assistant", "content": str, "tool_calls": list[ToolCall]}
- a tool result:
  {"role": "tool", "tool_call_id": str, "name": str, "content": str}

Because the format is neutral, each step of one conversation may go to a
different provider. `ToolCall.provider` names the provider that made the call,
and `provider_data` holds what only that provider reads back (for Gemini, the
thought signature).
"""

import json
from dataclasses import dataclass, field

INVALID_ARGUMENTS = "_invalid"


@dataclass(frozen=True)
class ToolSpec:
    """A tool the model may call. `parameters` is a JSON schema object."""

    name: str
    description: str
    parameters: dict


@dataclass(frozen=True)
class ToolCall:
    """One call the model asked for.

    `arguments` is {"_invalid": "<raw text>"} when the model sent arguments
    that are not a JSON object.
    """

    id: str
    name: str
    arguments: dict
    provider: str = ""
    provider_data: dict = field(default_factory=dict)


def parse_arguments(raw) -> dict:
    """The arguments a model sent, as a dict; anything else is marked invalid.

    No arguments at all (None, or empty or blank text) is an empty dict.
    """
    if isinstance(raw, dict):
        return raw
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return {}
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        parsed = None
    if isinstance(parsed, dict):
        return parsed
    return {INVALID_ARGUMENTS: raw if isinstance(raw, str) else str(raw)}


def dump_arguments(arguments: dict) -> str:
    """The arguments as JSON text, keeping French letters readable."""
    return json.dumps(arguments, ensure_ascii=False)
