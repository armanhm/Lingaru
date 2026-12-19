"""Prune of pronunciation recordings and unused TTS clips (issue #95).

Rows change first, files go after, so no row ever points at a missing file
because of a prune.

- Pronunciation: the recording of an attempt older than
  RETENTION_PRONUNCIATION_AUDIO_DAYS is deleted; the attempt (score,
  transcription, feedback) stays with an empty audio_file.
- TTS cache: a clip not used for RETENTION_TTS_UNUSED_DAYS is deleted, then
  its file unless another clip still points at it, then any clip made from
  that file while it was being deleted. It is synthesised again on the next
  request for that text.
"""

import logging

from django.conf import settings

from apps.core.retention import batch_size, cutoff, delete_files

from .models import AudioClip, PronunciationAttempt

logger = logging.getLogger(__name__)


def prune_pronunciation_audio(*, dry_run: bool = False) -> int:
    before = cutoff(settings.RETENTION_PRONUNCIATION_AUDIO_DAYS)
    if before is None:
        return 0
    old = PronunciationAttempt.objects.filter(created_at__lt=before).exclude(audio_file="")
    if dry_run:
        count = old.count()
        logger.info("Pronunciation recordings pruned: %d (dry_run=True)", count)
        return count
    count = failed = 0
    while True:
        batch = list(old.values_list("pk", "audio_file")[: batch_size()])
        if not batch:
            break
        cleared = PronunciationAttempt.objects.filter(pk__in=[pk for pk, _ in batch]).update(
            audio_file=""
        )
        if not cleared:
            break
        count += cleared
        failed += delete_files(name for _, name in batch)
    logger.info("Pronunciation recordings pruned: %d, files not deleted: %d", count, failed)
    return count


def prune_tts_cache(*, dry_run: bool = False) -> int:
    before = cutoff(settings.RETENTION_TTS_UNUSED_DAYS)
    if before is None:
        return 0
    unused = AudioClip.objects.filter(last_used_at__lt=before)
    if dry_run:
        count = unused.count()
        logger.info("TTS clips pruned: %d (dry_run=True)", count)
        return count
    count = failed = 0
    while True:
        batch = list(unused.values_list("pk", "audio_file")[: batch_size()])
        if not batch:
            break
        # Filtered on last_used_at again: a clip used since the batch was read stays.
        deleted, _ = AudioClip.objects.filter(
            pk__in=[pk for pk, _ in batch], last_used_at__lt=before
        ).delete()
        if not deleted:
            break
        count += deleted
        names = {name for _, name in batch if name}
        still_used = set(
            AudioClip.objects.filter(audio_file__in=names).values_list("audio_file", flat=True)
        )
        gone = names - still_used
        failed += delete_files(gone)
        # A request may have made a clip from one of these files on disk while
        # it was being deleted: drop that row too; the next play makes it again.
        count += AudioClip.objects.filter(audio_file__in=gone).delete()[0]
    logger.info("TTS clips pruned: %d, files not deleted: %d", count, failed)
    return count
