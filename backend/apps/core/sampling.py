"""Random picks from a queryset without ORDER BY RANDOM(), and mixed options.

order_by("?") makes the database draw a random number for every matching
row and sort them all, reading whole rows. These helpers read only a count
or the primary keys instead, then fetch the rows they picked.
"""

import random
import re
from hashlib import sha256
from itertools import pairwise


def random_row(queryset):
    """One random row of the queryset, or None when it is empty.

    Two queries: a COUNT, then one row at a random offset in primary key
    order. If rows were deleted between the two and the offset misses, it
    tries once more, then takes the last row, so it returns None only for
    an empty queryset.
    """
    for _ in range(2):
        count = queryset.count()
        if not count:
            return None
        offset = random.randrange(count)
        row = queryset.order_by("pk")[offset : offset + 1].first()
        if row is not None:
            return row
    return queryset.order_by("pk").last()


def random_rows(queryset, k):
    """Up to k distinct random rows of the queryset, in random order.

    Two queries: the primary keys, then the picked rows (plus any
    prefetches on the queryset). If a picked row was deleted between the
    two reads, it picks once more; a second miss returns the rows found.
    """
    found = []
    for _ in range(2):
        pks = list(dict.fromkeys(queryset.values_list("pk", flat=True)))
        picked = random.sample(pks, min(k, len(pks)))
        if not picked:
            return []
        rows = queryset.in_bulk(picked)
        found = [rows[pk] for pk in picked if pk in rows]
        if len(found) == len(picked):
            return found
    return found


def mixed(options) -> list:
    """The options of a multiple choice question in a random order, as a new list.

    Authored questions tend to list the right option first, so a session mixes them once,
    when it is made, and keeps that order. Answers are checked by text, never by place.
    """
    options = list(options or [])
    random.shuffle(options)
    return options


def mixed_for(key, options) -> list:
    """The options in an order that comes from `key` alone, as a new list.

    For a session that keeps no copy of its questions: the same key gives the same order on
    every read, and another key another one, with every place as likely for each option.
    Sorting by a hash, not a seeded `random`, holds the order over a Python upgrade and when
    one option's text is edited. Options with a natural order are left as written.
    """
    options = list(options or [])
    if has_natural_order(options):
        return options
    return sorted(options, key=lambda option: sha256(f"{key}:{option}".encode()).digest())


_WEEKDAYS = {
    name: day
    for names in (
        ("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"),
        ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"),
    )
    for day, name in enumerate(names)
} | {"week-end": 5.5, "weekend": 5.5}
_MONTHS = {
    name: month
    for names in (
        "janvier février mars avril mai juin juillet août septembre octobre novembre décembre",
        "january february march april may june july august september october november december",
    )
    for month, name in enumerate(names.split(), 1)
}
_NUMBERS = {
    name: number
    for names in (
        "zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze "
        "quinze seize",
        "zero one two three four five six seven eight nine ten eleven twelve",
    )
    for number, name in enumerate(names.split())
} | {"une": 1, "vingt": 20, "trente": 30, "quarante": 40, "cinquante": 50, "cent": 100}
# Left out when two options are compared: "Vendredi midi" and "Samedi soir" are in order.
_FILLERS = {"le", "la", "les", "the", "matin", "midi", "après-midi", "soir", "nuit"}
_TOKEN = re.compile(
    r"(?P<number>\d{1,3}(?:\s\d{3})+(?!\d)|\d+(?:[.,]\d+)?)"
    r"(?:(?:er|ère|re|ème|e|nde?|st|rd|th)\b)?"
    r"|(?P<word>[^\W\d_]+(?:-[^\W\d_]+)*)"
    r"|[^\w\s]"
)
_YES_NO = {
    *("vrai", "faux", "oui", "non", "true", "false", "yes", "no"),
    *("on ne sait pas", "non mentionné", "not given", "not mentioned"),
}
# An option about the other options makes sense only where it was written.
_ABOUT_THE_OTHERS = re.compile(
    r"les (deux|trois)( réponses)?|(ni )?l'une? (et|ni) l'autre"
    r"|aucune?( des (deux|trois|réponses).*| de ces .*)?"
    r"|toutes( (les|ces) réponses.*)?|tous les (deux|trois)|toutes les (deux|trois)"
    r"|both( of them)?|neither( of them)?|(all|none|both|neither) of (the|these) .*"
    r"|(both )?[a-d] (et|and|ou|or) [a-d]"
)


def _reading(option: str) -> tuple[list[str], list[float]]:
    """The option's words with each number, day and month as a mark, and their values."""
    words, values, dated = [], [], False
    for token in _TOKEN.finditer(option.casefold()):
        word = token["word"]
        if token["number"]:
            words.append("#")
            values.append(float(re.sub(r"\s", "", token["number"]).replace(",", ".")))
        elif word in _NUMBERS:
            words.append("#")
            values.append(_NUMBERS[word])
        elif word in _WEEKDAYS:
            words.append("#day")
            values.append(_WEEKDAYS[word])
        elif word in _MONTHS:
            words.append("#month")
            values.append(_MONTHS[word])
            dated = True
        elif word not in _FILLERS:
            words.append((word or token[0]).rstrip("s"))
    # "28 février 2020" compares by year, then month, then day.
    return words, values[::-1] if dated else values


def has_natural_order(options) -> bool:
    """Whether the options are written in an order a reader expects to find.

    True or false, yes or no; numbers, times, days and dates that go up (or down, from three
    options on) and differ in nothing else; and any list with an option about the others
    ("les deux", "none of the above"). Numbers written in no order have none to keep.
    """
    if len(options) < 2:
        return False
    plain = [option.casefold().replace("\u2019", "'").strip(" .") for option in options]
    if set(plain) <= _YES_NO or any(_ABOUT_THE_OTHERS.fullmatch(p) for p in plain):
        return True
    readings = [_reading(option) for option in options]
    words = readings[0][0]
    values = [reading[1] for reading in readings]
    if not values[0] or any(reading[0] != words for reading in readings):
        return False
    steps = list(pairwise(values))
    if all(a < b for a, b in steps) or (len(options) > 2 and all(a > b for a, b in steps)):
        return True
    # Days in a row that pass the end of the week: samedi, dimanche, lundi.
    return words == ["#day"] and all((b[0] - a[0]) % 7 == 1 for a, b in steps)
