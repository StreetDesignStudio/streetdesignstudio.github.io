#!/usr/bin/env python3
"""Review every ACTIVE SDS drawing: source relevance, geometry and rendered pixels.
Retired illustrations are excluded. Review flags are never silently auto-fixed.
"""
from __future__ import annotations
import argparse, json, math, re, sys
from collections import Counter
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data/illustrations'
OUT=ROOT/'artifacts/illustrations/practical-audit'
ACTIVE=('curated-legacy','dimensioned-signals','dimensioned-operations',
        'dimensioned-streets','dimensioned-lane-vehicle',
        'dimensioned-lane-bikeway','dimensioned-lane-transit')
STOP=set('the a an to for from and with which each every this that those source figure drawing diagram example illustrative described stated design measured measurement used using where should shall must may can of by at on into'.split())

def words(t):
    return {v for v in re.findall(r'[a-z]{4,}',str(t or '').lower()) if v not in STOP}

def source(row):
    p=row.get('source_clause') or ''
    text=p.get('text','') if isinstance(p,dict) else str(p)
    return ' '.join([text]+[v.get('text','') for v in row.get('source_clauses',[]) if isinstance(v,dict)])

def rows():
    return [dict(row,_family=name) for name in ACTIVE for row in
            json.loads((DATA/(name+'.json')).read_text())]

def check(rows):
    issues=[]; reviews=[]; counts=Counter(); allids=set()
    def error(row,typ,note):issues.append(dict(id=row['id'],type=typ,detail=note))
    def review(row,typ,note):reviews.append(dict(id=row['id'],type=typ,detail=note))
    for row in rows:
        key=row['id']; counts[row['_family']]+=1
        if key in allids:error(row,'duplicate-id','Only one active home per figure')
        allids.add(key)
        caption=row.get('description','')
        if len(row.get('title',''))<12 or len(caption)<30:
            error(row,'empty-technical-caption','Engineering subject and practical relationship missing')
        if 'schematic explanation of the cited source passage' in caption.lower():
            error(row,'placeholder-caption','Explain the actual physical relationship')
        if not row.get('source_urls') or not row.get('related'):
            error(row,'orphaned-source','Missing original publisher and parent context')
        if not row.get('concept'):error(row,'provenance','SDS artwork must not impersonate an official sheet')
        if row.get('dimensioned'):
            counts['dimensioned']+=1
            clause=source(row)
            if not clause or not row.get('source_placements'):
                error(row,'source-anchoring','No precise source clause and placement')
            measurements=row.get('dimensions',{}).get('measurements',[])
            if not measurements:error(row,'nontechnical','No measured geometry')
            counts['measurements']+=len(measurements)
            for m in measurements:
                p=m.get('points',[])
                if len(p)!=2 or any(len(q)!=2 for q in p):
                    error(row,'dimension-points','Missing endpoints');continue
                (x1,y1),(x2,y2)=p
                if any(not isinstance(v,(int,float)) or not math.isfinite(v) for v in (x1,y1,x2,y2)):
                    error(row,'nonfinite-dimension',str(p));continue
                if not all(25<=x<=1775 and 25<=y<=1175 for x,y in p):
                    error(row,'dimension-off-plate',str(p))
                if math.hypot(x2-x1,y2-y1)<4:
                    error(row,'zero-length-dimension',str(p))
                if m.get('axis')=='horizontal' and abs(y1-y2)>1:
                    error(row,'wrong-horizontal-datum',str(p))
                if m.get('axis')=='vertical' and abs(x1-x2)>1:
                    error(row,'wrong-vertical-datum',str(p))
                if len(m.get('label',''))<3 and not re.fullmatch(r'[A-Z][A-Z0-9]?',m.get('label','')):
                    error(row,'unreadable-dimension-label',str(m))
            if not row.get('vector'):error(row,'no-svg','Dimensioned plate requires editable SVG')
            if clause and not words(row.get('title','')+' '+caption).intersection(words(clause)):
                # An exact numerical relationship is equally useful evidence for
                # diagrams, even when synonyms differ (stripe vs line segment).
                labels=' '.join(m.get('label','') for m in measurements)
                vals=set(re.findall(r'(?<![A-Za-z])\d+(?:\.\d+)?',labels))
                sourcevals=set(re.findall(r'(?<![A-Za-z])\d+(?:\.\d+)?',clause))
                if len(vals & sourcevals)<2:
                    review(row,'source-relevance','Confirm the visual actually explains the identified clause')
            if not row.get('dimension_rules') and not row.get('source_clauses'):
                statuses=all(m.get('statuses') and m.get('source_ids') for m in measurements)
                if not statuses:
                    review(row,'source-rule-status','Verify whether labels are minima, guidance, conditions or examples')
        elif row['_family']!='curated-legacy':
            error(row,'unmeasured-new-figure','New figures need decision-useful geometry')
    if len(rows)<144:issues.append(dict(id='active-set',type='missing-artwork',detail='Fewer than the 144 curated active figures'))
    return dict(schema=1,counts=dict(counts),figures=len(rows),errors=issues,reviews=reviews)

def render(rows,report):
    from PIL import Image,ImageOps,ImageDraw,ImageFont
    OUT.mkdir(parents=True,exist_ok=True)
    font=ImageFont.load_default()
    shots=[]
    for row in rows:
        path=ROOT/'public'/row['src'].lstrip('/')
        if not path.is_file():
            report['errors'].append(dict(id=row['id'],type='missing-redraw',detail=str(path)));continue
        im=Image.open(path).convert('RGB')
        if min(im.size)<700:
            report['errors'].append(dict(id=row['id'],type='low-resolution',detail=str(im.size)))
        # Detect blank/near-empty plates at low-resolution sampling; allow fine
        # engineering lines but not all-white placeholder artwork.
        pix=list(im.resize((120,80)).getdata())
        ink=sum(1 for rgb in pix if min(rgb)<218 or max(rgb)-min(rgb)>32)
        if ink<120:
            report['errors'].append(dict(id=row['id'],type='blank-plate',detail=str(ink)))
        qa=ROOT/'artifacts/illustrations/dimensioned-layout'/(row['id']+'.json')
        if row.get('dimensioned') and not qa.is_file():
            report['errors'].append(dict(id=row['id'],type='missing-label-receipt',detail=str(qa)))
        elif row.get('dimensioned'):
            # Underlying Pillow font boxes, not guessed text lengths. Two
            # overlapping labels make a drawing misleading even when nothing
            # falls outside its 1800x1200 source image.
            annotations=json.loads(qa.read_text()).get('labels',[])
            for i,first in enumerate(annotations):
                a=first['box']
                for second in annotations[i+1:]:
                    b=second['box']
                    dx=min(a[2],b[2])-max(a[0],b[0])
                    dy=min(a[3],b[3])-max(a[1],b[1])
                    if dx>5 and dy>5 and first.get('text','').strip() and second.get('text','').strip():
                        report['errors'].append(dict(
                            id=row['id'],type='label-collision',
                            detail={'first':first['text'][:80], 'second':second['text'][:80],
                                    'overlap_px':[round(dx),round(dy)]}))
        shots.append((row,im))
    # Exactly 12 illustrations per contact sheet; images here approximate actual
    # 500px inline display rather than deceptive 1800px original previews.
    for offset in range(0,len(shots),12):
        page=Image.new('RGB',(1800,1820),'white')
        draw=ImageDraw.Draw(page)
        for i,(row,im) in enumerate(shots[offset:offset+12]):
            x=(i%3)*600;y=(i//3)*455
            im=ImageOps.contain(im,(570,375))
            page.paste(im,(x+15+(570-im.width)//2,y+54))
            draw.rectangle((x+2,y+2,x+598,y+453),outline='#708078',width=2)
            draw.text((x+12,y+12),row['_family']+' / '+row['id'][:55],font=font,fill='black')
            draw.text((x+12,y+30),row.get('title','')[:76],font=font,fill='black')
        page.save(OUT/('contact-%02d.jpg'%(1+offset//12)),'JPEG',quality=88)
    report['rendered']=len(shots)
    report['contacts']=(len(shots)+11)//12

def package_active_figures(active,report):
    """Package only reviewed outputs, never bundled input fonts or retired art."""
    import hashlib,zipfile
    archive=OUT/'SDS-144-engineering-figures.zip'
    sent=set()
    metadata=[]
    with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        z.writestr('README.md',
                   'STREET DESIGN STUDIO — ENGINEERING FIGURE RELEASE\n'
                   '144 active explanatory drawings from the passed review workflow.\n'
                   'Drawings are SDS-authored explanations, NOT officially issued '
                   'MUTCD, Caltrans, FHWA or LADOT standards.\n'
                   'Consult each figure\\'s publisher source and edition before design.\n'
                   'This bundle excludes private source assets, fonts and retired art.\n')
        for row in active:
            metadata.append({k:row[k] for k in (
                'id','title','description','src','thumb','vector',
                'source_urls','source_document','source_scope','dimensions')
                if k in row})
            for field in ('src','thumb','vector'):
                url=row.get(field)
                if not url:
                    continue
                name=url.lstrip('/')
                if '..' in Path(name).parts or not name.startswith('illustrations/'):
                    raise ValueError('Invalid published illustration path: '+url)
                file=ROOT/'public'/name
                if not file.is_file():
                    raise FileNotFoundError(file)
                if name not in sent:
                    z.write(file,name)
                    sent.add(name)
        z.writestr('active-source-manifest.json',
                   json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
    with zipfile.ZipFile(archive) as verified:
        if verified.testzip():
            raise ValueError('ZIP bundle failed CRC validation')
        if sum(x['src'] in ('/'+n for n in sent) for x in active)!=144:
            raise ValueError('Missing reviewed full-size images')
        if sum(1 for x in active if x.get('vector'))<116:
            raise ValueError('Expected editable source SVGs absent')
    report['bundle']={
        'name':archive.name,'files':len(sent),
        'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),
        'bytes':archive.stat().st_size,
        'webp':sum(name.endswith('.webp') for name in sent),
        'svg':sum(name.endswith('.svg') for name in sent),
    }


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--rendered',action='store_true')
    args=ap.parse_args();active=rows();report=check(active)
    if args.rendered:
        render(active,report)
        if not report['errors']:
            package_active_figures(active,report)
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/'engineering-review.json').write_text(json.dumps(report,indent=2)+'\n')
    summary=['# SDS active drawing audit',
             'Figures: '+str(report['figures']),
             'Dimensions: '+str(report['counts'].get('measurements',0)),
             'Hard errors: '+str(len(report['errors'])),
             'Relevance review flags: '+str(len(report['reviews'])),
             'Rendered: '+str(report.get('rendered','metadata-only')),
             '',
             '## Failures']
    summary += ['- '+str(x) for x in report['errors'][:100]]
    summary += ['', '## Manual relevance candidates']
    summary += ['- '+str(x) for x in report['reviews'][:100]]
    summary += ['', 'Every image needs a correct physical treatment, governing'
                    ' source, readable label, and practical engineering purpose.'
                    ' Contact sheets are review evidence, not automatic approval.']
    (OUT/'summary.md').write_text('\n'.join(summary)+'\n')
    print(json.dumps({k:v for k,v in report.items() if k not in ('errors','reviews')},
                     indent=2), 'errors',len(report['errors']),
          'manual_relevance',len(report['reviews']))
    return bool(report['errors'])

if __name__=='__main__':
    sys.exit(main())
