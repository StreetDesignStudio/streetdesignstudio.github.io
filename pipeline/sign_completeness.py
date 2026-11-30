"""Connect exact sign artwork and audit every published source record.

A modified sign may use an exact matching native preview, never its base sign's
face. Source-only callouts remain searchable with their missing artwork stated.
"""
import json
from collections import defaultdict
from hashlib import sha256
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urlsplit

import sign_names


def attach_native_faces(rows):
    from cad_sign_catalog import designation_key
    records = {r['id']: r for r in sign_names.catalog()}
    keep = sign_names.keepers()
    names = sign_names.all_names()
    canonical = {designation_key(name): rid for rid, name in names.items()}
    aliases = defaultdict(set)
    for rec in records.values():
        keeper = keep[rec['id']]
        for alias in [rec['code'], *rec.get('aliases', []), names[keeper]]:
            aliases[designation_key(alias)].add(keeper)
    for row in rows:
        if row['official']:
            row['faceStatus'] = 'Issued reference'
            continue
        if row['art'] or row['faces']:
            row['faceStatus'] = 'Source artwork'
            continue
        candidates = set()
        for alias in [row['key'], *row['aliases']]:
            candidates.update(aliases.get(designation_key(alias), set()))
        exact = canonical.get(designation_key(row['code']))
        if exact:
            candidates = {exact}
        candidates = {rid for rid in candidates if records[rid].get('preview')}
        if len(candidates) == 1:
            rec = records[next(iter(candidates))]
            row['art'].append(dict(image=rec['preview'], code=row['code'],
                                   drawing=rec['sourceDrawing'], cadRecord=rec['id'],
                                   sourceKind='Exact native sign preview'))
            row['faceStatus'] = 'Source artwork'
        else:
            row['faceStatus'] = 'Source callout only'
            if candidates:
                row['faceCandidates'] = sorted(candidates)
    return rows


def finish(root, lookup, public=Path('public')):
    """Publish exact anchor previews and a source-to-site completeness receipt."""
    from lxml import html
    root, public = Path(root), Path(public)
    data = public / 'data'
    plans = json.loads((data / 'plan-signs.json').read_text())
    index = json.loads((data / 'signs-index.json').read_text())
    previews = json.loads((data / 'previews.json').read_text())
    from sign_releases import release_previews
    previews.update(release_previews())
    chart = html.fragment_fromstring((root / 'signs/index.md').read_text(), create_parent=True)
    cards = chart.xpath('.//a[contains(concat(" ", normalize-space(@class), " "), " scard ")]')
    failures = []
    source_only = []
    for row in plans:
        images = list(dict.fromkeys(a['image'] for a in [*row['art'], *row['faces']]))
        if '#' in row['url']:
            # An empty exact entry intentionally blocks a misleading base-page fallback.
            previews[row['url']] = dict(t=row['code'], i=images[:4], exact=True)
        if row.get('faceStatus') == 'Source callout only' and not row.get('folded'):
            source_only.append(dict(code=row['code'], url=row['url'],
                                    sources=[d['source'] for d in row['drawings']],
                                    evidence=[dict(source=d['source'], handles=g.get('handles', []))
                                              for d in row['drawings'] for g in d.get('evidence', [])]))
    withdrawn = set(json.loads(Path('data/ca_deleted_signs.json').read_text())['codes'])
    expected = {r['code'].upper(): r for r in json.loads(Path('data/signs/signs.json').read_text())
                if r['code'] not in withdrawn}
    releases = json.loads(Path('data/reference/fhwa-layouts-5-6.json').read_text())
    expected.update({r['code'].upper(): r for r in releases if r['code'] not in withdrawn})
    for code in expected:
        if code not in index:
            failures.append('Source sign absent from published index: ' + code)
    hrefs = {unescape(a.get('href')) for a in cards}
    for code, rec in index.items():
        path = root / (rec['url'].strip('/') + '.md')
        if not path.is_file():
            failures.append('Sign page missing: ' + code + ' ' + rec['url'])
        if rec['url'] not in hrefs and code != 'R2-1':
            failures.append('Sign absent from chart: ' + code)
        hits = lookup.get(code, [])
        if not any(url.split('#')[0] == rec['url'] for _, url in hits):
            failures.append('Sign code absent from lookup: ' + code)
    unresolved_urls = {r['url'] for r in source_only}
    assets = set()
    blank_cards = []
    for card in cards:
        imgs = card.xpath('.//img[@src]')
        if not imgs:
            blank_cards.append(dict(code=card.get('data-code'), url=card.get('href')))
            if card.get('href') not in unresolved_urls:
                failures.append('Available sign has no chart face: ' + str(card.get('data-code')))
        for img in imgs:
            assets.add(unquote(urlsplit(img.get('src')).path).lstrip('/'))
    for asset in sorted(assets):
        path = public / asset
        if not path.is_file() or not path.stat().st_size:
            failures.append('Sign artwork missing: ' + asset)
    options_file = data / 'sign-block-options.json'
    options = json.loads(options_file.read_text()) if options_file.is_file() else []
    for rec in options:
        for key, base in [('preview', public), ('file', public/'downloads/sign-blocks')]:
            value = rec.get(key)
            if not value or not (base / unquote(value).lstrip('/')).is_file():
                failures.append('CAD ' + key + ' missing: ' + rec['id'])
        native = public / 'downloads/sign-blocks' / rec['file']
        if native.is_file():
            payload = native.read_bytes()
            if len(payload) != rec['bytes'] or sha256(payload).hexdigest() != rec['sha256']:
                failures.append('Native download checksum differs: ' + rec['id'])
    selectable = set(chart.xpath('.//input[@data-cart-select]/@data-cart-select'))
    for rec in options:
        if rec['id'] not in selectable:
            failures.append('Native variant unavailable from chart: ' + rec['blockName'])
    from fhwa_inventory import audit as audit_fhwa_inventory
    fhwa_inventory = audit_fhwa_inventory(index, lookup)
    failures.extend(fhwa_inventory['failures'])
    receipt = dict(sourceSigns=len(expected), publishedSigns=len(index), chartCards=len(cards),
                   chartArtworkFiles=len(assets), nativeSignOptions=len(options),
                   directlySelectableNativeSigns=len(selectable),
                   sourceOnlyCallouts=source_only, cardsWithoutExactFace=blank_cards,
                   failures=sorted(set(failures)),
                   fhwaInventory=fhwa_inventory,
                   sourceCatalogSha256=sha256(Path('data/signs/signs.json').read_bytes()).hexdigest())
    (data / 'previews.json').write_text(json.dumps(previews, ensure_ascii=False, separators=(',', ':')))
    (data / 'sign-completeness.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2)+'\n')
    if failures:
        raise ValueError('Sign completeness audit failed:\n' + '\n'.join(sorted(set(failures))[:40]))
    print(f'Sign completeness: {len(index)} issued references, {len(cards)} chart cards, '
          f'{len(options)} native options; {len(source_only)} source-only callouts explicitly recorded.')
    return receipt
