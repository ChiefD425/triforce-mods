import unittest
from wrap import wrap
class T(unittest.TestCase):
    def test_basic(self):
        self.assertEqual(wrap("hello world foo", 11), ["hello world", "foo"])
    def test_wide(self):
        self.assertEqual(wrap("日本語のテキスト", 6), ["日本語", "のテキ", "スト"])
    def test_long_word(self):
        self.assertEqual(wrap("abcdefghij kl", 4), ["abcd", "efgh", "ij", "kl"])
if __name__ == "__main__":
    unittest.main()
