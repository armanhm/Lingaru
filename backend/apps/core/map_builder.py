import csv
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.utils.text import slugify

from apps.content.models import Topic, Vocabulary
from apps.grammar.models import GrammarTopic
from apps.notes.constants import course_only

from .lemmas import normalize_lemma
from .models import MapPoint, Trap
from .spotting import clear_lure_cache
from .traps import load_traps

LEVELS = {1: "A1", 2: "A2", 3: "B1", 4: "B2", 5: "C1"}
KEY_MAX = 200


def _default_csv_path() -> Path:
    return Path(settings.BASE_DIR).parent / "data" / "dictionary_seed_fr.csv"


def _read_csv(path: Path) -> list[tuple[int, str]]:
    if not path.exists():
        return []
    rows = []
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            lemma = (row.get("lemma") or "").strip()
            try:
                rank = int(row["rank"])
            except (KeyError, TypeError, ValueError):
                continue
            if lemma:
                rows.append((rank, lemma))
    return rows


def _build_themes() -> dict[int, MapPoint]:
    themes = {}
    for topic in course_only(Topic.objects.filter(language="fr")).order_by("order", "id"):
        key = f"theme:{slugify(topic.name_en)}"
        point, _ = MapPoint.objects.update_or_create(
            key=key,
            defaults={
                "kind": "theme",
                "label_fr": topic.name_fr,
                "label_en": topic.name_en,
                "cefr_level": LEVELS.get(topic.difficulty_level, ""),
                "topic": topic,
            },
        )
        themes[topic.id] = point
    return themes


def _build_grammar() -> int:
    n = 0
    for gt in GrammarTopic.objects.filter(language="fr", is_active=True).order_by("order", "id"):
        MapPoint.objects.update_or_create(
            key=f"grammar:{gt.slug}",
            defaults={
                "kind": "grammar",
                "label_fr": gt.title,
                "cefr_level": gt.cefr_level,
                "grammar_topic": gt,
            },
        )
        n += 1
    return n


def _build_words(csv_path: Path, themes: dict[int, MapPoint]) -> int:
    # lemma -> {"fr", "en", "level" (int or None), "rank", "topic_ids"}
    words: dict[str, dict] = {}
    vocab = Vocabulary.objects.filter(language="fr").select_related("lesson__topic").order_by("id")
    for v in vocab:
        lemma = normalize_lemma(v.french)
        if not lemma or len(f"word:{lemma}") > KEY_MAX:
            continue
        entry = words.setdefault(
            lemma,
            {
                "fr": v.french.strip(),
                "en": v.english,
                "level": None,
                "rank": None,
                "topic_ids": set(),
            },
        )
        if not entry["en"]:
            entry["en"] = v.english
        topic = v.lesson.topic
        if topic.language == "fr" and topic.id in themes:
            entry["topic_ids"].add(topic.id)
            lvl = topic.difficulty_level
            if lvl in LEVELS and (entry["level"] is None or lvl < entry["level"]):
                entry["level"] = lvl

    for rank, raw in _read_csv(csv_path):
        lemma = normalize_lemma(raw)
        if not lemma or len(f"word:{lemma}") > KEY_MAX:
            continue
        entry = words.setdefault(
            lemma, {"fr": raw, "en": "", "level": None, "rank": None, "topic_ids": set()}
        )
        if entry["rank"] is None or rank < entry["rank"]:
            entry["rank"] = rank

    existing = {p.key: p for p in MapPoint.objects.filter(kind="word")}
    to_create, to_update = [], []
    for lemma, e in words.items():
        fields = {
            "label_fr": e["fr"][:300],
            "label_en": (e["en"] or "")[:300],
            "cefr_level": LEVELS.get(e["level"], ""),
            "frequency_rank": e["rank"],
        }
        point = existing.get(f"word:{lemma}")
        if point is None:
            to_create.append(MapPoint(kind="word", key=f"word:{lemma}", **fields))
        else:
            changed = False
            for name, value in fields.items():
                if getattr(point, name) != value:
                    setattr(point, name, value)
                    changed = True
            if changed:
                to_update.append(point)
    MapPoint.objects.bulk_create(to_create, batch_size=500)
    if to_update:
        MapPoint.objects.bulk_update(
            to_update,
            ["label_fr", "label_en", "cefr_level", "frequency_rank", "updated_at"],
            batch_size=500,
        )

    # Each row keeps its word's rank, which orders the new flashcards in one query.
    reranked = []
    for v in vocab:
        entry = words.get(normalize_lemma(v.french))
        rank = entry["rank"] if entry else None
        if v.frequency_rank != rank:
            v.frequency_rank = rank
            reranked.append(v)
    Vocabulary.objects.bulk_update(reranked, ["frequency_rank"], batch_size=500)

    # Theme links: add the missing ones, never remove.
    ids = {p.key: p.id for p in MapPoint.objects.filter(key__in=[f"word:{w}" for w in words])}
    through = MapPoint.themes.through
    have = set(
        through.objects.filter(from_mappoint_id__in=ids.values()).values_list(
            "from_mappoint_id", "to_mappoint_id"
        )
    )
    new_links = []
    for lemma, e in words.items():
        wid = ids[f"word:{lemma}"]
        for tid in e["topic_ids"]:
            pair = (wid, themes[tid].id)
            if pair not in have:
                new_links.append(through(from_mappoint_id=pair[0], to_mappoint_id=pair[1]))
    through.objects.bulk_create(new_links, batch_size=1000, ignore_conflicts=True)
    return len(words)


def _build_traps(path: Path | None) -> int:
    entries = load_traps(path)
    for e in entries:
        point, _ = MapPoint.objects.update_or_create(
            key=f"trap:{e['key']}",
            defaults={
                "kind": "trap",
                "label_fr": e["label_fr"],
                "label_en": e["title"],
                "cefr_level": e["level"],
            },
        )
        Trap.objects.update_or_create(
            point=point,
            defaults={
                "trap_kind": e["kind"],
                "title": e["title"],
                "explanation": e["explanation"],
                "pairs": e["pairs"],
                "questions": e["questions"],
                "active": True,
            },
        )
    Trap.objects.exclude(point__key__in=[f"trap:{e['key']}" for e in entries]).update(active=False)
    return len(entries)


@transaction.atomic
def build_map(csv_path: Path | None = None, traps_path: Path | None = None) -> dict[str, int]:
    """Create or refresh map points from French content. Never deletes a point."""
    path = Path(csv_path) if csv_path else _default_csv_path()
    themes = _build_themes()
    grammar = _build_grammar()
    words = _build_words(path, themes)
    traps = _build_traps(traps_path)
    # Once the build is saved, so spotting does not keep the old traps cached.
    transaction.on_commit(clear_lure_cache)
    return {"theme": len(themes), "grammar": grammar, "word": words, "trap": traps}
