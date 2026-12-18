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

## Results

**2026-12-18, agy 1.6.0, all nine tasks, medium effort, 3 repeats each (81 trials, none excluded).**
Raw trials: [results/2026-12-18-hydrogen-helium-neon.jsonl](results/2026-12-18-hydrogen-helium-neon.jsonl);
`python3 evals.py report` on that file reproduces the tables.

| Model | Passed | 95% CI | Median tokens | Median time | Tokens per pass |
|---|---|---|---|---|---|
| `gemini-4-hydrogen-medium` (baseline) | 27/27 | 88-100% | 29.6k | 38 s | 30.7k |
| `gemini-helium-medium` | 26/27 | 82-99% | 22.6k | 24 s | 24.3k |
| `gemini-4-neon-medium` | 26/27 | 82-99% | 31.6k | 72 s | 34.5k |

By tier every model passed all of T1, T3 and T4 (6/6, 6/6, 9/9); T2 was 6/6 for Hydrogen and 5/6 for the
other two. Paired against Hydrogen, on the 26 pairs both solved:

| | Helium | Neon |
|---|---|---|
| Median tokens | x0.81 | x1.06 |
| Median time | x0.67 | x1.84 |
| Pass-rate verdict | no detectable difference (1 vs 0 discordant pairs, p=1.0) | same |

**What this shows**
- Helium does the same work for about 19% fewer tokens in about a third less time than Hydrogen.
  Neon costs about the same tokens as Hydrogen and takes about 1.8 times as long. Neon's price per token
  is higher ($3 in / $15 out against $1.50 / $7.50), so its cost gap is wider than the tokens suggest.
- On correctness the suite could not separate the three. Eight of nine tasks were `sat` (every trial of
  every model passed), including all three tier 4 tasks.

**What it does not show**
- Not that the models are equal on hard work: the suite was too easy for them. Tight specs turn hard
  problems into transcription. "No detectable difference" here means only that large gaps would have shown.
- The two failures (Neon repeat 1, Helium repeat 2) were both `t2-refactor-pricing`, and both passed every
  behaviour case; they failed only the structural check "at most 4 `if` statements" (they had 6 and 5).
  That limit is my heuristic for "tiers live in data", not a behaviour requirement, so treat those as
  style misses on one task, not evidence about the models.
- 3 repeats of 9 tasks is 27 trials per model at one effort level. Medium effort only; Neon was not tested
  at high, which is where it is meant to be used.

**Consequence for the defaults:** Helium stays the default executor on cost and speed with no measured
loss. The Neon rule (hard tasks and reviews) rests on this suite not testing hard enough, so it is
unchanged rather than confirmed. Next: add loosely specced, many-file and long-horizon tasks until Hydrogen
stops passing everything, then rerun with Neon at high.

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
