import os
import subprocess
import sys
import tempfile
import unittest


class T(unittest.TestCase):
    def setUp(self):
        self.path = os.path.join(tempfile.mkdtemp(), "t.json")

    def cli(self, *a):
        return subprocess.run([sys.executable, "-m", "todo", "--file", self.path, *a], capture_output=True, text=True)

    def test_add_and_list(self):
        self.assertEqual(self.cli("add", "milk").stdout.strip(), "added 1")
        self.assertEqual(self.cli("list").stdout.strip(), "[ ] 1: milk")

    def test_done(self):
        self.cli("add", "milk")
        self.cli("done", "1")
        self.assertEqual(self.cli("list").stdout.strip(), "[x] 1: milk")

    def test_missing(self):
        self.assertEqual(self.cli("done", "9").returncode, 1)
