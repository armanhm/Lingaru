from collections import defaultdict
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.grammar import lesson_videos
from apps.grammar.lesson_videos import Problem


class Command(BaseCommand):
    help = (
        "Put finished lesson videos on their grammar topics. For each script of video/scripts/ "
        "it takes <slug>-16x9.mp4 and <slug>-16x9-cover.jpg from the folder or its subfolders. "
        "Safe to run again."
    )

    def add_arguments(self, parser):
        parser.add_argument("folder", type=Path, help="where the rendered videos are")
        parser.add_argument("--only", metavar="SLUG", help="this script alone")
        parser.add_argument("--dry-run", action="store_true", help="say what would be done")

    def handle(self, *args, folder, only, dry_run, **options):
        scripts = lesson_videos.scripts()
        if not folder.is_dir():
            raise CommandError(f"{folder} is not a folder.")
        if only:
            if only not in scripts:
                raise CommandError(f'There is no script "{only}". Known: {", ".join(scripts)}')
            scripts = {only: scripts[only]}

        # Everything is read and checked before the first write.
        problems, read, slugs_by_lesson = [], {}, defaultdict(list)
        for slug, path in scripts.items():
            try:
                lesson, lines = read[slug] = lesson_videos.read_script(path)
            except Problem as exc:
                problems.append(f"{slug}: {exc}")
            else:
                slugs_by_lesson[lesson].append(slug)
        for lesson, slugs in slugs_by_lesson.items():
            if len(slugs) > 1:
                names = " and ".join(slugs)
                problems.append(f"{names} are for the same topic, {lesson}: load one with --only")
                for slug in slugs:
                    del read[slug]
        files = lesson_videos.files_in(folder)
        ready = {}
        for slug, (lesson, lines) in read.items():
            try:
                ready[slug] = lesson_videos.check(slug, lesson, lines, files)
            except Problem as exc:
                problems.append(f"{slug}: {exc}")

        for slug, checked in ready.items():
            if not dry_run:
                lesson_videos.save(checked)
            self.stdout.write(
                f"{slug}: {checked.state}, {checked.facts['seconds']} s, "
                f"on the topic {checked.topic.slug}"
            )
        if dry_run:
            self.stdout.write("Nothing was written (--dry-run).")
        if problems:
            raise CommandError("Not loaded:\n" + "\n".join(f"  {p}" for p in problems))
