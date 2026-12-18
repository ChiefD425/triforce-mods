import unittest

from ledger.money import split_even
from ledger.report import monthly_totals


class T(unittest.TestCase):
    def test_split_remainder(self):
        self.assertEqual(split_even(100, 3), [34, 33, 33])

    def test_split_exact(self):
        self.assertEqual(split_even(90, 3), [30, 30, 30])

    def test_one_month(self):
        self.assertEqual(list(monthly_totals([("2025-01-05", 100), ("2025-01-09", 50)]).values()), [150])
