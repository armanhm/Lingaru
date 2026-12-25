"""Files of deleted accounts and documents that could not be deleted yet.

manage.py leftover_files            # the list
manage.py leftover_files --remove   # try now (the hourly task does the same)
"""

from django.core.management.base import BaseCommand

from apps.users.leftover_files import remove
from apps.users.models import LeftoverFile


class Command(BaseCommand):
    help = "List the learners' files that are still to be deleted, or try to delete them now."

    def add_arguments(self, parser):
        parser.add_argument("--remove", action="store_true", help="Try to delete them now.")

    def handle(self, *args, **options):
        if options["remove"]:
            gone, failed = remove()
            self.stdout.write(f"deleted: {gone}, not deleted: {failed}")
        for row in LeftoverFile.objects.order_by("pk").iterator():
            error = row.last_error or "not tried yet"
            self.stdout.write(f"{row.name}  tries: {row.tries}  {error}")
        self.stdout.write(f"left: {LeftoverFile.objects.count()}")
