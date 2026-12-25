import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import threading, time
c = Checks(sys.argv[1]); m = c.load("tokenbucket.py")
class Clock:
    def __init__(self, t=100.0): self.t = t
    def __call__(self): return self.t
def drained(rate=10, burst=5):
    clk = Clock(); b = m.TokenBucket(rate, burst, clock=clk)
    for _ in range(burst): assert b.try_acquire()
    return b, clk
with c.case("starts full"):
    b, _ = drained(); assert b.try_acquire() is False
with c.case("failed acquire consumes nothing"):
    clk = Clock(); b = m.TokenBucket(10, 5, clock=clk)
    assert b.try_acquire(3) is True and b.try_acquire(3) is False and b.try_acquire(2) is True and b.try_acquire() is False
with c.case("refill rate"):
    b, clk = drained(rate=4); clk.t += 0.75          # exactly 3 tokens (all times here are exact binary fractions)
    assert b.try_acquire(3) is True and b.try_acquire() is False
with c.case("capped at burst"):
    b, clk = drained(); clk.t += 1000
    assert b.try_acquire(5) is True and b.try_acquire() is False
with c.case("fractional accumulation across calls"):
    b, clk = drained(rate=4, burst=5)
    clk.t += 0.125; assert b.try_acquire() is False   # half a token
    clk.t += 0.125; assert b.try_acquire() is True    # the two halves make one
    assert b.try_acquire() is False
with c.case("wait_time"):
    b, clk = drained()
    assert abs(b.wait_time(1) - 0.1) < 1e-6 and abs(b.wait_time(5) - 0.5) < 1e-6
    clk.t += 0.25; assert abs(b.wait_time(1) - 0.0) < 1e-6 or b.wait_time(1) == 0.0
    assert abs(b.wait_time(4) - 0.15) < 1e-6, b.wait_time(4)
with c.case("wait_time zero when available"):
    b = m.TokenBucket(10, 5, clock=Clock()); assert b.wait_time(5) == 0.0
with c.case("wait_time does not consume"):
    b, clk = drained(); b.wait_time(3); clk.t += 0.125   # 1.25 tokens
    assert b.try_acquire() is True and b.try_acquire() is False
for n in (0, -1, 6):
    with c.case(f"try_acquire n={n} invalid"), c.raises(ValueError):
        m.TokenBucket(10, 5, clock=Clock()).try_acquire(n)
    with c.case(f"wait_time n={n} invalid"), c.raises(ValueError):
        m.TokenBucket(10, 5, clock=Clock()).wait_time(n)
for r, bu in ((0, 5), (-1, 5), (10, 0)):
    with c.case(f"ctor rate={r} burst={bu}"), c.raises(ValueError):
        m.TokenBucket(r, bu, clock=Clock())
with c.case("clock going backwards"):
    b, clk = drained(); clk.t -= 50
    assert b.try_acquire() is False and abs(b.wait_time(1) - 0.1) < 1e-6, b.wait_time(1)   # no negative refill
with c.case("default clock works"):
    b = m.TokenBucket(1000, 3); assert b.try_acquire(3) is True
with c.case("contention, frozen clock: grants exactly burst"):
    t0 = 500.0
    def slow_clock():
        time.sleep(0); return t0
    b = m.TokenBucket(10, 100, clock=slow_clock); got = []
    def work():
        n = 0
        for _ in range(200):
            if b.try_acquire(): n += 1
        got.append(n)
    ts = [threading.Thread(target=work) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert sum(got) == 100, sum(got)
with c.case("contention, real clock: never exceeds burst + rate*elapsed"):
    clock = time.perf_counter  # monotonic ticks every 15 ms on Windows before Python 3.13
    b = m.TokenBucket(2000, 10, clock=clock); stop = clock() + 0.3; got = []; start = clock()
    def work():
        n = 0
        while clock() < stop:
            if b.try_acquire(): n += 1
        got.append(n)
    ts = [threading.Thread(target=work) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    limit = 10 + 2000 * (clock() - start) + 1
    assert sum(got) <= limit, (sum(got), limit)
    assert sum(got) >= 0.7 * (10 + 2000 * 0.3), f"too stingy: {sum(got)}"
with c.case("has tests"):
    t = (c.ws / "test_tokenbucket.py").read_text(); assert "unittest" in t and t.count("def test") >= 3
c.finish()
