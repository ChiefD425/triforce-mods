import unittest
from slugify import slugify
class T(unittest.TestCase):
    def test_basic(self):
        self.assertEqual(slugify("Hello, World!"), "hello-world")
    def test_fold(self):
        self.assertEqual(slugify("Crème Brûlée"), "creme-brulee")
    def test_trunc(self):
        self.assertEqual(slugify("hello world foo", 10), "hello")
        self.assertEqual(slugify("hello world", 3), "hel")
if __name__ == "__main__":
    unittest.main()
