import re
_RE = re.compile(r"(?:([0-9]+)d)?(?:([0-9]+)h)?(?:([0-9]+)m)?(?:([0-9]+)s)?")
def parse_duration(s):
    m = _RE.fullmatch(s)
    if not s or not m or not any(g is not None for g in m.groups()):
        raise ValueError(f"bad duration: {s!r}")
    d, h, mi, sec = (int(g) if g else 0 for g in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + sec
