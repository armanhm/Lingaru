"""Typed errors every LLM provider raises, so the pool can tell them apart."""


class ProviderError(Exception):
    """A provider call did not give a reply."""


class QuotaExceeded(ProviderError):
    """The provider refused the call for a rate limit (HTTP 429).

    scope is "minute" or "day" when the provider said which limit was hit,
    else None. retry_after is the wait in seconds the provider asked for,
    when it gave one.
    """

    def __init__(
        self,
        message: str = "",
        *,
        scope: str | None = None,
        retry_after: float | None = None,
    ):
        super().__init__(message)
        self.scope = scope
        self.retry_after = retry_after


class ProviderTimeout(ProviderError):
    """The provider did not answer within the timeout."""


class ProviderUnreachable(ProviderError):
    """The request never reached the provider (connection refused, DNS)."""


class ProviderFailed(ProviderError):
    """A server error (5xx) or any other provider error."""


class RequestRejected(ProviderFailed):
    """HTTP 400: this request was bad. The model is fine for other requests."""


class AccessDenied(ProviderFailed):
    """HTTP 401, 403 or 404: the key or the model name is refused.

    It will not work again before the provider's next day.
    """
