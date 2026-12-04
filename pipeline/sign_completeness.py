"""Connect exact sign artwork and audit every published source record.

A modified sign may use an exact matching native preview, never its base sign's
face. Source-only callouts remain searchable as evidence, never as illustrated
products in the primary sign chart.
"""
import json
from collections import defaultdict
from hashlib import sha256
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urlsplit

import sign_names


def missing_card_artwork(cards):
    """A source-only status label does not satisfy the browse artwork gate."""
    return [dict(code=card.get('data-code'), url=card.get('href')) for card in cards
            if not any((image.get('src') or '').strip() for image in card.xpath('.//img[@src]'))]


def coverage_ledger(index, plans, options, cards, verified_native_files=0):
    """Keep source references, native integrity, and unresolved art separate."""
    unresolved = [row for row in plans if row.get('faceStatus') == 'Source callout only']
    blank = missing_card_artwork(cards)
    return dict(
        issued=dict(records=len(index), recordsWithArtworkReference=sum(bool(r.get('svg')) for r in index.values())),
        plan=dict(records=len(plans), issuedReferenceRecords=sum(bool(r.get('official')) for r in plans),
                  sourceArtworkRecords=sum(bool(r.get('art') or r.get('faces')) for r in plans if not r.get('official')),
                  unresolvedSourceCallouts=len(unresolved)),
        native=dict(options=len(options), optionsWithPreviewReference=sum(bool(r.get('preview')) for r in options),
                    checksumVerifiedNativeFiles=verified_native_files),
        browse=dict(cards=len(cards), cardsWithArtworkReference=len(cards)-len(blank), cardsWithoutArtwork=len(blank)),
        sourceArtworkFullyResolved=not unresolved,
        semantics=dict(status='Not established by file, checksum, or visible-pixel checks',
                       correctLegendVerifiedByThisAudit=False))


def refresh_public_receipt(previous, chart_html, cad_html, index, plans, options,
                           verified_native_files=0, verification_evidence=None):
    """Refresh a targeted publication receipt from both complete browse outputs.

    This is pure: it neither downloads nor assumes that referenced bytes were
    checked. The caller supplies the count and evidence for native checks.
    """
    from copy import deepcopy
    from lxml import html
    chart = html.fragment_fromstring(chart_html, create_parent=True)
    cad = html.fragment_fromstring(cad_html, create_parent=True)
    cards = chart.xpath('.//a[contains(concat(" ",normalize-space(@class)," ")," scard ")]')
    blank = missing_card_artwork(cards)
    expected_ids = {row['id'] for row in options}
    chart_ids = set(chart.xpath('.//input[@data-cart-select]/@data-cart-select'))
    cad_ids = set(cad.xpath('.//input[@data-cart-select]/@data-cart-select'))
    assets = {unquote(urlsplit(value).path).lstrip('/') for card in cards
              for value in card.xpath('.//img[@src]/@src') if value.strip()}
    failures = [message for message in previous.get('failures', [])
                if not message.startswith(('Primary sign card has no usable artwork:',
                                           'Available sign has no chart face:'))]
    failures.extend('Primary sign card has no usable artwork: ' + str(row['code']) for row in blank)
    for surface, ids in [('chart', chart_ids), ('CAD Store', cad_ids)]:
        failures.extend('Native variant unavailable from ' + surface + ': ' + key for key in sorted(expected_ids-ids))
        failures.extend('Unknown native variant in ' + surface + ': ' + key for key in sorted(ids-expected_ids))
    result = deepcopy(previous)
    result.update(publishedSigns=len(index), chartCards=len(cards), chartArtworkFiles=len(assets),
                  nativeSignOptions=len(options), directlySelectableNativeSigns=len(chart_ids),
                  directlySelectableCADStoreSigns=len(cad_ids), cardsWithoutExactFace=blank,
                  coverage=coverage_ledger(index, plans, options, cards, verified_native_files),
                  failures=sorted(set(failures)))
    result['coverage']['native']['CADStoreSelectableOptions'] = len(cad_ids)
    if verification_evidence is not None:
        result['verificationEvidence'] = deepcopy(verification_evidence)
    return result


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
    assets = set()
    blank_cards = missing_card_artwork(cards)
    failures.extend('Primary sign card has no usable artwork: ' + str(row['code']) for row in blank_cards)
    for card in cards:
        imgs = card.xpath('.//img[@src]')
        for img in imgs:
            if (img.get('src') or '').strip():
                assets.add(unquote(urlsplit(img.get('src')).path).lstrip('/'))
    for asset in sorted(assets):
        path = public / asset
        if not path.is_file() or not path.stat().st_size:
            failures.append('Sign artwork missing: ' + asset)
    options_file = data / 'sign-block-options.json'
    options = json.loads(options_file.read_text()) if options_file.is_file() else []
    verified_native_files = 0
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
            else:
                verified_native_files += 1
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
                   coverage=coverage_ledger(index, plans, options, cards, verified_native_files),
                   failures=sorted(set(failures)),
                   fhwaInventory=fhwa_inventory,
                   sourceCatalogSha256=sha256(Path('data/signs/signs.json').read_bytes()).hexdigest())
    (data / 'previews.json').write_text(json.dumps(previews, ensure_ascii=False, separators=(',', ':')))
    (data / 'sign-completeness.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2)+'\n')
    if failures:
        raise ValueError('Sign completeness audit failed:\n' + '\n'.join(sorted(set(failures))[:40]))
    print(f'Sign coverage: {len(index)} issued references, {len(cards)} illustrated chart cards, '
          f'{verified_native_files}/{len(options)} checksum-verified native options; '
          f'{len(source_only)} source callouts still have no exact artwork.')
    return receipt
