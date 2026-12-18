import argparse
import datetime
import re
import sys

from . import store
from .models import Task
from .render import format_list, is_overdue

RANK = {"high": 0, "normal": 1, "low": 2}


def _date(s):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
        raise argparse.ArgumentTypeError(f"invalid date: {s!r} (want YYYY-MM-DD)")
    try:
        datetime.datetime.strptime(s, "%Y-%m-%d")
    except ValueError:
        raise argparse.ArgumentTypeError(f"invalid date: {s!r}")
    return s


def build_parser():
    p = argparse.ArgumentParser(prog="todo")
    p.add_argument("--file", default="todo.json")
    p.add_argument("--today", type=_date, default=None)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add")
    a.add_argument("title")
    a.add_argument("--due", type=_date, default=None)
    a.add_argument("--priority", choices=sorted(RANK), default="normal")
    d = sub.add_parser("done")
    d.add_argument("id", type=int)
    ls = sub.add_parser("list")
    ls.add_argument("--overdue", action="store_true")
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    today = args.today or datetime.date.today().isoformat()
    tasks = store.load(args.file)
    if args.cmd == "add":
        t = Task(id=max((x.id for x in tasks), default=0) + 1, title=args.title, due=args.due, priority=args.priority)
        tasks.append(t)
        store.save(args.file, tasks)
        print(f"added {t.id}")
    elif args.cmd == "done":
        for t in tasks:
            if t.id == args.id:
                t.done = True
                store.save(args.file, tasks)
                print(f"done {t.id}")
                return 0
        print(f"no such task: {args.id}", file=sys.stderr)
        return 1
    else:
        shown = [t for t in tasks if is_overdue(t, today)] if args.overdue else tasks
        shown = sorted(shown, key=lambda t: (0 if is_overdue(t, today) else 1, RANK[t.priority], t.id))
        print(format_list(shown, today))
    return 0
