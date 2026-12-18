def format_task(t):
    return f"[{'x' if t.done else ' '}] {t.id}: {t.title}"


def format_list(tasks):
    return "\n".join(format_task(t) for t in tasks) if tasks else "(no tasks)"
