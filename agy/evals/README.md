# agy model evals

Decides whether one agy model or effort should replace another. One side-by-side on one easy task
(the Helium-for-Hydrogen check of 2026-12-18) showed nothing about hard work, so this suite has tiers,
hidden checks, repeats and a verdict that says when it cannot tell.

```
python3 evals.py list                 # tasks, tier, spec quality
python3 evals.py validate             # every task: untouched fixture fails, reference passes 3 times
python3 evals.py run --models BASELINE,CANDIDATE [--tasks 't3-*,t4-*'] [--repeats 3] --dry-run
python3 evals.py run --models BASELINE,CANDIDATE --repeats 3 --yes      # ~54 calls, ~1.9M tokens for all 9 tasks
python3 evals.py report results/FILE.jsonl [more.jsonl]
python3 -I test_evals.py              # the harness's own tests (no agy needed; a fake agy stands in)
```

The first model in `--models` is the baseline. A run of more than 12 calls needs `--yes` because the Gemini
window is small and shared (see SKILL.md on quota). A quota error stops the run and is excluded from the
scores, not counted as a failure.

## What a task is

`tasks/<id>/`: `task.json` (tier 1-4, `spec` tight or loose, `protected` files the model must not edit),
`spec.md` (the prompt, verbatim), `fixture/` (starting files, optional), `reference/` (a known-good
overlay, never shown to the model) and `check.py` (hidden, runs after the call against a fresh temp
workspace). Every trial gets its own workspace; the check lives outside it.

| Tier | Meaning | Tasks |
|---|---|---|
| 1 | mechanical or one well-specified transform | `t1-duration`, `t1-slugify` |
| 2 | edit existing code: find a second bug, refactor without changing behaviour | `t2-bugfix-ledger`, `t2-refactor-pricing` |
| 3 | implied requirements, several files, loose spec | `t3-cache-ttl-lru`, `t3-todo-due-dates` |
| 4 | concurrency, exact arithmetic, Unicode widths | `t4-token-bucket`, `t4-allocate-cents`, `t4-wrap-wide` |

Checks score named cases (`passed/total` per trial) but a trial passes only if every case passes and no
protected file changed.

## Reading a report

- **Pass rate with a 95% Wilson interval**, per model, per tier, per task. With 3 repeats of 9 tasks a
  model has 27 trials, so only large gaps show.
- **Paired comparison**: trials are paired by task and repeat; the exact sign test uses only the pairs
  where exactly one model passed. "No detectable difference" does not mean "same".
- **Efficiency is compared only on pairs both models solved.** Tokens per pass is shown too. Comparing
  medians over everything rewards a model that gives up early.
- **`sat`** (every trial passed) and **`none`** (no trial passed) tasks cannot tell models apart. If most
  tasks are `sat`, the suite is too easy for this pair: add harder or looser tasks before trusting it.

## Adding a task

1. Write `spec.md`, optional `fixture/`, a `reference/` overlay and a `check.py` using `evalkit.Checks`
   (`with c.case("name"):` blocks; end with `c.finish()`).
2. Give the check cases the spec implies but does not spell out when the task is `loose`; say so in
   `task.json`.
3. `python3 evals.py validate` must pass, then mutation-test the check: break the reference in the way a
   plausible wrong answer would and confirm the check fails. Use exactly representable floats in timing
   checks so a correct strict implementation is not penalised.

## Limits

- Python only, and the checks hidden from the model but not sandboxed: agy runs with
  `--dangerously-skip-permissions` in a temp directory and could read other paths.
- Thread-safety checks are probabilistic: an unsafe implementation can pass by luck. The check runs
  three times during `validate`, but a race can still slip through a single trial.
- It measures finished-code correctness, not review quality (Neon plan reviews are not covered) or
  long-horizon work.
- Results depend on agy's version and the model's quota-time behaviour; keep result files and compare
  only runs made close together.
