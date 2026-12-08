"""Red curb on the curb line (edition 2026-12-08-redcurb-r1).

Cuts every red curb record from the curb line the map draws (linear referencing), so red curb sits on the curb:
for each record piece the nearest parallel curb line within 15 ft is chosen by vote along the piece, both ends
are projected onto it and the curb line between them is published. Pieces with no curb line in reach go to a
review file and are not drawn. Then writes PMTiles (z15 to z16) and a QA summary.

Usage:
  python pipeline/asset_inventory/red_curb_curb_line.py snap RED.pmtiles CURB.pmtiles CURB_MAXZOOM OUT.jsonl
  python pipeline/asset_inventory/red_curb_curb_line.py publish LA.jsonl PASADENA.jsonl OUT_DIR
Needs: shapely, numpy, pmtiles, mapbox-vector-tile.
"""
import sys, math, gzip, json, collections, pickle
from pmtiles.reader import Reader, MmapSource, all_tiles
import mapbox_vector_tile as mvt
from shapely.geometry import LineString, box, Point
from shapely.ops import linemerge, substring
from shapely.strtree import STRtree
import shapely, numpy as np
E=4096
def decode(data):
    if data[:2]==b'\x1f\x8b': data=gzip.decompress(data)
    return mvt.decode(data)
def parts(g):
    t=g['type']; c=g['coordinates']
    return [c] if t=='LineString' else (c if t=='MultiLineString' else [])
def load_curb(path, z):
    src=MmapSource(open(path,'rb')); by=collections.defaultdict(list); f=2**(z-16)
    for (tz,x,y),data in all_tiles(src):
        if tz!=z: continue
        clipbox=box(0,0,E,E)
        for ln,l in decode(data).items():
            ext=l.get('extent',E); s=E/ext
            for ft in l['features']:
                for c in parts(ft['geometry']):
                    if len(c)<2: continue
                    g=LineString([(px*s,py*s) for px,py in c]).intersection(clipbox)
                    if g.is_empty: continue
                    for gg in (getattr(g,'geoms',None) or [g]):
                        if gg.geom_type!='LineString' or gg.length==0: continue
                        X=[( (x*E+a)/f, (y*E+(E-b))/f ) for a,b in gg.coords]
                        by[(x//f,y//f)].append(X)
    return by
def ftper(Y):  # Y global z16 pixel (down)
    n=2**16; lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*(Y/E)/n))))
    return 40075016.686*math.cos(math.radians(lat))/n/E*3.28084
def ring_sub(cg, a0, a1, rlen):
    sub=substring(cg,a0,a1)
    if cg.coords[0]==cg.coords[-1] and sub.length > 1.6*rlen:
        p1=substring(cg,a1,cg.length); p2=substring(cg,0,a0)
        cs=list(p1.coords)+list(p2.coords)[1:]
        if len(cs)>=2: sub=LineString(cs)
    return sub
def snap_one(r, tree, geoms, fp, maxd, ang_deg):
    n=max(3,int(r.length*fp/3)+1); votes=collections.Counter()
    for t in np.linspace(0,r.length,n):
        pt=r.interpolate(t); a=r.interpolate(max(0,t-0.5/fp)); b=r.interpolate(min(r.length,t+0.5/fp)); rd=math.atan2(b.y-a.y,b.x-a.x)
        for i in tree.query(pt.buffer(maxd)):
            cg=geoms[i]; d=cg.distance(pt)
            if d>maxd: continue
            sp=cg.project(pt); q1=cg.interpolate(max(0,sp-0.5/fp)); q2=cg.interpolate(min(cg.length,sp+0.5/fp))
            cd=math.atan2(q2.y-q1.y,q2.x-q1.x); da=abs((rd-cd+math.pi/2)%math.pi-math.pi/2)
            if math.degrees(da)>ang_deg: continue
            votes[i]+=1.0/(1+d*fp)
    if not votes: return None
    cg=geoms[votes.most_common(1)[0][0]]
    a0,a1=sorted((cg.project(Point(r.coords[0])),cg.project(Point(r.coords[-1])))); sub=ring_sub(cg,a0,a1,r.length)
    if sub.geom_type!='LineString' or sub.length==0: return None
    ratio=sub.length/r.length
    if not (0.5<=ratio<=1.6): return None
    off=float(np.median([cg.distance(r.interpolate(t)) for t in np.linspace(0,r.length,n)])*fp)
    return (sub,off,ratio)
def main(red_path, curb_path, curb_z, out_path, maxd_ft=15.0, ang_deg=25.0):
    curb=load_curb(curb_path, curb_z); print('curb tiles',len(curb),flush=True)
    src=MmapSource(open(red_path,'rb'))
    stats=collections.Counter(); lenstat=collections.Counter(); out=open(out_path,'w')
    import os, time; lim=int(os.environ.get('LIMIT','0')); done=0; t0=time.time()
    for (z,x,y),data in all_tiles(src):
        if z!=16: continue
        done+=1
        if lim and done>lim: break
        if done%500==0: print('tiles',done,round(time.time()-t0),flush=True)
        pieces=[]
        for c in curb.get((x,y),[]): pieces.append(c)
        for dx in (-1,0,1):
            for dy in (-1,0,1):
                if dx or dy: pieces+= curb.get((x+dx,y+dy),[])
        fp=ftper(y*E+E/2); maxd=maxd_ft/fp
        tree=None; geoms=[]
        if pieces:
            # weld endpoints that sit within 2 px (tile-edge clipping leaves tiny gaps), then merge
            reps={}
            def rep(pt):
                kx,ky=int(pt[0]//2),int(pt[1]//2)
                for ddx in (-1,0,1):
                    for ddy in (-1,0,1):
                        for q in reps.get((kx+ddx,ky+ddy),[]):
                            if abs(q[0]-pt[0])<=2 and abs(q[1]-pt[1])<=2: return q
                reps.setdefault((kx,ky),[]).append(pt); return pt
            rounded=[]
            for p in pieces:
                c=[tuple(v) for v in p]; c[0]=rep(c[0]); c[-1]=rep(c[-1])
                if len(c)>=2 and c[0]!=c[-1] or len(c)>2: rounded.append(LineString(c))
            merged=linemerge(rounded); geoms=list(getattr(merged,'geoms',[merged]))
            geoms=[g for g in geoms if g.length>0]; tree=STRtree(geoms)
        tb=box(x*E,y*E,(x+1)*E,(y+1)*E)
        for ln,l in decode(data).items():
            ext=l.get('extent',E); s=E/ext
            for ft in l['features']:
                p=ft['properties']; k=p.get('kind','red_curb')
                for c in parts(ft['geometry']):
                    if len(c)<2: continue
                    g=LineString([(x*E+a*s, y*E+(E-b*s)) for a,b in c]).intersection(tb)
                    for r in (getattr(g,'geoms',None) or [g]):
                        if r.is_empty or r.geom_type!='LineString' or r.length==0: continue
                        L=r.length*fp; stats[(k,'in')]+=1; lenstat[(k,'in')]+=L
                        res=None
                        if tree is not None:
                            # vote for the curb line: sample points, nearest parallel curb within maxd
                            n=max(3,int(L/3)+1); votes=collections.Counter()
                            for t in np.linspace(0,r.length,n):
                                pt=r.interpolate(t)
                                t2=min(r.length,t+0.5/fp); t1=max(0,t-0.5/fp)
                                a=r.interpolate(t1); b=r.interpolate(t2); rd=math.atan2(b.y-a.y,b.x-a.x)
                                for i in tree.query(pt.buffer(maxd)):
                                    cg=geoms[i]; d=cg.distance(pt)
                                    if d>maxd: continue
                                    sp=cg.project(pt); q1=cg.interpolate(max(0,sp-0.5/fp)); q2=cg.interpolate(min(cg.length,sp+0.5/fp))
                                    cd=math.atan2(q2.y-q1.y,q2.x-q1.x); da=abs((rd-cd+math.pi/2)%math.pi-math.pi/2)
                                    if math.degrees(da)>ang_deg: continue
                                    votes[i]+=1.0/(1+d*fp)
                            if votes:
                                i=votes.most_common(1)[0][0]; cg=geoms[i]
                                s0=cg.project(Point(r.coords[0])); s1=cg.project(Point(r.coords[-1]))
                                a0,a1=sorted((s0,s1)); sub=ring_sub(cg,a0,a1,r.length)
                                if sub.geom_type=='LineString' and sub.length>0:
                                    ratio=sub.length/r.length
                                    off=np.median([cg.distance(r.interpolate(t)) for t in np.linspace(0,r.length,n)])*fp
                                    if 0.5<=ratio<=1.6: res=(sub,off,ratio)
                                    else: stats[(k,'bad_ratio')]+=1
                        if res is None and tree is not None:
                            chunks=[]; nseg=max(1,int(L/20)); ok_all=True
                            for j in range(nseg):
                                ch=substring(r, r.length*j/nseg, r.length*(j+1)/nseg)
                                if ch.geom_type!='LineString' or ch.length==0: ok_all=False; break
                                rr=snap_one(ch, tree, geoms, fp, 25.0/fp, ang_deg)
                                if rr is None: ok_all=False; break
                                chunks.append((rr, ch))
                            if ok_all and chunks:
                                for (sub,off,ratio),ch in chunks:
                                    stats[(k,'snapped_pass2')]+=1; lenstat[(k,'snapped_pass2')]+=sub.length*fp
                                    out.write(json.dumps({'t':[x,y],'g':[(round(a,3),round(b,3)) for a,b in sub.coords],'p':p,'snap':True,'pass':2,'off_ft':round(off,2),'o':[(round(a,3),round(b,3)) for a,b in ch.coords]})+'\n')
                                continue
                        if res is None:
                            stats[(k,'unsnapped')]+=1; lenstat[(k,'unsnapped')]+=L
                            out.write(json.dumps({'t':[x,y],'g':list(r.coords),'p':p,'snap':False,'off_ft':None})+'\n'); continue
                        sub,off,ratio=res
                        stats[(k,'snapped')]+=1; lenstat[(k,'snapped')]+=sub.length*fp
                        out.write(json.dumps({'t':[x,y],'g':[(round(a,3),round(b,3)) for a,b in sub.coords],'p':p,'snap':True,'off_ft':round(off,2),'o':[(round(a,3),round(b,3)) for a,b in r.coords]})+'\n')
    out.close()
    for k in sorted(stats): print(k,stats[k],round(lenstat[k]/5280,2) if k in lenstat else '')

# ---- PMTiles writer (z16 global pixel coordinates, y down) ----
BUF=64
from pmtiles.writer import Writer
from pmtiles.tile import zxy_to_tileid, TileType, Compression

def px_to_lonlat(X,Y,z=16):
    n=2**z; lon=X/E/n*360-180; lat=math.degrees(math.atan(math.sinh(math.pi*(1-2*Y/E/n)))); return lon,lat
def build(features, out, layer, name, desc, minz=15, maxz=16):
    by=collections.defaultdict(list)  # z16 tile -> list (coords, props)
    for coords,props in features:
        g=LineString(coords); x0,y0,x1,y1=g.bounds
        for tx in range(int((x0-BUF)//E), int((x1+BUF)//E)+1):
            for ty in range(int((y0-BUF)//E), int((y1+BUF)//E)+1):
                c=g.intersection(box(tx*E-BUF,ty*E-BUF,(tx+1)*E+BUF,(ty+1)*E+BUF))
                for cc in (getattr(c,'geoms',None) or [c]):
                    if cc.is_empty or cc.geom_type!='LineString': continue
                    by[(tx,ty)].append(([(a-tx*E,b-ty*E) for a,b in cc.coords],props))
    tiles={}
    for (x,y),fl in by.items():
        tiles[(16,x,y)]=fl
    if minz<=15:
        p15=collections.defaultdict(list)
        for (x,y),fl in by.items():
            ox=(x%2)*E/2; oy=(y%2)*E/2
            for c,p in fl:
                cc=[(ox+a/2, oy+b/2) for a,b in c]
                g=LineString(cc).intersection(box(-BUF,-BUF,E+BUF,E+BUF))
                for gg in (getattr(g,'geoms',None) or [g]):
                    if gg.is_empty or gg.geom_type!='LineString': continue
                    p15[(x//2,y//2)].append((list(gg.coords),p))
        for (x,y),fl in p15.items(): tiles[(15,x,y)]=fl
    order=sorted(tiles, key=lambda k: zxy_to_tileid(*k))
    allx=[]; ally=[]
    with open(out,'wb') as f:
        w=Writer(f)
        for z,x,y in order:
            feats=[{'geometry':'LINESTRING ('+', '.join(f'{a:.2f} {b:.2f}' for a,b in c)+')','properties':p} for c,p in tiles[(z,x,y)]]
            data=mvt.encode([{'name':layer,'features':feats}], default_options={'y_coord_down':True,'extents':E})
            w.write_tile(zxy_to_tileid(z,x,y), gzip.compress(data))
            if z==16: allx+= [x,x+1]; ally+=[y,y+1]
        lo0,la1=px_to_lonlat(min(allx)*E,min(ally)*E); lo1,la0=px_to_lonlat(max(allx)*E,max(ally)*E)
        fields={}
        for c,p in features:
            for k,v in p.items(): fields[k]='Number' if isinstance(v,(int,float)) and not isinstance(v,bool) else ('Boolean' if isinstance(v,bool) else 'String')
        header={'tile_type':TileType.MVT,'tile_compression':Compression.GZIP,'min_zoom':minz,'max_zoom':maxz,
                'min_lon_e7':int(lo0*1e7),'min_lat_e7':int(la0*1e7),'max_lon_e7':int(lo1*1e7),'max_lat_e7':int(la1*1e7),
                'center_zoom':15,'center_lon_e7':int((lo0+lo1)/2*1e7),'center_lat_e7':int((la0+la1)/2*1e7)}
        meta={'name':name,'description':desc,'format':'pbf','type':'overlay','vector_layers':[{'id':layer,'fields':fields,'minzoom':minz,'maxzoom':maxz}]}
        w.finalize(header,meta)
    return {'tiles':len(order),'bounds':[round(lo0,6),round(la0,6),round(lo1,6),round(la1,6)]}

# ---- Publish ----
def la(path, outdir):
    feats=[]; review=[]; L=collections.Counter(); N=collections.Counter(); R=collections.Counter(); moved=collections.defaultdict(list)
    for l in open(path):
        d=json.loads(l); p=d['p']; k=p.get('kind'); fp=ftper(d['t'][1]*E+E/2)
        g=LineString(d['g']); lf=g.length*fp
        est = k in ('red_curb_hydrant','red_curb_bus')
        q={'kind':k,'label':p.get('label'),'asset':p.get('asset'),'len_ft':round(lf,1),
           'src':'LADOT red curb records' if k=='red_curb_cited' else ('Hydrant rule, CVC 22514 (15 ft each side)' if k=='red_curb_hydrant' else 'Bus zone rule at LA Metro and LADOT stops'),
           'basis':'estimated' if est else 'agency_record','verification':'rule_inferred' if est else 'agency_record',
           'jurisdiction':'la_city'}
        if p.get('addr'): q['addr']=p['addr']
        if d['snap']:
            q.update({'geom_basis':'curb_line','curb_src':'curb_face 2026-11-30','moved_ft':d['off_ft']})
            feats.append((d['g'],q)); L[k]+=lf; N[k]+=1; moved[k].append(d['off_ft'])
        else:
            q.update({'geom_basis':'record_position','review':'no curb line within 15 ft'})
            review.append((d['g'],q)); R[k]+=lf
    meta=build(feats, f'{outdir}/red_curbs_la_curbline.pmtiles','red_curb','red_curbs_la_curbline','City of LA red curb cut from the drawn curb line (edition 2026-12-08-redcurb-r1)')
    mr=build(review, f'{outdir}/red_curbs_la_review.pmtiles','red_curb_review','red_curbs_la_review','Red curb records with no curb line within 15 ft; not drawn as existing') if review else None
    import numpy as np
    return {'drawn':{k:{'pieces':N[k],'miles':round(L[k]/5280,2),'moved_ft_median':round(float(np.median(moved[k])),2),'moved_ft_p90':round(float(np.percentile(moved[k],90)),2)} for k in N},
            'review_miles':{k:round(v/5280,2) for k,v in R.items()},'tiles':meta,'review_tiles':mr}
def pas(path,outdir):
    feats=[]; L=collections.Counter(); R=collections.Counter()
    for l in open(path):
        d=json.loads(l); p=d['p']; fp=ftper(d['t'][1]*E+E/2); lf=LineString(d['g']).length*fp
        col=str(p.get('CURB_COLOR') or '').strip().lower() or 'red'
        if not d['snap']: R[col]+=lf; continue
        q={'curb_color':col,'kind':'curb_paint','len_ft':round(float(p.get('CURB_LENGTH') or lf),1),'time_limit_min':p.get('PARKING_TIME_LIMIT') or 0,
           'src':'City of Pasadena curb marking pilot','basis':'agency_record','jurisdiction':'pasadena','geom_basis':'curb_line','curb_src':'curb_recon 2026-12-08-burpas-r3','moved_ft':d['off_ft']}
        if str(p.get('CURB_ADDRESS') or '').strip(): q['addr']=str(p['CURB_ADDRESS']).strip()
        feats.append((d['g'],q)); L[col]+=lf
    meta=build(feats,f'{outdir}/pasadena_curb_markings_curbline.pmtiles','pasadena_curb_markings','pasadena_curb_markings_curbline','Pasadena curb marking pilot cut from the drawn curb line')
    return {'drawn_miles':{k:round(v/5280,3) for k,v in L.items()},'pieces':len(feats),'review_miles':{k:round(v/5280,3) for k,v in R.items()},'tiles':meta}

if __name__=='__main__':
    a=sys.argv
    if a[1]=='snap': main(a[2],a[3],int(a[4]),a[5])
    elif a[1]=='publish':
        import os; os.makedirs(a[4],exist_ok=True)
        rep={'la':la(a[2],a[4]),'pasadena':pas(a[3],a[4])}
        print(json.dumps(rep,indent=1))
