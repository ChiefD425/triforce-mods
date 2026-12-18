import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

c = Checks(sys.argv[1]); m = c.load("slugify.py")
cases = [("Hello, World!", None, "hello-world"), ("  --A  B-- ", None, "a-b"), ("Crème Brûlée", None, "creme-brulee"),
         ("日本 tokyo", None, "tokyo"), ("a_b c", None, "a-b-c"), ("ﬁne", None, "fine"), ("x²", None, "x2"),
         ("---", None, ""), ("", None, ""), ("A" * 5 + "!!" + "b", None, "aaaaa-b"),
         ("hello world foo", 10, "hello"), ("hello world foo", 11, "hello-world"), ("hello world foo", 12, "hello-world"),
         ("hello world foo", 100, "hello-world-foo"), ("hello world", 3, "hel"), ("hello world", 5, "hello"),
         ("hello world", 6, "hello"), ("a b c d e", 4, "a-b"), ("one two", 1, "o")]
for text, ml, want in cases:
    with c.case(f"{text!r} max={ml}"):
        got = m.slugify(text) if ml is None else m.slugify(text, ml)
        assert got == want, f"got {got!r} want {want!r}"
with c.case("max_len 0"), c.raises(ValueError):
    m.slugify("x", 0)
with c.case("max_len -1"), c.raises(ValueError):
    m.slugify("x", -1)
with c.case("non-str"), c.raises(TypeError):
    m.slugify(5)
with c.case("has tests"):
    t = (c.ws / "test_slugify.py").read_text()
    assert "unittest" in t and t.count("def test") >= 3
c.finish()
