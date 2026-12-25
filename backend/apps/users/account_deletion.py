"""Deleting an account: every row, file, session and cached value of one learner.

What belongs to a learner is listed in data_map.py. The design, with what stays:
docs/superpowers/specs/2026-12-25-account-data-design.md
"""

import logging
from datetime import timedelta

from django.conf import settings
from django.contrib.admin.models import LogEntry
from django.contrib.auth import SESSION_KEY, get_user_model
from django.contrib.contenttypes.models import ContentType
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import TextField
from django.db.models.functions import Cast
from django.utils import timezone

from . import leftover_files
from .data_map import FILE_TABLES, TABLES, USER

logger = logging.getLogger(__name__)

TRIES = 3
FORGOTTEN = "(deleted)"


class StaffAccount(Exception):
    """A staff or superuser account does not delete itself."""


def delete_account(user_id: int, *, allow_staff: bool = False) -> bool:
    """Delete the learner's account and all that is theirs; False when it is already gone.

    One transaction, tried again when a row that was being written at the same
    moment is in the way. The files go after the commit.
    """
    for left in reversed(range(TRIES)):
        try:
            with transaction.atomic():
                keys = _delete_rows(user_id, allow_staff)
                if keys is None:
                    return False
                transaction.on_commit(lambda keys=keys: _forget_cached(keys))
                leftover_files.remove_after_commit()
        except (IntegrityError, OperationalError):
            if not left:
                raise
            continue
        logger.info("Account %d deleted", user_id)
        return True


def _delete_rows(user_id: int, allow_staff: bool) -> list[str] | None:
    # The lock makes a request that is adding a row for this learner wait. After the
    # commit its row has no learner to point at, and the database refuses it.
    user = get_user_model().objects.select_for_update().filter(pk=user_id).first()
    if user is None:
        return None
    if (user.is_staff or user.is_superuser) and not allow_staff:
        raise StaffAccount
    keys = _cache_keys(user)
    for table in FILE_TABLES:
        for field in table.files:
            names = table.rows(user_id).exclude(**{field: ""}).values_list(field, flat=True)
            leftover_files.plan(names.iterator())
    _clear_staff_log(user_id)
    _end_sessions(user_id)
    user.delete()  # every table of data_map.py cascades from here
    return keys


def _clear_staff_log(user_id: int) -> None:
    """The staff's log quotes a row's title or a user's name: keep the entry, not the words."""
    logged = set(LogEntry.objects.values_list("content_type_id", flat=True).distinct())
    for table in (USER, *TABLES):
        rows = table.rows(user_id)
        kind = ContentType.objects.get_for_model(rows.model)
        if kind.pk in logged:
            ids = rows.order_by().annotate(as_text=Cast("pk", TextField())).values("as_text")
            LogEntry.objects.filter(content_type=kind, object_id__in=ids).update(
                object_repr=FORGOTTEN, change_message=""
            )


def _end_sessions(user_id: int) -> None:
    """Admin sessions, which only name their user inside. The app's tokens need nothing:
    they name a user who is gone."""
    ours = [
        session.pk
        for session in Session.objects.iterator()
        if session.get_decoded().get(SESSION_KEY) == str(user_id)
    ]
    Session.objects.filter(pk__in=ours).delete()


def _cache_keys(user) -> list[str]:
    from apps.core.sessions.builder import _learner_ai_key
    from services.memory.context import context_cache_keys

    today = timezone.now().date()
    days = [today + timedelta(days=n) for n in range(-3, 2)]
    scopes = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
    return [
        *context_cache_keys(user.pk),
        *(_learner_ai_key(user, day) for day in days),
        *(f"throttle_{scope}_{user.pk}" for scope in scopes),
    ]


def _forget_cached(keys: list[str]) -> None:
    try:
        cache.delete_many(keys)
    except Exception as exc:  # all of them run out by themselves
        logger.warning("Cached values were not deleted: %s", type(exc).__name__)
