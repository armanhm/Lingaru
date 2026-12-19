"""Random picks from a queryset without ORDER BY RANDOM().

order_by("?") makes the database draw a random number for every matching
row and sort them all, reading whole rows. These helpers read only a count
or the primary keys instead, then fetch the rows they picked.
"""

import random


def random_row(queryset):
    """One random row of the queryset, or None when it is empty.

    Two queries: a COUNT, then one row at a random offset in primary key
    order.
    """
    count = queryset.count()
    if not count:
        return None
    offset = random.randrange(count)
    return queryset.order_by("pk")[offset : offset + 1].first()


def random_rows(queryset, k):
    """Up to k distinct random rows of the queryset, in random order.

    Two queries: the primary keys, then the picked rows (plus any
    prefetches on the queryset).
    """
    pks = list(dict.fromkeys(queryset.values_list("pk", flat=True)))
    picked = random.sample(pks, min(k, len(pks)))
    if not picked:
        return []
    rows = queryset.in_bulk(picked)
    return [rows[pk] for pk in picked if pk in rows]
