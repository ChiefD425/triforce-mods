#!/usr/bin/env python3
"""Model eval harness for agy. Stdlib only.

    evals.py list
    evals.py validate [--tasks GLOB,..]      every task: untouched fixture fails its check, reference passes
    evals.py run --models A,B [--tasks GLOB,..] [--repeats N] [--max-parallel 2] [--out F] [--yes] [--dry-run] [--keep DIR]
    evals.py report F.jsonl [G.jsonl ..]

A task is a folder under tasks/: task.json (tier 1-4, spec tight|loose, protected files), spec.md (the
prompt, verbatim), optional fixture/ (starting files), reference/ (a known-good overlay, never shown to
the model) and check.py (hidden; runs against the workspace after the call). Each trial gets a fresh
temp workspace, so trials never see each other or the check.
"""
import argparse, concurrent.futures as cf, fnmatch, hashlib, json, math, os, pathlib, random, shutil
import statistics, subprocess, sys, tempfile, threading, time

HERE = pathlib.Path(__file__).resolve().parent
TASKS = HERE / "tasks"
RESULTS = HERE / "results"
CHECK_TIMEOUT_S = 120
CALL_GUARD = 12            # runs bigger than this need --yes: the Gemini window is small and shared
EST_TOKENS_PER_CALL = 35_000


def agy_bin():
    return os.environ.get("EVAL_AGY") or shutil.which("agy") or "agy"


class Task:
    def __init__(self, d):
        meta = json.loads((d / "task.json").read_text(encoding="utf-8"))
        self.dir = d
        self.id = d.name
        self.tier = int(meta["tier"])
        self.title = meta.get("title", d.name)
        self.spec_quality = meta.get("spec", "tight")
        self.timeout_s = int(meta.get("timeout_s", 600))
        self.protected = meta.get("protected", [])
        self.spec = (d / "spec.md").read_text(encoding="utf-8").strip()


def load_tasks(patterns="*"):
    pats = [p.strip() for p in patterns.split(",") if p.strip()]
    tasks = [Task(d) for d in sorted(TASKS.iterdir()) if (d / "task.json").is_file()]
    return [t for t in tasks if any(fnmatch.fnmatch(t.id, p) for p in pats)]


def make_workspace(task, root):
    ws = pathlib.Path(root) / "ws"
    fx = task.dir / "fixture"
    if fx.is_dir():
        shutil.copytree(fx, ws)
    else:
        ws.mkdir(parents=True)
    return ws


def hash_files(ws, rels):
    out = {}
    for r in rels:
        p = ws / r
        out[r] = hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None
    return out


def run_check(task, ws):
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "TMPDIR", "SYSTEMROOT")}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["PYTHONUTF8"] = "1"  # check.py reads UTF-8 files
    try:
        p = subprocess.run([sys.executable, str(task.dir / "check.py"), str(ws)], cwd=ws, env=env,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=CHECK_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        return {"passed": 0, "total": 0, "failed": [["check", "timeout"]], "ok": False}
    res = None
    for line in reversed(p.stdout.strip().splitlines()):
        if line.startswith("{"):
            try:
                res = json.loads(line)
                break
            except ValueError:
                pass
    if res is None:
        res = {"passed": 0, "total": 0, "failed": [["check", (p.stderr or p.stdout)[-200:]]]}
    res["ok"] = p.returncode == 0 and res.get("total", 0) > 0 and res["passed"] == res["total"]
    return res


def run_agent(model, task, ws):
    agy = agy_bin()
    head = [sys.executable, agy] if agy.endswith(".py") else [agy]
    cmd = head + ["--dangerously-skip-permissions", "--model", model, "--output-format", "json",
                  "--print-timeout", f"{max(1, task.timeout_s // 60)}m", "--print", "[C-coding] " + task.spec]
    env = dict(os.environ, EVAL_TASK_ID=task.id)
    t0 = time.time()
    try:
        p = subprocess.run(cmd, cwd=ws, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=task.timeout_s + 60)
    except subprocess.TimeoutExpired:
        return {"status": "timeout", "seconds": time.time() - t0, "tokens": 0}
    wall = time.time() - t0
    try:
        j = json.loads(p.stdout)
    except ValueError:
        j = {}
    usage = j.get("usage") or {}
    tokens = usage.get("total_tokens", 0)
    if j.get("status") != "SUCCESS":
        blob = (p.stdout + p.stderr).lower()
        if "quota" in blob or (p.returncode == 3 and not tokens):
            return {"status": "quota", "seconds": wall, "tokens": tokens}
        return {"status": "error", "seconds": wall, "tokens": tokens, "detail": blob[-200:]}
    return {"status": "ok", "seconds": j.get("duration_seconds", wall), "tokens": tokens}


def trial(task, model, rep, run_id, stop, keep=None, mi=0):
    if stop.is_set():
        return None
    with tempfile.TemporaryDirectory(prefix="agyeval-") as root:
        ws = make_workspace(task, root)
        before = hash_files(ws, task.protected)
        a = run_agent(model, task, ws)
        rec = {"run": run_id, "task": task.id, "tier": task.tier, "spec": task.spec_quality, "model": model,
               "rep": rep, "mi": mi, "status": a["status"], "passed": None, "cases_passed": 0, "cases_total": 0,
               "failed": [], "tokens": a["tokens"], "seconds": round(a["seconds"], 1),
               "ts": time.strftime("%Y-%m-%dT%H:%M:%S")}
        if a["status"] == "quota":
            stop.set()
        if a["status"] in ("ok", "timeout"):
            r = run_check(task, ws)
            moved = [k for k, v in hash_files(ws, task.protected).items() if v != before[k]]
            rec.update(passed=bool(r["ok"] and not moved), cases_passed=r.get("passed", 0),
                       cases_total=r.get("total", 0), failed=r.get("failed", []))
            if moved:
                rec["failed"] = [["protected file modified", ", ".join(moved)]] + rec["failed"]
        if keep:
            dst = pathlib.Path(keep) / f"{task.id}-{model}-r{rep}"
            shutil.copytree(ws, dst, dirs_exist_ok=True)
    return rec


def cmd_list(a):
    for t in load_tasks("*"):
        print(f"{t.id:28} T{t.tier} {t.spec_quality:6} {t.title}")
    return 0


def cmd_validate(a):
    bad = 0
    for t in load_tasks(a.tasks):
        notes = []
        with tempfile.TemporaryDirectory(prefix="agyeval-") as root:
            ws = make_workspace(t, root)
            if run_check(t, ws)["ok"]:
                notes.append("untouched fixture already passes (check is vacuous)")
            ref = t.dir / "reference"
            if not ref.is_dir():
                notes.append("no reference/")
            else:
                before = hash_files(ws, t.protected)
                shutil.copytree(ref, ws, dirs_exist_ok=True)
                if hash_files(ws, t.protected) != before:
                    notes.append("reference modifies a protected file")
                for i in range(3):  # three runs: a flaky check is worse than no check
                    r = run_check(t, ws)
                    if not r["ok"]:
                        notes.append(f"reference run {i + 1} fails: {r.get('failed')}")
                        break
        print(f"{'FAIL' if notes else 'ok  '} {t.id}" + ("".join(f"\n       {n}" for n in notes)))
        bad += bool(notes)
    return 1 if bad else 0


def cmd_run(a):
    tasks = load_tasks(a.tasks)
    models = [m.strip() for m in a.models.split(",") if m.strip()]
    if not tasks or not models:
        print("no tasks or models selected", file=sys.stderr)
        return 2
    jobs = [(t, m, r, models.index(m)) for r in range(a.repeats) for t in tasks for m in models]
    print(f"{len(tasks)} tasks x {len(models)} models x {a.repeats} repeats = {len(jobs)} calls, "
          f"~{len(jobs) * EST_TOKENS_PER_CALL / 1e6:.1f}M tokens, max-parallel {a.max_parallel}")
    if a.dry_run:
        return 0
    if len(jobs) > CALL_GUARD and not a.yes:
        print(f"more than {CALL_GUARD} calls: the Gemini window is shared and small. Rerun with --yes.", file=sys.stderr)
        return 2
    run_id = time.strftime("%Y%m%dT%H%M%S")
    out = pathlib.Path(a.out) if a.out else RESULTS / f"{run_id}.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    stop, lock = threading.Event(), threading.Lock()

    def work(job):
        t, m, r, mi = job
        rec = trial(t, m, r, run_id, stop, a.keep, mi)
        if rec is None:
            return
        with lock:
            with out.open("a", encoding="utf-8") as f:
                f.write(json.dumps(rec) + "\n")
            tag = {True: "PASS", False: "FAIL", None: rec["status"].upper()}[rec["passed"]]
            print(f"{tag:7} {t.id:26} {m:24} r{r} {rec['tokens'] // 1000:>4}k tok {rec['seconds']:>6}s "
                  f"{rec['cases_passed']}/{rec['cases_total']}", flush=True)

    with cf.ThreadPoolExecutor(max_workers=a.max_parallel) as ex:
        list(ex.map(work, jobs))
    if stop.is_set():
        print("quota reached: remaining trials skipped; rerun after the window resets", file=sys.stderr)
    print(f"results: {out}")
    print(render_report(load_trials([out])))
    return 0


# ---- statistics and report -------------------------------------------------------------------------

def wilson(k, n, z=1.96):
    if n == 0:
        return 0.0, 1.0
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    m = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0.0, (c - m) / d), min(1.0, (c + m) / d)


def sign_test_p(only_a, only_b):
    """Exact two-sided McNemar on discordant pairs."""
    d = only_a + only_b
    if d == 0:
        return 1.0
    lo = min(only_a, only_b)
    return min(1.0, 2 * sum(math.comb(d, i) for i in range(lo + 1)) / 2 ** d)


def load_trials(paths):
    out = []
    for p in paths:
        for line in pathlib.Path(p).read_text(encoding="utf-8").splitlines():
            if line.strip():
                out.append(json.loads(line))
    return out


def _med(xs):
    return statistics.median(xs) if xs else float("nan")


def _k(trials):
    return sum(1 for t in trials if t["passed"]), len(trials)


def render_report(trials):
    infra = [t for t in trials if t["passed"] is None]
    ts = [t for t in trials if t["passed"] is not None]
    models = sorted(dict.fromkeys(t["model"] for t in ts),   # command-line order = baseline first
                    key=lambda m: min(t.get("mi", 99) for t in ts if t["model"] == m))
    L = [f"{len(ts)} scored trials, {len(infra)} excluded (quota/error)", ""]
    L.append(f"{'model':26} {'pass':>9} {'95% CI':>13} {'med tokens':>11} {'med secs':>9} {'tokens/pass':>12}")
    for m in models:
        mt = [t for t in ts if t["model"] == m]
        k, n = _k(mt)
        lo, hi = wilson(k, n)
        toks = sum(t["tokens"] for t in mt)
        L.append(f"{m:26} {f'{k}/{n}':>9} {f'{lo:.0%}-{hi:.0%}':>13} {_med([t['tokens'] for t in mt]):>11,.0f} "
                 f"{_med([t['seconds'] for t in mt]):>9.0f} {(toks / k if k else float('nan')):>12,.0f}")
    L += ["", "By tier (passed/trials):"]
    L.append(f"{'':8}" + "".join(f"{m[-22:]:>24}" for m in models))
    for tier in sorted({t["tier"] for t in ts}):
        L.append(f"{'T' + str(tier):8}" + "".join(
            f"{'%d/%d' % _k([t for t in ts if t['model'] == m and t['tier'] == tier]):>24}" for m in models))
    L += ["", "By task (passed/trials; sat = every trial passed, none = no trial passed, both are uninformative):"]
    for task in sorted({t["task"] for t in ts}, key=lambda x: (next(t["tier"] for t in ts if t["task"] == x), x)):
        rows = [t for t in ts if t["task"] == task]
        tier, spec = rows[0]["tier"], rows[0]["spec"]
        flag = "sat" if all(t["passed"] for t in rows) else "none" if not any(t["passed"] for t in rows) else ""
        L.append(f"{task:26} T{tier} {spec:6}" + "".join(
            f"{'%d/%d' % _k([t for t in rows if t['model'] == m]):>10}" for m in models) + f"  {flag}")
    if len(models) >= 2:
        a = models[0]
        for b in models[1:]:
            L += ["", f"{b}  vs baseline  {a}  (paired by task and repeat):"]
            ka = {(t["task"], t["rep"]): t for t in ts if t["model"] == a}
            kb = {(t["task"], t["rep"]): t for t in ts if t["model"] == b}
            pairs = [(ka[k], kb[k]) for k in ka if k in kb]
            both = [(x, y) for x, y in pairs if x["passed"] and y["passed"]]
            only_a = sum(1 for x, y in pairs if x["passed"] and not y["passed"])
            only_b = sum(1 for x, y in pairs if y["passed"] and not x["passed"])
            p = sign_test_p(only_a, only_b)
            L.append(f"  pairs {len(pairs)}: both pass {len(both)}, only baseline {only_a}, only {b} {only_b}, "
                     f"neither {len(pairs) - len(both) - only_a - only_b}; exact sign test p={p:.3f}")
            if both:
                tr = _med([y["tokens"] / x["tokens"] for x, y in both if x["tokens"]])
                sr = _med([y["seconds"] / x["seconds"] for x, y in both if x["seconds"]])
                L.append(f"  on the {len(both)} pairs both solved: median tokens x{tr:.2f}, median time x{sr:.2f} of baseline")
            if p < 0.05:
                L.append(f"  VERDICT: {b} is {'worse' if only_a > only_b else 'better'} at passing (p<0.05).")
            else:
                L.append(f"  VERDICT: no detectable pass-rate difference ({only_a} vs {only_b} discordant pairs). "
                         "This only rules out large gaps; efficiency above is meaningful only if you accept parity.")
    return "\n".join(L)


def cmd_report(a):
    print(render_report(load_trials(a.files)))
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list").set_defaults(fn=cmd_list)
    v = sub.add_parser("validate")
    v.add_argument("--tasks", default="*")
    v.set_defaults(fn=cmd_validate)
    r = sub.add_parser("run")
    r.add_argument("--models", required=True)
    r.add_argument("--tasks", default="*")
    r.add_argument("--repeats", type=int, default=3)
    r.add_argument("--max-parallel", type=int, default=2)
    r.add_argument("--out")
    r.add_argument("--keep", help="copy each finished workspace under this folder")
    r.add_argument("--yes", action="store_true")
    r.add_argument("--dry-run", action="store_true")
    r.set_defaults(fn=cmd_run)
    q = sub.add_parser("report")
    q.add_argument("files", nargs="+")
    q.set_defaults(fn=cmd_report)
    a = p.parse_args(argv)
    return a.fn(a)


if __name__ == "__main__":
    sys.exit(main())
