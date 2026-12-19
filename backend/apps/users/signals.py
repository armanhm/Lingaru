import logging

from django.contrib.auth import get_user_model
from django.contrib.auth.signals import user_login_failed
from django.dispatch import receiver

from config.logging_setup import fingerprint

logger = logging.getLogger(__name__)


@receiver(user_login_failed)
def log_failed_login(sender, credentials, request=None, **kwargs):
    """Every failed authenticate() (the API login and the admin login): the
    name's length and fingerprint, never the name or the password, so
    repeated tries on one account can be told apart from a spread."""
    username = str(credentials.get(get_user_model().USERNAME_FIELD) or "")
    logger.warning(
        "Login failed: username_len=%d username_fp=%s path=%s",
        len(username),
        fingerprint(username),
        getattr(request, "path", "-"),
    )
