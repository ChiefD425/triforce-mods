import unicodedata


def _w(ch):
    if unicodedata.combining(ch) or unicodedata.category(ch) in ("Mn", "Me"):
        return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1


def _width(s):
    return sum(map(_w, s))


def _clusters(word):
    out = []
    for ch in word:
        if _w(ch) == 0 and out:
            out[-1] += ch
        else:
            out.append(ch)
    return out


def wrap(text, width):
    if not isinstance(text, str):
        raise TypeError("text must be str")
    if width < 1:
        raise ValueError("width must be >= 1")
    lines = []
    for para in text.split("\n"):
        out, cur, curw = [], "", 0
        for word in (w for w in para.split(" ") if w):
            ww = _width(word)
            if cur and curw + 1 + ww <= width:
                cur += " " + word
                curw += 1 + ww
                continue
            if cur:
                out.append(cur)
                cur, curw = "", 0
            if ww <= width:
                cur, curw = word, ww
                continue
            chunk, cwid = "", 0
            for cl in _clusters(word):
                w = _width(cl)
                if chunk and cwid + w > width:
                    out.append(chunk)
                    chunk, cwid = "", 0
                chunk += cl
                cwid += w
            cur, curw = chunk, cwid
        if cur or not out:
            out.append(cur)
        lines += out
    return lines
