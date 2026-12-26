"""Seed the Grammar Booster with curated French lessons from a JSON file.

The lesson content is hand-authored and lives in `data/grammar_booster_fr.json`
at the repo root. No LLM calls, the JSON is the source of truth, fully
reviewable and reproducible across environments.

A topic may carry a `drills` list. Its drills are matched by prompt inside the
topic, so a reload keeps their ids (and the answer history that points at them):
a changed drill is updated in place, a new one is created, one no longer listed
is deleted. A topic without a `drills` key keeps the drills it has.

The file also holds the eleven starter topics that the retired `seed_grammar` command
used to load, with the same slugs and orders and, for most drills, the same prompt, so a
database filled by that command keeps its topics and its learners' history.
"""

import json
import unicodedata
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Exists, OuterRef

from apps.agents.models import CoachSession
from apps.grammar.models import (
    DRILL_TYPE_CHOICES,
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)

# backend/apps/grammar/management/commands/seed_grammar_booster_fr.py -> repo root
DEFAULT_JSON_PATH = Path(__file__).resolve().parents[5] / "data" / "grammar_booster_fr.json"

DRILL_TYPES = {value for value, _ in DRILL_TYPE_CHOICES}
DRILL_KEYS = {"type", "prompt", "correct_answer", "options", "explanation", "difficulty"}
DASHES = ("\u2013", "\u2014")  # en and em dash: banned in the app's copy
BLANK = "_____"


def _normalize(text):
    """The drill page's comparison: case, accents, spacing and a final stop do not count."""
    text = unicodedata.normalize("NFD", str(text).strip().casefold())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return " ".join(text.split()).rstrip(".,!?;:")


def validate_drill(drill, topic_slug):
    """Raise CommandError when a drill from the JSON would break the drill page."""
    excerpt = str(drill.get("prompt", ""))[:40] if isinstance(drill, dict) else ""

    def fail(problem):
        raise CommandError(f"Drill of topic '{topic_slug}' ({excerpt!r}): {problem}")

    if not isinstance(drill, dict):
        fail("a drill must be an object")
    unknown = set(drill) - DRILL_KEYS
    if unknown:
        fail(f"unknown key(s) {sorted(unknown)}; a drill has only {sorted(DRILL_KEYS)}")
    if drill.get("type") not in DRILL_TYPES:
        fail(f"type must be one of {sorted(DRILL_TYPES)}")
    for key in ("prompt", "correct_answer", "explanation"):
        value = drill.get(key)
        if not isinstance(value, str) or not value.strip():
            fail(f"{key} must be a non-empty string")
    difficulty = drill.get("difficulty", 1)
    if isinstance(difficulty, bool) or not isinstance(difficulty, int) or not 1 <= difficulty <= 5:
        fail("difficulty must be a whole number from 1 to 5")

    options = drill.get("options")
    texts = [drill["prompt"], drill["correct_answer"], drill["explanation"]]
    if isinstance(options, list):
        texts += [str(o) for o in options]
    if any(dash in text for text in texts for dash in DASHES):
        fail("no en or em dash in a drill")

    if drill["type"] == "fill_blank" and BLANK not in drill["prompt"]:
        fail(f"a fill_blank prompt needs a blank ({BLANK})")
    if drill["type"] != "mcq":
        if options:
            fail("options are only for mcq drills")
        return
    if not isinstance(options, list) or len(options) < 2:
        fail("an mcq drill needs a list of at least two options")
    if any(not isinstance(o, str) or not o.strip() for o in options):
        fail("mcq options must be non-empty strings")
    normalized = [_normalize(o) for o in options]
    if normalized.count(_normalize(drill["correct_answer"])) != 1:
        fail("an mcq drill needs exactly one option equal to correct_answer")
    # The session builder (core.sessions.items) keeps an mcq only when the answer
    # is one of the options exactly; otherwise it turns it into a typed item.
    if drill["correct_answer"].strip() not in [o.strip() for o in options]:
        fail("correct_answer must appear among the options as written")
    if len(set(normalized)) != len(normalized):
        fail("mcq options must be distinct")


def _validate_drills(topic):
    drills = topic["drills"]
    if not isinstance(drills, list):
        raise CommandError(f"Topic '{topic['slug']}': drills must be a list.")
    seen = set()
    for drill in drills:
        validate_drill(drill, topic["slug"])
        prompt = drill["prompt"].strip()
        if prompt in seen:
            raise CommandError(f"Topic '{topic['slug']}' has the drill prompt twice: {prompt!r}")
        seen.add(prompt)


def sync_drills(topic, specs):
    """Make the topic's drills match `specs`, matched by prompt: kept rows keep their id.

    Returns the number of drills created.
    """
    existing = {d.prompt: d for d in topic.drills.all()}
    keep, created = [], 0
    for spec in specs:
        values = {
            "type": spec["type"],
            "correct_answer": spec["correct_answer"],
            "options": spec.get("options") or [],
            "explanation": spec.get("explanation", ""),
            "difficulty": spec.get("difficulty", 1),
            "language": "fr",
        }
        drill = existing.get(spec["prompt"])
        if drill is None:
            drill = GrammarDrillItem.objects.create(topic=topic, prompt=spec["prompt"], **values)
            created += 1
        elif any(getattr(drill, k) != v for k, v in values.items()):
            for k, v in values.items():
                setattr(drill, k, v)
            drill.save()
        keep.append(drill.pk)
    topic.drills.exclude(pk__in=keep).delete()
    return created


def load_categories(path=DEFAULT_JSON_PATH):
    """The validated `categories` array of the booster JSON (CommandError if unusable)."""
    path = Path(path)
    if not path.exists():
        raise CommandError(f"JSON file not found: {path}")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise CommandError(f"Invalid JSON in {path}: {exc}") from exc

    categories_data = payload.get("categories")
    if not isinstance(categories_data, list) or not categories_data:
        raise CommandError("JSON must have a non-empty 'categories' array.")

    required_cat = {"slug", "name", "topics"}
    required_topic = {"title", "slug", "cefr_level", "explanation"}
    for cat in categories_data:
        missing_cat = required_cat - set(cat.keys())
        if missing_cat:
            raise CommandError(f"Category missing keys: {missing_cat} in {cat}")
        for topic in cat["topics"]:
            missing_topic = required_topic - set(topic.keys())
            if missing_topic:
                raise CommandError(
                    f"Topic in '{cat['slug']}' missing keys: {missing_topic} "
                    f"(topic title: {topic.get('title', '?')})"
                )
            order = topic.get("order", 0)
            if isinstance(order, bool) or not isinstance(order, int) or order < 0:
                raise CommandError(
                    f"Topic '{topic['slug']}': order must be a whole number, 0 or more."
                )
            if "drills" in topic:
                _validate_drills(topic)
    return categories_data


class Command(BaseCommand):
    help = (
        "Seed the Grammar Booster with hand-authored French grammar lessons "
        "(8 categories, ~60 topics) from data/grammar_booster_fr.json. Idempotent. "
        "A topic listed with a 'drills' key has its drills synced from the file on every "
        "run (matched by prompt): drills added or edited in the admin on that topic are "
        'replaced, and "drills": [] removes them all. A topic without the key keeps '
        "its drills."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--force",
            action="store_true",
            help="Re-write existing topics with content from the JSON.",
        )
        parser.add_argument(
            "--reset",
            action="store_true",
            help=(
                "Delete the FR topics in the taxonomy before reseeding (transactional). "
                "Every topic with learner history (a mastery or session row, or an answer "
                "to one of its drills) is kept and rewritten in place from the JSON, as "
                "--force would. Run build_map afterwards: a recreated topic has a new id."
            ),
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Print what would happen without writing to the DB.",
        )
        parser.add_argument(
            "--path",
            type=str,
            default=None,
            help="Override the JSON path (default: data/grammar_booster_fr.json).",
        )

    def handle(self, *args, **opts):
        path = Path(opts["path"]) if opts["path"] else DEFAULT_JSON_PATH
        categories_data = load_categories(path)
        taxonomy_slugs = [c["slug"] for c in categories_data]
        total_topics = sum(len(c["topics"]) for c in categories_data)

        self.stdout.write(
            f"Loaded {len(categories_data)} categories, {total_topics} topics from {path.name}."
        )

        if opts["dry_run"]:
            self._print_dry_run(categories_data)
            return

        with transaction.atomic():
            if opts["reset"]:
                self._reset(taxonomy_slugs)
            # After a reset the topics left (those with learner history) are rewritten
            # in place.
            self._seed(categories_data, total_topics, opts["force"] or opts["reset"])

    def _seed(self, categories_data, total_topics, force):
        created = updated = skipped = drills_created = drilled = 0
        topic_index = 0
        for cat_spec in categories_data:
            category, cat_created = GrammarCategory.objects.update_or_create(
                slug=cat_spec["slug"],
                language="fr",
                defaults={
                    "name": cat_spec["name"],
                    "icon": cat_spec.get("icon", ""),
                    "order": cat_spec.get("order", 0),
                },
            )
            if cat_created:
                self.stdout.write(f"  -> category '{cat_spec['name']}' created")

            for order_idx, topic_spec in enumerate(cat_spec["topics"], start=1):
                topic_index += 1
                prefix = f"[{topic_index}/{total_topics}]"
                title = topic_spec["title"]
                slug = topic_spec["slug"]

                topic = GrammarTopic.objects.filter(slug=slug, language="fr").first()
                if topic and not force:
                    self.stdout.write(f"{prefix} {title} (skipped, exists)")
                    skipped += 1
                else:
                    topic, was_created = self._upsert_topic(topic_spec, category, order_idx)
                    if was_created:
                        self.stdout.write(f"{prefix} {title} (created)")
                        created += 1
                    else:
                        self.stdout.write(f"{prefix} {title} (updated)")
                        updated += 1

                # Drills load whether the lesson was skipped or written.
                if "drills" in topic_spec:
                    drills_created += sync_drills(topic, topic_spec["drills"])
                    drilled += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Created {created}, updated {updated}, skipped {skipped}. "
                f"Drills synced for {drilled} topics ({drills_created} new)."
            )
        )

    def _upsert_topic(self, topic_spec, category, order_idx):
        defaults = {
            "category": category,
            "title": topic_spec["title"],
            "cefr_level": topic_spec["cefr_level"],
            "summary": topic_spec.get("summary", ""),
            "explanation": topic_spec["explanation"],
            "formula": topic_spec.get("formula", ""),
            "examples": topic_spec.get("examples", []),
            "exceptions": topic_spec.get("exceptions", []),
            "common_mistakes": topic_spec.get("common_mistakes", []),
            "order": topic_spec.get("order", order_idx * 10),
        }
        return GrammarTopic.objects.update_or_create(
            slug=topic_spec["slug"],
            language="fr",
            defaults=defaults,
        )

    def _print_dry_run(self, categories_data):
        topic_index = 0
        total = sum(len(c["topics"]) for c in categories_data)
        for cat in categories_data:
            self.stdout.write(f"\n{cat.get('icon', '')} {cat['name']} ({cat['slug']})")
            for topic in cat["topics"]:
                topic_index += 1
                drills = len(topic.get("drills", []))
                suffix = f" ({drills} drills)" if drills else ""
                self.stdout.write(
                    f"  [{topic_index}/{total}] [{topic['cefr_level']}] {topic['title']}{suffix}"
                )
        self.stdout.write(self.style.WARNING("\nDry run -- no DB writes."))

    def _reset(self, taxonomy_slugs):
        # A topic with learner history is kept: deleting it would cascade to the
        # learners' mastery and sessions, and cut their answers from its drills. A
        # diagnostic session has no topic, so its answers are looked up by drill.
        cats = GrammarCategory.objects.filter(slug__in=taxonomy_slugs, language="fr")
        topics = GrammarTopic.objects.filter(category__in=cats, language="fr")
        with_history = topics.filter(
            Exists(GrammarMastery.objects.filter(topic=OuterRef("pk")))
            | Exists(GrammarSession.objects.filter(topic=OuterRef("pk")))
            | Exists(GrammarAnswer.objects.filter(drill_item__topic=OuterRef("pk")))
            | Exists(CoachSession.objects.filter(topic=OuterRef("pk")))
        )
        kept = with_history.count()
        doomed = topics.exclude(pk__in=with_history.values("pk"))
        topic_count = doomed.count()
        doomed.delete()
        self.stdout.write(
            self.style.WARNING(
                f"Reset: deleted {topic_count} topics across {cats.count()} categories; "
                f"kept {kept} with learner history."
            )
        )
