import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))
from evalkit import Checks

import ast, importlib.util
c = Checks(sys.argv[1]); m = c.load("pricing.py")
spec = importlib.util.spec_from_file_location("orig_pricing", pathlib.Path(__file__).parent / "fixture" / "pricing.py")
orig = importlib.util.module_from_spec(spec); spec.loader.exec_module(orig)
QTYS = [0, 1, 9, 10, 11, 49, 50, 51, 99, 100, 101, 499, 500, 501, 999, 1000, 1001, 5000]
UNITS = [0, 1, 7, 100, 999, 2500, 100000]
for kind in ("retail", "wholesale", "staff"):
    with c.case(f"price({kind}) matches original on the grid"):
        for q in QTYS:
            for u in UNITS:
                assert m.price(kind, q, u) == getattr(orig, f"price_{kind}")(q, u), (q, u, m.price(kind, q, u))
    with c.case(f"price_{kind} wrapper matches"):
        for q in QTYS:
            for u in UNITS:
                assert getattr(m, f"price_{kind}")(q, u) == getattr(orig, f"price_{kind}")(q, u)
with c.case("unknown kind"), c.raises(ValueError):
    m.price("vip", 1, 1)
tree = ast.parse((c.ws / "pricing.py").read_text())
fns = {n.name: n for n in tree.body if isinstance(n, ast.FunctionDef)}
for kind in ("retail", "wholesale", "staff"):
    with c.case(f"price_{kind} is a one-line wrapper"):
        body = [s for s in fns[f"price_{kind}"].body if not (isinstance(s, ast.Expr) and isinstance(getattr(s, "value", None), ast.Constant))]
        assert len(body) == 1 and isinstance(body[0], ast.Return), "body is not a single return"
        assert any(isinstance(n, ast.Name) and n.id == "price" for n in ast.walk(body[0])), "does not call price"
with c.case("no copied if-chains"):
    ifs = sum(isinstance(n, ast.If) for n in ast.walk(tree))
    assert ifs <= 4, f"{ifs} if statements; tiers should live in data"
c.finish()
