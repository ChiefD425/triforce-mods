from collections import defaultdict

from .money import fmt_cents


def monthly_totals(entries):
    """entries: [(iso_date 'YYYY-MM-DD', cents)] -> {'YYYY-MM': total_cents}, in chronological order."""
    totals = defaultdict(int)
    for date, cents in entries:
        month = date[:7]
        totals[month] += cents
    return dict(sorted(totals.items()))


def summary(entries):
    return "\n".join(f"{m}: {fmt_cents(t)}" for m, t in monthly_totals(entries).items())
