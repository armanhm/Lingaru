"""Celery tasks for accounts."""

from celery import shared_task


@shared_task(name="users.remove_leftover_files")
def remove_leftover_files() -> dict:
    """Try again to delete the files of deleted accounts and documents."""
    from .leftover_files import remove

    gone, failed = remove()
    return {"gone": gone, "failed": failed}
