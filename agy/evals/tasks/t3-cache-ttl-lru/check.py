import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import threading, time
c = Checks(sys.argv[1]); m = c.load("client.py")

class Clock:
    def __init__(self): self.t = 1000.0
    def __call__(self): return self.t

def transport():
    calls = {}
    def t(url):
        calls[url] = calls.get(url, 0) + 1
        return f"body:{url}"
    return t, calls

with c.case("defaults construct"):
    t, _ = transport(); m.Client(t).get("u")
with c.case("hit returns same body, one transport call"):
    t, calls = transport(); cl = m.Client(t, clock=Clock())
    assert cl.get("a") == "body:a" and cl.get("a") == "body:a" and calls["a"] == 1
with c.case("fresh just inside ttl"):
    t, calls = transport(); clk = Clock(); cl = m.Client(t, ttl=60, clock=clk)
    cl.get("a"); clk.t += 59; cl.get("a"); assert calls["a"] == 1
with c.case("expired after ttl"):
    t, calls = transport(); clk = Clock(); cl = m.Client(t, ttl=60, clock=clk)
    cl.get("a"); clk.t += 61; cl.get("a"); assert calls["a"] == 2
with c.case("ttl counts from fetch, not last access"):
    t, calls = transport(); clk = Clock(); cl = m.Client(t, ttl=60, clock=clk)
    cl.get("a"); clk.t += 40; cl.get("a"); clk.t += 30; cl.get("a"); assert calls["a"] == 2, calls
with c.case("refetch restarts the ttl"):
    t, calls = transport(); clk = Clock(); cl = m.Client(t, ttl=60, clock=clk)
    cl.get("a"); clk.t += 61; cl.get("a"); clk.t += 50; cl.get("a"); assert calls["a"] == 2, calls
with c.case("LRU evicts least recently used, not oldest"):
    t, calls = transport(); cl = m.Client(t, max_entries=2, clock=Clock())
    cl.get("a"); cl.get("b"); cl.get("a"); cl.get("c")      # b is least recently used
    cl.get("a"); assert calls["a"] == 1, calls
    cl.get("b"); assert calls["b"] == 2, calls
with c.case("bounded: only the newest max_entries survive"):
    t, calls = transport(); cl = m.Client(t, max_entries=3, clock=Clock())
    for i in range(10): cl.get(f"u{i}")
    for i in (7, 8, 9): cl.get(f"u{i}")
    assert all(calls[f"u{i}"] == 1 for i in (7, 8, 9)), calls
    cl.get("u0"); assert calls["u0"] == 2, calls
with c.case("failures are not cached"):
    state = {"n": 0}
    def flaky(url):
        state["n"] += 1
        if state["n"] == 1: raise ConnectionError("down")
        return "ok"
    cl = m.Client(flaky, clock=Clock())
    with c.raises(ConnectionError): cl.get("a")
    assert cl.get("a") == "ok" and state["n"] == 2
with c.case("clients do not share a cache"):
    t1, k1 = transport(); t2, k2 = transport(); a = m.Client(t1, clock=Clock()); b = m.Client(t2, clock=Clock())
    a.get("x"); b.get("x"); assert k1["x"] == 1 and k2["x"] == 1
with c.case("threads: no exceptions, correct bodies"):
    def yielding_clock():
        time.sleep(0); return time.monotonic()
    def slow_transport(url):
        time.sleep(0); return f"body:{url}"
    cl = m.Client(slow_transport, ttl=60, max_entries=8, clock=yielding_clock)
    errors = []
    def work(seed):
        try:
            for i in range(300):
                u = f"u{(i * 7 + seed) % 20}"
                assert cl.get(u) == f"body:{u}"
        except Exception as e:
            errors.append(repr(e))
    ts = [threading.Thread(target=work, args=(s,)) for s in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    assert not errors, errors[:2]
c.finish()
