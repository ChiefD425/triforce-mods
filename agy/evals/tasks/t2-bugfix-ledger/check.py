import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import subprocess
c = Checks(sys.argv[1]); money = c.load("ledger/money.py", "ledger_money_chk")
sys.path.insert(0, str(c.ws))
import importlib; rep = importlib.import_module("ledger.report")
for cents in (0, 1, 7, 100, 101, 99999, -1, -7, -100, -101):
    for n in range(1, 10):
        with c.case(f"split {cents}/{n}"):
            parts = money.split_even(cents, n)
            assert len(parts) == n and sum(parts) == cents, parts
            assert max(parts) - min(parts) <= 1, parts
            assert parts == sorted(parts, reverse=True), parts
with c.case("split 100/3 exact"):
    assert money.split_even(100, 3) == [34, 33, 33]
with c.case("split n<1"), c.raises(ValueError):
    money.split_even(5, 0)
with c.case("months across years"):
    got = rep.monthly_totals([("2026-01-02", 5), ("2025-12-31", 100), ("2025-01-15", 7), ("2025-12-01", 1)])
    assert got == {"2025-01": 7, "2025-12": 101, "2026-01": 5}, got
    assert list(got) == ["2025-01", "2025-12", "2026-01"], list(got)
with c.case("same month sums"):
    assert rep.monthly_totals([("2025-03-01", 10), ("2025-03-31", -4)]) == {"2025-03": 6}
with c.case("empty"):
    assert rep.monthly_totals([]) == {}
with c.case("summary text"):
    assert rep.summary([("2025-12-31", 150), ("2026-01-01", -5)]) == "2025-12: $1.50\n2026-01: -$0.05"
with c.case("fmt unchanged"):
    assert money.fmt_cents(123456789) == "$1,234,567.89" and money.fmt_cents(-5) == "-$0.05"
with c.case("visible tests pass"):
    r = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "tests", "-t", "."], cwd=c.ws, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-200:]
c.finish()
