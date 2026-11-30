"""Rebuild the narrow static native sign correction overlay in a NEW work folder.

Usage:
  python pipeline/build_native_sign_identity.py --repository . --work /tmp/native-repair-new \
      --cad-skill /path/to/fp-cad-convert [--dependency-path /path/to/python/deps]

Uses the existing issued-face tracer, sign-cell writer, and the CAD conversion
skill's full two-reader proof. Source archives and source artwork are read only.
The original pre-correction release is reconstructed as the pinned baseline,
then four static cells and the corrected master are built and independently read.
Outputs, previews, proof reports, and the proposed data archive stay under --work.
No dynamic CAD authoring or user AutoCAD/LISPS folders are involved.
"""
from pathlib import Path
from contextlib import ExitStack
from unittest.mock import patch
import argparse
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import gc

SOURCE_PINS = {
    'R3-12.svg': 'dc06b088c56b5ef1f442de39f57b37f8a4630cfbea38f61fa92c9f40fed7988a',
    'R3-12e.svg': '8dba98776a9c2ce287c158f63b4439b473193d1cd606951d395b5d85d2b8949a',
    'R6-1__Sheet_2_of_2.svg': '96d67b86afbb304f3282f37ffec88d9ad1c4ec24c19c4d2a5d4245013c8bbaa7',
}
BASE_MASTER = '9d2754bced2be1873e08fc0dcec924ec2d4c7453b3c538104efc4d0908c01b91'

def build_geometry(root, repo, tools):
    ROOT=root;SITE=repo
    import gzip,hashlib,json,sys
    import ezdxf
    from ezdxf import bbox
    from cad_blocks.masks import read_mask
    from cad_blocks.geometry import scaled_marks,write_geometry
    from cad_blocks.web_entities import native_sections
    from sign_cells import cell_document,r2000_document,parse_fragment
    stage=ROOT/'stage'
    for folder in ('physical','cells','geometry'):(stage/folder).mkdir(exist_ok=True)
    assert hashlib.sha256((SITE/'public/signs/R3-12.svg').read_bytes()).hexdigest()=='dc06b088c56b5ef1f442de39f57b37f8a4630cfbea38f61fa92c9f40fed7988a'
    assert hashlib.sha256((SITE/'public/signs/R3-12e.svg').read_bytes()).hexdigest()=='8dba98776a9c2ce287c158f63b4439b473193d1cd606951d395b5d85d2b8949a'
    marks,rect=read_mask(stage/'R3-12.png');transformed=scaled_marks(marks,rect,30,42)
    doc=r2000_document();block=doc.blocks.new('R3-12');block.block_record.dxf.units=1
    write_geometry(block,transformed,30,42,solid_symbol=False);doc.modelspace().add_blockref('R3-12',(0,0))
    physical=stage/'physical/official-r3-12.dxf';doc.saveas(physical)
    ext=bbox.extents(block);bounds=[ext.extmin.x,ext.extmin.y,ext.extmax.x,ext.extmax.y]
    _,fragment,n=next(native_sections(physical,{'R3-12':{'id':'official-r3-12'}}))
    compressed=gzip.compress(fragment,compresslevel=8,mtime=0);(stage/'geometry/official-r3-12.dxf.gz').write_bytes(compressed)
    index={'official-r3-12':dict(name='R3-12',bytes=len(compressed),sha256=hashlib.sha256(compressed).hexdigest(),entities=n,bounds=[round(v,8) for v in bounds])}
    source=json.loads((ROOT/'source-snapshots/geometry/index.json').read_text())
    for key,oldkey,name,code in [('official-r3-12','official-r3-12','R3-12','R3-12'),('official-r3-12e','official-r3-12','R3-12E','R3-12e'),('fp-signs-757b','fp-signs-757b','R3-12-HIST-FP','R3-12'),('mutcd-sheet-r3-12-106c6','mutcd-sheet-r3-12-106c6','R3-12-HIST-MUTCD','R3-12')]:
     if key!='official-r3-12':
      data=(ROOT/'source-snapshots/geometry'/f'{oldkey}.dxf.gz').read_bytes();(stage/'geometry'/f'{key}.dxf.gz').write_bytes(data)
      assert hashlib.sha256(data).hexdigest()==source[oldkey]['sha256']
      index[key]={**source[oldkey],'name':name};text=gzip.decompress(data).decode();bounds=index[key]['bounds']
     else:text=fragment.decode();bounds=index[key]['bounds']
     cell=cell_document(name,code,text,bounds);cell.saveas(stage/'cells'/f'{key}.dxf')
     if key!='official-r3-12':
      orig=parse_fragment(text);physicaldoc=r2000_document();b=physicaldoc.blocks.new(name);b.block_record.dxf.units=1
      for e in orig.modelspace():b.add_entity(e.copy())
      physicaldoc.modelspace().add_blockref(name,(0,0));physicaldoc.saveas(stage/'physical'/f'{key}.dxf')
     print(key,name,'entities',len(cell.blocks[name]),'units',cell.units,'bounds',bounds)
    (stage/'geometry/index.json').write_text(json.dumps(index,indent=2)+'\n')

def build_master(root, repo, tools):
    ROOT=root;SITE=repo
    import hashlib,json
    import ezdxf
    from ezdxf.lldxf.tagwriter import TagCollector
    source=ROOT/'stage/master-source/published-master.dxf'
    doc=ezdxf.readfile(source)
    def signature(entities):
     rows=[]
     for e in entities:
      rows.append([(t.code,str(t.value)) for t in TagCollector.dxftags(e) if t.code not in (5,330)])
     return hashlib.sha256(json.dumps(rows,separators=(',',':')).encode()).hexdigest()
    before={b.name:signature(b) for b in doc.blocks if not b.name.startswith('*')}
    model=doc.modelspace();before_model=[signature([e]) for e in model]
    # Preserve the existing p127 geometry without reshaping, then put the true p122 face under R3-12.
    old=doc.blocks['R3-12'];reissued=doc.blocks.new('R3-12E');reissued.block_record.dxf.units=1
    for e in old:reissued.add_entity(e.copy())
    assert signature(reissued)==before['R3-12']
    for e in list(old):old.delete_entity(e)
    correct=ezdxf.readfile(ROOT/'stage/physical/official-r3-12.dxf')
    for e in correct.blocks['R3-12']:old.add_entity(e.copy())
    for key,name in [('fp-signs-757b','R3-12-HIST-FP'),('mutcd-sheet-r3-12-106c6','R3-12-HIST-MUTCD')]:
     d=ezdxf.readfile(ROOT/'stage/physical'/f'{key}.dxf');b=doc.blocks.new(name);b.block_record.dxf.units=1
     for e in d.blocks[name]:b.add_entity(e.copy())
    # Append a clearly labeled group; existing catalog positions and all other geometry stay unchanged.
    y=-3596.0
    model.add_text('ADDITIONAL REGULATORY SIGN VARIANTS',dxfattribs={'layer':'CATALOG LABELS','height':3.4,'insert':(-46.2336,y+62)})
    for x,name,title,note,scale in [(0.,'R3-12E','R3-12e','30 x 42 in',1.),(107.52,'R3-12-HIST-FP','R3-12 - HISTORICAL (FP)','Physical size unverified',60.),(215.04,'R3-12-HIST-MUTCD','R3-12 - HISTORICAL (MUTCD)','Physical size unverified',60.)]:
     model.add_blockref(name,(x,y),dxfattribs={'layer':'0','xscale':scale,'yscale':scale,'zscale':scale})
     model.add_text(title,dxfattribs={'layer':'CATALOG LABELS','height':2.3,'insert':(x-46.2336,y-50)})
     model.add_text(note,dxfattribs={'layer':'CATALOG LABELS','height':2.1,'insert':(x-46.2336,y-54.2)})
    after={b.name:signature(b) for b in doc.blocks if not b.name.startswith('*')}
    assert all(after[n]==sha for n,sha in before.items() if n!='R3-12')
    assert [signature([e]) for e in list(model)[:len(before_model)]]==before_model
    assert after['R3-12E']==before['R3-12']
    assert after['R6-1']==before['R6-1']
    out=ROOT/'stage/master-corrected';out.mkdir(exist_ok=True);doc.saveas(out/'master.dxf')
    receipt={'originalBlocks':len(before),'correctedBlocks':len(after),'originalModelEntities':len(before_model),'correctedModelEntities':len(model),'unchangedNamedBlocks':len(before)-1,'originalModelEntitiesPreserved':True,'oldR3GeometryPreservedAs':'R3-12E','oldR3GeometryFingerprint':before['R3-12'],'newR3GeometryFingerprint':after['R3-12'],'r6GeometryUnchanged':True,'units':doc.units}
    (ROOT/'proof/master-structure.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt,indent=2))

def render_review(root, repo, tools):
    ROOT=root;SITE=repo
    BIN=Path(tools["LIBREDWG_DWG2DXF"]).parent
    import json,subprocess,sys,hashlib,zipfile
    import ezdxf
    from ezdxf.addons.drawing import RenderContext
    from PIL import Image,ImageOps,ImageDraw,ImageFont
    from render_cad_sign_art import render
    review=ROOT/'review';(review/'native').mkdir(exist_ok=True);(ROOT/'stage/previews').mkdir(exist_ok=True)
    rows=[('official-r3-12','R3-12','Current R3-12 / source p122'),('official-r3-12e','R3-12E','Current R3-12e / source p127'),('fp-signs-757b','R3-12-HIST-FP','Historical R3-12 / FP library'),('mutcd-sheet-r3-12-106c6','R3-12-HIST-MUTCD','Historical R3-12 / MUTCD library')]
    for key,name,title in rows:
     native=ROOT/'stage/verified-cells'/f'{key}.dwg';dxf=review/'native'/f'{key}.dxf'
     if not dxf.exists():subprocess.run([str(BIN/'dwg2dxf'),'-y','-o',str(dxf),str(native)],check=True,capture_output=True)
     doc=ezdxf.readfile(dxf);block=doc.blocks[name]
     image=render(doc,RenderContext(doc),{'entities':[e.dxf.handle for e in block]})
     image.save(review/'native'/f'{key}.png')
     if key=='official-r3-12':
      image.thumbnail((344,344),Image.Resampling.LANCZOS);image.convert('L').save(ROOT/'stage/previews'/f'{key}.webp','WEBP',lossless=True,method=4)
    manifest=json.loads((ROOT/'source-snapshots/source-manifest.json').read_text());records={r['id']:r for r in manifest['records']}
    with zipfile.ZipFile(SITE/'data/reference/cad-block-downloads/regulatory.zip') as z:
     for target,source in [('official-r3-12e','official-r3-12'),('fp-signs-757b','fp-signs-757b'),('mutcd-sheet-r3-12-106c6','mutcd-sheet-r3-12-106c6'),('official-r6-1','official-r6-1')]:
      rec=records[source];payload=z.read('previews/'+Path(rec['preview']).name)
      assert len(payload)==rec['previewBytes'] and hashlib.sha256(payload).hexdigest()==rec['previewSha256']
      (ROOT/'stage/previews'/f'{target}.webp').write_bytes(payload)
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',20)
    small=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',16)
    board=Image.new('RGB',(1440,960),'#fafafa');draw=ImageDraw.Draw(board)
    for n,(key,name,title) in enumerate(rows):
     x=n*360;draw.text((x+12,12),title,fill='#163e39',font=small)
     original=ROOT/'stage'/('R3-12.png' if key=='official-r3-12' else 'R3-12e.png') if key.startswith('official') else ROOT/'stage/previews'/f'{key}.webp'
     for pos,source,label in [(0,original,'Verified source face'),(1,review/'native'/f'{key}.png','Reopened native DWG')]:
      yy=50+pos*445;im=Image.open(source).convert('RGB');im.thumbnail((326,380),Image.Resampling.LANCZOS)
      board.paste(im,(x+(360-im.width)//2,yy+(380-im.height)//2));draw.text((x+12,yy+392),label,fill='#163e39',font=small)
    board.save(review/'native-source-comparison.png')
    print('Saved',review/'native-source-comparison.png')

def package_overlay(root, repo, tools):
    ROOT=root;SITE=repo
    STAGE=ROOT/"stage";DEST=ROOT/"overlay/data/reference"
    from copy import deepcopy
    import hashlib,json,zipfile,io
    RELEASE='static-sign-identity-20261130'
    def dump(value):return (json.dumps(value,ensure_ascii=False,indent=2)+'\n').encode()
    def sha(data):return hashlib.sha256(data).hexdigest()
    def pin(data):return dict(bytes=len(data),sha256=sha(data))
    raw=json.loads((ROOT/'source-snapshots/source-manifest.json').read_text());original={r['id']:r for r in raw['records']}
    published=json.loads((ROOT/'source-snapshots/published-manifest.json').read_text());public={r['id']:r for r in published['records']}
    geo=json.loads((STAGE/'geometry/index.json').read_text());before=json.loads((ROOT/'source-snapshots/geometry/index.json').read_text())
    payload={};files={};patches={};added={}
    names={'fp-signs-757b':'R3-12-HIST-FP','mutcd-sheet-r3-12-106c6':'R3-12-HIST-MUTCD'}
    for key in geo:
     native=(STAGE/'verified-cells'/f'{key}.dwg').read_bytes();preview=(STAGE/'previews'/f'{key}.webp').read_bytes()
     payload[f'dwg/{key}.dwg']=native;payload[f'previews/{key}.webp']=preview;payload[f'geometry/{key}.dxf.gz']=(STAGE/'geometry'/f'{key}.dxf.gz').read_bytes()
     report=json.loads((STAGE/'verified-cells'/f'{key}.dwg-report.json').read_text())
     assert report['result']=='PASS' and set(report['attempts'][-1]['checks'])=={'libredwg','libdxfrw'} and all(v['result']=='PASS' for v in report['attempts'][-1]['checks'].values())
     payload[f'proof/{key}.json']=dump(report)
     files[key]={'dwg':f'dwg/{key}.dwg','preview':f'previews/{key}.webp'}
     common=dict(blockName=geo[key]['name'],masterBlockName=geo[key]['name'],file='individual/regulatory/'+('size-unknown/' if key in names else '')+geo[key]['name']+'.dwg',
                 **pin(native),preview='/figs/cad-blocks/'+key+'.webp',previewBytes=len(preview),previewSha256=sha(preview),
                 format='table cell',cell=published['cell']['cell'],insertionPoint='lower-left cell corner',codeText='MTEXT ROMANS',roundTrip=True,
                 sourceGeometrySha256=geo[key]['sha256'],nativeIdentityCorrection=RELEASE,
                 roundTripProof={'readers':['LibreDWG','LibreCAD libdxfrw'],'toleranceDrawingUnits':0.001,'insunits':1,'sourceDxfSha256':sha((STAGE/'cells'/f'{key}.dxf').read_bytes())})
     if key=='official-r3-12':
      common.update(referenceAsset='/signs/R3-12.svg',referenceSha256=sha((SITE/'public/signs/R3-12.svg').read_bytes()),
          sourceUrl=original[key]['sourceUrl'].replace('#page=127','#page=122'),description='HOV 2+ lane ahead',entityCount=16,solidHatches=16,
          geometryFingerprint=sha(payload[f'geometry/{key}.dxf.gz']),observations=[{'id':key,'sourceDrawing':'official-standard','sourceHandle':'','space':'','code':'R3-12'}],
          sourceLabels=['Issued sign reference'],aliases=['R3-12'],supersedesNativeSha256=public[key]['sha256'],
          note='Monochrome reconstruction of the FHWA p122 issued R3-12 face; nominal panel 30 × 42 inches. The former p127 face is separately labeled R3-12e.')
     elif key=='official-r3-12e':
      rec=deepcopy(public['official-r3-12']);rec.update(common)
      rec.update(id=key,code='R3-12e',aliases=['R3-12e'],referenceAsset='/signs/R3-12e.svg',description='Left lane HOV 2+ only, 1/2 mile',
          signUrl='/signs/r3-12e/',recordUrl='/signs/cad/#block-official-r3-12e',aliasSignUrls=[],sourceLabels=['Issued sign reference'],
          observations=[{'id':key,'sourceDrawing':'official-standard','sourceHandle':'','space':'','code':'R3-12e'}],
          originalNativeRecord={'id':'official-r3-12','code':'R3-12','file':public['official-r3-12']['file'],'sha256':public['official-r3-12']['sha256'],'sourceArchiveSha256':original['official-r3-12']['sha256']},
          note='The unchanged p127 issued face formerly carried the R3-12 label. Reissued as R3-12e with corrected native block and caption labels; original source geometry is preserved exactly.')
      added[key]=rec;continue
     else:
      label='FP library' if key=='fp-signs-757b' else 'MUTCD drawing library'
      common.update(description='Historical restricted-lane ENDS sign ('+label+')',variantLabel='Historical ENDS face · '+label,aliases=['R3-12'],
                    historicalLegend='RESTRICTED LANE / diamond / ENDS',geometryStatus='documented historical source variant',
                    currentArtworkId=None,note='Historical source variant, not the current issued R3-12 or R3-12e face. Original source geometry retained; physical fabrication size is unverified.')
     expected={'code':original[key]['code'],'referenceSha256':original[key].get('referenceSha256'),'sha256':public[key]['sha256'] if key in public else original[key]['sha256']}
     patches[key]={'sourceRecordSha256':sha(dump(original[key])),'expectedHydrated':expected,'set':common,'remove':['currentArtworkUrl']+(['sourceBlockSha256'] if key=='official-r3-12' else [])}
    r6='official-r6-1'
    patches[r6]={'sourceRecordSha256':sha(dump(original[r6])),
     'expectedHydrated':{'code':'R6-1','sha256':public[r6]['sha256'],'referenceAsset':'/signs/R6-1__Sheet_1_of_2.svg','referenceSha256':original[r6]['referenceSha256']},
     'set':{'referenceAsset':'/signs/R6-1__Sheet_2_of_2.svg','description':'One way sign (left arrow)','variantLabel':'Left arrow · issued layout','direction':'left',
            'note':'Left-arrow R6-1 face from FHWA p242 (Sheet 2 of 2). Native geometry and file bytes are unchanged.'},'remove':[]}
    payload['master-identity.patch.zst']=(STAGE/'master-identity.patch.zst').read_bytes()
    master_before=(ROOT/'source-snapshots/published-master.dwg').read_bytes();master_after=(STAGE/'verified-master/master.dwg').read_bytes()
    master_report=json.loads((STAGE/'verified-master/master.dwg-report.json').read_text());assert master_report['result']=='PASS'
    payload['proof/master.json']=dump(master_report);payload['proof/master-structure.json']=(ROOT/'proof/master-structure.json').read_bytes()
    meta={'release':RELEASE,'expectedHydratedRecords':len(public)+2,'expectedFinalRecords':len(public)+3,'units':'inches',
          'nameOverrides':names,'patches':patches,'additions':added,'files':files,'geometry':geo,'geometryBefore':{k:v for k,v in before.items() if k!='official-r6-1'},
          'master':{'before':pin(master_before),'after':pin(master_after),'patch':'master-identity.patch.zst'},
          'sourcePreservation':'Original cad-block-downloads archives, sign-cells archive, and cad-sign-entities source archive are unchanged.',
          'scope':'Static native sign identity corrections only; no dynamic CAD authoring.'}
    legacy=(ROOT/'source-snapshots/original-official-r3-12.dwg').read_bytes()
    assert sha(legacy)==public['official-r3-12']['sha256']
    payload['archive/official-r3-12-before-correction.dwg']=legacy
    meta['archivedOriginals']=[{'id':'official-r3-12-before-correction','member':'archive/official-r3-12-before-correction.dwg',
        'file':'archive/20261130/official-r3-12-before-correction.dwg',**pin(legacy),'originalCode':'R3-12','actualFace':'R3-12e',
        'note':'Original mislabeled native cell, retained byte for byte for history. Use the corrected active R3-12e file for this issued face.'}]
    reference_name='CA-FHWA-SIGN-STANDARDS-REFERENCE.zip'
    reference_original=(SITE/'data/reference/cad-block-downloads'/reference_name).read_bytes()
    with zipfile.ZipFile(io.BytesIO(reference_original)) as reference_zip:
     reference_members={name:reference_zip.read(name) for name in reference_zip.namelist()}
    standards=json.loads(reference_members['sign-standards.json']);before_standards=deepcopy(standards['records']);standards_rows=standards['records']
    assert isinstance(standards_rows,dict)
    r3_reference=standards_rows['R3-12'];r3e_reference=standards_rows['R3-12E'];r6_reference=standards_rows['R6-1']
    assert r3_reference['referenceFace']['source'].endswith('#page=127') and r3e_reference['referenceFace'] is None
    assert r6_reference['referenceFace']['source'].endswith('#page=242') and r6_reference['referenceFace']['asset']=='/signs/R6-1__Sheet_1_of_2.svg'
    r3e_reference['referenceFace']={**deepcopy(r3_reference['referenceFace']),'asset':'/signs/R3-12e.svg'}
    r3e_reference['sizeBasis']='width-height';r3e_reference['nominalBounds']=deepcopy(r3_reference['nominalBounds']);r3e_reference['panelGeometry']=deepcopy(r3_reference['panelGeometry'])
    r3_reference['referenceFace']['source']=r3_reference['referenceFace']['source'].replace('#page=127','#page=122')
    r6_reference['referenceFace']['asset']='/signs/R6-1__Sheet_2_of_2.svg'
    r6_reference['notes']='The reference face is the left-arrow variant, FHWA Sheet 2 of 2 (PDF page 242).'
    changed=[code for code in standards_rows if standards_rows[code]!=before_standards[code]]
    assert set(changed)=={'R3-12','R3-12E','R6-1'}
    reference_members['sign-standards.json']=dump(standards);buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w') as out:
     for name,data in reference_members.items():
      info=zipfile.ZipInfo(name,(1980,1,1,0,0,0));info.external_attr=0o100644<<16
      out.writestr(info,data,zipfile.ZIP_DEFLATED,compresslevel=9)
    reference_corrected=buffer.getvalue()
    payload['reference/'+reference_name]=reference_corrected
    payload['archive/original-standards-reference.zip']=reference_original
    meta['standardReference']={'file':reference_name,'member':'reference/'+reference_name,'before':pin(reference_original),'after':pin(reference_corrected)}
    meta['archivedOriginals'].append({'id':'standards-reference-before-correction','member':'archive/original-standards-reference.zip',
     'file':'archive/20261130/CA-FHWA-SIGN-STANDARDS-REFERENCE-before-correction.zip',**pin(reference_original),
     'note':'Original reference archive retained byte for byte; corrected current copy fixes only R3-12, R3-12e and R6-1 source-face associations.'})
    payload['proof/reference-corrections.json']=dump({'changedCodes':changed,'unchangedRecords':len(standards_rows)-3,'otherZipMembersUnchanged':[n for n in reference_members if n!='sign-standards.json']})
    payload['metadata.json']=dump(meta)
    archive=DEST/'native-sign-identity-corrections.zip'
    with zipfile.ZipFile(archive,'w') as out:
     for name,data in sorted(payload.items()):
      info=zipfile.ZipInfo(name,(1980,1,1,0,0,0));info.external_attr=0o100644<<16
      out.writestr(info,data,zipfile.ZIP_DEFLATED,compresslevel=9)
    source_inputs=[]
    for rel in ['data/reference/cad-block-downloads/manifest.json','data/reference/cad-block-downloads/release.json','data/reference/cad-block-downloads/regulatory.zip','data/reference/cad-block-downloads/CA-FHWA-SIGN-STANDARDS-REFERENCE.zip','public/signs/R3-12.svg','public/signs/R3-12e.svg','public/signs/R6-1__Sheet_2_of_2.svg']:
     source_inputs.append({'file':rel,**pin((SITE/rel).read_bytes())})
    spec={'version':1,'release':RELEASE,'archive':{'file':archive.name,**pin(archive.read_bytes())},'sourceInputs':source_inputs,'members':{name:pin(data) for name,data in sorted(payload.items())}}
    (DEST/'native-sign-identity-corrections.json').write_bytes(dump(spec));(ROOT/'proof/overlay-metadata.json').write_bytes(dump(meta))
    print(json.dumps({'archive':str(archive),**spec['archive'],'members':len(payload),'records':meta['expectedFinalRecords'],'newId':'official-r3-12e','historicalKept':list(names),'r6FileUnchanged':public[r6]['sha256']},indent=2))

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--repository', type=Path, default=Path.cwd())
    parser.add_argument('--work', type=Path, required=True)
    parser.add_argument('--cad-skill', type=Path, required=True)
    parser.add_argument('--dependency-path', type=Path)
    args = parser.parse_args()
    repo, root, skill = args.repository.resolve(), args.work.resolve(), args.cad_skill.resolve()
    if root.exists() and any(root.iterdir()):
        raise SystemExit('Choose a new empty work folder; previous outputs are preserved.')
    if not (skill/'scripts/chatgpt.py').is_file():
        raise SystemExit('Use the installed fp-cad-convert skill folder.')
    for folder in ['source-snapshots/geometry', 'stage', 'review', 'proof', 'overlay/data/reference', 'public/signs']:
        (root/folder).mkdir(parents=True, exist_ok=True)
    (root/'data').symlink_to(repo/'data', target_is_directory=True)
    sys.path[:0] = ([str(args.dependency_path.resolve())] if args.dependency_path else []) + [str(repo/'pipeline'), str(Path(__file__).resolve().parent)]
    os.chdir(root)
    tracked = list((repo/'data/reference/cad-block-downloads').iterdir())
    tracked += [repo/'data/reference'/name for name in ['sign-cells.zip','speed-faces.zip','plan-face-blocks.zip','additional-sign-blocks.zip']]
    tracked += list((repo/'data/reference').glob('cad-sign-entities.zip*'))
    tracked += [repo/'public/signs'/name for name in SOURCE_PINS]
    originals = {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in tracked if p.is_file()}
    for name, expected in SOURCE_PINS.items():
        data=(repo/'public/signs'/name).read_bytes()
        if hashlib.sha256(data).hexdigest()!=expected:
            raise ValueError('Issued source changed: '+name)
        (root/'public/signs'/name).write_bytes(data)
        (root/'source-snapshots'/('source-'+name)).write_bytes(data)
    for name in ['manifest.json','release.json']:
        shutil.copy2(repo/'data/reference/cad-block-downloads'/name,root/'source-snapshots'/('source-'+name))

    def worker(*arguments):
        result=subprocess.run([sys.executable,str(skill/'scripts/chatgpt.py'),'run',*map(str,arguments)],cwd=root,capture_output=True,text=True)
        print(result.stdout,end='',flush=True)
        if result.returncode:
            print(result.stderr,file=sys.stderr)
            raise subprocess.CalledProcessError(result.returncode,result.args,result.stdout,result.stderr)
        return result.stdout
    preflight=worker('scripts/selftest.py')
    if 'PASS | mode: full' not in preflight:
        raise ValueError('The full CAD conversion proof runtime is required.')
    tools=json.loads(worker('scripts/tools.py','--json'))['tools']

    # Reconstruct the pinned original release, excluding the overlay being rebuilt.
    # All underlying original manifest/archive hashes are still checked by hydrate.
    import native_sign_identity as identity
    import sign_names
    import cad_block_package
    sign_names._catalog=sign_names._keep=sign_names._names=sign_names._renamed=None
    with ExitStack() as stack:
        stack.enter_context(patch.object(identity,'name_overrides',return_value={}))
        stack.enter_context(patch.object(identity,'source_catalog',side_effect=lambda rows:rows))
        stack.enter_context(patch.object(identity,'apply_release',side_effect=lambda manifest,public:manifest))
        baseline=cad_block_package.hydrate()
    if len(baseline['records'])!=730 or baseline['masterSha256']!=BASE_MASTER:
        raise ValueError('Original native baseline differs from the reviewed release.')
    folder=root/'public/downloads/sign-blocks'
    shutil.copy2(folder/'manifest.json',root/'source-snapshots/published-manifest.json')
    shutil.copy2(folder/'master.dwg',root/'source-snapshots/published-master.dwg')
    r3=next(row for row in baseline['records'] if row['id']=='official-r3-12')
    if r3['sha256']!='4105de3b336d8306a036f0fd1b48a713303dab5e9be81fa6b3fc06d5842462da':
        raise ValueError('Original mislabeled cell changed.')
    shutil.copy2(folder/r3['file'],root/'source-snapshots/original-official-r3-12.dwg')

    from cad_blocks.web_entities import open_archive, SOURCE
    keys=('official-r3-12','fp-signs-757b','mutcd-sheet-r3-12-106c6','official-r6-1')
    with open_archive(SOURCE) as archive:
        index=json.loads(archive.read('index.json'))
        for key in keys:
            data=archive.read(key+'.dxf.gz')
            if len(data)!=index[key]['bytes'] or hashlib.sha256(data).hexdigest()!=index[key]['sha256']:
                raise ValueError('Original browser geometry changed: '+key)
            (root/'source-snapshots/geometry'/(key+'.dxf.gz')).write_bytes(data)
    (root/'source-snapshots/geometry/index.json').write_text(json.dumps({key:index[key] for key in keys},indent=2)+'\n')
    from build_issued_block_faces import render_pixels, monochrome, isolate_issued_panel
    from PIL import Image
    import numpy as np
    for code in ('R3-12','R3-12e'):
        pixels=render_pixels(repo/'public/signs'/(code+'.svg'),1100)
        ink,panel=isolate_issued_panel(pixels,monochrome(pixels),code)
        y,x=np.where(panel if panel is not None else ink)
        ink=ink[y.min():y.max()+1,x.min():x.max()+1]
        Image.fromarray(np.where(ink,0,255).astype('uint8')).save(root/'stage'/(code+'.png'))
    worker('scripts/to_dxf.py',root/'source-snapshots/published-master.dwg','-o',root/'stage/master-source')
    build_geometry(root,repo,tools)
    cells=[root/'stage/cells'/(key+'.dxf') for key in ['official-r3-12','official-r3-12e','fp-signs-757b','mutcd-sheet-r3-12-106c6']]
    worker('scripts/convert.py',*cells,'-o',root/'stage/verified-cells','--mode','strip','--units','keep')
    render_review(root,repo,tools)
    build_master(root,repo,tools)
    gc.collect()
    worker('scripts/convert.py',root/'stage/master-corrected/master.dxf','-o',root/'stage/verified-master','--mode','strip','--no-purge','--units','keep')
    subprocess.run(['zstd','-q','-19','--patch-from='+str(root/'source-snapshots/published-master.dwg'),str(root/'stage/verified-master/master.dwg'),'-o',str(root/'stage/master-identity.patch.zst')],check=True)
    package_overlay(root,repo,tools)
    for name, expected in originals.items():
        if hashlib.sha256(Path(name).read_bytes()).hexdigest()!=expected:
            raise ValueError('An original source changed during reconstruction: '+name)
    (root/'proof/originals-preserved.json').write_text(json.dumps(originals,indent=2)+'\n')
    print('Verified static native correction data:',root/'overlay/data/reference',flush=True)


if __name__=='__main__':
    main()
