"""Pre-warm the conjugator cache from the hand-checked tables.

Source: `data/conjugations_fr.json`, the 36 verbs of the seed_conjugations
drills with accents and all eight tenses, in the shape a model reply is
cached in (see CONJUGATE_SYSTEM_PROMPT). Each verb becomes a
DictionaryCache(kind="conjugation", language="fr", key=<infinitive>) row
with source="seed"; a verb spelt with accents gets a second row under its
unaccented spelling (etre, ecrire, connaitre), since a learner may type it.

No model calls. Idempotent: a key already cached (seeded or from a model
reply) is kept unless --force, which replaces it as a seed row with no
CEFR level (nothing ranks these verbs).
"""

import json
import unicodedata
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.dictionary.models import DictionaryCache

DEFAULT_PATH = Path(settings.BASE_DIR).parent / "data" / "conjugations_fr.json"
REQUIRED_KEYS = {"verb", "auxiliary", "past_participle", "present_participle", "tenses"}


def unaccented(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def cache_keys(verb: str) -> list[str]:
    """The keys a lookup of this verb can arrive under (lookup.py lowercases)."""
    key = verb.strip().lower()
    folded = unaccented(key)
    return [key] if folded == key else [key, folded]


class Command(BaseCommand):
    help = (
        "Pre-warm DictionaryCache conjugation rows from data/conjugations_fr.json. "
        "No model calls. Idempotent: cached keys are kept unless --force."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--path", type=str, default=None, help=f"Override the JSON path ({DEFAULT_PATH})."
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Replace rows already cached (also those from a model reply) with the seed.",
        )
        parser.add_argument(
            "--dry-run", action="store_true", help="Print what would happen; write nothing."
        )

    def handle(self, *args, **opts):
        path = Path(opts["path"]) if opts["path"] else DEFAULT_PATH
        verbs = self._read(path)
        rows = {key: entry for entry in verbs for key in cache_keys(entry["verb"])}
        self.stdout.write(f"Conjugations FR: {len(verbs)} verbs, {len(rows)} cache keys.")

        existing = self._existing_keys(rows)
        to_create = [k for k in rows if k not in existing]
        to_replace = [k for k in rows if k in existing] if opts["force"] else []
        skipped = len(rows) - len(to_create) - len(to_replace)

        if opts["dry_run"]:
            self.stdout.write(
                self.style.WARNING(
                    f"Dry run: would create {len(to_create)}, replace {len(to_replace)}, "
                    f"skip {skipped}. No DB writes."
                )
            )
            return

        now = timezone.now()
        with transaction.atomic():
            DictionaryCache.objects.bulk_create(
                [
                    DictionaryCache(
                        kind=DictionaryCache.CONJUGATION,
                        language="fr",
                        key=key,
                        result=rows[key],
                        source=DictionaryCache.SEED,
                    )
                    for key in to_create
                ],
                # A lookup may cache one of these verbs meanwhile: keep its
                # row rather than roll the whole run back.
                ignore_conflicts=True,
            )
            for key in to_replace:
                DictionaryCache.objects.filter(
                    kind=DictionaryCache.CONJUGATION, language="fr", key=key
                ).update(
                    result=rows[key], source=DictionaryCache.SEED, cefr_level=None, updated_at=now
                )

        self.stdout.write(
            self.style.SUCCESS(
                f"Done: {len(to_create)} created, {len(to_replace)} replaced, {skipped} skipped."
            )
        )

    def _existing_keys(self, rows) -> set[str]:
        return set(
            DictionaryCache.objects.filter(
                kind=DictionaryCache.CONJUGATION, language="fr", key__in=list(rows)
            ).values_list("key", flat=True)
        )

    def _read(self, path: Path) -> list[dict]:
        if not path.exists():
            raise CommandError(f"Seed file not found: {path}")
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise CommandError(f"Invalid JSON in {path.name}: {exc}") from exc
        verbs = payload.get("verbs") if isinstance(payload, dict) else None
        if not isinstance(verbs, list) or not verbs:
            raise CommandError(f"{path.name} must have a non-empty 'verbs' array.")
        seen = set()
        for i, entry in enumerate(verbs, 1):
            missing = REQUIRED_KEYS - set(entry)
            if missing:
                raise CommandError(f"{path.name} verb #{i} is missing {sorted(missing)}.")
            if not isinstance(entry["tenses"], dict) or not entry["tenses"]:
                raise CommandError(f"{path.name} verb #{i} has no tenses.")
            for key in cache_keys(entry["verb"]):
                if key in seen:
                    raise CommandError(f"{path.name} verb #{i}: duplicate key {key!r}.")
                seen.add(key)
        return verbs
