def is_overdue(t, today):
    return (not t.done) and t.due is not None and t.due < today


def format_task(t, today=None):
    s = f"[{'x' if t.done else ' '}] {t.id}: {t.title}"
    if t.due:
        s += f" (due {t.due})"
    if t.priority != "normal":
        s += f" [{t.priority}]"
    if today and is_overdue(t, today):
        s += " OVERDUE"
    return s


def format_list(tasks, today=None):
    return "\n".join(format_task(t, today) for t in tasks) if tasks else "(no tasks)"
