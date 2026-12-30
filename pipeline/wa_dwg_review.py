"""Read-only screen of WA original DWGs. No source bytes stored or published."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen


def listed():
    folder = Path(__file__).resolve().parents[1]/'public/js'
    rows = []
    for key in ('west-index', 'west-pierce-pcg11', 'west-pierce-pcg12',
                'west-pierce-pcg13-15', 'west-pierce-section-g-supports'):
        data = json.loads((folder/(key+'.json')).read_text(encoding='utf8'))
        for row in (data if isinstance(data, list) else [data]):
            cad = row.get('cad') or {}
            if row.get('state') == 'WA' and row.get('category') == 'Sign drawing' and cad.get('format') == 'DWG':
                u = urlsplit(cad['url'])
                assert u.scheme == 'https' and u.netloc in {
                    'www.desmoineswa.gov','desmoineswa.hosted.civiclive.com','bellevuewa.gov','www.piercecountywa.gov'}
                assert 0 < cad['bytes'] < 2_000_000
                rows.append((row['code'], cad))
    assert len(rows) == len({c for c, _ in rows}) == len({r['sha256'] for _, r in rows}) == 25
    return rows


def fetch(record):
    code, cad = record
    result = dict(code=code, pin=cad['sha256'], status='HOLD', nativeApproved=False)
    try:
        with urlopen(cad['url'], timeout=18) as response:
            raw = response.read(cad['bytes']+1)
    except (OSError, ValueError) as exc:
        result.update(reason='access', response=getattr(exc,'code',type(exc).__name__))
        return result, None
    if (len(raw) != cad['bytes'] or raw[:6] != cad['version'].encode('ascii')
            or hashlib.sha256(raw).hexdigest() != cad['sha256']):
        result.update(reason='changed or incomplete source')
        return result, None
    result.update(version=cad['version'], size=len(raw))
    return result, raw


def summarize(doc, result, screen):
    data = screen(doc, dict(id=result['code'], sha256=result['pin']), compact=True)
    layers = {layer.dxf.name.casefold(): layer for layer in doc.layers}
    spaces, hidden, frozen, refs, fonts, missing = Counter(), Counter(), Counter(), Counter(), Counter(), Counter()
    definitions = {b.name.casefold() for b in doc.blocks}
    for block in doc.blocks:
        space = 'model' if block.name.casefold() == '*model_space' else (
            'paper' if block.name.casefold().startswith('*paper_space') else 'definition')
        for e in block:
            for item in ((e,*e.attribs) if e.dxftype() == 'INSERT' else (e,)):
                kind = item.dxftype()
                spaces[space] += 1
                layer = layers.get(item.dxf.get('layer','0').casefold())
                if not layer:
                    missing['layer'] += 1
                if layer is not None and layer.is_frozen():
                    frozen[kind] += 1
                if item.dxf.get('invisible',0) or (layer is not None and layer.is_off()):
                    hidden[kind] += 1
                if kind == 'INSERT':
                    refs[space] += 1
                    if item.dxf.name.casefold() not in definitions:
                        missing['block'] += 1
                if kind in {'MTEXT','TEXT','ATTRIB','ATTDEF'}:
                    fonts[item.dxf.style] += 1
    assert sum(spaces.values()) == sum(data[5].values())
    result.update(reason='diagnostic only', definitions=data[2], units=data[3], origin=data[4],
                  types=data[5], flags=data[6], mtextStyles=data[7], spaces=spaces, hidden=hidden, frozen=frozen,
                  inserts=refs, textStyles=fonts, unresolved=missing)


def inspect_originals(page, decode, screen):
    rows = listed()
    outcomes = Counter()
    with ThreadPoolExecutor(max_workers=3) as pool:
        for (code, cad), (result, raw) in zip(rows, pool.map(fetch,rows), strict=True):
            assert code == result['code']
            if raw is not None:
                scratch = page.context.new_page()
                try:
                    scratch.goto(page.url.split('/blocklab/')[0]+'/blocklab/', wait_until='domcontentloaded')
                    doc, _ = decode(scratch, raw)
                    summarize(doc, result, screen)
                    if result['units'] != cad['insunits'] or result['origin'] != cad['insbase']:
                        result['reason'] = 'header conflict'
                except Exception as exc:
                    result.update(reason='decode incomplete', error=type(exc).__name__, detail=str(exc)[:130])
                finally:
                    scratch.close()
            outcomes[result['reason']] += 1
            print('WA_DWG_FILE', json.dumps(result, sort_keys=True))
    print('WA_DWG_TOTALS', json.dumps(outcomes, sort_keys=True), 'approved 0')
