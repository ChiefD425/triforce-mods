"""Helpers for a task's check.py. A check loads the agent's code from a workspace, runs named cases,
and prints one JSON line {"passed", "total", "failed"}; exit 0 only if every case passed."""
import contextlib, importlib.util, json, pathlib, sys


class _Broken:
    """Stands in for a module that failed to load, so every case fails instead of the whole check."""

    def __init__(self, err):
        self._err = err

    def __getattr__(self, name):
        raise ImportError(f"module failed to load: {self._err}")


class Checks:
    def __init__(self, workspace):
        self.ws = pathlib.Path(workspace).resolve()
        self.cases = []
        sys.path.insert(0, str(self.ws))

    def load(self, rel, name=None):
        p = self.ws / rel
        try:
            spec = importlib.util.spec_from_file_location(name or p.stem, p)
            mod = importlib.util.module_from_spec(spec)
            sys.modules[spec.name] = mod
            spec.loader.exec_module(mod)
            return mod
        except BaseException as e:  # a broken submission must not stop the other cases
            return _Broken(f"{type(e).__name__}: {e}")

    @contextlib.contextmanager
    def case(self, name):
        try:
            yield
            self.cases.append((name, True, ""))
        except Exception as e:
            self.cases.append((name, False, f"{type(e).__name__}: {e}"[:200]))

    @contextlib.contextmanager
    def raises(self, exc=ValueError):
        try:
            yield
        except exc:
            return
        except Exception as e:
            raise AssertionError(f"expected {exc.__name__}, got {type(e).__name__}: {e}") from e
        raise AssertionError(f"expected {exc.__name__}, nothing raised")

    def finish(self):
        passed = sum(1 for _, ok, _ in self.cases if ok)
        failed = [[n, m] for n, ok, m in self.cases if not ok][:8]
        print(json.dumps({"passed": passed, "total": len(self.cases), "failed": failed}))
        sys.exit(0 if self.cases and passed == len(self.cases) else 1)
