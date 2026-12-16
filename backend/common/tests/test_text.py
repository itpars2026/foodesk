from unittest import TestCase

from common.text import normalize_digits


class NormalizeDigitsTests(TestCase):
    def test_normalize_digits(self):
        for value, expected in (
            ('۰۱۲۳۴۵۶۷۸۹', '0123456789'),
            ('٠١٢٣٤٥٦٧٨٩', '0123456789'),
            ('۱۴۰۵/٠٨/۱۹', '1405/08/19'),
            (' ABC-123 متن ', ' ABC-123 متن '),
            ('', ''),
        ):
            with self.subTest(value=value):
                self.assertEqual(normalize_digits(value), expected)
