def price_retail(qty, unit_cents):
    total = qty * unit_cents
    if qty >= 100:
        total = total * 85 // 100
    elif qty >= 50:
        total = total * 90 // 100
    elif qty >= 10:
        total = total * 95 // 100
    return total


def price_wholesale(qty, unit_cents):
    total = qty * unit_cents
    if qty >= 1000:
        total = total * 70 // 100
    elif qty >= 500:
        total = total * 75 // 100
    elif qty >= 100:
        total = total * 80 // 100
    return total - 500 if total > 100000 else total


def price_staff(qty, unit_cents):
    total = qty * unit_cents * 60 // 100
    if qty >= 10:
        total = total * 95 // 100
    return max(total, 100)
