import unittest
from tokenbucket import TokenBucket
class T(unittest.TestCase):
    def test_full_then_empty(self):
        b = TokenBucket(1, 2, clock=lambda: 0.0)
        self.assertTrue(b.try_acquire(2)); self.assertFalse(b.try_acquire())
    def test_refill(self):
        t = [0.0]; b = TokenBucket(10, 5, clock=lambda: t[0]); b.try_acquire(5); t[0] = 0.2
        self.assertTrue(b.try_acquire(2)); self.assertFalse(b.try_acquire())
    def test_invalid(self):
        with self.assertRaises(ValueError): TokenBucket(0, 1)
if __name__ == "__main__":
    unittest.main()
