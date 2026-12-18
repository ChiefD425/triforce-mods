import unittest
from duration import parse_duration
class T(unittest.TestCase):
    def test_ok(self):
        self.assertEqual(parse_duration("1d2h3m4s"), 93784)
    def test_bad(self):
        for b in ["", "1s1s", "1s2m", "5"]:
            with self.assertRaises(ValueError):
                parse_duration(b)
    def test_units(self):
        self.assertEqual(parse_duration("90s"), 90)
if __name__ == "__main__":
    unittest.main()
