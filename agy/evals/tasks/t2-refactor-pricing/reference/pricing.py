_TIERS = {"retail": [(100, 85), (50, 90), (10, 95)], "wholesale": [(1000, 70), (500, 75), (100, 80)], "staff": [(10, 95)]}
_BASE = {"retail": 100, "wholesale": 100, "staff": 60}
_POST = {"retail": lambda t: t, "wholesale": lambda t: t - 500 if t > 100000 else t, "staff": lambda t: max(t, 100)}


def price(kind, qty, unit_cents):
    if kind not in _TIERS:
        raise ValueError(f"unknown kind: {kind!r}")
    total = qty * unit_cents * _BASE[kind] // 100
    for threshold, pct in _TIERS[kind]:
        if qty >= threshold:
            total = total * pct // 100
            break
    return _POST[kind](total)


def price_retail(qty, unit_cents):
    return price("retail", qty, unit_cents)


def price_wholesale(qty, unit_cents):
    return price("wholesale", qty, unit_cents)


def price_staff(qty, unit_cents):
    return price("staff", qty, unit_cents)
