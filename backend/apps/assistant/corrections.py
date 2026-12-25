"""Which chat turns get their learner message checked, and what the page sees of a check."""

from apps.core.practice.chat import worth_checking

CHECKED_LANGUAGES = ("fr", "en")
PUBLIC_FIELDS = ("id", "original", "corrected", "reason")


def should_check(
    user,
    *,
    text: str,
    mode: str,
    agent_slug: str | None,
    conversation,
    check_mistakes: bool,
    mention: str | None = None,
) -> bool:
    """A typed message in the learner's own chat, outside grammar correction, agents and
    @-mentions (a tool's run, not practice), long enough to be worth a check, from a learner who
    keeps "Correct my messages in chat" on."""
    return (
        check_mistakes
        and not mention
        and user.correct_chat_messages
        and not agent_slug
        and mode != "grammar_correction"
        and not (conversation.context or "").startswith("agent:")
        and user.target_language in CHECKED_LANGUAGES
        and worth_checking(text)
    )


def public_corrections(message) -> list[dict]:
    """The stored corrections without their point: what the learner's bubble shows."""
    return [
        {field: item.get(field) for field in PUBLIC_FIELDS}
        for item in message.corrections or []
        if isinstance(item, dict)
    ]
