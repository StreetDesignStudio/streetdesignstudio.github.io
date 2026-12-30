"""SDS marker release and separate native review records."""
from hashlib import sha256
import json
from pathlib import Path
import shutil

SOURCE = 'https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/pdf/2024_SHS_Release_3-Regulatory_Warning_TTC_School_Signs.pdf'
TX = 'https://www.txdot.gov/content/dam/docs/division/trf/shsd/section10.pdf'


def face_signature(doc):
    return shape_digest(list(doc.modelspace()))


def shape_digest(items, offset=(0,0)):
    """Independent of handles, issuer, filenames, dates and codes. Lettering is prohibited here."""
    import math

    def loop(points):
        pts = [(round(float(x)-offset[0], 6) or 0, round(float(y)-offset[1], 6) or 0, round(float(b), 7) or 0)
               for x, y, b in points]
        assert len(pts) >= 3 and all(math.isfinite(n) for p in pts for n in p)
        return min(pts[i:]+pts[:i] for i in range(len(pts)))

    shapes = []
    for hatch, poly in zip(items[::2], items[1::2], strict=True):
        assert poly.dxftype() == 'LWPOLYLINE' and hatch.dxftype() == 'HATCH'
        assert hatch.dxf.solid_fill and len(hatch.paths) == 1 and poly.closed
        assert hatch.paths[0].is_closed
        ring = loop(poly.get_points('xyb'))
        assert ring == loop(hatch.paths[0].vertices)
        colors = []
        for entity in (hatch, poly):
            assert entity.dxf.layer == '0' and entity.dxf.lineweight == 0
            assert not entity.dxf.get('invisible', 0)
            assert math.dist(entity.dxf.extrusion, (0, 0, 1)) < 1e-9
            colors.append(('rgb', entity.dxf.true_color) if entity.dxf.hasattr('true_color')
                          else ('aci', entity.dxf.color))
        assert colors[0] == colors[1]
        assert not poly.dxf.get('const_width', 0) and not any(a or b for a, b in poly.get_points('se'))
        assert abs(poly.dxf.elevation) < 1e-9 and math.dist(hatch.dxf.elevation, (0, 0, 0)) < 1e-9
        shapes.append([colors[0], ring])
    assert shapes
    return sha256(json.dumps(['in', shapes], allow_nan=False).encode()).hexdigest()


def prepare(root, designs, evidence, destination, masters):
    from tempfile import TemporaryDirectory
    dest = Path(destination)
    if dest.exists() or dest.is_symlink():
        raise FileExistsError(dest)
    with TemporaryDirectory(dir=dest.parent) as tmp:
        out = Path(tmp)/'review'
        write_package(root, designs, evidence, out, masters)
        if dest.exists() or dest.is_symlink():
            raise FileExistsError(dest)
        out.rename(dest)


def write_package(root, designs, evidence, destination, masters):
    """Exercise the same handoff in CI, but keep the CI copy temporary."""
    from marker_crosswalk import compare
    source = Path(__file__).resolve().parents[1]
    catalog = json.loads((source/'public/js/fhwa-sign-releases.json').read_text())
    tx = compare(designs)
    manifest = {'status':'CAD release · native checks pending', 'nativeVerified':False, 'redistribution':True,
                'units':'in', 'base':[0, 0, 0], 'faces':{}}
    out = Path(destination)
    out.mkdir(mode=0o700)
    seen = set()
    for key, spec in designs.items():
        rows = evidence[key]
        assert len(rows) == 4
        assert {(r['stage'], r['engine']) for r in rows} == {
            (stage, engine) for stage in (key, key+'-saved') for engine in ('ACadSharp','SDS')}
        hashes = {r['geometry'] for r in rows}
        assert len(hashes) == 1, (key, 'reader or save discrepancy')
        identity = hashes.pop()
        assert identity not in manifest['faces'], 'repeated geometry needs alias review'
        raw = (root/(key+'.dwg')).read_bytes()
        digest = sha256(raw).hexdigest()
        assert digest not in seen and raw.startswith(b'AC1018')
        assert all(r['screen'][1] == digest for r in rows if r['stage'] == key)
        seen.add(digest)
        striped = key.startswith('OM3-')
        code = key.rsplit('-', 1)[0] if striped else key
        width, height = spec[1][:2] if striped else spec[:2]
        name = identity+'.dwg'
        (out/name).write_bytes(raw)
        assert sha256((out/name).read_bytes()).hexdigest() == digest
        pages = catalog['destinations']['3'][code]
        assert len(pages) == 1
        appendix = catalog['markerNotes']
        citations = {'federal': SOURCE+'#page='+str(pages[0]),
                     'dimensions': appendix['url']+'#page='+str(appendix['pages'][code])}
        if code in tx:
            row = tx[code]
            assert pages == [row['shs']] and appendix['pages'][code] == row['appendix']
            assert row['nominal']['inches'] == [width,height]
            citations['txdot'] = TX+'#page='+str(row['page'])
            if 'rotationReview' in row:
                other = row['rotationReview']
                assert catalog['destinations']['3'][other['code']] == [other['shs']]
                assert appendix['pages'][other['code']] == other['appendix']
        manifest['faces'][identity] = dict(file=name, sha256=digest, code=code, panel=[width,height],
            comparison=tx.get(code), citations=citations, checks=rows,
            quarterTurnReview=(code[:-1]+'H' if code in ('OM2-1V','OM2-2V') else None))
    assert len(seen) == len(manifest['faces']) == len(list(out.glob('*.dwg'))) == 14
    from marker_sheets import attach
    attach(root, out, manifest, masters)
    assert len(list(out.glob('*.dwg'))) == 16
    shutil.copyfile(Path(__file__).with_name('SDSFACEAUDIT.lsp'), out/'SDSFACEAUDIT.lsp')
    (out/'inspection.json').write_text(json.dumps(manifest, indent=2)+'\n')
    share_public(out, manifest)
    print('SDS_DWG_CHECK', len(seen), sum(map(len,evidence.values())), 'NATIVE REVIEW PENDING')


def share_public(out, manifest):
    """Package only SDS-generated, unlettered geometry. No source scans or audit files."""
    import base64
    assert len(manifest['faces']) == 14
    assert set(manifest['reviewSheets']) == {'tx-markers','fhwa-markers'}
    rows = {}
    rights = ('SDS geometry from nominal dimensions, released by project owner. '
              'MUTCD 11th Edition section 1D.06. No logos, lettering, proprietary components or issuer CAD.')
    for identity, row in manifest['faces'].items():
        key = row['code'] + ('-'+str(int(row['panel'][0])) if row['code'].startswith('OM3-') else '')
        assert key not in rows
        rows[key] = dict(face=identity, **row)
    rows.update(manifest['reviewSheets'])
    assert len(rows) == 16
    for key, row in rows.items():
        assert len(row['checks']) == 4
        for check in row['checks']:
            _, _, count, units, origin, types, flags, styles = check['screen']
            assert count == 2 and units == 1 and origin == [0,0,0] and not flags and not styles
            assert set(types) == {'HATCH','LWPOLYLINE'} and types['HATCH'] == types['LWPOLYLINE']
        raw = (out/row['file']).read_bytes()
        assert raw.startswith(b'AC1018') and sha256(raw).hexdigest() == row['sha256']
        assert all(r['screen'][1] == row['sha256'] for r in row['checks'] if r['stage'] == key)
        row.update(file=key+'.dwg', nativeVerified=False, redistribution=True)
        row['entities'] = row['checks'][0]['screen'][5]
        row.pop('checks')
        # Staging transfer of the public DWG bytes for the reviewed release commit.
        for offset in range(0,len(raw),3072):
            print('SDS_PUBLIC_MARKER', key, offset, base64.b64encode(raw[offset:offset+3072]).decode('ascii'))
        print('SDS_PUBLIC_RECORD',key,json.dumps(row,separators=(',',':')))
    print('SDS_PUBLIC_RIGHTS',rights)


def main():
    import argparse
    import os
    from marker_color_review import compare
    from test_blocklab_catalog_parity_browser import serve_site, decode_dwg, screen_entities, sync_playwright
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site-root', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    dest = args.output.resolve()
    repo = Path(__file__).resolve().parents[1]
    if (not __debug__ or os.getenv('CI') or dest.exists() or dest.is_relative_to(repo)
            or dest.is_relative_to(args.site_root.resolve()) or not dest.parent.is_dir()):
        parser.error('Use normal Python outside CI with a new directory outside the repository and site')
    with serve_site(args.site_root, None) as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            page = browser.new_page()
            page.goto(base+'/blocklab/', wait_until='domcontentloaded')
            compare(page, decode_dwg, screen_entities, dest)
        finally:
            browser.close()
    if not (dest/'inspection.json').exists():
        raise RuntimeError('No complete review package')


if __name__ == '__main__':
    main()
