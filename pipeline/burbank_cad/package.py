"""Package the reviewed, proven native DWG/DXF Burbank detail set."""
from __future__ import annotations
from pathlib import Path
import hashlib,json,shutil,zipfile
from .common import ROOT,OUT,META
from .site import load_records


def digest(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def build():
    records=load_records()
    assert len(records)==27 and {r['source_page'] for r in records}==set(range(1,28))
    proof=[]
    for r in records:
        p=OUT/(r['id']+'.dwg');report=META/'verification'/(r['id']+'.dwg-report.json')
        assert p.exists() and p.read_bytes()[:6]==b'AC1015',str(p)
        v=json.loads(report.read_text())
        assert v['result']=='PASS',str(report)
        assert v['attempts'][-1]['checks']['libredwg']['result']=='PASS' and v['attempts'][-1]['checks']['libdxfrw']['result']=='PASS',str(report)
        assert v['source_sha256']==digest(OUT/(r['id']+'.dxf')) and v['dwg_sha256']==digest(p),str(report)
        item={k:r[k] for k in ('id','standard','title','source_page','source_date','sheet','sheets','geometry_block','units','scale')}
        item['files']={ext:{'name':r['id']+'.'+ext,'sha256':digest(OUT/(r['id']+'.'+ext)), 'bytes':(OUT/(r['id']+'.'+ext)).stat().st_size} for ext in ('dwg','dxf','svg')}
        item['verification']='PASS: independent LibreDWG and libdxfrw reads, native MTEXT structure/alignment, complete geometry and source comparison'
        item['source_notes']=r.get('review_notes',[])
        proof.append(item)
    catalog={'version':1,'published':'2026-12-01','sheets':27,'standards':20,'format':'AutoCAD R2000 / AC1015','units':'feet','scale':'Schematic / NTS; printed dimension labels control','font':'Albert Sans Regular (included, SIL Open Font License)','native_autocad_tested':False,'source_index':'source-index.json','drawings':proof}
    (OUT/'manifest.json').write_text(json.dumps(catalog,indent=2)+'\n')
    shutil.copy2(META/'source-index.json',OUT/'source-index.json')
    lines=[
        'BURBANK EDITABLE CAD DETAILS - STREET DESIGN STUDIO',
        '27 drawing sheets / 20 Burbank standard-detail entries',
        'https://streetdesignstudio.github.io/cad/burbank/',
        '',
        'FILES AND DRAWING SETUP',
        'Each DWG is an AutoCAD R2000 drawing (AC1015). A matching DXF and SVG preview are included.',
        'Drawing units: feet (INSUNITS=2). These are schematic / NTS detail sheets. Printed dimension labels control. The presentation layout is not a 1:1 construction or surveying model.',
        'Each sheet has exactly one named geometry block, BURBANK_<STANDARD>_S<NN>_GEOMETRY. It contains the physical detail linework, symbols, solids and hatches. The TC-REQ text-only document has an empty named geometry block.',
        'All annotation text is native MTEXT directly in model space, outside the geometry block. Dimension lines, leaders, table grids and keynote symbols are independent annotation entities, on C-ANNO-* layers. Dimension labels are editable MTEXT; they are not associative DIMENSION objects.',
        'C-DETAIL-GEOM / C-DETAIL-MARKING / C-DETAIL-HIDDEN hold the geometry. C-ANNO-TEXT / C-ANNO-DIMS / C-ANNO-LEADER / C-ANNO-FRAME hold annotations and sheet frame.',
        'Pavement word contours (STOP and BUMP) and standard traffic symbols are physical marking geometry. Sign panel legends, labels, notes and dimensions remain MTEXT.',
        '',
        'FONT AND REUSE',
        'Install fonts/AlbertSans-Regular.ttf before opening the drawings to preserve the reviewed wrapping and alignment. The font license is fonts/OFL.txt. The font is supplied separately, not embedded in the DWG.',
        'To reuse a complete annotated detail, copy its geometry block and the separate annotation objects together. To reuse just the geometry, select only the named geometry INSERT. Do not scale this NTS presentation by measuring its graphic lengths.',
        '',
        'SOURCE AND VERIFICATION',
        'These are editable reconstructions of the original City of Burbank reference sheets linked in source-index.json and on the site. No City seal, signature, or new agency approval is reproduced. Check the original sheet/date and applicable project requirements before construction use.',
        'Every DWG was independently read by LibreDWG and libdxfrw and compared with its source DXF. All checks passed, including units, named blocks, geometry and native MTEXT content, effective rotation, alignment, width, style, height and spacing. Verification receipts are in verification/.',
        'Reader-only MTEXT direction/angle representation was normalized to its effective orientation before running the unchanged CAD geometry comparator. Direction corruption tests verify that real rotation changes fail. Unicode degree and plus/minus glyphs use native ASCII CAD control codes (%%d and %%p) for R2000 interoperability.',
        'Native Autodesk AutoCAD was not available for a separate application-level open/save test. The SVG previews were rendered from the actual editable DXFs and visually reviewed.',
        '',
        'PRINTED SOURCE ITEMS RETAINED',
    ]
    for r in records:
        for note in r.get('review_notes',[]):lines.append(f"- {r['standard']} sheet {r['sheet']}: {note}")
    lines+=['','SHEET INDEX']
    for r in records:lines.append(f"{r['id']} | {r['title']} | Source page {r['source_page']} | {r['source_date']}")
    (OUT/'README.txt').write_text('\n'.join(lines)+'\n')
    archive=OUT/'BURBANK-CAD-DETAILS.zip'
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for r in records:
            for ext in ('dwg','dxf','svg'):
                p=OUT/(r['id']+'.'+ext);z.write(p,p.name)
            p=META/'verification'/(r['id']+'.dwg-report.json');z.write(p,'verification/'+p.name)
        for name in ('README.txt','manifest.json','source-index.json'):z.write(OUT/name,name)
        for name in ('reader-normalization-self-test.json','structure-check.json','visual-roundtrip.json'):
            z.write(META/'verification'/name,'verification/'+name)
        for p in sorted((OUT/'fonts').iterdir()):z.write(p,'fonts/'+p.name)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        assert len([n for n in z.namelist() if n.endswith('.dwg')])==27
    print(json.dumps({'archive':str(archive),'bytes':archive.stat().st_size,'sha256':digest(archive),'drawings':27,'standard_entries':20},indent=2))
    return archive

if __name__=='__main__':build()
