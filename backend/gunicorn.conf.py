"""Read by gunicorn from the directory it starts in. The options stay on the
command line (docker-compose.yml, Dockerfile) and in WEB_CONCURRENCY."""

from config import heartbeat


def post_worker_init(worker):
    heartbeat.use(worker.notify)
