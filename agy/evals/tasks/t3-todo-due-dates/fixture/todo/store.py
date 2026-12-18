import json
import os

from .models import Task


def load(path):
    if not os.path.exists(path):
        return []
    with open(path) as f:
        return [Task.from_dict(d) for d in json.load(f)]


def save(path, tasks):
    with open(path, "w") as f:
        json.dump([t.to_dict() for t in tasks], f, indent=2)
