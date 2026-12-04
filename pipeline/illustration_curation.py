"""The reviewed active collection; retired artwork cannot re-enter a build."""
from __future__ import annotations
import copy
import hashlib
import json
from pathlib import Path
from PIL import Image

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'data/illustrations'
LEGACY=('banners','sections','plans','details','guidance-signals','guidance-operations','guidance-streets')
ACTIVE=('curated-legacy','dimensioned-signals','dimensioned-operations','dimensioned-streets',
        'dimensioned-lane-vehicle','dimensioned-lane-bikeway','dimensioned-lane-transit')


def audit():
    result=json.loads((DATA/'curation-audit.json').read_text())
    kept=set(result['retained_ids']);retired=set(result['retired_ids'])
    assert kept and not kept & retired, 'Invalid curation disposition'
    return result


def legacy_rows():
    all_rows={}
    for family in LEGACY:
        for row in json.loads((DATA/(family+'.json')).read_text()):
            assert row['id'] not in all_rows, row['id']
            all_rows[row['id']]=row
    disposition=audit()
    assert set(all_rows)==set(disposition['retained_ids'])|set(disposition['retired_ids']), 'Every legacy figure needs a reviewed disposition'
    return [copy.deepcopy(all_rows[key]) for key in disposition['retained_ids']]


def validate_active(rows):
    disposition=audit();ids={r['id'] for r in rows}
    assert rows and len(ids)==len(rows), 'Empty collection or duplicate IDs'
    assert not ids & set(disposition['retired_ids']), 'Retired artwork returned'
    assert set(disposition['retained_ids']) <= ids, 'Reviewed retained figure omitted'
    for row in rows:
        assert 'axo' not in row.get('view','').lower(), row['id']
        if row['id'] not in disposition['retained_ids']:
            assert row.get('dimensioned'), ('New artwork must explain a measurement',row['id'])
            measurements=row.get('dimensions',{}).get('measurements',[])
            assert measurements and all(m.get('label') and len(m.get('points',[]))==2 and m['points'][0]!=m['points'][1] for m in measurements), ('Missing measurement endpoints',row['id'])
            assert row.get('source_placements') and row.get('source_clause') and row.get('source_urls'), ('Missing source evidence',row['id'])
            assert row.get('vector'), ('Missing editable vector',row['id'])
    return rows


def active_rows():
    rows=[]
    for family in ACTIVE:rows.extend(json.loads((DATA/(family+'.json')).read_text()))
    return validate_active(rows)



def render_rideable_width_flagship():
    """Replace the source-era colored perspective with an orthographic width plate.

    Keep exact original 10 + 3 + 7 ft example; subdivide the 10-ft bicycle
    band into 1.5 ft gutter and 8.5 ft riding space. These are example inputs,
    not an inferred minimum bike-lane standard.
    """
    from dimensioned_common import Canvas, P
    c=Canvas('Bike zone: nominal width is not all rideable width',
             'Illustrative allocation: the gutter is inside the bike zone; the parking door buffer is separate.',
             view='PLAN / DIMENSIONED ALLOCATION',
             source='NACTO Urban Bikeway Design Guide · example geometry; confirm local criteria.')
    # W = 20 ft shown, fixed at 79 px/ft; no scaling/geometry inference.
    x0=100; scale=79
    x1=x0+1.5*scale
    x2=x0+10*scale
    x3=x0+13*scale
    x4=x0+20*scale
    top=325;bottom=705
    c.rect((x0,top,x1,bottom),'#DEE5E4',P['ink'],2)
    c.rect((x1,top,x2,bottom),'#D3E8DE',P['ink'],2)
    c.rect((x2,top,x3,bottom),'#F1F2F0',P['ink'],2)
    c.rect((x3,top,x4,bottom),'#E4E6E3',P['ink'],2)
    # Gutter face and joint are real geometry references, not arbitrary arrow art.
    c.line([(x0,top),(x0,bottom)],P['ink'],6)
    c.line([(x1,top),(x1,bottom)],P['ink'],3)
    for xx in range(round(x2)+10,round(x3)-10,30):
        c.line([(xx,top),(min(xx+55,x3-4),bottom)],'#9EAEAA',2)
    c.text((x0+x1)/2,450,'GUTTER',25,P['ink'],True,anchor='mt')
    c.text((x1+x2)/2,445,'USABLE RIDING BAND',33,P['ink'],True,anchor='mt')
    c.text((x1+x2)/2,520,'8.5 FT',43,P['ink'],True,anchor='mt')
    c.text((x2+x3)/2,445,'DOOR BUFFER',25,P['ink'],True,anchor='mt')
    c.text((x3+x4)/2,445,'PARKING ENVELOPE',30,P['ink'],True,anchor='mt')
    c.text((x3+x4)/2,530,'7 FT',43,P['ink'],True,anchor='mt')
    c.dim_h(x0,x1,765,'1.5 ft gutter',ref_y=bottom)
    c.dim_h(x1,x2,765,'8.5 ft rideable',ref_y=bottom)
    c.dim_h(x2,x3,765,'3 ft door buffer',ref_y=bottom)
    c.dim_h(x3,x4,765,'7 ft parking',ref_y=bottom)
    c.dim_h(x0,x2,900,'10 ft nominal bike zone',ref_y=bottom)
    c.dim_h(x0,x4,973,'20 ft total illustrated allocation',ref_y=bottom)
    c.note(90,1038,'This diagram is an example of measurement components, not an adopted facility minimum.',1600)
    return c.im

def render_retained():
    """Render only accepted legacy figures, preserving their source metadata."""
    import illustrations_sections as sections
    import illustrations_guidance_signals as signals
    import illustrations_guidance_operations as operations
    rows=legacy_rows()
    section_specs={r['id']:r for r in sections.specs()}
    signal_specs={r['id']:r for r in signals.recipes()}
    operation_specs={r['title']:r for r in operations.RECIPES}
    operation_sources=operations.source_sections()
    for row in rows:
        if row['id'] in {
            'guidance-operations-california-temporary-stripes-have-a-prescribed-short-segment-pattern',
            'guidance-operations-portable-message-board-mounting-height-depends-on-location',
            'guidance-operations-temporary-lane-separator-bases-have-sloping-sides',
        }:
            for target in row['source_placements']:target['supplement']=True
            row['supplement_reason']='Retained after full-resolution review: this plate identifies the cited physical width, clearance, or profile endpoints beside the publisher content.'
        row['source_urls']=[u.replace('kno_11th_Edition.htm','kno_11th_Editionr1.htm') for u in row['source_urls']]
        key=row['id'];folder=ROOT/'public'/Path(row['src']).parent.relative_to('/')
        folder.mkdir(parents=True,exist_ok=True);(folder/'thumbs').mkdir(exist_ok=True)
        if key in section_specs:
            im,used,total=sections.render(section_specs[key])
        elif key=='section-bike-zone-rideable-width':
            im=render_rideable_width_flagship()
            row['alt']='Orthographic plan of an illustrative 20-ft allocation: 1.5-ft gutter plus 8.5-ft rideable space make a 10-ft bike zone; 3-ft door buffer and 7-ft parking outside.'
            row['credit']='SDS dimensioned explanatory plate; illustrative widths, not an issued standard.'
        elif key in signal_specs:
            im=signals.render(signal_specs[key])
        elif row['title'] in operation_specs:
            recipe=operation_specs[row['title']]
            im=operations.render(recipe,operation_sources[recipe['scope']+':'+recipe['section']])
            if 'portable-message-board' in key:
                row['description']='The bottom of the operating message board shall be at least 7 feet above the roadway in urban areas and at least 5 feet in rural areas. Measure to the board bottom, not its trailer or support.'
                row['alt']=row['description']
        else:raise ValueError(('No retained renderer',key))
        full=ROOT/'public'/row['src'].lstrip('/');thumb=ROOT/'public'/row['thumb'].lstrip('/')
        im.save(full,'WEBP',quality=90,method=6)
        th=im.copy();th.thumbnail((480,480),Image.Resampling.LANCZOS);th.save(thumb,'WEBP',quality=86,method=6)
        row.update(width=im.width,height=im.height,sha256=hashlib.sha256(full.read_bytes()).hexdigest(),bytes=full.stat().st_size,
                   curation_status='Retained after source and full-resolution visual review')
    (DATA/'curated-legacy.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'retained_figures':len(rows)}))
    return rows


if __name__=='__main__':render_retained()
