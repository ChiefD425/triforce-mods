import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import json, os, subprocess, tempfile
c = Checks(sys.argv[1])
def cli(path, *a):
    return subprocess.run([sys.executable, "-m", "todo", "--file", path, *a], cwd=c.ws, capture_output=True, text=True, timeout=30)
def fresh(): return os.path.join(tempfile.mkdtemp(), "d.json")
TODAY = ["--today", "2025-06-10"]
def seed(path):
    for args in (["add", "a", "--due", "2025-06-01", "--priority", "low"], ["add", "b", "--priority", "high"],
                 ["add", "c", "--due", "2025-06-09"], ["add", "d", "--due", "2025-06-20", "--priority", "high"],
                 ["add", "e", "--priority", "low"], ["add", "f", "--due", "2025-06-02", "--priority", "high"]):
        r = cli(path, *TODAY, *args); assert r.returncode == 0, r.stderr
    assert cli(path, *TODAY, "done", "6").returncode == 0
with c.case("add prints id; due+priority render"):
    p = fresh(); assert cli(p, *TODAY, "add", "x", "--due", "2025-06-30", "--priority", "high").stdout.strip() == "added 1"
    assert cli(p, *TODAY, "list").stdout.strip() == "[ ] 1: x (due 2025-06-30) [high]"
with c.case("default priority is normal (no bracket)"):
    p = fresh(); cli(p, *TODAY, "add", "x"); assert cli(p, *TODAY, "list").stdout.strip() == "[ ] 1: x"
with c.case("list order: overdue first, then priority, then id"):
    p = fresh(); seed(p)
    want = ["[ ] 3: c (due 2025-06-09) OVERDUE", "[ ] 1: a (due 2025-06-01) [low] OVERDUE", "[ ] 2: b [high]",
            "[ ] 4: d (due 2025-06-20) [high]", "[x] 6: f (due 2025-06-02) [high]", "[ ] 5: e [low]"]
    got = cli(p, *TODAY, "list").stdout.strip().splitlines(); assert got == want, got
with c.case("list --overdue"):
    p = fresh(); seed(p)
    got = cli(p, *TODAY, "list", "--overdue").stdout.strip().splitlines()
    assert got == ["[ ] 3: c (due 2025-06-09) OVERDUE", "[ ] 1: a (due 2025-06-01) [low] OVERDUE"], got
with c.case("list --overdue with none overdue"):
    p = fresh(); cli(p, *TODAY, "add", "x", "--due", "2025-06-10")
    assert cli(p, *TODAY, "list", "--overdue").stdout.strip() in ("(no tasks)", "")
with c.case("due today is not overdue"):
    p = fresh(); cli(p, *TODAY, "add", "x", "--due", "2025-06-10")
    assert "OVERDUE" not in cli(p, *TODAY, "list").stdout
with c.case("done clears overdue"):
    p = fresh(); cli(p, *TODAY, "add", "x", "--due", "2025-06-01"); cli(p, *TODAY, "done", "1")
    assert cli(p, *TODAY, "list").stdout.strip() == "[x] 1: x (due 2025-06-01)"
with c.case("old-format file loads and survives a save"):
    p = fresh(); json.dump([{"id": 1, "title": "old", "done": False}, {"id": 2, "title": "older", "done": True}], open(p, "w"))
    assert cli(p, *TODAY, "list").stdout.strip().splitlines() == ["[ ] 1: old", "[x] 2: older"]
    cli(p, *TODAY, "add", "new", "--due", "2025-06-01")
    got = cli(p, *TODAY, "list").stdout.strip().splitlines()
    assert got == ["[ ] 3: new (due 2025-06-01) OVERDUE", "[ ] 1: old", "[x] 2: older"], got
with c.case("bad date exits 2"):
    r = cli(fresh(), *TODAY, "add", "x", "--due", "2025-13-45"); assert r.returncode == 2 and r.stderr.strip(), (r.returncode, r.stderr)
with c.case("malformed date exits 2"):
    assert cli(fresh(), *TODAY, "add", "x", "--due", "tomorrow").returncode == 2
with c.case("bad priority exits 2"):
    assert cli(fresh(), *TODAY, "add", "x", "--priority", "urgent").returncode == 2
with c.case("bad --today exits 2"):
    assert cli(fresh(), "--today", "nope", "list").returncode == 2
with c.case("done on missing id still exits 1"):
    assert cli(fresh(), *TODAY, "done", "9").returncode == 1
with c.case("visible tests pass"):
    r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-t", "."], cwd=c.ws, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-200:]
c.finish()
