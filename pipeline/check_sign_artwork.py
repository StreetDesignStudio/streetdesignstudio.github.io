"""Decode and render every chart/native-option preview; reject empty artwork.

This checks files and visible drawing content; it does not establish that the
legend or sign identity is correct. Uniform/transparent artwork and primary
cards without an image fail. An outlined panel needs source-supported review
before it can be called an intentional blank template. Source-only records are
retained as evidence, never counted as usable illustrated browse entries.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urljoin, urlsplit

from lxml import etree, html
from PIL import Image, ImageChops, ImageDraw

REPOSITORY = Path(__file__).resolve().parents[1]
REPORT = Path('artifacts/unified-map/sign-artwork-qa.json')
MAX_SIDE = 512

# Sharp uses the same SVG/CSS rendering stack used during site preparation.
# Return small measurements only; never move rendered image bodies through stdout.
SHARP_AUDIT = r'''
import sharp from 'sharp';
let raw='';for await(const part of process.stdin)raw+=part;
const jobs=JSON.parse(raw),results=new Array(jobs.length);let next=0;
async function inspect(job){
  try{
    // Publisher vectors can use full fabrication dimensions (for example a
    // 156-inch sign). Read that extent without rasterizing a giant image, then
    // render at the same 512-pixel inspection size used for every asset.
    const metadata=await sharp(job.path,{density:72,limitInputPixels:false}).metadata();
    if(!(metadata.width>0&&metadata.height>0))throw Error('SVG has no positive drawing extent');
    const density=Math.max(1,Math.min(144,72*512/Math.max(metadata.width,metadata.height)));
    const input=sharp(job.path,{density,limitInputPixels:67108864});
    const {data,info}=await input.resize(512,512,{fit:'inside'}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    if(!(metadata.width>0&&metadata.height>0&&info.width>0&&info.height>0))throw Error('SVG has no positive drawing extent');
    const channel=(at,bg,c)=>Math.round(data[at+c]*data[at+3]/255+bg*(1-data[at+3]/255));
    const reference=[0,255].map(bg=>[0,1,2].map(c=>channel(0,bg,c)));
    let visible=0,opaque=0,different=0,left=info.width,top=info.height,right=-1,bottom=-1;
    const lo=[255,255,255],hi=[0,0,0];
    const innerLo=[255,255,255],innerHi=[0,0,0];let innerPixels=0;
    for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
      const at=(y*info.width+x)*4;if(data[at+3]>=8)visible++;
      if(data[at+3]>=200){opaque++;for(let c=0;c<3;c++){lo[c]=Math.min(lo[c],data[at+c]);hi[c]=Math.max(hi[c],data[at+c]);}}
      if(x>=info.width*.23&&x<info.width*.77&&y>=info.height*.23&&y<info.height*.77){
        innerPixels++;for(let c=0;c<3;c++){const v=channel(at,255,c);innerLo[c]=Math.min(innerLo[c],v);innerHi[c]=Math.max(innerHi[c],v);}
      }
      let contrast=0;
      for(const [i,bg] of [0,255].entries())for(let c=0;c<3;c++)contrast=Math.max(contrast,Math.abs(channel(at,bg,c)-reference[i][c]));
      if(contrast>=8){different++;left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
    }
    const bbox=right>=0?[left,top,right+1,bottom+1]:null;
    const colorSpan=Math.max(...hi.map((value,c)=>value-lo[c]));
    const uniform=opaque>=info.width*info.height*.98&&colorSpan<8;
    const interiorColorSpan=innerPixels?Math.max(...innerHi.map((value,c)=>value-innerLo[c])):0;
    const metrics={width:metadata.width,height:metadata.height,renderWidth:info.width,renderHeight:info.height,visiblePixels:visible,opaquePixels:opaque,opaqueColorSpan:colorSpan,contrastPixels:different,drawingBBox:bbox,interiorColorSpan,interiorNeedsReview:interiorColorSpan<8,correctLegendVerified:false};
    if(uniform||!visible||different<8||!bbox||bbox[2]-bbox[0]<2||bbox[3]-bbox[1]<2)return {...job,...metrics,error:'No visible drawing content (transparent, uniform or zero-extent render)'};
    return {...job,...metrics};
  }catch(error){return {...job,error:String(error.message||error)};}
}
await Promise.all(Array.from({length:4},async()=>{while(next<jobs.length){const i=next++;results[i]=await inspect(jobs[i]);}}));
process.stdout.write(JSON.stringify(results));
'''


def pixel_metrics(image):
    """Use both white and black backdrops so transparent white linework counts."""
    width, height = image.size
    if width <= 0 or height <= 0:
        raise ValueError('No positive drawing extent')
    image = image.convert('RGBA')
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    alpha = image.getchannel('A')
    visible = sum(alpha.histogram()[8:])
    opaque_mask = alpha.point(lambda value: 255 if value >= 200 else 0)
    opaque = opaque_mask.histogram()[255]
    spans = []
    for channel in image.convert('RGB').split():
        present = [value for value, count in enumerate(channel.histogram(mask=opaque_mask)) if count]
        spans.append(present[-1] - present[0] if present else 0)
    color_span = max(spans)
    uniform = opaque >= image.width * image.height * .98 and color_span < 8
    contrast = Image.new('L', image.size)
    for background in ('white', 'black'):
        rendered = Image.alpha_composite(Image.new('RGBA', image.size, background), image).convert('RGB')
        diff = ImageChops.difference(rendered, Image.new('RGB', image.size, rendered.getpixel((0, 0))))
        for band in diff.split():
            contrast = ImageChops.lighter(contrast, band)
    mask = contrast.point(lambda value: 255 if value >= 8 else 0)
    bbox = mask.getbbox()
    different = mask.histogram()[255]
    result = dict(width=width, height=height, renderWidth=image.width,
                  renderHeight=image.height, visiblePixels=visible, opaquePixels=opaque, opaqueColorSpan=color_span,
                  contrastPixels=different, drawingBBox=bbox)
    inner = Image.alpha_composite(Image.new('RGBA', image.size, 'white'), image).convert('RGB').crop(
        (int(image.width*.23), int(image.height*.23), max(1, int(image.width*.77)), max(1, int(image.height*.77))))
    interior_span = max(high-low for low, high in inner.getextrema())
    result.update(interiorColorSpan=interior_span, interiorNeedsReview=interior_span < 8,
                  correctLegendVerified=False)
    if uniform or not visible or different < 8 or not bbox or bbox[2] - bbox[0] < 2 or bbox[3] - bbox[1] < 2:
        result['error'] = 'No visible drawing content (transparent, uniform or zero-extent render)'
    return result


def raster_metrics(job):
    try:
        from weight_sign_faces import check_asset
        check_asset(job['path'])
        with Image.open(job['path']) as image:
            image.verify()
        with Image.open(job['path']) as image:
            image.load()
            return {**job, **pixel_metrics(image)}
    except Exception as error:
        return {**job, 'error': str(error)}


def svg_metrics(jobs):
    if not jobs:
        return []
    ready, errors = [], []
    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    for job in jobs:
        try:
            root = etree.parse(job['path'], parser).getroot()
            if etree.QName(root).localname != 'svg':
                raise ValueError('SVG file has no SVG root')
            if root.get('viewBox'):
                box = [float(value) for value in root.get('viewBox').replace(',', ' ').split()]
                if len(box) != 4 or not box[2] > 0 or not box[3] > 0:
                    raise ValueError('SVG viewBox has no positive drawing extent')
            ready.append(job)
        except Exception as error:
            errors.append({**job, 'error': str(error)})
    if ready:
        completed = subprocess.run(['node', '--input-type=module', '-e', SHARP_AUDIT],
                                   input=json.dumps(ready), text=True, capture_output=True,
                                   cwd=REPOSITORY, timeout=240)
        if completed.returncode:
            raise RuntimeError('SVG renderer failed: ' + completed.stderr[-2000:])
        errors.extend(json.loads(completed.stdout))
    return errors


def local_asset(value):
    parsed = urlsplit(urljoin('https://streetdesignstudio.github.io/signs/', value))
    if parsed.scheme not in {'http', 'https'} or parsed.netloc != 'streetdesignstudio.github.io':
        raise ValueError('Preview is not a local published asset: ' + value)
    path = unquote(parsed.path).lstrip('/')
    if '..' in PurePosixPath(path).parts or not path:
        raise ValueError('Invalid preview path: ' + value)
    return path


def classify_interiors(measured):
    """Only a hash-bound, source-supported exception can approve a blank region."""
    path = REPOSITORY / 'data/reference/sign-artwork-interior-exceptions.json'
    spec = json.loads(path.read_text()) if path.is_file() else dict(records=[])
    exceptions = {row['asset']: row for row in spec['records']}
    reviewed, unresolved = [], []
    for row in measured:
        if not row.get('interiorNeedsReview') or row.get('error'):
            continue
        exception = exceptions.get(row['asset'].lstrip('/'))
        source = REPOSITORY / exception['sourceAsset'] if exception else None
        supported = (exception and exception['sha256'] == row['sha256'] and source.is_file()
                     and sha256(source.read_bytes()).hexdigest() == exception['sourceSha256'])
        item = dict(asset=row['asset'], references=row.get('references', []))
        if supported:
            item.update(reason=exception['reason'], sourceReference=exception['sourceReference'])
            row['interiorReview'] = 'Source-supported blank region'
            reviewed.append(item)
        else:
            item['reason'] = 'Uniform interior; confirm an intentional blank template against its source'
            row['interiorReview'] = 'Unresolved'
            unresolved.append(item)
    return reviewed, unresolved


def audit(public, chart_path):
    failures, references = [], defaultdict(list)
    receipt = json.loads((public / 'data/sign-completeness.json').read_text())
    source_only = {row['url'] for row in receipt['sourceOnlyCallouts']}
    chart = html.fragment_fromstring(chart_path.read_text(), create_parent=True)
    cards = chart.xpath('.//a[contains(concat(" ",normalize-space(@class)," ")," scard ")]')
    if not cards:
        raise ValueError('No sign chart cards found')

    def add(value, kind, identity):
        try:
            references[local_asset(value)].append(dict(kind=kind, id=identity))
        except ValueError as error:
            failures.append(str(error))

    declared_placeholders = 0
    blank_cards = []
    for card in cards:
        code, href = card.get('data-code', '(unnamed)'), card.get('href', '')
        images = [value for value in card.xpath('.//img[@src]/@src') if value.strip()]
        if not images:
            status = card.xpath('.//*[contains(concat(" ",normalize-space(@class)," ")," sign-face-status ")]')
            if href not in source_only or not any(node.text_content().strip() for node in status):
                failures.append('Chart face absent without a documented source-only placeholder: ' + code)
            else:
                declared_placeholders += 1
            blank_cards.append(dict(code=code, url=href))
            failures.append('Primary sign card has no usable artwork: ' + code)
        for value in images:
            add(value, 'chart', code)

    option_counts = {}
    for name in ['sign-block-options.json', 'plan-face-options.json']:
        rows = json.loads((public / 'data' / name).read_text())
        option_counts[name] = len(rows)
        for row in rows:
            if not row.get('preview'):
                failures.append('Native option has no preview: ' + row['id'])
            else:
                add(row['preview'], name, row['id'])

    # Audit every registered face, including nested variants and hover images;
    # a face does not escape the gate merely because it is absent from the grid.
    issued = json.loads((public / 'data/signs-index.json').read_text())
    plans = json.loads((public / 'data/plan-signs.json').read_text())
    for code, row in issued.items():
        if row.get('svg'):
            add(row['svg'], 'issued reference', code)
        elif row.get('family'):
            # A series entry (e.g. R61(CA), set by sign_library.publish) has no
            # single face; each listed member must carry its own artwork.
            for member in row['family']:
                if not issued.get(member.upper(), {}).get('svg'):
                    failures.append('Family member has no artwork asset: ' + code + ' -> ' + member)
        else:
            failures.append('Issued reference has no artwork asset: ' + code)
    for row in plans:
        for face in [*row.get('art', []), *row.get('faces', [])]:
            if face.get('image'):
                add(face['image'], 'plan source artwork', row['code'])
    for route, entry in json.loads((public / 'data/previews.json').read_text()).items():
        if route.startswith('/signs/'):
            for value in entry.get('i', []):
                add(value, 'sign hover', route)
    active = {code.upper() for code in issued}
    for row in json.loads((REPOSITORY / 'data/signs/signs.json').read_text()):
        if row['code'].upper() in active:
            for value in row.get('sheets', []):
                add(value, 'issued secondary layout', row['code'])

    # Some issued layouts are present only in FHWA's vector archive. Check all
    # original face variants and layout previews, including those beyond the
    # first face used by the chart card.
    source_art = json.loads((REPOSITORY / 'data/reference/fhwa-release5-artwork.json').read_text())
    for code, sign in source_art['signs'].items():
        for face in sign['faces']:
            add(face['public'], 'FHWA issued face', code)
        for layout in sign['layouts']:
            add(layout['preview'], 'FHWA issued layout', code)

    jobs, missing = [], []
    for asset in sorted(references):
        path = public / asset
        if not path.is_file() or not path.stat().st_size:
            missing.append(asset)
            failures.append('Missing or empty artwork file: ' + asset)
            continue
        jobs.append(dict(asset=asset, path=str(path.resolve()), bytes=path.stat().st_size,
                         sha256=sha256(path.read_bytes()).hexdigest()))
    vectors = [job for job in jobs if Path(job['asset']).suffix.lower() == '.svg']
    rasters = [job for job in jobs if Path(job['asset']).suffix.lower() != '.svg']
    with ThreadPoolExecutor(max_workers=4) as executor:
        measured = list(executor.map(raster_metrics, rasters))
    measured.extend(svg_metrics(vectors))
    for result in measured:
        result.pop('path', None)
        result['references'] = references[result['asset']]
        if result.get('error'):
            failures.append(result['asset'] + ': ' + result['error'])
    reviewed, review = classify_interiors(measured)
    failures.extend('Sign interior lacks source-supported review: ' + row['asset'] for row in review)
    return dict(schemaVersion=2, checkedAt=datetime.now(timezone.utc).isoformat(),
                chartCards=len(cards), documentedSourceOnlyCards=declared_placeholders,
                primaryCardsWithoutArtwork=blank_cards, unresolvedSourceCallouts=len(source_only),
                usableBrowseCards=len(cards)-len(blank_cards),
                verificationScope=dict(filesAndVisibleGeometry=True, correctLegendOrIdentity=False,
                                       note='Pixel variation and successful decoding do not verify a legend, sign code, or source identity.'),
                interiorReviewCandidates=review,
                sourceSupportedBlankRegions=reviewed,
                nativeOptionCounts=option_counts, uniqueArtworkFiles=len(references),
                decodedArtworkFiles=len(measured), svgFiles=len(vectors), rasterFiles=len(rasters),
                missingFiles=missing, failures=sorted(set(failures)),
                files=sorted(measured, key=lambda row: row['asset']))


def self_test():
    outlined = Image.new('RGBA', (100, 80), 'white')
    ImageDraw.Draw(outlined).rounded_rectangle((5, 5, 94, 74), radius=5, outline='black', width=2)
    assert 'error' not in pixel_metrics(outlined), 'A panel outline has visible drawing content'
    assert pixel_metrics(outlined)['interiorNeedsReview'], 'A blank interior must be flagged for source review'
    for image in [Image.new('RGBA', (100, 80), 'white'), Image.new('RGBA', (100, 80), (0, 0, 0, 0))]:
        assert 'error' in pixel_metrics(image), 'Uniform or transparent artwork must fail'
    with tempfile.TemporaryDirectory(prefix='sss-artwork-check-') as folder:
        folder = Path(folder)
        (folder / 'outline.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80"><rect x="5" y="5" width="90" height="70" fill="none" stroke="black" stroke-width="2"/></svg>')
        (folder / 'large-outline.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 11232 5184"><rect x="100" y="100" width="11032" height="4984" fill="none" stroke="black" stroke-width="80"/></svg>')
        (folder / 'empty.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80"><rect width="100" height="80" fill="white"/></svg>')
        results = {row['asset']: row for row in svg_metrics([dict(asset=name, path=str(folder / name)) for name in ['outline.svg', 'large-outline.svg', 'empty.svg']])}
        assert 'error' not in results['outline.svg']
        assert 'error' not in results['large-outline.svg']
        assert 'error' in results['empty.svg']
    print('Artwork detector self-check: outlines have visible geometry but require interior review; uniform/transparent artwork fails.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--public', type=Path, default=Path('dist'))
    parser.add_argument('--chart', type=Path)
    parser.add_argument('--report', type=Path, default=REPORT)
    parser.add_argument('--self-test', action='store_true')
    parser.add_argument('--browser', action='store_true', help='After strict artwork QA, run the focused sign hover/reachability test')
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    report = audit(args.public, args.chart or args.public / 'signs/index.html')
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(f"Sign artwork: {report['chartCards']} cards; {report['uniqueArtworkFiles']} distinct files; "
          f"{report['svgFiles']} rendered SVGs, {report['rasterFiles']} decoded rasters; "
          f"{len(report['primaryCardsWithoutArtwork'])} primary cards without artwork; "
          f"{len(report['interiorReviewCandidates'])} interior-review candidates; {len(report['failures'])} failures. "
          'Legend and source identity are not inferred from pixel checks.')
    for failure in report['failures'][:40]:
        print('FAIL', failure)
    print('Full receipt:', args.report)
    if report['failures']:
        return 1
    if args.browser:
        return subprocess.run([sys.executable, str(REPOSITORY / 'pipeline/test_sign_artwork_browser.py')], cwd=REPOSITORY).returncode
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
