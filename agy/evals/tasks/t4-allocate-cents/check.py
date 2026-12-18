import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import random
from fractions import Fraction
c = Checks(sys.argv[1]); m = c.load("allocate.py")
def oracle(total, w):
    s = sum(w); t = abs(total); ex = [Fraction(t * x, s) for x in w]; fl = [e.numerator // e.denominator for e in ex]
    left = t - sum(fl); order = sorted(range(len(w)), key=lambda i: (-(ex[i] - fl[i]), i))
    for i in order[:left]: fl[i] += 1
    return [(-1 if total < 0 else 1) * x for x in fl]
FIX = [((100, [1, 1, 1]), [34, 33, 33]), ((100, [1, 2, 3]), [17, 33, 50]), ((5, [1, 1]), [3, 2]), ((0, [1, 2]), [0, 0]),
       ((1, [0, 1, 0]), [0, 1, 0]), ((-100, [1, 1, 1]), [-34, -33, -33]), ((2, [1, 1, 1, 1]), [1, 1, 0, 0]),
       ((3, [0, 1, 1]), [0, 2, 1]), ((7, [5]), [7]), ((10, [3, 3, 4]), [3, 3, 4]), ((1, [1, 1, 1]), [1, 0, 0]),
       ((-1, [1, 1, 1]), [-1, 0, 0]), ((99, [0, 0, 5, 0]), [0, 0, 99, 0])]
for (t, w), want in FIX:
    with c.case(f"allocate({t}, {w})"):
        assert m.allocate(t, w) == want, m.allocate(t, w)
with c.case("huge ints are exact"):
    t = 10 ** 40 + 7; w = [1, 1, 1, 3, 10 ** 20]; got = m.allocate(t, w)
    assert got == oracle(t, w) and sum(got) == t
with c.case("huge negative"):
    t = -(10 ** 35 + 1); w = [7, 11, 13]; got = m.allocate(t, w); assert got == oracle(t, w) and sum(got) == t
rnd = random.Random(1234)
with c.case("fuzz against exact oracle (300 cases)"):
    for _ in range(300):
        n = rnd.randint(1, 8); w = [rnd.choice([0, 0, 1, 2, 3, 5, 10, 997]) for _ in range(n)]
        if sum(w) == 0: w[rnd.randrange(n)] = 1
        t = rnd.choice([0, 1, -1, rnd.randint(-10 ** 6, 10 ** 6), rnd.randint(-10 ** 30, 10 ** 30)])
        got = m.allocate(t, list(w)); assert got == oracle(t, w), (t, w, got, oracle(t, w))
        assert sum(got) == t and all(g == 0 for g, x in zip(got, w) if x == 0)
with c.case("does not mutate input weights"):
    w = [1, 2, 3]; m.allocate(10, w); assert w == [1, 2, 3]
with c.case("accepts a tuple"):
    assert m.allocate(10, (1, 1)) == [5, 5]
with c.case("returns ints"):
    assert all(type(x) is int for x in m.allocate(10, [1, 2]))
for name, args, exc in [("empty", (5, []), ValueError), ("negative weight", (5, [1, -1]), ValueError), ("zero sum", (5, [0, 0]), ValueError),
                        ("float total", (5.0, [1]), TypeError), ("float weight", (5, [1.0, 1]), TypeError), ("bool weight", (5, [True, 1]), TypeError),
                        ("bool total", (True, [1]), TypeError)]:
    with c.case(f"error: {name}"), c.raises(exc):
        m.allocate(*args)
with c.case("has tests"):
    t = (c.ws / "test_allocate.py").read_text(); assert "unittest" in t and t.count("def test") >= 3
c.finish()
