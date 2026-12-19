import os

from celery import Celery
from celery.signals import setup_logging

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

app = Celery("lingaru")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()


@setup_logging.connect
def use_django_logging(**_kwargs):
    """Keep Celery from replacing the root handler with its own: the worker
    and beat log through settings.LOGGING (same format, same levels, task
    results hidden), so `-l info` on the command line sets nothing."""
    import logging.config

    from django.conf import settings

    logging.config.dictConfig(settings.LOGGING)
