import sys,collections,pickle,json; sys.path.insert(0,'/home/user/scripts'); import cad_merge_r4 as M
import shapely, numpy as np
from shapely.ops import transform
from pyproj import Transformer
T=Transformer.from_crs(4326,2229,always_xy=True).transform
fs=pickle.load(open('/tmp/la_pm.pkl','rb'))
P=lambda g: transform(T,g)
ar=[(P(g),p) for g,p in fs if p.get('kind')=='mutcd_arrow']
lines=[(P(g),p['kind']) for g,p in fs if p.get('kind') in ('lane_line','double_yellow','limit_line','crosswalk','crosswalk_std','bikeway','bus_lane')]
curb=[P(g) for g,p in M.read_r3('curb_face.pmtiles')]
pav=[P(g) for g,p in M.read_r3('pavement_areas.pmtiles')]
pickle.dump((ar,lines,curb,pav),open('/tmp/la_ar.pkl','wb'))
lt=shapely.STRtree([g for g,_ in lines]); ct=shapely.STRtree(curb); pt=shapely.STRtree(pav)
st=collections.Counter(); rows=[]
for i,(g,p) in enumerate(ar):
    c=g.centroid; f=[]
    # on a curb line or outside pavement
    near=[curb[j] for j in ct.query(g.buffer(0.5))]
    if any(q.intersects(g) for q in near): f.append('on_curb')
    inpav=[pav[j] for j in pt.query(c)]
    if pav and not any(q.contains(c) for q in inpav): f.append('outside_pavement')
    hit=[lines[j][1] for j in lt.query(g) if lines[j][0].intersects(g)]
    for k in set(hit): f.append('on_'+k)
    a=g.area; f.append('area_ok' if 10<a<60 else 'area_%s'%('small' if a<=10 else 'big'))
    for x in f: st[x]+=1
    if not any(x.startswith('on_') or x=='outside_pavement' or x.startswith('area_s') or x.startswith('area_b') for x in f): st['clean']+=1
    rows.append({'i':i,'f':f,'kind':p.get('arrow_kind'),'snap':p.get('tangent_snapped'),'area':round(a,1),'xy':[round(c.x),round(c.y)]})
print(len(ar)); [print(k,v) for k,v in st.most_common()]
print(collections.Counter(r['kind'] for r in rows))
json.dump(rows,open('/home/user/work/la/arrow_audit.json','w'))
