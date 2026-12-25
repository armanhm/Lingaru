"""Query parameters read the same way everywhere."""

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
