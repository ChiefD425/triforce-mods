import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import random, unicodedata
c = Checks(sys.argv[1]); m = c.load("wrap.py")
def cw(ch):
    if unicodedata.combining(ch) or unicodedata.category(ch) in ("Mn", "Me"): return 0
    return 2 if unicodedata.east_asian_width(ch) in ("W", "F") else 1
def sw(s): return sum(map(cw, s))
E = "e\u0301"
FIX = [(("hello world foo", 11), ["hello world", "foo"]), (("a  b   c", 10), ["a b c"]), (("", 5), [""]), (("   ", 5), [""]),
       (("a\n\nb", 5), ["a", "", "b"]), (("abcdefghij", 4), ["abcd", "efgh", "ij"]), (("abcdefghij kl", 4), ["abcd", "efgh", "ij", "kl"]),
       (("ab cdefghi", 4), ["ab", "cdef", "ghi"]), (("日本語のテキスト", 6), ["日本語", "のテキ", "スト"]),
       (("日本語のテキスト", 5), ["日本", "語の", "テキ", "スト"]), (("ab日本 cd", 5), ["ab日", "本 cd"]), (("日a", 1), ["日", "a"]),
       ((E * 3, 2), [E * 2, E]), (("  lead and trail  ", 20), ["lead and trail"]), (("a b", 1), ["a", "b"]),
       (("one two three", 7), ["one two", "three"]), (("x" * 5, 5), ["xxxxx"]), (("ab cd", 5), ["ab cd"]),
       (("ab cd", 4), ["ab", "cd"]), (("日本 日本", 5), ["日本", "日本"]), (("日本 日本", 9), ["日本 日本"]),
       (("e\u0301" + "xyz", 2), ["e\u0301x", "yz"]), (("para one\npara two", 6), ["para", "one", "para", "two"])]
for (t, w), want in FIX:
    with c.case(f"wrap({t!r}, {w})"):
        got = m.wrap(t, w); assert got == want, got
with c.case("width 0"), c.raises(ValueError):
    m.wrap("x", 0)
with c.case("non-str"), c.raises(TypeError):
    m.wrap(5, 3)
with c.case("fuzz invariants (400 cases)"):
    rnd = random.Random(99); alpha = list("abcde  \n") + ["日", "本", "語", "é", "e\u0301", "\u0301", "ﾊ", "Ａ"]
    for _ in range(400):
        text = "".join(rnd.choice(alpha) for _ in range(rnd.randint(0, 40))); width = rnd.randint(1, 9)
        lines = m.wrap(text, width)
        assert isinstance(lines, list) and all(isinstance(x, str) for x in lines)
        for ln in lines:
            assert ln == ln.strip(" ") and "  " not in ln and "\n" not in ln, (text, width, lines)
            if sw(ln) > width:        # allowed only for one lone cluster wider than the width
                assert ln.replace("\u0301", "") and len([ch for ch in ln if cw(ch) > 0]) == 1, (text, width, lines)
        flat = lambda s: "".join(ch for ch in s if ch not in " \n")
        assert flat("".join(lines)) == flat(text), (text, width, lines)
        assert not any(cw(ln[0]) == 0 for ln in lines if ln and sw(ln) and False), "n/a"
with c.case("never starts a line with an orphaned combining mark"):
    for w in (1, 2, 3):
        for ln in m.wrap("a\u0301b\u0301c\u0301d\u0301e\u0301", w):
            assert not unicodedata.combining(ln[0]), (w, ln)
with c.case("has tests"):
    t = (c.ws / "test_wrap.py").read_text(); assert "unittest" in t and t.count("def test") >= 3
c.finish()
