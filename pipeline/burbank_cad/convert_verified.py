"""Burbank DWG conversion with strict independent-reader verification.

LibreDWG writes MTEXT's WCS text-direction vector to its DXF export; libdxfrw
also writes a redundant group-50 angle. Both encodings describe the same native
MTEXT orientation. The installed verifier compares the optional raw angle, so
comparison copies receive the effective angle calculated from text_direction.
The source DXF, generated DWG and original reader exports are never altered.

Before that representation-only normalization, independent checks compare every
MTEXT orientation/layout/font field and every SOLID/HATCH boundary, including
entities inside named blocks. The installed full verifier is then run unchanged
for both reader exports. A DWG is copied to the output directory only if every
check passes. Rotated annotations remain direct modelspace MTEXT.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from typing import Any

import ezdxf
from ezdxf.math import Vec3


NORMALIZATION = (
    'Comparison copies only: MTEXT group 50 is set to get_rotation(), with '
    'text_direction authoritative. Native MTEXT, source DXF, DWG and raw reader '
    'exports remain unchanged. Effective direction is checked before normalization.'
)
ANGLE_TOL = 1e-4
SCALAR_TOL = 1e-6


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(command: list[str], cwd: Path, timeout: int = 900, env=None):
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True,
                            text=True, errors='replace', timeout=timeout)
    return result.returncode, (result.stdout or '') + (result.stderr or '')


def find_skill(explicit: str | None = None) -> Path:
    if explicit:
        root = Path(explicit).expanduser().resolve()
        if not (root/'scripts/verify_roundtrip.py').is_file():
            raise FileNotFoundError(f'CAD skill verifier missing: {root}')
        return root
    base = Path.home()/'.codex/skills/remote-skills'
    for source in sorted(base.glob('*/SKILL.md')):
        if 'name: fp-cad-convert' in source.read_text()[:1000]:
            return source.parent
    raise FileNotFoundError('Provide --skill-root for the installed fp-cad-convert skill.')


class Worker:
    def __init__(self, skill: Path, cwd: Path):
        self.skill, self.cwd = skill, cwd
        self.entry = skill/'scripts/chatgpt.py'
        self.verifier = skill/'scripts/verify_roundtrip.py'
        rc, output = self.call('tools.py', '--json')
        if rc:
            raise RuntimeError(f'CAD runtime unavailable: {output}')
        payload = next((line for line in reversed(output.splitlines()) if line.startswith('{')), None)
        if not payload:
            raise RuntimeError(f'CAD runtime returned no tool inventory: {output}')
        self.runtime = json.loads(payload)
        self.tools = self.runtime['tools']
        for name in ('LIBREDWG_DXF2DWG', 'LIBREDWG_DWG2DXF', 'LIBDXFRW_DWG2DXF'):
            if name not in self.tools:
                raise RuntimeError(f'Both independent readers are required; missing {name}.')
        self.env = dict(os.environ)
        binary = Path(self.tools['LIBREDWG_DXF2DWG'])
        libraries = [p for p in (binary.parent.parent/'lib', binary.parents[2]/'lib') if p.is_dir()]
        if libraries:
            self.env['LD_LIBRARY_PATH'] = os.pathsep.join(
                [str(p) for p in libraries] + [self.env.get('LD_LIBRARY_PATH', '')])
        self.verifier_hash = sha256(self.verifier)

    def call(self, name: str, *args: str):
        return run([sys.executable, str(self.entry), 'run', f'scripts/{name}', *map(str,args)], self.cwd)

    def verify(self, source: Path, decoded: Path, flatten=False, tol=.001):
        args = [str(source), str(decoded), '--tol', str(tol), '--expect-insunits',
                str(ezdxf.readfile(source).header.get('$INSUNITS', 0))]
        if flatten:
            args.append('--flatten')
        rc, output = self.call('verify_roundtrip.py', *args)
        if sha256(self.verifier) != self.verifier_hash:
            raise RuntimeError('The installed verifier changed during verification.')
        return {'result':'PASS' if rc == 0 else 'FAIL', 'returncode':rc,
                'detail':output.splitlines()}


def entity_groups(doc, flatten=False, types=('MTEXT','SOLID','HATCH')):
    result = defaultdict(list)
    for layout in doc.layouts:
        space = '*' if flatten else layout.name.upper()
        for entity in layout:
            if entity.dxftype() in types:
                result[(space, entity.dxf.layer.upper(), entity.dxftype())].append(entity)
    for block in doc.blocks:
        if block.is_any_layout:
            continue
        for entity in block:
            if entity.dxftype() in types:
                result[(f'BLOCK:{block.name.upper()}', entity.dxf.layer.upper(), entity.dxftype())].append(entity)
    return result


def all_mtext(doc):
    # Every entity belongs to exactly one block record, including layouts.
    for block in doc.blocks:
        yield from block.query('MTEXT')


def angle_error(a: float, b: float) -> float:
    return abs((a-b+180.0) % 360.0-180.0)


def point_error(a, b) -> float:
    return max(abs(float(x)-float(y)) for x,y in zip(Vec3(a),Vec3(b)))


def unit_direction(entity):
    if entity.dxf.hasattr('text_direction'):
        direction = Vec3(entity.dxf.text_direction)
    else:
        angle = math.radians(entity.get_rotation())
        direction = Vec3(math.cos(angle), math.sin(angle), 0)
    if direction.magnitude < 1e-12:
        raise ValueError('zero MTEXT text_direction')
    return direction.normalize()


def font_record(doc, entity):
    name = entity.dxf.get('style', 'Standard')
    style = doc.styles.get(name)
    return {
        'style': name.upper(), 'font':style.dxf.get('font', ''),
        'bigfont':style.dxf.get('bigfont', ''),
        'width':style.dxf.get('width', 1.0),
        'oblique':style.dxf.get('oblique', 0.0),
        'generation_flags':style.dxf.get('generation_flags', 0),
    }


def compare_mtext(a, b, da, db, tol):
    errors = []
    if a.text != b.text:
        errors.append(f'MTEXT text content: {a.text!r} -> {b.text!r}')
    if angle_error(a.get_rotation(), b.get_rotation()) > ANGLE_TOL:
        errors.append(f'MTEXT effective rotation: {a.get_rotation()} -> {b.get_rotation()}')
    try:
        if point_error(unit_direction(a), unit_direction(b)) > SCALAR_TOL:
            errors.append('MTEXT effective text_direction vector')
    except ValueError as exc:
        errors.append(str(exc))
    if point_error(a.dxf.get('extrusion',(0,0,1)), b.dxf.get('extrusion',(0,0,1))) > SCALAR_TOL:
        errors.append('MTEXT extrusion')
    if point_error(a.dxf.insert, b.dxf.insert) > tol:
        errors.append('MTEXT insertion point')
    for attr, default in [('attachment_point',1), ('flow_direction',1), ('line_spacing_style',1)]:
        if a.dxf.get(attr,default) != b.dxf.get(attr,default):
            errors.append(f'MTEXT {attr}: {a.dxf.get(attr,default)} -> {b.dxf.get(attr,default)}')
    for attr, default, tolerance in [('char_height',0.0,SCALAR_TOL), ('width',0.0,tol),
                                      ('line_spacing_factor',1.0,SCALAR_TOL)]:
        if abs(a.dxf.get(attr,default)-b.dxf.get(attr,default)) > tolerance:
            errors.append(f'MTEXT {attr}: {a.dxf.get(attr,default)} -> {b.dxf.get(attr,default)}')
    try:
        fa,fb = font_record(da,a),font_record(db,b)
        for key in fa:
            x,y=fa[key],fb[key]
            if isinstance(x,float):
                equal=abs(x-y)<=SCALAR_TOL
            else:
                equal=x==y
            if not equal:
                errors.append(f'MTEXT font/style {key}: {x!r} -> {y!r}')
    except Exception as exc:
        errors.append(f'MTEXT font/style lookup failed: {exc}')
    return errors


def compare_solid(a,b,tol):
    errors=[]
    for index in range(4):
        name=f'vtx{index}'
        if point_error(a.dxf.get(name,(0,0,0)),b.dxf.get(name,(0,0,0)))>tol:
            errors.append(f'SOLID {name}: {a.dxf.get(name)} -> {b.dxf.get(name)}')
    if point_error(a.dxf.get('extrusion',(0,0,1)),b.dxf.get('extrusion',(0,0,1)))>SCALAR_TOL:
        errors.append('SOLID extrusion')
    if abs(a.dxf.get('thickness',0)-b.dxf.get('thickness',0))>tol:
        errors.append('SOLID thickness')
    return errors


def compare_hatch(a,b,tol):
    errors=[]
    for attr,default in [('solid_fill',0),('pattern_name','SOLID'),('hatch_style',0),
                         ('pattern_type',1),('pattern_double',0)]:
        if a.dxf.get(attr,default)!=b.dxf.get(attr,default):
            errors.append(f'HATCH {attr}: {a.dxf.get(attr,default)!r} -> {b.dxf.get(attr,default)!r}')
    for attr,default in [('pattern_angle',0.0),('pattern_scale',1.0)]:
        if abs(a.dxf.get(attr,default)-b.dxf.get(attr,default))>SCALAR_TOL:
            errors.append(f'HATCH {attr}')
    for attr,default in [('elevation',(0,0,0)),('extrusion',(0,0,1))]:
        if point_error(a.dxf.get(attr,default),b.dxf.get(attr,default))>tol:
            errors.append(f'HATCH {attr}')
    if len(a.paths)!=len(b.paths):
        errors.append(f'HATCH path count: {len(a.paths)} -> {len(b.paths)}')
    for index,(pa,pb) in enumerate(zip(a.paths,b.paths)):
        label=f'HATCH path {index}'
        if type(pa).__name__!=type(pb).__name__:
            errors.append(f'{label} boundary type')
            continue
        if pa.path_type_flags!=pb.path_type_flags:
            errors.append(f'{label} flags: {pa.path_type_flags} -> {pb.path_type_flags}')
        if not hasattr(pa,'vertices') or not hasattr(pb,'vertices'):
            errors.append(f'{label}: unsupported edge-path boundary; no verification waiver')
            continue
        if pa.is_closed!=pb.is_closed:
            errors.append(f'{label} closed flag')
        if len(pa.vertices)!=len(pb.vertices):
            errors.append(f'{label} vertex count: {len(pa.vertices)} -> {len(pb.vertices)}')
        for vi,(va,vb) in enumerate(zip(pa.vertices,pb.vertices)):
            if max(abs(va[0]-vb[0]),abs(va[1]-vb[1]))>tol or abs(va[2]-vb[2])>SCALAR_TOL:
                errors.append(f'{label} vertex/bulge {vi}: {va} -> {vb}')
    # Pattern definitions carry the physical hatch spacing, not just its name.
    la=list(a.pattern.lines) if a.pattern else []
    lb=list(b.pattern.lines) if b.pattern else []
    if len(la)!=len(lb):
        errors.append(f'HATCH pattern-line count: {len(la)} -> {len(lb)}')
    for i,(pa,pb) in enumerate(zip(la,lb)):
        if angle_error(pa.angle,pb.angle)>ANGLE_TOL:
            errors.append(f'HATCH pattern line {i} angle')
        if point_error(pa.base_point,pb.base_point)>tol or point_error(pa.offset,pb.offset)>tol:
            errors.append(f'HATCH pattern line {i} base/offset')
        if len(pa.dash_length_items)!=len(pb.dash_length_items) or any(
                abs(x-y)>tol for x,y in zip(pa.dash_length_items,pb.dash_length_items)):
            errors.append(f'HATCH pattern line {i} dash lengths')
    return errors


def strict_checks(source, decoded, flatten=False, tol=.001):
    da=ezdxf.readfile(source) if isinstance(source,(str,Path)) else source
    db=ezdxf.readfile(decoded) if isinstance(decoded,(str,Path)) else decoded
    ga,gb=entity_groups(da,flatten),entity_groups(db,flatten)
    failures=[];counts=Counter()
    for key in sorted(set(ga)|set(gb)):
        aa,bb=ga.get(key,[]),gb.get(key,[])
        if len(aa)!=len(bb):
            failures.append(f'{key}: count {len(aa)} -> {len(bb)}')
        for index,(a,b) in enumerate(zip(aa,bb)):
            kind=a.dxftype();counts[kind]+=1
            if kind=='MTEXT':errors=compare_mtext(a,b,da,db,tol)
            elif kind=='SOLID':errors=compare_solid(a,b,tol)
            else:errors=compare_hatch(a,b,tol)
            failures.extend(f'{key} entity {index}: {error}' for error in errors)
    blocks_a={b.name.upper():b for b in da.blocks if not b.is_any_layout}
    blocks_b={b.name.upper():b for b in db.blocks if not b.is_any_layout}
    for name,block in blocks_a.items():
        if name not in blocks_b:
            failures.append(f'Named block missing: {name}')
        elif point_error(block.block.dxf.base_point,blocks_b[name].block.dxf.base_point)>tol:
            failures.append(f'Named block base point changed: {name}')
    return {'result':'FAIL' if failures else 'PASS','checked_entities':dict(counts),
            'angle_tolerance_degrees':ANGLE_TOL,'coordinate_tolerance':tol,
            'scalar_tolerance':SCALAR_TOL,'detail':failures}


def normalize_comparison(source: Path, target: Path):
    doc=ezdxf.readfile(source)
    count=0
    for entity in all_mtext(doc):
        entity.dxf.rotation=entity.get_rotation()
        count+=1
    doc.saveas(target)
    return count


def convert_one(source: Path, output_dir: Path, worker: Worker, tol=.001):
    source=source.resolve();output_dir=output_dir.resolve()
    final=output_dir/(source.stem+'.dwg')
    receipt=output_dir/(source.stem+'.dwg-report.json')
    if final.exists() or receipt.exists():
        raise FileExistsError(f'Use a new output directory; refusing to overwrite {final} or its receipt.')
    source_hash=sha256(source)
    report={'source':str(source),'source_sha256':source_hash,'target':str(final),
            'version':'r2000','engine':'LibreDWG dxf2dwg',
            'normalization_used':NORMALIZATION,
            'unchanged_installed_verifier':str(worker.verifier),
            'installed_verifier_sha256':worker.verifier_hash,
            'adapter_sha256':sha256(Path(__file__)), 'result':'FAIL','attempts':[]}
    output_dir.mkdir(parents=True,exist_ok=True)
    try:
        with tempfile.TemporaryDirectory(prefix='burbank-reader-proof-',dir=output_dir) as temp:
            temp=Path(temp);prepared=temp/'prepared.dxf';dwg=temp/'encoded.dwg'
            attempt={'mode':'strip','checks':{}}
            report['attempts'].append(attempt)
            rc,log=worker.call('prep_dxf.py',str(source),str(prepared),'--mode','strip','--units','keep')
            attempt['prep']=log.splitlines()
            attempt['units']=[line for line in log.splitlines() if line.startswith('UNITS')]
            if rc:raise RuntimeError('DXF preparation failed: '+log)
            rc,log=run([worker.tools['LIBREDWG_DXF2DWG'],'-y','--as','r2000','-o',str(dwg),str(prepared)],worker.cwd,env=worker.env)
            attempt['encoder_warnings']=[line for line in log.splitlines() if 'Warning' in line]
            if rc or not dwg.exists():raise RuntimeError('DWG encoding failed: '+log)
            attempt['dwg_header']=dwg.read_bytes()[:6].decode('ascii','replace')
            if attempt['dwg_header']!='AC1015':raise RuntimeError('Unexpected DWG version header.')
            normalized_source=temp/'comparison-source.dxf'
            report['normalized_mtext_count']=normalize_comparison(source,normalized_source)
            for reader in ('libredwg','libdxfrw'):
                decoded=temp/f'{reader}-original.dxf'
                if reader=='libredwg':
                    cmd=[worker.tools['LIBREDWG_DWG2DXF'],'-y','-o',str(decoded),str(dwg)]
                else:
                    cmd=[worker.tools['LIBDXFRW_DWG2DXF'],str(dwg),'-o',str(decoded),'-v2000','-y']
                rc,log=run(cmd,worker.cwd,env=worker.env)
                check={'result':'FAIL','decoder_returncode':rc}
                attempt['checks'][reader]=check
                if rc or not decoded.exists():
                    check['detail']=['Independent reader failed: '+log]
                    continue
                check['raw_reader_dxf_sha256']=sha256(decoded)
                check['strict_native_entity_checks']=strict_checks(source,decoded,flatten=reader=='libdxfrw',tol=tol)
                normalized=temp/f'comparison-{reader}.dxf'
                check['normalized_mtext_count']=normalize_comparison(decoded,normalized)
                full=worker.verify(normalized_source,normalized,flatten=reader=='libdxfrw',tol=tol)
                check['unchanged_full_verifier']=full
                check['detail']=[line for line in full['detail'] if line.startswith(('INSUNITS','entities','FAIL','RESULT'))]
                check['result']='PASS' if full['result']=='PASS' and check['strict_native_entity_checks']['result']=='PASS' else 'FAIL'
            if sha256(source)!=source_hash:raise RuntimeError('Source DXF changed during conversion.')
            if len(attempt['checks'])==2 and all(c['result']=='PASS' for c in attempt['checks'].values()):
                shutil.copy2(dwg,final)
                report.update(result='PASS',mode_used='strip',dwg_sha256=sha256(final),source_unchanged=True)
    except Exception as exc:
        report['error']=f'{type(exc).__name__}: {exc}'
    receipt.write_text(json.dumps(report,indent=2)+'\n')
    checks=report['attempts'][-1].get('checks',{}) if report['attempts'] else {}
    print(f"{report['result']} {source.name}: "+', '.join(f'{name}:{check["result"]}' for name,check in checks.items()))
    print('  Lossless comparison-only MTEXT angle normalization; installed verifier unchanged.')
    if report['result']!='PASS':
        if report.get('error'):print('  '+report['error'])
        for reader,check in checks.items():
            for failure in check.get('strict_native_entity_checks',{}).get('detail',[])[:12]:
                print(f'  {reader}: {failure}')
            for failure in check.get('detail',[]):
                if failure.startswith('FAIL'):print(f'  {reader}: {failure}')
    return report


def self_test(output_dir: Path, worker: Worker, tol=.001):
    """Negative controls prove that normalization cannot hide corrupt geometry."""
    receipt=output_dir/'reader-normalization-self-test.json'
    if receipt.exists():raise FileExistsError(f'Refusing to overwrite {receipt}')
    results=[]
    with tempfile.TemporaryDirectory(prefix='burbank-negative-controls-',dir=output_dir) as temp:
        temp=Path(temp);source=temp/'baseline.dxf'
        doc=ezdxf.new('R2000');doc.units=2
        doc.styles.new('ALBERT-SANS',dxfattribs={'font':'AlbertSans-Regular.ttf'})
        mtext=doc.modelspace().add_mtext('30%%d TEST\\PSECOND LINE',dxfattribs={
            'insert':(5,12),'char_height':1.2,'width':42,'rotation':30,
            'text_direction':(math.cos(math.radians(30)),math.sin(math.radians(30)),0),
            'attachment_point':2,'style':'ALBERT-SANS','line_spacing_factor':1.08})
        block=doc.blocks.new('DETAIL_GEOMETRY')
        block.add_line((0,0),(5,0))
        block.add_solid([(0,1),(4,1),(0,3),(4,3)])
        hatch=block.add_hatch(color=7)
        hatch.paths.add_polyline_path([(6,1),(9,1),(9,3),(6,3)],is_closed=True)
        doc.modelspace().add_blockref(block.name,(0,0))
        doc.saveas(source)
        normalized_source=temp/'baseline-comparison.dxf'
        normalize_comparison(source,normalized_source)
        baseline=strict_checks(source,source,tol=tol)
        baseline_full=worker.verify(normalized_source,normalized_source,tol=tol)
        if baseline['result']!='PASS' or baseline_full['result']!='PASS':
            raise RuntimeError('Identity control failed.')
        for kind in ('text_direction','height','text','block_line','solid_vertex','hatch_boundary'):
            corrupted=ezdxf.readfile(source);text=corrupted.modelspace().query('MTEXT')[0]
            block=corrupted.blocks.get('DETAIL_GEOMETRY')
            raw_rotation=text.dxf.rotation
            if kind=='text_direction':
                angle=math.radians(37)
                text.dxf.text_direction=(math.cos(angle),math.sin(angle),0)
                assert text.dxf.rotation==raw_rotation
            elif kind=='height':text.dxf.char_height+=.25
            elif kind=='text':text.text+=' CORRUPTED'
            elif kind=='block_line':block.query('LINE')[0].dxf.end=(6,0,0)
            elif kind=='solid_vertex':block.query('SOLID')[0].dxf.vtx2+=(.5,.25,0)
            else:
                path=block.query('HATCH')[0].paths[0]
                x,y,bulge=path.vertices[0];path.vertices[0]=(x+.5,y,bulge)
            path=temp/f'{kind}.dxf';corrupted.saveas(path)
            strict=strict_checks(source,path,tol=tol)
            normalized=temp/f'{kind}-comparison.dxf';normalize_comparison(path,normalized)
            full=worker.verify(normalized_source,normalized,tol=tol)
            rejected=strict['result']=='FAIL' or full['result']=='FAIL'
            if kind in ('text_direction','height','text','solid_vertex','hatch_boundary'):
                assert strict['result']=='FAIL',f'Strict guard missed {kind}'
            if kind in ('text_direction','height','text','block_line'):
                assert full['result']=='FAIL',f'Installed verifier missed canonicalized {kind}'
            assert rejected,f'Corruption was not rejected: {kind}'
            results.append({'corruption':kind,'rejected':rejected,
                            'raw_rotation_unchanged':text.dxf.rotation==raw_rotation,
                            'strict_checks':strict,'unchanged_full_verifier':full})
    report={'result':'PASS','normalization_used':NORMALIZATION,
            'identity_control':'PASS','corruption_controls':results,
            'installed_verifier_sha256':worker.verifier_hash,
            'adapter_sha256':sha256(Path(__file__))}
    receipt.write_text(json.dumps(report,indent=2)+'\n')
    print('PASS negative controls: direction-only, height, text, block line, SOLID vertex and HATCH boundary corruption rejected.')
    return report


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs',nargs='*',type=Path)
    parser.add_argument('-o','--outdir',required=True,type=Path)
    parser.add_argument('--skill-root')
    parser.add_argument('--workdir',type=Path,default=Path.cwd())
    parser.add_argument('--tol',type=float,default=.001)
    parser.add_argument('--self-test',action='store_true')
    args=parser.parse_args()
    if not args.inputs and not args.self_test:parser.error('Provide input DXFs or --self-test.')
    args.outdir=args.outdir.resolve();args.outdir.mkdir(parents=True,exist_ok=True)
    worker=Worker(find_skill(args.skill_root),args.workdir.resolve())
    if args.self_test:self_test(args.outdir,worker,args.tol)
    results=[convert_one(path,args.outdir,worker,args.tol) for path in args.inputs]
    return 0 if all(r['result']=='PASS' for r in results) else 1


if __name__=='__main__':
    raise SystemExit(main())
