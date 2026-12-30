"""Check Washington speed and turn sheets in the chapter and complete book."""
from hashlib import sha256
import re
from urllib.error import URLError
from urllib.request import urlopen


def verify_washington():
    import pymupdf
    for url, offset in [
        ('https://wsdot.wa.gov/publications/manuals/fulltext/M55-05/SeriesR.pdf', 0),
        ('https://www.wsdot.wa.gov/publications/manuals/fulltext/M55-05/Signfab.pdf', 328),
    ]:
        try:
            with urlopen(url, timeout=35) as response:
                raw = response.read(140000001)
        except (URLError, OSError) as exc:
            print('WA_SOURCE_OPEN', url, type(exc).__name__)
            continue
        if not raw.startswith(b'%PDF') or len(raw) > 140000000:
            print('WA_SOURCE_OPEN', url, 'format')
            continue
        with pymupdf.open(stream=raw, filetype='pdf') as pdf:
            print('WA_SERIES', url, len(pdf), sha256(raw).hexdigest())
            if offset:
                assert sha256(raw).hexdigest() == '8e1f74622ae3bdc86884861db60c30d932f5aafb0b3a6b07bed42f838426d205'
                collect_tables(pdf)
            for index, labels in [(12, ('R2-1',)), (24, ('R3-6L', 'R3-6R')), (26, ('R3-7L', 'R3-7R'))]:
                page = pdf[offset+index-1]
                text = page.get_text()
                print('WA_SHEET', offset+index, ' '.join(text.split())[:430])
                if index == 24:
                    flat = ' '.join(text.split())
                    assert 'A B C D E 30 36 1/2 3/4 3 7/8 DIMENSIONS (INCHES)' in flat
                    assert 'F G H J K L M N 3 1/2 14 1/4 16 3/8 8 7/8 11 1/4 1 7/8 5 5/8 14 1/2' in flat
                    assert 'SEE STANDARD HIGHWAY SIGN MANUAL FOR ARROW DETAILS' in flat
                if index == 12:
                    # The 30 × 36 row is stored in reverse order in both PDFs.
                    # Reconstruct by column position, allowing for stacked fractions.
                    from bisect import bisect_right
                    rows = []
                    for y in [598, 616, 634]:
                        cells = [[] for _ in range(9)]
                        for x, top, _, _, token, *_ in sorted(page.get_text('words')):
                            if abs(top-y) < 3:
                                cells[bisect_right([180, 216, 250, 290, 325, 362, 397, 432], x)].append(token)
                        rows.append([' '.join(cell) for cell in cells])
                    print('WA_R2_DIMENSIONS', offset+index, rows)
                    assert rows == [["30","36","1/2","3/4","4","5E","3","12E","1 7/8"],["36","48","5/8","7/8","6","6E","5","14E","2 1/4"],["48","60","3/4","1 1/4","8","8E","6","16E","3"]], rows
                    print('WA_SPEED_POSITIONS', [(round(x),round(y),word[:36]) for x,y,_,_,word,*_ in page.get_text('words')][:80])
                assert all(code in re.sub(r'\s+', '', text) for code in labels), (offset+index, labels)
                assert '12/25' in text

def collect_tables(pdf):
    """Collect complete geometric rows only. Unknown letters, notes or unit ambiguity go to review."""
    import statistics
    import json
    from pathlib import Path
    reader = Path('public/js/issuer-drawings.js').read_text(encoding='utf8')
    expected = json.loads(reader.split('const waSheetRows=',1)[1].split(';\n',1)[0])
    layouts = json.loads(reader.split('const waLayoutNotes=', 1)[1].split(';\n', 1)[0])
    measured = json.loads(reader.split('const waMeasured=',1)[1].split(';\n',1)[0])
    assert len(measured) == 193
    assert sum(len(t[2]) for t in measured.values()) == 294
    assert sum(len(t[2])*len(t[1]) for t in measured.values()) == 2486
    checked = set()
    assert len(layouts) == 27
    assert sum(len(row[2]) for row in layouts.values()) == 31
    assert sum(len(row[1])*len(row[2]) for row in layouts.values()) == 298
    by_page = {row[0]: code for code, row in layouts.items()}
    assert len(by_page) == len(layouts)
    # Compare the primary grid by position. Six continuations follow a second
    # header and are transcribed from the same page, separately from the grid.
    splits = {363: 8, 502: 11, 503: 9, 504: 8, 540: 7, 584: 8}
    matched = set()
    assert len(expected) == 39
    assert sum(len(row[2]) for row in expected.values()) == 68
    assert sum(len(row[1])*len(row[2]) for row in expected.values()) == 457
    selected = {row[0]: code for code,row in expected.items()}
    assert len(selected) == len(expected)
    verified = set()
    n = 0
    for number, page in enumerate(pdf, 1):
        words = page.get_text('words')
        centers = [(0.5*(x+x2), 0.5*(y+y2), word) for x,y,x2,y2,word,*_ in words]
        for x, y, token in centers:
            if token != 'A' or y < 350:
                continue
            header = sorted((cx, text) for cx,cy,text in centers if abs(cy-y) < 2.2)
            letters = ''.join(t for _,t in header)
            if len(header) < 5 or not 'ABCDEFGHJKLMNPRSTUVWXYZ'.startswith(letters) or len(header) != len(letters):
                continue
            pitch = statistics.median(r[0]-l[0] for l,r in zip(header,header[1:]))
            if not 12 < pitch < 90 or any(abs((r[0]-l[0])/pitch-1) > .15 for l,r in zip(header,header[1:])):
                continue
            if not any(t.startswith('DIMENSIONS') and 0 < y-cy < 55 for _,cy,t in centers):
                continue
            rows = []
            for cx,cy,word in sorted(centers,key=lambda t:t[1]):
                if abs(cx-x) > pitch*.34 or not 7 < cy-y < 155 or not re.fullmatch(r'\d{1,3}',word):
                    continue
                if not 6 <= int(word) <= 300:
                    continue
                cells = [[] for _ in header]
                for u,v,t in sorted(centers):
                    if abs(v-cy)>2.1:
                        continue
                    delta=(u-x)/pitch
                    col=round(delta)
                    if not 0<=col<len(header) or abs(delta-col)>.44:
                        cells=[]
                        break
                    cells[col].append(t)
                values=[' '.join(c) for c in cells]
                if not values or any(not re.fullmatch(r'(?:\d+ )?\d+(?:/\d+|\.\d+)?[BCDEF]?',v) for v in values):
                    continue
                rows.append(values)
            if rows:
                # Keep source text with every candidate. Some pages share several
                # legends or measurements, and some have secondary tables.
                content = ' '.join(page.get_text().split())
                if str(number) in measured:
                    code, key, values, title, spacing, hold = measured[str(number)]
                    assert number not in checked and ' '+code+' ' in ' '+content+' ', number
                    assert content.count('DIMENSIONS (INCHES)') == 1 and key == letters and values == rows
                    assert all(len(r) == len(key) for r in values)
                    flags = []
                    if re.search('REDUCED? LETTER SPACING', content):
                        flags.append('reduce')
                    if 'INCREASE LETTER SPACING' in content:
                        flags.append('increase')
                    assert spacing == '+'.join(flags), code
                    odd = any(re.search(r'(?:^| )(?:1/12|3/2|6/2)
                    code = by_page[number]
                    _, key, cells, *_ = layouts[code]
                    ncols = splits.get(number, len(key))
                    if letters == key[:ncols] and rows == [r[:ncols] for r in cells]:
                        assert code in content and 'DIMENSIONS (INCHES)' in content, code
                        assert ' '.join(list(letters)+[v for r in rows for v in r]) in content, code
                        if number in splits:
                            assert len(cells) == 1
                            assert ' '.join(list(key[ncols:])+cells[0][ncols:]) in content, code
                        if number == 665:
                            assert all(label in content for label in ('W7-4DP', 'W7-4EP', 'W7-4FP'))
                        matched.add(number)
                if number in selected:
                    code = selected[number]
                    _, header, values, title, spacing, work_zone = expected[code]
                    assert number not in verified and ' '+code+' ' in ' '+content+' ', code
                    assert header == letters and rows == values, code
                    assert 'DIMENSIONS (INCHES)' in content
                    sequence = ' '.join(list(header)+[v for row in values for v in row])
                    assert sequence in content, code
                    assert ('LETTER SPACING' in content) == bool(spacing)
                    if spacing:
                        assert spacing+' LETTER SPACING' in content, code
                    assert work_zone == ('PERMANENT: BACKGROUND - YELLOW (REFL) WORK ZONE: BACKGROUND - ORANGE (REFL)' in content)
                    verified.add(number)
                print('WA_TABLE_CONTEXT',json.dumps([number,content[:1100]], ensure_ascii=True))
                print('WA_TABLE_SCAN',json.dumps([number,letters,rows],separators=(',',':')))
                n+=1
    assert checked == set(map(int,measured)), set(map(int,measured))-checked
    print('WA_COORDINATES', len(checked), 'sheets, 294 rows, 2486 cells, 28 size warnings')
    assert matched == set(by_page), set(by_page)-matched
    print('WA_EXTRA_LAYOUTS', len(matched), 'pages, 31 rows, 298 cells including continuations')
    assert verified == set(selected), set(selected)-verified
    print('WA_DIMENSIONS_CHECKED', len(verified), 'pages, 68 rows, 457 cells')
    print('WA_TABLES_FOR_REVIEW', n)
,v) for r in values for v in r)
                    following = 'ABCDEFGHJKLMNPRSTUVWXYZ'[len(key)]
                    assert hold == ('fraction' if odd else 'key' if following in content.split() else ''), code
                    if code.startswith('LG-'):
                        assert 'BACK PANEL' in content and 'back panel' in title
                    # Independently reconstruct cells by the actual header centers.
                    for values_row in rows:
                        anchors = [v for u,v,t in centers if t == values_row[0]
                                   and abs(u-header[0][0]) < .34*pitch and 7 < v-y < 155]
                        assert len(anchors) == 1, code
                        for (u, letter), expected_cell in zip(header, values_row, strict=True):
                            parts = sorted((a,t) for a,b,t in centers if abs(a-u)<.49*pitch
                                           and abs(b-anchors[0])<=2.1)
                            assert ' '.join(t for _,t in parts) == expected_cell, (code,letter,parts)
                    checked.add(number)
                if number in by_page:
                    code = by_page[number]
                    _, key, cells, *_ = layouts[code]
                    ncols = splits.get(number, len(key))
                    if letters == key[:ncols] and rows == [r[:ncols] for r in cells]:
                        assert code in content and 'DIMENSIONS (INCHES)' in content, code
                        assert ' '.join(list(letters)+[v for r in rows for v in r]) in content, code
                        if number in splits:
                            assert len(cells) == 1
                            assert ' '.join(list(key[ncols:])+cells[0][ncols:]) in content, code
                        if number == 665:
                            assert all(label in content for label in ('W7-4DP', 'W7-4EP', 'W7-4FP'))
                        matched.add(number)
                if number in selected:
                    code = selected[number]
                    _, header, values, title, spacing, work_zone = expected[code]
                    assert number not in verified and ' '+code+' ' in ' '+content+' ', code
                    assert header == letters and rows == values, code
                    assert 'DIMENSIONS (INCHES)' in content
                    sequence = ' '.join(list(header)+[v for row in values for v in row])
                    assert sequence in content, code
                    assert ('LETTER SPACING' in content) == bool(spacing)
                    if spacing:
                        assert spacing+' LETTER SPACING' in content, code
                    assert work_zone == ('PERMANENT: BACKGROUND - YELLOW (REFL) WORK ZONE: BACKGROUND - ORANGE (REFL)' in content)
                    verified.add(number)
                print('WA_TABLE_CONTEXT',json.dumps([number,content[:1100]], ensure_ascii=True))
                print('WA_TABLE_SCAN',json.dumps([number,letters,rows],separators=(',',':')))
                n+=1
    assert matched == set(by_page), set(by_page)-matched
    print('WA_EXTRA_LAYOUTS', len(matched), 'pages, 31 rows, 298 cells including continuations')
    assert verified == set(selected), set(selected)-verified
    print('WA_DIMENSIONS_CHECKED', len(verified), 'pages, 68 rows, 457 cells')
    print('WA_TABLES_FOR_REVIEW', n)
