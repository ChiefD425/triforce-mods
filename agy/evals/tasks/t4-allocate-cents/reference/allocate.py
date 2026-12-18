def allocate(total, weights):
    weights = list(weights)
    if type(total) is not int or any(type(w) is not int for w in weights):
        raise TypeError("total and weights must be ints")
    if not weights or any(w < 0 for w in weights) or sum(weights) == 0:
        raise ValueError("need a non-empty list of non-negative weights with a positive sum")
    s, t, sign = sum(weights), abs(total), -1 if total < 0 else 1
    parts = [t * w // s for w in weights]
    rems = [t * w % s for w in weights]
    for i in sorted(range(len(weights)), key=lambda i: (-rems[i], i))[: t - sum(parts)]:
        parts[i] += 1
    return [sign * p for p in parts]
