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
            im=Image.open(DATA/'section-flagships/bike-zone-rideable-width.png').convert('RGB')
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
