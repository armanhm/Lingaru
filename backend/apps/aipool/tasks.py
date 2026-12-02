from celery import shared_task

from .calls import delete_old_calls as _delete_old_calls


@shared_task(name="aipool.delete_old_calls")
def delete_old_calls() -> int:
    return _delete_old_calls()
