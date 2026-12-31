"""Build geometry-only jurisdiction masters from the canonical independent DWG decodes."""
from collections import Counter
from pathlib import Path
import json
import math
import os
import sys
import ezdxf
from sign_faces import encode, sha


def master(area, faces, root):
    doc=ezdxf.new('R2004')
    doc.units=1
    doc.header['$INSBASE']=(0,0,0)
    layer={'layer':'0','lineweight':0}
    model=doc.modelspace()
    colors=[]
    members=[r for r in faces if any(b[0]==area for b in r['bindings'])]
    assert members and len(set(m['file']for m in members))==len(members)
    side=math.ceil(math.sqrt(len(members)))
    rows=math.ceil(len(members)/side)
    spacing=math.ceil(max(max(r['bounds'])for r in members)/12)*12+12
    places=[]
    for i,row in enumerate(sorted(members,key=lambda r:(r['code'],r['bounds'][0],r['size']))):
        x=(i%side-(side-1)/2)*spacing
        y=((rows-1)/2-i//side)*spacing
        path=next(root/folder/row['file'] for folder in ['additional','issued','production']
                  if (root/folder/row['file']).is_file())
        assert sha(path.read_bytes())==row['sha256']
        places.append([path.name,x,y])
        src=ezdxf.readfile(path.with_suffix('.decoded.dxf'))
        assert len(src.blocks)==2 and not len(src.paperspace())
        assert src.units==1 and tuple(src.header['$INSBASE'])==(0,0,0)
        assert Counter(e.dxftype()for e in src.modelspace())==row['entities']
        for e in src.modelspace():
            a=e.dxf
            assert a.layer=='0' and a.lineweight==0 and not a.invisible
            if e.dxftype()=='LWPOLYLINE':
                assert e.closed and not e.has_width and not e.has_arc
                obj=model.add_lwpolyline([(u+x,v+y) for u,v in e.get_points('xy')],
                                         format='xy',close=True,dxfattribs=layer.copy())
            elif e.dxftype()=='HATCH':
                assert a.pattern_name=='SOLID' and a.solid_fill
                obj=model.add_hatch(dxfattribs=layer.copy())
                obj.set_solid_fill(color=7,style=a.hatch_style)
                for loop in e.paths:
                    assert loop.is_closed and not any(v[2]for v in loop.vertices)
                    obj.paths.add_polyline_path([(u+x,v+y) for u,v,_ in loop.vertices],
                                                is_closed=True,flags=loop.path_type_flags)
            else:
                assert e.dxftype()=='MTEXT' and e.text==e.plain_text()
                font=src.styles.get(a.style).dxf.font
                if a.style not in doc.styles:
                    doc.styles.add(a.style,font=font)
                assert doc.styles.get(a.style).dxf.font==font
                obj=model.add_mtext(e.text,dxfattribs=dict(layer,style=a.style,
                    insert=(a.insert.x+x,a.insert.y+y,0),char_height=a.char_height,
                    attachment_point=a.attachment_point,width=a.width,rotation=e.get_rotation(),
                    flow_direction=a.flow_direction,line_spacing_style=a.line_spacing_style,
                    line_spacing_factor=a.line_spacing_factor))
            obj.rgb=e.rgb
            colors.append(bytes(e.rgb).hex())
    base=area+'-sheet'
    doc.saveas(base+'.dxf')
    Path(base+'.rgb').write_text('\n'.join(colors)+'\n')
    return dict(file=base+'.dwg',area=area,placements=places,spaces=2,
                entities=Counter(e.dxftype()for e in model))


def build(root, data, areas):
    os.chdir(root/'masters')
    sheets=[]
    for area in areas:
        print('Building',area,flush=True)
        sheets.append(master(area,data['faces'],root))
    encode(root,[s['area']+'-sheet'for s in sheets])
    for s in sheets:
        buf=Path(s['file']).read_bytes()
        s.update(bytes=len(buf),sha256=sha(buf))
        Path(s['area']+'.json').write_text(json.dumps(s))


if __name__=='__main__':
    source=Path(sys.argv[1]).resolve()
    (source/'masters').mkdir(exist_ok=True)
    build(source,json.loads(Path(sys.argv[2]).read_bytes()),sys.argv[3:])
