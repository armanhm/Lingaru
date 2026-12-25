"""Random picks from a queryset without ORDER BY RANDOM(), and mixed options.

order_by("?") makes the database draw a random number for every matching
row and sort them all, reading whole rows. These helpers read only a count
or the primary keys instead, then fetch the rows they picked.
"""

import random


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
