from unittest import TestCase

from common.text import normalize_digits


class NormalizeDigitsTests(TestCase):
    def test_persian_digits(self):
        self.assertEqual(normalize_digits('۰۱۲۳۴۵۶۷۸۹'), '0123456789')

    def test_arabic_digits(self):
        self.assertEqual(normalize_digits('٠١٢٣٤٥٦٧٨٩'), '0123456789')

    def test_mixed_digits(self):
        self.assertEqual(normalize_digits('۱۴۰۵/٠٨/۱۹'), '1405/08/19')

    def test_preserves_other_characters(self):
        self.assertEqual(normalize_digits(' ABC-123 متن '), ' ABC-123 متن ')

    def test_empty_string(self):
        self.assertEqual(normalize_digits(''), '')
