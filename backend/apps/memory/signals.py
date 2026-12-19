"""Note and mistake writes bump the learner's context version (#87), so the
cached LEARNER CONTEXT block is rebuilt on the next chat turn."""

from functools import partial

from django.db import transaction
from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from apps.progress.models import MistakeEntry
from services.memory.context import bump_context_version

from .models import MemoryNote


@receiver(post_save, sender=MemoryNote, dispatch_uid="memory_note_saved_bumps_context")
@receiver(post_delete, sender=MemoryNote, dispatch_uid="memory_note_deleted_bumps_context")
@receiver(post_save, sender=MistakeEntry, dispatch_uid="mistake_saved_bumps_context")
@receiver(post_delete, sender=MistakeEntry, dispatch_uid="mistake_deleted_bumps_context")
def bump_learner_context(sender, instance, **kwargs):
    bump_context_version(instance.user_id)
    # Inside a transaction, a turn may rebuild the block before the write is
    # visible; bumping again on commit drops that block. Outside one, this
    # runs at once and only costs a second cache write.
    transaction.on_commit(partial(bump_context_version, instance.user_id))
