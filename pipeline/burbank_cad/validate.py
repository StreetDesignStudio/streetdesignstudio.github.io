"""Validate the delivered CAD separation, coverage and artifact consistency."""
from __future__ import annotations
from collections import Counter
from pathlib import Path
import hashlib,json
import ezdxf
from .common import OUT,META
from .site import load_records


def validate():
    records=load_records()
    failures=[];sheets=[]
    if len(records)!=27 or {r['source_page'] for r in records}!=set(range(1,28)):
        failures.append('Expected exactly one reconstructed sheet for each source page 1 through 27')
    if len({r['standard'] for r in records})!=20:failures.append('Expected 20 standard entries')
    for r in records:
        path=OUT/(r['id']+'.dxf');doc=ezdxf.readfile(path);msp=doc.modelspace();audit=doc.audit();bad=[]
        if audit.has_errors:bad.append('DXF audit errors')
        if doc.units!=2:bad.append('INSUNITS not feet')
        if doc.dxfversion!='AC1015':bad.append('Not R2000 DXF')
        inserts=list(msp.query('INSERT'))
        if len(inserts)!=1 or inserts[0].dxf.name!=r['geometry_block']:bad.append('Expected one named geometry INSERT')
        elif tuple(inserts[0].dxf.insert)!=(0,0,0):bad.append('Geometry block insertion not origin')
        named=[b for b in doc.blocks if not b.name.startswith('*')]
        if len(named)!=1 or named[0].name!=r['geometry_block']:bad.append('Unexpected additional named block')
        geom=doc.blocks.get(r['geometry_block'])
        if geom.query('TEXT MTEXT ATTRIB ATTDEF DIMENSION LEADER MULTILEADER ACAD_TABLE'):bad.append('Annotation in geometry block')
        if any(e.dxf.layer.startswith('C-ANNO') for e in geom):bad.append('Annotation-layer entity in geometry block')
        if msp.query('TEXT ATTRIB ATTDEF'):bad.append('Non-MTEXT annotation text')
        if any(e.dxftype()!='INSERT' and not e.dxf.layer.startswith('C-ANNO') for e in msp):bad.append('Physical geometry leaked outside geometry block')
        if any(e.dxftype() in {'IMAGE','PDFUNDERLAY','DWFUNDERLAY','DGNUNDERLAY','OLE2FRAME'} for e in doc.entitydb.values() if e.is_alive):bad.append('Raster, underlay, or OLE content')
        texts=list(msp.query('MTEXT'))
        if len(texts)!=r['text_count']:bad.append('Metadata text count mismatch')
        if any(e.dxf.style!='ALBERT-SANS' for e in texts):bad.append('Unexpected MTEXT font style')
        if any(ord(c)>127 for e in texts for c in e.text):bad.append('Non-ASCII text encoding; use native CAD glyph codes')
        if len(geom)!=r['geometry_entities']:bad.append('Metadata geometry count mismatch')
        if not (OUT/(r['id']+'.svg')).is_file():bad.append('Missing actual-DXF SVG preview')
        failures += [r['id']+': '+v for v in bad]
        sheets.append({'id':r['id'],'source_page':r['source_page'],'geometry_block':r['geometry_block'],
            'geometry_entities':len(geom),'mtext_entities':len(texts),'rotated_mtext':sum(abs(e.get_rotation())>1e-8 for e in texts),
            'mtext_direct_in_modelspace':True,'annotations_in_geometry_block':0 if not geom.query('TEXT MTEXT ATTRIB ATTDEF DIMENSION LEADER MULTILEADER ACAD_TABLE') else len(geom.query('MTEXT TEXT')),
            'types_in_modelspace':dict(Counter(e.dxftype() for e in msp)),
            'dxf_sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'result':'FAIL' if bad else 'PASS'})
    report={'result':'FAIL' if failures else 'PASS','sheets':sheets,'failures':failures}
    (META/'structure-check.json').write_text(json.dumps(report,indent=2)+'\n')
    if failures:raise ValueError('\n'.join(failures))
    print(f"PASS: {len(records)} sheets, 20 standard entries; {sum(r['mtext_entities'] for r in sheets)} direct modelspace MTEXT entities; 27 isolated geometry blocks; no raster/underlay content")
    return report

if __name__=='__main__':validate()
