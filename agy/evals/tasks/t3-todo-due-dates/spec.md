This directory is a small todo CLI package `todo` (python3, stdlib only; run as `python3 -m todo --file DATA.json <command>`). Add due dates and priorities.

- `add TITLE [--due YYYY-MM-DD] [--priority low|normal|high]`: priority defaults to normal. An invalid date or priority makes the command exit with status 2 and a message on stderr (argparse behaviour is fine).
- New global option `--today YYYY-MM-DD` (before the command) sets what "today" is; default is the real current date.
- A task is overdue when it is not done, has a due date, and the due date is before today.
- Rendering a task: `[x] 3: title`, then ` (due YYYY-MM-DD)` if it has a due date, then ` [high]` or ` [low]` (nothing for normal), then ` OVERDUE` if overdue. Example: `[ ] 1: a (due 2025-06-01) [low] OVERDUE`.
- `list` shows tasks sorted: overdue tasks first, then everything else; inside each group by priority high, normal, low; then by id.
- `list --overdue` shows only overdue tasks, sorted the same way.
- Data files written before this change (no due or priority keys) must still load, and saving must not lose their tasks.
- Existing commands and tests must keep working; do not edit `tests/test_cli.py`. You may add new test files under tests/.
