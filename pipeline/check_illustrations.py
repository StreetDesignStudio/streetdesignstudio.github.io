"""Check every full-size figure, exact placement, pixel file and source link."""
from collections import Counter
import hashlib,json,sys
from pathlib import Path
from urllib.parse import unquote,urlsplit
from PIL import Image
from lxml import html

dist=Path(sys.argv[1]) if len(sys.argv)>1 else Path('dist')
manifest=json.loads((dist/'data/design-illustrations.json').read_text())
rows=manifest['images']
assert manifest['count']==len(rows) and len(rows)>=1000, 'Expected original 500 plus at least 500 additional full-size figures'
source_rows=[r for r in rows if r.get('source_placements')]
assert len(source_rows)>=500, 'At least 500 new figures need exact source placements'
ids,files,pixels,titles=set(),set(),set(),set()
documents={};total_bytes=0

def document(url):
    parts=urlsplit(url)
    assert parts.path.startswith('/') and not parts.netloc, ('Unexpected route',url)
    path=dist/unquote(parts.path.lstrip('/'))
    if path.is_dir():path/='index.html'
    assert path.is_file(), ('Missing guidance',url)
    if path not in documents:documents[path]=html.parse(str(path))
    doc=documents[path]
    if parts.fragment:assert doc.xpath('//*[@id=$key]',key=unquote(parts.fragment)), ('Missing anchor',url)
    return doc

for row in rows:
    key=row['id']
    assert key not in ids, ('Duplicate ID',key)
    ids.add(key)
    assert row['title'] not in titles, ('Duplicate title',row['title'])
    titles.add(row['title'])
    assert row.get('concept') is True and row.get('alt') and row.get('description'),key
    assert row['src'] not in files, ('Duplicate file',key)
    files.add(row['src'])
    full=dist/row['src'].lstrip('/');thumb=dist/row['thumb'].lstrip('/')
    assert full.is_file() and thumb.is_file(),key
    full_hash=hashlib.sha256(full.read_bytes()).hexdigest()
    thumb_hash=hashlib.sha256(thumb.read_bytes()).hexdigest()
    assert row['src_url']==row['src']+'?v='+full_hash[:12], ('Stale full image',key)
    assert row['thumb_url']==row['thumb']+'?v='+thumb_hash[:12], ('Stale thumbnail',key)
    with Image.open(full) as image:
        assert image.size==(row['width'],row['height']) and min(image.size)>=700, ('Dimensions',key,image.size)
        pixel_hash=hashlib.sha256(image.convert('RGB').tobytes()).hexdigest()
        assert pixel_hash not in pixels, ('Identical pixels',key)
        pixels.add(pixel_hash)
    with Image.open(thumb) as image:assert image.width==480 and image.height>100, ('Thumbnail',key)
    assert row.get('topics') and row.get('related') and row.get('placements'), ('Unplaced',key)
    assert row['bytes']==full.stat().st_size,key
    total_bytes+=full.stat().st_size
    dimensions=row.get('dimensions',{})
    if isinstance(dimensions,dict) and 'bands' in dimensions and 'total_ft' in dimensions:
        values=[b['width_ft'] for b in dimensions['bands']]
        assert abs(sum(values)-dimensions['total_ft'])<.001 and all(v>0 for v in values), ('Width sum',key)
    for url in row['related']:document(url)
    assert row.get('source_urls') and all(u.startswith('https://') for u in row['source_urls']),key
    for route in row['placements']:
        doc=document(route)
        if key=='banner-complete-street-overview':
            assert doc.xpath('//a[contains(@class,"studio-visual-home")]'), 'Missing home banner'
            continue
        figures=doc.xpath('//figure[@data-illustration-id=$key]',key=key)
        assert figures, ('Missing claimed placement',key,route)
        for figure in figures:
            assert not figure.xpath('ancestor::p|ancestor::table|ancestor::ul|ancestor::ol'), ('Invalid nesting',key,route)
            assert not figure.xpath('ancestor::*[contains(concat(" ",normalize-space(@class)," ")," prov ")]'), ('Inside official rule',key,route)
            images=figure.xpath('.//img')
            assert len(images)==1 and images[0].get('alt') and images[0].get('loading')=='lazy',key
            assert images[0].get('data-full-src')==row['src_url'], ('Unversioned figure',key)
    if row.get('source_placements'):
        targets={'/'+(t['page'] if isinstance(t,dict) else t).strip('/')+'/' for t in row['source_placements']}
        assert set(row['placements'])<=targets, ('Wrong source page',key)
assert total_bytes<150_000_000, ('Image size budget',total_bytes)
legacy=(dist/'illustrations/index.html').read_text()
assert 'data-illustration-gallery' not in legacy, 'Standalone gallery returned'
assert 'data-illustration-redirect' in legacy, 'Missing legacy redirect'
used,pages,placements=set(),set(),0
for path in dist.rglob('index.html'):
    text=path.read_text(errors='ignore')
    assert 'class="studio-visual-related"' not in text, ('Old appended panel',path)
    if 'data-illustration-id=' not in text:continue
    doc=documents[path] if path in documents else html.fromstring(text)
    for figure in doc.xpath('//figure[@data-illustration-id]'):
        key=figure.get('data-illustration-id');assert key in ids, ('Unknown ID',key,path)
        used.add(key);pages.add(str(path.relative_to(dist)));placements+=1
assert ids-used<={'banner-complete-street-overview'}, ('Missing context',sorted(ids-used))
assert len(pages)>=40, ('Insufficient distribution',len(pages))
integration=Path('artifacts/illustrations/integration.json')
if integration.exists():
    stats=json.loads(integration.read_text())
    assert not stats.get('unplaced_images'), ('Unplaced images',stats['unplaced_images'])
    assert not stats.get('skipped_source_placements'), ('Unresolved source placements',stats['skipped_source_placements'])
report={'images':len(rows),'additional_source_figures':len(source_rows),'unique_pixel_hashes':len(pixels),
        'bytes':total_bytes,'reference_pages':len(pages),'inline_placements':placements,'unique_inline_images':len(used),
        'views':dict(Counter(r['view'] for r in rows)),'result':'PASS'}
Path('artifacts/illustrations').mkdir(parents=True,exist_ok=True)
Path('artifacts/illustrations/check.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
