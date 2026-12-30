"""Read WSDOT's linked drawings and ZIP directories without opening CAD files."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import re
from urllib.request import urlopen
import zipfile

import pymupdf


BASE = 'https://wsdot.wa.gov/publications/fulltext/Standards/psl/'


def inspect(row):
    code, title, pdf, archive = row[:4]
    report = {'code': code}
    for suffix, name in [('pdf', pdf), ('zip', archive)]:
        assert re.fullmatch(r'(?:TC|tc)-[0-9-]+/[A-Za-z0-9-]+\.' + suffix, name)
        try:
            with urlopen(BASE+name, timeout=25) as response:
                raw = response.read(25_000_001)
            assert len(raw) <= 25_000_000
            report[suffix] = [len(raw), hashlib.sha256(raw).hexdigest()]
            if suffix == 'zip':
                with zipfile.ZipFile(io.BytesIO(raw)) as package:
                    report['files'] = [f.filename for f in package.infolist() if not f.is_dir()]
            else:
                with pymupdf.open(stream=raw, filetype='pdf') as doc:
                    report['pages'] = len(doc)
                    text = ' '.join(doc[0].get_text().split())
                    report['label'] = code.replace('-', '') in re.sub(r'[ -]', '', text.upper())
                    report['date'] = re.findall(r'\d{1,2}-[A-Za-z]{3}-\d{4}', text)[:1]
                    report['topics'] = [line.strip()[:110] for line in doc[0].get_text().splitlines()
                        if re.search('CLOSURE|ALTERNATING|SIDEWALK|TRAFFIC CONTROL PLAN|OPERATION', line)][:5]
                    if code in ('TC232', 'TC950'):
                        report['subject'] = ('CENTER LANE CLOSURE VIA TRAFFIC SPLIT' if code == 'TC232'
                                             else 'CONVENTIONAL BICYCLE LANE CLOSURE') in text
        except Exception as exc:
            report[suffix+'_held'] = type(exc).__name__
    return report


def verify_wsdot_plans():
    root = Path(__file__).resolve().parents[1]
    file = 'public/js/wsdot-work-zones.json'
    plans = json.loads((root / file).read_text())['plans']
    assert len(plans) == len(set(row[0] for row in plans)) == 78
    for i in (2, 3):
        assert len(set(row[i] for row in plans)) == len(plans)
    manifest = json.loads((root / 'data/reference/targeted-release.json').read_text())
    if file not in manifest['changes']:
        return
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(inspect, plans))
    for r in results:
        print('WSDOT_TCP', json.dumps(r))
    for plan, result in zip(plans, results):
        files = result['files']
        assert plan[5:] == [result['pages'], sum(f.lower().endswith('.dwg') for f in files),
                            sum(f.lower().endswith('.dgn') for f in files),
                            *result['pdf'], *result['zip']], result['code']
    assert 'DETOUR BEGINS PRIOR TO CLOSURE POINT' in ' '.join(
        next(r for r in results if r['code'] == 'TC910')['topics'])
    assert all(r.get('subject') for r in results if r['code'] in ('TC232', 'TC950'))
