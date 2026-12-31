"""Measured plates added to the full-size sign library. Run with the source folder.
Keep the state plate, text positions and comparison evidence outside the drawing.
"""
import json
import os
import sys
from pathlib import Path
import fitz
from shapely.affinity import rotate
from shapely.geometry import box
from sign_issued import (face, fill, blank, legend, write, inspect, fonts, panels, PUB,
                         curves, encode, BLACK, sha)

WA = 'https://wsdot.wa.gov/publications/manuals/fulltext/M55-05/SeriesW.pdf'
TX = 'https://www.txdot.gov/content/dam/docs/division/trf/shsd/section2.pdf'
AZ = 'https://apps.azdot.gov/files/traffic/moas/pdf/w/w02-004.pdf'
YELLOW = 'ffcd00'


def diamond(row, motifs, side, radius, inset, border, color=YELLOW):
    def frame(distance):
        return rotate(blank(side-2*distance, side-2*distance, radius-distance),45,origin=(0,0))
    panel=frame(0)
    row.update(bounds=[2*panel.bounds[2],2*panel.bounds[3]],radius=radius,
               inset=inset,border=border)
    fill(motifs,color,panel)
    fill(motifs,BLACK,frame(inset).difference(frame(inset+border)))


def intersections(root):
    # Distinct vertical dimensions on the two 18-inch plates. Never scale the 24-inch face.
    for area,issuer,path,url,page,date,top,foot,dimensions in [
        ('AZ','ADOT',root/'az-W2-4.pdf',AZ,1,'MOAS 2-17',4.25,8.375,'8.375'),
        ('TX','TxDOT',root/'txw.pdf',TX,37,'2026-09',4.125,8.25,'4.125')]:
        text=fitz.open(path)[page-1].get_text()
        assert 'W2-4' in text and dimensions in text and '6.375' in text
        row,m=face(area,issuer,'W2-4','T-intersection warning',date,18,18,page,path,url)
        diamond(row,m,18,1.5,.375,.625)
        fill(m,BLACK,box(-6.375,top-3,6.375,top).union(box(-1.5,-foot,1.5,top)))
        row['detail']=f'{issuer} 18 inch panel. Bar top {top} in above center. Stem ends {foot} in below center.'


def idaho(root):
    src=root/'id.pdf'
    p=fitz.open(src)[12]
    g=p.get_drawings()
    assert '701' in p.get_text() and '702' in p.get_text()
    # Original vectors from the 30-inch printed examples. Only the listed glyphs
    # are part of the legend. The adjacent CAD construction lines are excluded.
    for code,title,words in [
        ('W8-701','Sand on road',[('SAND',[102,106,109,125]),('ON',[67,70]),('ROAD',[127,141,145,161])]),
        ('W8-702','Mud on road',[('MUD',[359,366,382]),('ON',[317,320]),('ROAD',[322,336,340,356])])]:
        for a,b,c,d,e,f,gap,h,j,k in [
            (30,.5,.75,5,2.5,8.4,4,8.38,6.55,1.875),
            (36,.625,.875,6,3,10.1,4.83,10.05,7.86,2.25),
            (48,.75,1.25,8,4,13.44,6.44,13.4,10.48,3)]:
            row,m=face('ID','ITD',code,title,'2016-12',a,a,13,src)
            diamond(row,m,a,k,b,c)
            row['detail']='ITD Sign Supplement page 13. Series D. Each printed half-width controls its own line.'
            for n,(word,inds) in enumerate(words):
                # Calibrate against flat caps. The rounded letters extend past the baseline.
                paths=[curves(g[i]['items'],.00002) for i in inds]
                rects=[]
                for loops in paths:
                    xs=[pt.real for loop in loops for pt in loop]
                    ys=[pt.imag for loop in loops for pt in loop]
                    rects.append(fitz.Rect(min(xs),min(ys),max(xs),max(ys)))
                base=rects[-1].y1
                scale=d/rects[-1].height
                target=[f if word=='SAND' else j,gap,h][n]*2
                span=(rects[-1].x1-rects[0].x0)*scale
                adjust=(target-span)/(len(word)-1)
                assert abs(adjust)<.035*d,(word,span,target)
                x0=(row['bounds'][0]-target)/2
                y0=row['bounds'][1]/2+d/2+(n-1)*(d+e)
                art=[]
                for pos,i in enumerate(inds):
                    assert g[i]['fill'] is not None
                    loops=paths[pos]
                    art.append({'loops':[[value for pt in path for value in (
                        (x0+(pt.real-rects[0].x0)*scale+pos*adjust)*72,
                        (y0+(pt.imag-base)*scale)*72)]for path in loops]})
                legend(row,m,dict(art=art,nominalCap=d,baseline=y0),0,word,BLACK,'D')
                row['legends'][-1].update(sourceWidth=target,spacingCorrectionIn=round(adjust,6))


def washington(root):
    src=root/'waw.pdf'
    p=fitz.open(src)[21]
    assert 'W2-601' in p.get_text() and '11/25' in p.get_text()
    alpha=json.loads((PUB/'js/sign-alphabets.json').read_text())
    assert alpha['unitsPerCap']==1000
    glyphs=alpha['series']['C']['letters']
    spans=[s for b in p.get_text('rawdict')['blocks']for l in b.get('lines',[])
           for s in l['spans'] if s['size']>30]
    # The table gives the cap and vertical spacing. Recover the horizontal
    # advances in cap units from the printed runs. No embedded font is copied.
    for a,b,c,d,e,f in [(36,.625,.875,6,3,2.25),(48,.75,1.25,8,4,3)]:
        row,m=face('WA','WSDOT','W2-601','Left turns ahead','2025-11',a,a,22,src,WA)
        diamond(row,m,a,f,b,c)
        row['detail']='WSDOT M 55-05 Series W, permanent yellow panel. Series C. Work zone orange is separate.'
        row['alphabet']=alpha['source']
        for n,(word,span) in enumerate(zip(['LEFT','TURNS','AHEAD'],spans,strict=True)):
            chars=[q for q in span['chars'] if q['c']!=' ']
            assert ''.join(q['c']for q in chars)==word
            xs=[(q['origin'][0]-chars[0]['origin'][0])*d/38.75 for q in chars]
            last=glyphs[word[-1]]
            width=xs[-1]+(last[3]-last[1])*d/1000
            left=(row['bounds'][0]-width)/2
            base=row['bounds'][1]/2+d/2+(n-1)*(d+e)
            art=[]
            for ch,offset in zip(word,xs,strict=True):
                _,xmin,_,xmax,_,path=glyphs[ch]
                loops=[]
                for sub in path[1:-1].split('ZM'):
                    values=[]
                    for q in sub.split():
                        x,y=map(float,q.split(','))
                        values.extend([(left+offset+(x-xmin)*d/1000)*72,(base+y*d/1000)*72])
                    loops.append(values)
                art.append(dict(loops=loops))
            legend(row,m,dict(art=art,nominalCap=d,baseline=base),0,word,BLACK,'C')
            row['legends'][-1].update(sourceWidth=width)


def build(root):
    intersections(root)
    idaho(root)
    washington(root)
    names=[]
    for r,m in panels:
        name=Path(r['file']).stem
        write(name,[(r,m,0,0)])
        names.append(name)
    encode(root,names)
    for r,m in panels:
        inspect(Path(r['file']).stem,[(r,m,0,0)],r)
    for name,data in fonts.items():
        Path(name).write_bytes(data)
    Path('panels.json').write_text(json.dumps([r for r,_ in panels],indent=2))


if __name__=='__main__':
    folder=Path(sys.argv[1]).resolve()
    (folder/'additional').mkdir(exist_ok=True)
    os.chdir(folder/'additional')
    build(folder)
