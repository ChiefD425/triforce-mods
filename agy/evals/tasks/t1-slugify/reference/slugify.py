import re, unicodedata
def slugify(text, max_len=None):
    if not isinstance(text, str):
        raise TypeError("text must be str")
    if max_len is not None and max_len < 1:
        raise ValueError("max_len must be >= 1")
    s = unicodedata.normalize("NFKD", text)
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    if max_len is not None and len(s) > max_len:
        cut = s[:max_len]
        if s[max_len] != "-" and "-" in cut:
            cut = cut[:cut.rindex("-")]
        s = cut.rstrip("-")
    return s
