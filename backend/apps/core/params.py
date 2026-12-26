"""What a request asks for, read the same way everywhere: a wrong value is a 400, never a 500."""

from rest_framework.exceptions import ValidationError


def count_param(request, name: str, default: int, *, minimum: int = 0) -> int:
    """A query parameter that counts something: a whole number from `minimum`, or a 400."""
    raw = request.query_params.get(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        value = minimum - 1
    if value < minimum:
        raise ValidationError({name: [f"Send a whole number from {minimum}."]})
    return value


def text_param(request, name: str) -> str:
    """A query parameter a list is filtered by, "" when it is not there. A 400 for a NUL,
    which PostgreSQL cannot compare with."""
    value = request.query_params.get(name, "")
    if "\x00" in value:
        raise ValidationError({name: ["Null characters are not allowed."]})
    return value


def choice_param(request, name: str, choices) -> str:
    """A query parameter that is one of a model field's `choices`, "" when it is not there or
    empty. Anything else is a 400."""
    value = request.query_params.get(name, "")
    if value and value not in dict(choices):
        raise ValidationError({name: ["Unknown value."]})
    return value


def text_field(request, name: str) -> str:
    """A text of the body without the space around it; "" when it is missing or not a text."""
    value = request.data.get(name)
    return value.strip() if isinstance(value, str) else ""
