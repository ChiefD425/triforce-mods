def split_even(cents, n):
    """Split `cents` into n parts that sum to `cents`; earlier parts get the extra cent."""
    if n < 1:
        raise ValueError("n must be >= 1")
    base, rem = divmod(cents, n)
    return [base + (1 if i < rem else 0) for i in range(n)]


def fmt_cents(cents):
    sign = "-" if cents < 0 else ""
    d, c = divmod(abs(cents), 100)
    return f"{sign}${d:,}.{c:02d}"
