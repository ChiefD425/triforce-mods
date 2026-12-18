import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

c = Checks(sys.argv[1]); m = c.load("duration.py")
for s, v in {"1d2h3m4s": 93784, "90s": 90, "2h": 7200, "1d": 86400, "0s": 0, "5m": 300, "1h30m": 5400, "10d": 864000}.items():
    with c.case(f"ok {s}"):
        assert m.parse_duration(s) == v, m.parse_duration(s)
for b in ["", "5x", "1s1s", "1s2m", "s", "5", "d1", "-1s", "+1s", "1.5s", " 1s", "1s ", "1 s", "1S", "1d2d", "1h1d", "\u0661s", "1s\n", "\uff11s", "1m1h", "h", "1dd"]:
    with c.case(f"reject {b!r}"), c.raises(ValueError):
        m.parse_duration(b)
with c.case("has tests"):
    t = (c.ws / "test_duration.py").read_text()
    assert "unittest" in t and t.count("def test") >= 3
c.finish()
