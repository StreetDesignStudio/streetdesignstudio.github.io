"""Build sign text styles from FHWA Standard Alphabet measurements.
No existing font programs or font names are redistributed.
"""
from pathlib import Path
import json
import hashlib
import zipfile
import io
import re

from fontTools.fontBuilder import FontBuilder
from issued_words import subsets
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

BASE = Path(__file__).resolve().parents[1]/'public'
OUT = BASE/'downloads/sign-fonts'
CAP = 8000


def style(slot):
    series = slot['series']
    if slot.get('spacingMode')=='ladot45':
        assert series=='B' and slot['wordSpaceGlyph']=='O'
        return 'B45'
    track = round(slot['track']*10000)
    space = slot.get('space')
    return series if track==10000 and space is None else series+'T'+str(track)+('S'+str(space) if space else '')


def write_font(name,alphabet,slot):
    scale = CAP//1000
    chars=alphabet['letters']
    track=slot['track']
    def scaled(x):
        return round(x*scale)
    word = slot.get('space') or alphabet['space']*track
    if name=='B45':
        word = chars['O'][3]-chars['O'][1]
    glyphs={'.notdef': TTGlyphPen(None).glyph(),'space': TTGlyphPen(None).glyph()}
    metrics={'.notdef': (CAP,0),'space':(scaled(word),0)}
    cmap={32:'space'}
    for char,(advance,left,_,right,_,path) in chars.items():
        pen=TTGlyphPen(None)
        offset=0
        if name=='B45':
            offset=-.55*left
            advance=(right-left)+.45*(advance-right+left)
        for loop in re.findall(r'M([^Z]+)Z',path):
            points=[]
            for pair in loop.split():
                x,y=map(int,pair.split(','))
                pt=(scaled(x+offset),scaled(-y))
                if not points or points[-1]!=pt:
                    points.append(pt)
            pen.moveTo(points[0])
            for pt in points[1:]:
                pen.lineTo(pt)
            pen.closePath()
        key='uni%04X'%ord(char)
        glyphs[key]=pen.glyph()
        metrics[key]=(scaled(advance*track),scaled(left+offset))
        cmap[ord(char)]=key
    fb=FontBuilder(CAP)
    fb.setupGlyphOrder(list(glyphs))
    fb.setupCharacterMap(cmap)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=CAP+2100,descent=-3200)
    family='SDS SHS '+name
    fb.setupNameTable({'familyName':family,'styleName':'Regular','fullName':family,'psName':family.replace(' ','-')})
    fb.setupOS2(sTypoAscender=CAP+2100,sTypoDescender=-3200,usWinAscent=CAP+2100,usWinDescent=3200,sCapHeight=CAP,fsType=0)
    fb.setupPost()
    fb.setupMaxp()
    fb.font.recalcTimestamp=False
    fb.font['head'].created=fb.font['head'].modified=3850070400
    stream=io.BytesIO()
    fb.save(stream)
    data=stream.getvalue()
    check=TTFont(io.BytesIO(data))
    assert check['OS/2'].sCapHeight==CAP and check.getBestCmap()==cmap
    for k in cmap.values():
        assert check['hmtx'][k]==metrics[k]
        if k!='space':
            assert abs(check['glyf'][k].xMin-metrics[k][1])<=scale
    return data


if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    alphabets=json.loads((BASE/'js/sign-alphabets.json').read_text())['series']
    templates=json.loads((BASE/'js/sign-official.json').read_text())['templates']
    slots=[dict(series=s,track=1) for s in alphabets]+[slot for t in templates for slot in t['slots']]
    report={}
    with zipfile.ZipFile(OUT/'SDS-SHS-fonts.zip','w') as z:
        for slot in slots:
            name=style(slot)
            if name in report:
                continue
            data=write_font(name,alphabets[slot['series']],slot)
            f='SDS-SHS-'+name+'.ttf'
            report[name]={'file':f,'series':slot['series'],'track':slot['track'],'space':slot.get('space'),
                          'mode':slot.get('spacingMode'),'sha256':hashlib.sha256(data).hexdigest()}
            z.writestr(zipfile.ZipInfo(f),data,compress_type=zipfile.ZIP_DEFLATED)
        layouts={}
        for t,run,data,err in subsets(templates):
            assert err<.001
            name=run['style']
            layouts.setdefault(t['code'],[]).append(run)
            if name not in report:
                f='SDS-SHS-'+name+'.ttf'
                report[name]={'file':f,'issuer':t['authority'],'plate':t['code'],'letters':run['value'],
                    'kerningIn':run['kerningIn'],'sha256':hashlib.sha256(data).hexdigest()}
                z.writestr(zipfile.ZipInfo(f),data,compress_type=zipfile.ZIP_DEFLATED)
        layout=json.dumps(layouts,separators=(',',':'))
        editor=BASE/'js/sign-editor.js'
        editor.write_text(re.sub(r'const fixedWords=.*?;\n','const fixedWords='+layout+';\n',editor.read_text()))
        z.writestr(zipfile.ZipInfo('README.txt'),'''Install the SDS SHS TrueType files before opening the drawings. Restart your CAD host.
The Series B, C, D, E, E Modified and F metrics come from the FHWA Standard Alphabets.
T variants use the individual measured tracking of the sign template. S sets word spacing.
B45 uses 45 percent of the original side bearings and an O-width word gap.
X styles are plate subsets for the original words, using the issuer's measured glyphs and pair adjustments.
Changing an issued word needs a complete compatible alphabet. Check text spacing in your host, especially if it ignores kerning.
Check your plotted lettering and measurements in your CAD host.
https://mutcd.fhwa.dot.gov/SHSe/Alphabets.pdf
https://mutcd.fhwa.dot.gov/resources/interim_approval/ia5rptcongress/ch5.htm#fn24
''')
    (OUT/'metrics.json').write_text(json.dumps(report,indent=2)+'\n')
    print(len(report),'sign font styles')
