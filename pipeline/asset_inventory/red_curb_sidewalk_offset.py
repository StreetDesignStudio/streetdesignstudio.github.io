"""Usage: python pipeline/asset_inventory/red_curb_sidewalk_offset.py SNAPPED.jsonl OUT.jsonl BSW.pmtiles BSW_Z CENTERLINES.pmtiles[,..] CL_Z
Move snapped red curb 0.75 ft off the curb line into the sidewalk.
Sidewalk side per feature: vote of back-of-sidewalk side (within 25 ft) and, where none, the side away from the street centerline (within 150 ft)."""
import sys, json, math, collections, gzip
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from red_curb_curb_line import decode, parts, ftper, E
from pmtiles.reader import MmapSource, all_tiles
from shapely.geometry import LineString, Point, box
from shapely.strtree import STRtree
import numpy as np
def load_any(paths, z):
    """lines keyed by z16 tile (for z>=16) or by z15 tile (z==15); coords in z16 global px, y down"""
    by=collections.defaultdict(list)
    for path in paths:
        for (tz,x,y),data in all_tiles(MmapSource(open(path,'rb'))):
            if tz!=z: continue
            sc=2**(16-z)
            for ln,l in decode(data).items():
                s=E/l.get('extent',E)
                for ft in l['features']:
                    for c in parts(ft['geometry']):
                        if len(c)<2: continue
                        g=LineString([(a*s,b*s) for a,b in c]).intersection(box(0,0,E,E))
                        for gg in (getattr(g,'geoms',None) or [g]):
                            if gg.is_empty or gg.geom_type!='LineString': continue
                            X=[((x*E+a)*sc,(y*E+(E-b))*sc) for a,b in gg.coords]
                            if z>16: key=(int(X[0][0]//E),int(X[0][1]//E))
                            else: key=(x,y)
                            by[key].append(X)
    return by
def main(inp, out, bsw_paths, bsw_z, cl_paths, cl_z, dist_ft=0.75):
    bsw=load_any(bsw_paths,bsw_z); cl=load_any(cl_paths,cl_z) if cl_paths else {}
    print('bsw tiles',len(bsw),'cl tiles',len(cl),flush=True)
    feats=collections.defaultdict(list)
    for l in open(inp):
        d=json.loads(l)
        if d['snap']: feats[tuple(d['t'])].append(d)
    st=collections.Counter(); fo=open(out,'w')
    for (x,y),fl in feats.items():
        fp=ftper(y*E+E/2)
        bl=[LineString(c) for dx in (-1,0,1) for dy in (-1,0,1) for c in bsw.get((x+dx,y+dy),[])]
        if cl_z==15: cc=[LineString(c) for dx in (-1,0,1) for dy in (-1,0,1) for c in cl.get((x//2+dx,y//2+dy),[])]
        else: cc=[LineString(c) for dx in (-1,0,1) for dy in (-1,0,1) for c in cl.get((x+dx,y+dy),[])]
        bt=STRtree(bl) if bl else None; ct=STRtree(cc) if cc else None
        for d in fl:
            g=LineString(d['g']); n=max(3,int(g.length*fp/5)+1); vb=0; vc=0
            for t in np.linspace(0,g.length,n):
                p=g.interpolate(t); a=g.interpolate(max(0,t-0.5/fp)); b=g.interpolate(min(g.length,t+0.5/fp))
                tx,ty=b.x-a.x,b.y-a.y; L=math.hypot(tx,ty) or 1; nx,ny=-ty/L,tx/L  # left normal in px (y down)
                if bt is not None:
                    i=bt.nearest(p); q=bl[i]; 
                    if q.distance(p)*fp<=25:
                        r=q.interpolate(q.project(p)); s=(r.x-p.x)*nx+(r.y-p.y)*ny
                        if abs(s)*fp>0.3: vb+= 1 if s>0 else -1
                if ct is not None:
                    i=ct.nearest(p); q=cc[i]
                    if q.distance(p)*fp<=150:
                        r=q.interpolate(q.project(p)); s=(r.x-p.x)*nx+(r.y-p.y)*ny
                        if abs(s)*fp>0.3: vc+= -1 if s>0 else 1   # sidewalk is away from centerline
            if vb!=0: side=1 if vb>0 else -1; basis='back_of_sidewalk'
            elif vc!=0: side=1 if vc>0 else -1; basis='street_centerline'
            else: side=0; basis='none'
            agree = (vb!=0 and vc!=0 and (vb>0)==(vc>0))
            st[basis]+=1; st['agree' if agree else ('disagree' if vb and vc else 'single')]+=1
            if side==0: d['offset_ft']=0.0; d['side_basis']='none'; fo.write(json.dumps(d)+'\n'); continue
            o=g.offset_curve(side*dist_ft/fp, quad_segs=8, join_style='round')
            ok=True
            if not o.is_empty and o.geom_type=='MultiLineString': o=max(o.geoms,key=lambda q:q.length); st['offset_multi']+=1
            if o.is_empty or o.geom_type!='LineString' or o.length<0.5*g.length: o=g; ok=False; st['offset_fail']+=1
            d['g']=[(round(a,3),round(b,3)) for a,b in o.coords]; d['offset_ft']=dist_ft if ok else 0.0; d['side_basis']=basis
            fo.write(json.dumps(d)+'\n')
    fo.close(); print(dict(st))
if __name__=='__main__':
    a=sys.argv
    main(a[1],a[2],a[3].split(','),int(a[4]),a[5].split(',') if a[5]!='-' else [],int(a[6]))
