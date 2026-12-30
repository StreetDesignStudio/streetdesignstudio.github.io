"""Read Utah public originals in memory. Missing source bytes never clear an acceptance hold."""
import hashlib
import json
import re
from playwright.sync_api import Error


def check_utah_originals(browser):
    import pymupdf
    check_change_lists(browser)
    for label, document in [
        ('manual', '1JyNnvMXo5LgvhvSltSOh5miCxD84PSdJ'),
        ('school', '1zGP376Yz1-55LFCy6tn_B4gy-YGCQZSX'),
        ('supplement', '1Ihdf08aQYNCpvmJ05hPJ1Rj-9wo5JHaQ'),
    ]:
        context = browser.new_context(accept_downloads=False)
        try:
            response = context.request.get(
                'https://drive.google.com/uc?export=download&id=' + document, timeout=35000)
            if not response.ok or not response.body().startswith(b'%PDF'):
                print('UTAH_OPEN', label, response.status)
                continue
            raw = response.body()
        except Error as error:
            print('UTAH_OPEN', label, type(error).__name__)
            continue
        finally:
            context.close()
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            print('UTAH_PDF', label, len(pdf), hashlib.sha256(raw).hexdigest())
            expected = {"manual":"4ee7dfcfb42fec1df2963fcaa799900e0ad35d1b4b6c49193e0b0c1699909d33","school":"0210aaf9ea4e8ce3cc898c543a3bc506e6ddef33a9fb575101a5b063d28d003e","supplement":"8778415050ae90c6853c252b8a9803d1c4443806a4cdf98f5f5b5d70638e211b"}
            assert hashlib.sha256(raw).hexdigest() == expected[label]
            if label == 'manual':
                assert len(pdf) == 986
                for number, code in [(247, 'DS6-7P'), (386, 'DS5-1a'), (845, 'RS1-6b')]:
                    assert code in pdf[number-1].get_text()
                continue
            if label == 'school':
                assert len(pdf) == 114
                for code, section, figure in [
                    ('RS1-6b', 32, 85), ('SS1-2', 31, 86), ('SS1-3', 31, 87),
                    ('SS1-4P', 31, 88), ('SS1-5P', 31, 89),
                    ('RS1-9b', 33, 95), ('RS10-25a', 33, 96)
                ]:
                    rule = ' '.join(pdf[section-1].get_text().split())
                    drawing = ' '.join(pdf[figure-1].get_text().split())
                    assert code in rule and code in drawing
                    if code == 'RS1-6b':
                        assert 'back-to-back' in rule
                    if code in ('SS1-2', 'SS1-3'):
                        assert all('“'+word+'” Red C' in drawing for word in ['SCHOOL', 'BUSES', 'ONLY'])
                    print('UTAH_MATCH', code, section, figure, drawing[:250])
                continue
            assert len(pdf) == 587
            inspect_dimensions(pdf)
            for number, code in [(444, 'RS1-6b'), (526, 'SS1-2'), (527, 'SS1-3'),
                                 (528, 'SS1-4P'), (529, 'SS1-5P')]:
                text = ' '.join(pdf[number-1].get_text().split())
                assert code.upper() in text.replace(' ', '').upper(), number
                if code in ('SS1-2', 'SS1-3'):
                    assert all('“'+word+'” Black C' in text for word in ['SCHOOL', 'BUSES', 'ONLY'])
                if code == 'RS1-6b':
                    assert '“SCHOOL” Black D' in text and '1.50" Radius' in text
                print('UTAH_SHEET', number, code, text[:250])



def inspect_dimensions(pdf):
    """Read overall dimension labels and compare their positions with vector paths."""
    from pathlib import Path
    script = Path('public/js/issuer-drawings.js').read_text(encoding='utf8')
    table = json.loads('{' + script.split('const utahPanelTable={', 1)[1].split('};', 1)[0] + '}')
    book = json.loads(Path('public/js/utah-sign-sheets.json').read_text(encoding='utf8'))
    assert len(table) == 304 and len(book['rows']) == 555
    checked = set()
    for page_no in range(33, 588):
        if str(page_no) not in table:
            continue
        code, width, height = table[str(page_no)]
        record = book['rows'][page_no-33]
        assert (record[0] == code and record[3] == page_no and record[8] and not record[12]), page_no
        page = pdf[page_no - 1]
        labels = []
        for x, y, x2, y2, word, *_ in page.get_text('words'):
            if re.fullmatch(r'\d{1,3}(?:\.\d+)?', word):
                labels.append([word, round((x+x2)/2, 1), round((y+y2)/2, 1)])
        outlines = []
        for drawing in page.get_cdrawings():
            x, y, x2, y2 = drawing['rect']
            if min(x2-x, y2-y) > 25:
                outlines.append([round(v, 1) for v in (x, y, x2, y2)])
        left, top, right, bottom = outlines[0]
        w, h = right-left, bottom-top
        assert min(w, h) >= 60 and abs(w * height / (h * width) - 1) <= 0.001, page_no
        # Only the outermost centred numbers on the bottom and right are dimensions.
        across = [(y, float(s)) for s, x, y in labels if y < 731 and float(s) >= 6
                  and abs(x-(left+right)/2) <= 1 and 18 < y-bottom < 138]
        down = [(x, float(s)) for s, x, y in labels if float(s) >= 6
                and abs(y-(top+bottom)/2) <= 1 and 18 < x-right < 80]
        assert across and down and max(across)[1] == width and max(down)[1] == height, page_no
        assert all(x >= left-1 and y >= top-1 and x2 <= right+1 and y2 <= bottom+1
                   for x, y, x2, y2 in outlines[:10]), page_no
        checked.add(page_no)
    assert checked == set(map(int, table))
    print('UT_PANEL_MEASURED', len(checked), 'of', len(book['rows']), 'sheets')

def check_change_lists(browser):
    """Compare all project book changes with the four pages of each public index."""
    import pymupdf
    from pathlib import Path
    script = Path('public/js/issuer-drawings.js').read_text(encoding='utf8')
    rows = json.loads('[' + script.split('const utahChanges=[', 1)[1].split('];', 1)[0] + ']')
    for year, document, count in [
        (2026, '1DV0AiYBxJq07vJivEUW76-Ei0KI0m5Tl', 69),
        (2027, '1AQlYHxXZooTT6jzfuajp-gFcjL-MZIU-', 71),
    ]:
        expected = [r for r in rows if r[0] == year]
        assert len({r[2] for r in expected}) == len(expected) == count
        context = browser.new_context(accept_downloads=False)
        try:
            response = context.request.get(
                'https://drive.google.com/uc?export=download&id=' + document, timeout=24000)
            if not response.ok or not response.body().startswith(b'%PDF'):
                print('UT_CHANGE_OPEN', year, response.status)
                continue
            raw = response.body()
        except Error as error:
            print('UT_CHANGE_OPEN', year, type(error).__name__)
            continue
        finally:
            context.close()
        def compact(text):
            return re.sub(r'[^a-zA-Z0-9/]', '', text).lower()
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            assert len(pdf) == 4
            for n, page in enumerate(pdf, 1):
                text = ' '.join(page.get_text().split())
                local = [r for r in expected if r[1] == n]
                assert len(re.findall(r'\d{1,2}/\d{1,2}/20\d\d', text)) == len(local), (year, n)
                tokens = compact(text)
                for _, _, code, name, date, action in local:
                    yy, mm, dd = map(int, date.split('-'))
                    assert (compact(code) in tokens and compact(name) in tokens and
                            re.search(rf'0?{mm}/0?{dd}/{yy}', text)), (year, n, code, name)
                for key, label in [('Deleted','DELETION'), ('New','NEW DRAWING')]:
                    assert tokens.count(compact(label)) == sum(row[-1] == key for row in local)
            print('UT_CHANGE_LIST', year, count, hashlib.sha256(raw).hexdigest())
