"""Check the deployed master, collection, every native drawing and its sign page."""
from hashlib import sha256
from collections import defaultdict
import json
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit
from zipfile import ZipFile

from lxml import html
from current_catalog import BASE


def local_asset(file):
    return BASE+'/downloads/sign-blocks/'+quote(file)


def drawing_rows(browser, records, extra, options):
    # The verified sign supplement (sign_library.publish) appends issued drawings
    # after the native catalog: one top-level row each, own DWG and sign page.
    listed={record['id'] for record in records+extra}
    supplement=[record for record in options if record['id'] not in listed]
    supplement_ids={record['id'] for record in supplement}
    catalogs=browser.xpath('//*[@data-cad-downloads]//ul[@class="cad-records"]')
    assert len(catalogs)==1
    catalog=catalogs[0]
    rows=catalog.xpath('.//li[@data-availability="dwg"]')
    by_id={}
    for row in rows:
        # A grouped parent's descendant controls belong to its versions, not
        # the parent drawing. Require every row's own selection and download.
        ids=row.xpath('./div[@class="cad-file-action"]//input[@type="checkbox"]/@data-cart-select')
        assert len(ids)==1 and ids[0] not in by_id, (row.get('id'), ids)
        by_id[ids[0]]=row
    assert len({row.get('id') for row in rows})==len(rows)
    expected={record['id']:record for record in records+extra+supplement}
    assert set(by_id)==set(expected), ('Missing or extra drawing rows', set(expected)-set(by_id), set(by_id)-set(expected))
    native_ids={record['id'] for record in records}|supplement_ids
    assert {key for key,row in by_id.items() if not row.get('data-face')}==native_ids
    destinations={record['id']:record['signUrl'] for record in options}
    for key in supplement_ids:
        row,record=by_id[key],expected[key]
        assert row.getparent()==catalog and row.get('hidden') is None and not row.get('data-face'), key
        assert row.get('data-code')==record['blockName'], key
        assert row.xpath('./div[@class="cad-file-action"]/a[@download]/@href')==[record['downloadUrl']], key
        link=row.xpath('./div/strong[@class="cad-code"]/a/@href')
        assert len(link)==1 and link[0] in (destinations[key], destinations[key]+'#face-'+key), key
    for key,row in by_id.items():
        if key in supplement_ids:
            continue
        record=expected[key]
        assert row.get('data-code')==record['code'] and row.get('hidden') is None, key
        assert row.xpath('./div[@class="cad-file-action"]/a[@download]/@href')==[local_asset(record['file'])], key
        # Published options include canonical routes for consolidated aliases.
        assert row.xpath('./div/strong[@class="cad-code"]/a/@href')==[destinations[key]], key
        if key not in native_ids:assert row.get('data-face')=='standard', key
    # Every canonical sign family has one browse row. Its exact native records
    # retain their own controls and downloads in a single direct disclosure.
    families=defaultdict(set)
    for key in expected:
        if key not in supplement_ids:
            families[destinations[key].split('#',1)[0]].add(key)
    parents=[row for row in catalog.xpath('./li[@data-availability="dwg"]')
             if row.xpath('./div[@class="cad-file-action"]//input/@data-cart-select')[0] not in supplement_ids]
    assert len(parents)==len(families)
    assert {row.get('data-sign-family') for row in parents}==set(families)
    nested=set()
    for parent in parents:
        family=parent.get('data-sign-family')
        own=parent.xpath('./div[@class="cad-file-action"]//input/@data-cart-select')[0]
        assert own in families[family],family
        groups=parent.xpath('./details[@data-sign-versions="1"]')
        assert len(groups)==int(len(families[family])>1),family
        versions=[]
        if groups:
            group=groups[0]
            assert group.get('hidden') is None and len(group.xpath('./summary[normalize-space()]'))==1,family
            versions=group.xpath('./ul/li[@data-cad-version="1"]')
        assert set(versions)=={by_id[key] for key in families[family]-{own}},family
        nested.update(versions)
    assert {row for row in rows if row.getparent()!=catalog}==nested
    return [by_id[record['id']] for record in records], [by_id[record['id']] for record in extra]


dist=Path('dist')
folder=dist/'downloads/sign-blocks'
manifest=json.loads((folder/'manifest.json').read_text())
extra=json.loads((dist/'data/plan-face-options.json').read_text())
options=json.loads((dist/'data/sign-block-options.json').read_text())
browser=html.parse(str(dist/'signs/cad/index.html'))
assert manifest['records']
cards,faces=drawing_rows(browser,manifest['records'],extra,options)
for card in faces:                                # standard-face blocks listed with the rest download their own drawing
    href=card.xpath('./div[@class="cad-file-action"]/a[@download]/@href')[0]
    assert (dist/unquote(href.removeprefix(BASE+'/'))).is_file(),href
master=manifest['master']
packed=manifest['bundle']
assert browser.xpath('//div[@class="cad-bulk"]/a/@href')==[local_asset(master),local_asset(packed)]
assert browser.xpath('//div[@class="cad-bulk"]/a/@download')==['SOCAL-SIGN-CATALOG.dwg','SOCAL-SIGN-BLOCKS.zip']
def verify(file,n,expected,drawing=True):
    data=(folder/file).read_bytes()
    assert n==len(data) and sha256(data).hexdigest()==expected,file
    if drawing:assert data[:4]==b'AC10',file
    return data
# sign_library.publish upgrades the native master with the reviewed, pinned patch
# (sign_collection.generate) and rebuilds the archive with the 528 supplement
# drawings. Accept the original pair, or exactly that pinned upgrade of it.
pin=json.loads(Path('data/reference/cad-block-downloads/expanded-master.json').read_text())
expanded=(folder/master).stat().st_size==pin['bytes']
if expanded:
    assert manifest['masterSha256']==pin['from'], 'Expanded master does not follow the manifest master'
    verify(master,pin['bytes'],pin['sha256'])
    supplement={r['id']:r for r in options}
    supplement=[r for k,r in supplement.items() if k not in {x['id'] for x in manifest['records']+extra}]
    assert len(supplement)==pin['added'], (len(supplement), pin['added'])
    with ZipFile(folder/packed) as z:
        assert z.testzip() is None
        names=set(z.namelist())
        for record in supplement:
            assert record['file'] in names and sha256(z.read(record['file'])).hexdigest()==record['sha256'],record['id']
else:
    supplement=[]
    verify(master,manifest['masterBytes'],manifest['masterSha256'])
    verify(packed,manifest['bundleBytes'],manifest['bundleSha256'],False)
supplement_ids={r['id'] for r in supplement}
files={c.xpath('./div[@class="cad-file-action"]/a[@download]/@href')[0]:c for c in cards}
pages={}
with ZipFile(folder/packed) as z:
    assert z.testzip() is None
    assert master not in z.namelist()   # the master is a separate download, not duplicated in the bundle
    for record in manifest['records']:
        file=record['file']
        data=verify(file,record['bytes'],record['sha256'])
        assert z.read(file)==data,file
        card=files[local_asset(file)]
        assert card.get('data-code')==record['code']
        assert card.get('data-status') and card.get('data-kind')
        if record.get('currentArtworkId') and record.get('currentArtworkUrl'):
            href=record['currentArtworkUrl']
            assert card.xpath('.//a[@href=$href]',href=href) and href.startswith(BASE+'/signs/cad/#')
            assert browser.xpath('//*[@id=$id]',id=href.partition('#')[2])
        url=card.xpath('./div/strong[@class="cad-code"]/a/@href')[0]
        assert url==record['signUrl']
        target=urlsplit(url)
        if target.path not in pages:
            pages[target.path]=html.parse(str(dist/target.path.removeprefix(BASE+'/')/'index.html'))
        page=pages[target.path]
        if target.fragment:
            anchor=page.xpath('//*[@id=$id]',id=unquote(target.fragment))
            assert len(anchor)==1,(record['code'],target.fragment)
            sections=anchor[0].xpath('following::section[@class="cad-local"][1]')
        else:
            sections=page.xpath('//section[@class="cad-local"]')
        assert any(local_asset(file) in s.xpath('.//a[@download]/@href') for s in sections),(record['code'],file)
        for alternate in record.get('aliasSignUrls',[]):
            target=urlsplit(alternate)
            linked=html.parse(str(dist/target.path.removeprefix(BASE+'/')/'index.html'))
            if target.fragment:
                linked=linked.xpath('//*[@id=$id]/following::section[@class="cad-local"][1]',id=unquote(target.fragment))[0]
            assert linked.xpath('.//a[@download and @href=$href]',href=local_asset(file)),(alternate,file)
        if record.get('preview'):
            image=dist/record['preview'].lstrip('/')
            preview=image.read_bytes()
            assert len(preview)==record['previewBytes'] and sha256(preview).hexdigest()==record['previewSha256']
            # The rebuilt (expanded) archive carries drawings only; previews stay on the site.
            assert card.xpath('./a[contains(@class,"cad-preview")]/img')
            if not expanded:assert z.read('previews/'+image.name)==preview
        if record.get('publishedSides'):
            assert [float(card.get('data-published-width')),float(card.get('data-published-height'))]==record['publishedSides'][:2]
            assert card.xpath('.//a[@href=$url]',url=record['sizeTableUrl'])
    previews={'previews/'+Path(r['preview']).name for r in manifest['records'] if r.get('preview')}
    reference=manifest.get('standardReference')
    if reference:
        file=reference['file']
        data=verify(file,reference['bytes'],reference['sha256'],False)
        if not expanded or file in z.namelist():assert z.read(file)==data
        assert browser.xpath('//a[@href=$target]',target=local_asset(file))
    allowed=previews|({reference['file']} if reference else set())|{r['file'] for r in manifest['records']+supplement+(extra if expanded else [])}|{'manifest.json','README.txt',master}
    assert not set(z.namelist())-allowed,'Unexpected material in downloadable archive'
chart=html.parse(str(dist/'signs/index.html'))
assert chart.xpath('//a[@href=$url]',url=BASE+'/signs/cad/')
assert chart.xpath('//*[@id="sorigin"]//option[@value="dwg"]')
for row in extra: verify(row['file'],row['bytes'],row['sha256'])
native_ids={r['id'] for r in manifest['records']+extra}|supplement_ids
chart_ids=set(chart.xpath('//input[@type="checkbox"]/@data-cart-select'))
assert chart_ids<=native_ids
chart_aliases={a.upper() for v in chart.xpath('//a[contains(@class,"scard")]/@data-aliases') for a in v.split('|')}
for r in manifest['records']+extra:      # other drawings and plan variants are picked on their sign page, which the chart links
    if r['id'] not in chart_ids:assert r['code'].upper().startswith('R2-1') or r['code'].upper() in chart_aliases,r['code']
assert not chart.xpath('//input[@data-cart-select]/ancestor::a'),'Checkboxes must sit outside the sign detail links'
assert {r['id']:(r['file'],r['sha256']) for r in options}=={r['id']:(r['file'],r['sha256']) for r in manifest['records']+extra+supplement}
for view in (browser,chart):
    assert len(view.xpath('//dialog[@data-cart-dialog]'))==1
    assert view.xpath('//*[@data-cart-open]') and view.xpath('//*[@data-cart-download]')
text=browser.getroot().text_content()
for meta in ('Source and size evidence','Size evidence','File checksums','Source record only','CAD evidence','Reopened after DWG conversion'):
    assert meta not in text,meta
assert not browser.xpath('//*[contains(@class,"cad-evidence")]')
print(f'Verified {len(cards)} native DWG downloads and {len(faces)} plan-face downloads, including grouped versions; master, ZIP, SHA-256, sign routes and variant anchors.')

# Check the image served by every sign card, including cards without a DWG.
from PIL import Image
from lxml import etree

chart=html.parse(str(dist/'signs/index.html'))
checked=set()
for url in chart.xpath('//a[@data-code]//img/@src'):
    if url in checked:
        continue
    checked.add(url)
    assert url.startswith(BASE+'/'),url
    path=dist/unquote(url[len(BASE)+1:])
    if path.suffix=='.svg':
        assert etree.QName(etree.parse(str(path)).getroot()).localname=='svg',url
    else:
        with Image.open(path) as picture:
            picture.load()
codes=chart.xpath('//h3[@id="series-r1"]/following-sibling::div[1]//a/@data-code')
assert codes.index('R1-2')<codes.index('R1-3')<codes.index('R1-4')<codes.index('R1-10P'),codes
speed_cards=chart.xpath('(//h3[@id="series-r2"])[1]/following-sibling::div[1]//a[contains(@class,"scard") and @data-code="R2-1"]')
assert len(speed_cards)==1,'Posted speeds must share one canonical family card'
speed_choices=speed_cards[0].getparent().xpath('.//input/@data-cart-select')
# The chart groups every posted-speed drawing on the R2-1 card, including plan
# faces whose records link to their own plan pages (e.g. /signs/plan-or2-1-40/).
import re
speed=lambda row: row['signUrl'].split('#',1)[0]==BASE+'/signs/r2-1/' or re.fullmatch(r'R2-1(\(\d{1,2}\))?',row['blockName'])
expected_speeds={row['id']:row for row in options if speed(row)}
assert len(speed_choices)==len(set(speed_choices)) and set(speed_choices)==set(expected_speeds)
source_speeds={row['id']:row['blockName'] for row in manifest['records']+extra+supplement if speed(row)}
assert {key:row['code'] for key,row in expected_speeds.items()}==source_speeds
assert set(source_speeds.values())<=set(speed_cards[0].get('data-aliases','').split('|'))
for control in speed_cards[0].getparent().xpath('.//input[@data-cart-select]'):
    assert source_speeds[control.get('data-cart-select')] in control.get('aria-label','')
print(f'Decoded {len(checked)} sign-chart images and verified R1 ordering and every posted-speed choice.')
