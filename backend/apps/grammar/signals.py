"""The files of a lesson video go when its row goes, with its topic or alone."""

import logging
from functools import partial

from django.db import transaction
from django.db.models import Q
from django.db.models.signals import post_delete
from django.dispatch import receiver

from apps.core.retention import delete_files

from .models import TopicVideo

logger = logging.getLogger(__name__)


def drop_unused(names):
    """Delete stored files, except those a row still names: two topics may share a video."""
    unused = [
        name
        for name in names
        if name and not TopicVideo.objects.filter(Q(video=name) | Q(cover=name)).exists()
    ]
    failed = delete_files(unused)
    if failed:
        logger.warning("%d old lesson video files could not be deleted", failed)


@receiver(post_delete, sender=TopicVideo, dispatch_uid="topic_video_deleted_drops_files")
def drop_files(sender, instance, **kwargs):
    # After the commit: a delete that is rolled back must keep its files.
    transaction.on_commit(partial(drop_unused, [instance.video.name, instance.cover.name]))
