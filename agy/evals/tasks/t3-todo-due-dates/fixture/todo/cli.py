import argparse
import sys

from . import store
from .models import Task
from .render import format_list


def build_parser():
    p = argparse.ArgumentParser(prog="todo")
    p.add_argument("--file", default="todo.json")
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add")
    a.add_argument("title")
    d = sub.add_parser("done")
    d.add_argument("id", type=int)
    sub.add_parser("list")
    return p


def main(argv=None):
    args = build_parser().parse_args(argv)
    tasks = store.load(args.file)
    if args.cmd == "add":
        t = Task(id=max((x.id for x in tasks), default=0) + 1, title=args.title)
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
        print(format_list(tasks))
    return 0
