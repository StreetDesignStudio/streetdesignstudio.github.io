"""Fixed letterforms on SHS and Caltrans plates, separate from moving legends.
Only the reviewed character positions go into the font. Never infer from filenames.
"""
from pathlib import Path
import json, statistics, hashlib, io
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

# Each number is an index into the pinned sign template's drawing order.
WORDS={
 'R7-4a':{4:'NO',6:'ANY',9:'TIME',13:'STOPPING'},
 'R7-1':{4:'NO',6:'PARKING',13:'ANY',16:'TIME'},
 'R7-2':{4:'P'},
 'R7-2a':{4:'NO',6:'PARKING'},
 'R7-4':{4:'NO',6:'ANY',9:'TIME',13:'STANDING'},
 'R7-6':{4:'NO',6:'PARKING',13:'LOADING',20:'ZONE'},
 'R7-3':{4:'NO',6:'PARKING',13:'EXCEPT',19:'SUNDAYS',26:'AND',29:'HOLIDAYS'},
 'R7-107':{3:'PARKING',10:'BUS',13:'STOP',17:'NO'},
 'R7-9':{5:'BIKE',9:'LANE',13:'PARKING',20:'NO'},
 'R7-9a':{4:'P',6:'BIKE',10:'LANE'},
 'R8-3':{3:'P'},
 'R7-201aP':{4:'TOW-AWAY',12:'ZONE'},
 'R7-202P':{4:'THIS',8:'SIDE',12:'OF',14:'SIGN'},
 'R7-108':{3:'HR',5:'PARKING'},
 'R7-5':{4:'PARKING'},
 'R7-8':{7:'RESERVED',15:'PARKING'},
 'R26K(CA)':{15:'P'},
 'R26L(CA)':{12:'NO',14:'STOPPING',22:'ANY',25:'TIME'},
 'R30C(CA)':{3:'P',6:'2',7:'AM',9:'TO',11:'6',12:'AM',14:'EXCEPT',20:'BY',22:'PERMIT'},
 'R30D(CA)':{3:'P',6:'6',7:'2',8:'AM',10:'TO',12:'AM',14:'EXCEPT',20:'BY',22:'PERMIT',28:'CITYWIDE'},
 'R30E(CA)':{2:'P'},
 'R30F(CA)':{4:'NO',6:'STOPPING',14:'PM',16:'2',17:'TO',19:'3',20:'AM',22:'7',23:'TO',25:'8',26:'SCHOOL',32:'DAYS'},
 'R2-1':{4:'SPEED',9:'LIMIT'},
}
CAP=8000


def subset(t,begin,word):
    art=t['art'][begin:begin+len(word)]
    assert all(p['loops'] for p in art) and len(art)==len(word)
    boxes=[]
    for piece in art:
        a=[v for loop in piece['loops'] for v in loop[::2]]
        b=[v for loop in piece['loops'] for v in loop[1::2]]
        boxes.append((min(a),min(b),max(a),max(b)))
    assert all(x[0]<y[0] for x,y in zip(boxes,boxes[1:])),(t['code'],word)
    flats=[b for b,c in zip(boxes,word) if c in 'ABDEFGHIKLMNPRTVWXYZ1247'] or boxes
    cap=statistics.median(b[3]-b[1] for b in flats)
    top=statistics.median(b[3] for b in flats)
    # Rounded glyphs extend beyond the nominal cap line and baseline. Keep
    # the measured reference height when the issuer gives it explicitly.
    if 'nominalCap' in t:
        cap=t['nominalCap']*72
        top=t['baseline']*72
    scale=CAP/cap
    name='X'+hashlib.sha256(json.dumps([word,art],sort_keys=True).encode()).hexdigest()[:10].upper()
    glyphs={'.notdef':TTGlyphPen(None).glyph(),'space':TTGlyphPen(None).glyph()}
    metrics={'.notdef':(CAP,0),'space':(CAP//2,0)}
    cmap={32:'space'}
    pairs={}
    unkerned=0
    err=0
    pos=0
    for i,c in enumerate(word):
        key='uni%04X'%ord(c)
        box=boxes[i]
        if i:
            pair=('uni%04X'%ord(word[i-1]),key)
            adjustment=round((box[0]-boxes[0][0])*scale)-pos
            if adjustment:
                assert pair not in pairs or pairs[pair]==adjustment
                pairs[pair]=adjustment
                unkerned=max(unkerned,abs(adjustment)/scale)
                pos+=adjustment
        err=max(err,abs(pos/scale+boxes[0][0]-box[0]))
        if key not in glyphs:
            pen=TTGlyphPen(None)
            for loop in art[i]['loops']:
                pts=[(round((x-box[0])*scale),round((top-y)*scale)) for x,y in zip(loop[::2],loop[1::2])]
                pen.moveTo(pts[0])
                for pt in pts[1:]:
                    pen.lineTo(pt)
                pen.closePath()
            glyphs[key]=pen.glyph()
            width=(boxes[i+1][0] if i+1<len(word) else box[2])-box[0]
            metrics[key]=(round(scale*width),0)
            cmap[ord(c)]=key
        pos+=metrics[key][0]
    fb=FontBuilder(CAP)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=CAP+2100,descent=-3200)
    family='SDS SHS '+name
    fb.setupNameTable({'familyName':family,'styleName':'Regular','fullName':family,'psName':family.replace(' ','-')})
    fb.setupOS2(sTypoAscender=CAP+2100,sTypoDescender=-3200,usWinAscent=CAP+2100,usWinDescent=3200,sCapHeight=CAP,fsType=0)
    if pairs:
        from fontTools.ttLib import newTable
        from fontTools.ttLib.tables._k_e_r_n import KernTable_format_0
        table=newTable('kern')
        table.version=0
        kerning=KernTable_format_0()
        kerning.version=0
        kerning.coverage=1
        kerning.kernTable=pairs
        table.kernTables=[kerning]
        fb.font['kern']=table
    fb.setupPost()
    fb.setupMaxp()
    fb.font.recalcTimestamp=False
    fb.font['head'].created=fb.font['head'].modified=3850070400
    stream=io.BytesIO()
    fb.save(stream)
    # Hosts that cannot measure capital A in a word subset can use the
    # horizontal line metrics for cap height. Preserve true overshoot limits
    # for clipping and preserve every outline, advance and kerning pair.
    fixed=TTFont(io.BytesIO(stream.getvalue()),recalcTimestamp=False)
    metrics=fixed['OS/2']
    metrics.sTypoAscender=fixed['hhea'].ascent=CAP
    metrics.sTypoDescender=fixed['hhea'].descent=0
    metrics.usWinAscent=max(CAP,fixed['head'].yMax)
    metrics.usWinDescent=max(0,-fixed['head'].yMin)
    corrected=io.BytesIO()
    fixed.save(corrected)
    data=corrected.getvalue()
    font=TTFont(io.BytesIO(data))
    assert font.getBestCmap()==cmap
    if pairs:
        assert font['kern'].kernTables[0].kernTable==pairs
    return dict(value=word,style=name,x=boxes[0][0]/72,y=top/72,height=cap/72,first=begin,kerningIn=round(unkerned/72,6)),data,err/72


def subsets(templates):
    for t in templates:
        for begin,word in WORDS.get(t['code'],{}).items():
            run,data,err=subset(t,begin,word)
            yield t,run,data,err


if __name__=='__main__':
    root=Path(__file__).resolve().parents[1]
    for t,run,data,err in subsets(json.loads((root/'public/js/sign-official.json').read_text())['templates']):
        if err>.001:print(t['code'],run['value'],err)
