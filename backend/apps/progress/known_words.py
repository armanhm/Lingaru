"""How well a learner knows their words, in numbers: the chart on the Progress page.

A word counts once it has been started, which is when its card has a stability (see
scheduling.py). Only the words of the language they learn, shared or saved by themselves.
"""

from django.db.models import Count, Q

from apps.gamification.trend import MASTERED_STABILITY_DAYS

from .models import ReviewLog, SRSCard
from .services import cards_in_language
from .words import fold_word

# The groups, from the newest words to the firmest, each from this many days of stability
# up to the next group's. The only place with these limits; the page has a text for each
# group that says them in words (progress.words.groups in its locales).
GROUPS = (
    ("fresh", 0),
    ("settling", 7),
    ("known", MASTERED_STABILITY_DAYS),
    ("lasting", 90),
)
HARDEST_MAX = 3
# With fewer answers a word is new rather than hard.
HARDEST_MIN_ANSWERS = 3
# A word taught in several lessons has a card in each. So many cards are read to find
# HARDEST_MAX different words among them.
HARDEST_READ = 30


def known_words(user) -> dict:
    """The started words by group, how many are likely to be remembered for three weeks or
    more, and the hardest ones. Two queries, however many cards there are."""
    language = user.target_language
    started = SRSCard.objects.filter(user=user, stability__isnull=False).filter(
        cards_in_language(language)
    )
    counts = started.aggregate(
        total=Count("pk"),
        mastered=Count("pk", filter=Q(stability__gte=MASTERED_STABILITY_DAYS)),
        **{key: Count("pk", filter=limits) for key, limits in _group_filters()},
    )
    return {
        "total": counts["total"],
        "mastered": counts["mastered"],
        "groups": [{"key": key, "count": counts[key]} for key, _ in GROUPS],
        "hardest": _hardest(user, started, language),
    }


def _group_filters():
    ends = [start for _, start in GROUPS[1:]] + [None]
    for (key, start), end in zip(GROUPS, ends, strict=True):
        limits = Q(stability__gte=start)
        yield key, limits if end is None else limits & Q(stability__lt=end)


def _hardest(user, started, language: str) -> list[dict]:
    """The most difficult words among those answered a few times and forgotten at least once."""
    # From the log, whose manager leaves out the answers taken back.
    struggled = (
        ReviewLog.objects.filter(user=user, counted=True)
        .values("card")
        .annotate(answers=Count("pk"), again=Count("pk", filter=Q(rating="again")))
        .filter(answers__gte=HARDEST_MIN_ANSWERS, again__gte=1)
        .values("card")
    )
    cards = started.filter(pk__in=struggled).select_related("vocabulary")
    words = {}
    for card in cards.order_by("-difficulty", "stability", "pk")[:HARDEST_READ]:
        word = _word(card, language)
        words.setdefault(fold_word(word["word"]), word)
    return list(words.values())[:HARDEST_MAX]


def _word(card: SRSCard, language: str) -> dict:
    word, translation = card.french_text, card.english_text
    if language == "en":
        word, translation = translation, word
    # A word can be saved with itself as its meaning.
    return {"id": card.pk, "word": word, "translation": "" if translation == word else translation}
