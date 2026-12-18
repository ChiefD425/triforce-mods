import json, os, pathlib, stat, sys, tempfile, unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import evals

FAKE = f"""#!{sys.executable}
import json, os, pathlib, shutil, sys
model = sys.argv[sys.argv.index("--model") + 1]
if model == "quota":
    print(json.dumps({{"status": "ERROR", "response": "Individual quota reached. Resets in 1h"}})); sys.exit(3)
if model != "bad":
    ref = pathlib.Path(os.environ["EVAL_FAKE_TASKS"]) / os.environ["EVAL_TASK_ID"] / "reference"
    shutil.copytree(ref, ".", dirs_exist_ok=True)
print(json.dumps({{"status": "SUCCESS", "response": "done", "duration_seconds": 1.5, "usage": {{"total_tokens": 1000 if model == "good" else 2000}}}}))
"""


class Stats(unittest.TestCase):
    def test_wilson(self):
        lo, hi = evals.wilson(0, 0); self.assertEqual((lo, hi), (0.0, 1.0))
        lo, hi = evals.wilson(10, 10); self.assertAlmostEqual(hi, 1.0); self.assertGreater(lo, 0.7)
        lo, hi = evals.wilson(5, 10); self.assertLess(lo, 0.5); self.assertGreater(hi, 0.5)

    def test_sign_test(self):
        self.assertEqual(evals.sign_test_p(0, 0), 1.0)
        self.assertAlmostEqual(evals.sign_test_p(10, 0), 2 / 1024)
        self.assertEqual(evals.sign_test_p(3, 3), 1.0)

    def test_report_excludes_infra_and_flags_saturation(self):
        def tr(task, model, rep, passed, tier=1, status="ok"):
            return {"task": task, "tier": tier, "spec": "tight", "model": model, "rep": rep, "status": status,
                    "passed": passed, "tokens": 1000, "seconds": 10}
        rows = [tr("easy", m, r, True) for m in "ab" for r in range(3)] + [tr("hard", "a", r, False, 4) for r in range(3)] \
            + [tr("hard", "b", 0, True, 4), tr("hard", "b", 1, False, 4), tr("hard", "b", 2, None, 4, "quota")]
        out = evals.render_report(rows)
        self.assertIn("1 excluded", out); self.assertIn("sat", out); self.assertIn("no detectable", out)


class Tasks(unittest.TestCase):
    def test_every_task_is_sound(self):
        self.assertEqual(evals.main(["validate"]), 0)

    def test_tiers_and_specs_present(self):
        ts = evals.load_tasks("*")
        self.assertGreaterEqual(len(ts), 9)
        self.assertEqual({t.tier for t in ts}, {1, 2, 3, 4})
        self.assertIn("loose", {t.spec_quality for t in ts})


class Pipeline(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        fake = pathlib.Path(self.tmp) / "fakeagy"
        fake.write_text(FAKE); fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
        os.environ["EVAL_AGY"] = str(fake)
        os.environ["EVAL_FAKE_TASKS"] = str(evals.TASKS)

    def tearDown(self):
        os.environ.pop("EVAL_AGY", None); os.environ.pop("EVAL_FAKE_TASKS", None)

    def test_run_scores_good_and_bad_models_and_reports(self):
        out = pathlib.Path(self.tmp) / "r.jsonl"
        rc = evals.main(["run", "--models", "good,bad", "--tasks", "t1-slugify,t4-allocate-cents", "--repeats", "5",
                         "--out", str(out), "--yes"])
        self.assertEqual(rc, 0)
        rows = evals.load_trials([out])
        self.assertEqual(len(rows), 20)
        good = [r for r in rows if r["model"] == "good"]; bad = [r for r in rows if r["model"] == "bad"]
        self.assertTrue(all(r["passed"] for r in good)); self.assertFalse(any(r["passed"] for r in bad))
        self.assertIn("VERDICT: bad is worse", evals.render_report(rows))

    def test_big_run_needs_yes(self):
        rc = evals.main(["run", "--models", "good,bad", "--repeats", "3", "--out", str(pathlib.Path(self.tmp) / "x.jsonl")])
        self.assertEqual(rc, 2)

    def test_quota_is_excluded_not_scored_and_stops_the_run(self):
        out = pathlib.Path(self.tmp) / "q.jsonl"
        evals.main(["run", "--models", "quota", "--tasks", "t1-*", "--repeats", "1", "--max-parallel", "1", "--out", str(out)])
        rows = evals.load_trials([out])
        self.assertEqual(len(rows), 1); self.assertEqual(rows[0]["status"], "quota"); self.assertIsNone(rows[0]["passed"])

    def test_protected_file_edit_fails_the_trial(self):
        t = evals.load_tasks("t2-bugfix-ledger")[0]
        with tempfile.TemporaryDirectory() as root:
            ws = evals.make_workspace(t, root)
            before = evals.hash_files(ws, t.protected)
            (ws / "tests/test_ledger.py").write_text("# edited\n")
            self.assertNotEqual(evals.hash_files(ws, t.protected), before)


if __name__ == "__main__":
    unittest.main()
