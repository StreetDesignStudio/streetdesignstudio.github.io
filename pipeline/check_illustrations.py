"""Check the published illustration count, pixels, dimensions and integration.

Run after the site build. Source raster thumbnails are derivatives, not additional
illustrations. The collection count is always based on full-size manifest entries.
"""
from __future__ import annotations
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import unquote, urlsplit

from PIL import Image
from lxml import html

dist = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('dist')
manifest = json.loads((dist / 'data/design-illustrations.json').read_text())
rows = manifest['images']
assert manifest['count'] == len(rows) == 500, 'Collection must contain exactly 500 full-size images'
ids, files, pixels, titles = set(), set(), set(), set()
total_bytes = 0
for row in rows:
    key = row['id']
    assert key not in ids, ('Duplicate ID', key)
    ids.add(key)
    assert row['title'] not in titles, ('Duplicate title', row['title'])
    titles.add(row['title'])
    assert row.get('concept') is True and row.get('alt') and row.get('description'), key
    assert row['src'] not in files, ('Duplicate file', key)
    files.add(row['src'])
    full = dist / row['src'].lstrip('/')
    thumb = dist / row['thumb'].lstrip('/')
    assert full.is_file() and thumb.is_file(), key
    with Image.open(full) as image:
        assert image.size == (row['width'], row['height']), (key, image.size)
        assert min(image.size) >= 700, ('Image too small', key, image.size)
        digest = hashlib.sha256(image.convert('RGB').tobytes()).hexdigest()
        assert digest not in pixels, ('Identical image pixels', key)
        pixels.add(digest)
    with Image.open(thumb) as image:
        assert image.width == 480 and image.height > 100, ('Bad thumbnail', key, image.size)
    assert len(row.get('topics', [])) > 0 and row.get('related'), key
    assert row['bytes'] == full.stat().st_size, key
    total_bytes += full.stat().st_size
    dimensions = row.get('dimensions', {})
    if isinstance(dimensions, dict) and 'bands' in dimensions and 'total_ft' in dimensions:
        values = [b['width_ft'] for b in dimensions['bands']]
        assert abs(sum(values) - dimensions['total_ft']) < .001, ('Width sum', key)
        assert all(v > 0 for v in values), ('Non-positive width', key)
    for url in row.get('related', []):
        parts = urlsplit(url)
        assert parts.path.startswith('/') and not parts.netloc, ('Unexpected related route', key, url)
        path = dist / unquote(parts.path.lstrip('/'))
        if path.is_dir(): path /= 'index.html'
        assert path.is_file(), ('Missing related guidance', key, url)
    assert all(url.startswith('https://') for url in row.get('source_urls', [])), key

assert total_bytes < 80_000_000, ('Illustration size budget exceeded', total_bytes)
gallery = dist / 'illustrations/index.html'
tree = html.parse(str(gallery))
assert tree.xpath('//*[@data-illustration-gallery]'), 'Missing gallery'
assert tree.xpath('//input[@name="q"]') and tree.xpath('//select[@name="view"]'), 'Missing filters'
assert tree.xpath('//button[@type="reset"]'), 'Missing reset control'
assert len(tree.xpath('//*[@data-illustration-grid]/figure')) == 24, 'Initial gallery should show 24 images'
pages = placements = 0
used = set()
for path in dist.rglob('index.html'):
    text = path.read_text(errors='ignore')
    if 'class="studio-visual-related"' not in text: continue
    doc = html.fromstring(text)
    sections = doc.xpath('//section[contains(concat(" ",normalize-space(@class)," ")," studio-visual-related ")]')
    assert len(sections) == 1, ('Repeated image panel', path)
    cards = sections[0].xpath('.//figure[@data-illustration-id]')
    assert 1 <= len(cards) <= 4, ('Image panel is too large', path, len(cards))
    for card in cards:
        assert card.get('data-illustration-id') in ids, path
        used.add(card.get('data-illustration-id'))
        img = card.find('.//img')
        assert img is not None and img.get('loading') == 'lazy' and img.get('alt'), path
    pages += 1; placements += len(cards)
assert pages >= 30 and placements >= 100, ('Insufficient integration', pages, placements)
home = (dist / 'index.html').read_text()
assert 'studio-visual-home' in home and '/illustrations/' in home, 'Homepage image library is missing'
assert (dist / 'js/illustrations.js').is_file(), 'Viewer script is missing'
report = {'images': 500, 'unique_pixel_hashes': len(pixels), 'bytes': total_bytes,
          'reference_pages': pages, 'inline_placements': placements, 'unique_inline_images': len(used),
          'views': dict(Counter(r['view'] for r in rows)), 'result': 'PASS'}
Path('artifacts/illustrations').mkdir(parents=True, exist_ok=True)
Path('artifacts/illustrations/check.json').write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report, indent=2))
