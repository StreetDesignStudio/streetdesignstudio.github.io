"""Protect the TxDOT review against changed inputs and skipped page checks."""
import contextlib
import io
import json
from pipeline import marker_review as markers
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

from pipeline import texas_sheet_review as tx


class TestTexasPages(unittest.TestCase):
    def test_marker_measurements_under_denial(self):
        with patch('urllib.request.urlopen', side_effect=HTTPError('', 403, '', {}, None)), \
                contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(markers.measure_source(), tx.catalog()['bookHashes']['10'])
        receipt = json.loads((tx.ROOT / 'data/phase123/tx-marker-measurements.json').read_bytes())
        receipt['records'][2]['stripes'][0][1][0] *= 2
        with self.assertRaises(AssertionError), contextlib.redirect_stdout(io.StringIO()):
            markers.check_observations(receipt)
        with patch('urllib.request.urlopen', side_effect=HTTPError('', 404, '', {}, None)):
            with self.assertRaises(HTTPError):
                markers.measure_source()

    def test_access_denial_reports_all_sections(self):
        log = io.StringIO()
        with patch.object(tx, 'urlopen', side_effect=HTTPError('', 403, '', {}, None)), contextlib.redirect_stdout(log):
            tx.verify_texas_sheets()
        self.assertEqual(log.getvalue().count('live access BLOCKED'), 13)
        self.assertEqual(log.getvalue().count('TX_LABEL_TOTAL'), 13)
        self.assertIn('TX_SOURCE_ACCESS 0 live', log.getvalue())

    def test_changed_data_fails(self):
        data = tx.catalog()
        evidence = tx.checked_review(data)
        data['rows'][0][0] = 'changed'
        with self.assertRaises(AssertionError):
            tx.checked_review(data)
        with patch.object(tx, 'urlopen', return_value=io.BytesIO(b'%PDF-changed')):
            with self.assertRaisesRegex(AssertionError, 'changed edition'):
                tx.read_section(tx.catalog(), 1, evidence)
        with patch.object(tx, 'urlopen', side_effect=HTTPError('', 404, '', {}, None)):
            with self.assertRaises(HTTPError):
                tx.read_section(tx.catalog(), 12, evidence)

    def test_wrong_page_fails_even_without_live_access(self):
        evidence = tx.checked_review(tx.catalog())
        evidence['12']['pages'][2][1] = '12-2'
        with patch.object(tx, 'checked_review', return_value=evidence), \
                patch.object(tx, 'urlopen', side_effect=HTTPError('', 403, '', {}, None)), \
                contextlib.redirect_stdout(io.StringIO()), self.assertRaises(AssertionError):
            tx.verify_texas_sheets()


if __name__ == '__main__':
    unittest.main()
