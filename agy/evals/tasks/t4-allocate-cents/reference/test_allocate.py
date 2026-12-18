import unittest
from allocate import allocate
class T(unittest.TestCase):
    def test_basic(self):
        self.assertEqual(allocate(100, [1, 1, 1]), [34, 33, 33])
    def test_negative(self):
        self.assertEqual(allocate(-100, [1, 1, 1]), [-34, -33, -33])
    def test_errors(self):
        with self.assertRaises(ValueError): allocate(5, [])
        with self.assertRaises(TypeError): allocate(5.0, [1])
if __name__ == "__main__":
    unittest.main()
