"""Editable Burbank detail sheets: geometry blocks, independent MTEXT annotations.

Coordinates are model-space feet on a 100 x 140 presentation frame. Source
standard drawings are schematic/NTS; dimension labels control. A sheet's complete
detail geometry is a single named block. Annotations and border remain model-space
entities. No raster, traced lettering, agency seals or signatures are included.
"""
from __future__ import annotations
import gzip, io, json, math, re
from pathlib import Path
import ezdxf
from ezdxf import bbox, disassemble
from ezdxf.math import Matrix44
from ezdxf.tools.text_size import mtext_size

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/cad/burbank'
META = ROOT / 'data/cad/burbank'
SOURCES = ROOT / 'data/docs/burbank__standard-plans.json'
SYMBOLS = ROOT / 'data/cad/burbank/symbols'
FONT = 'AlbertSans-Regular.ttf'
W, H = 100.0, 140.0

def source_page(n):
    return next(p for p in json.loads(SOURCES.read_text())['pages'] if p['page'] == n)

class Sheet:
    def __init__(self, code, title, page, date='', number=1, total=1):
        self.code,self.title,self.page,self.date = code,title,page,date
        self.number,self.total=number,total
        self.stem=f'BURBANK-{code}' + (f'-S{number:02}' if total > 1 else '')
        self.doc=ezdxf.new('R2000', setup=False)
        self.doc.units=2
        for name,color,lw in [('C-DETAIL-GEOM',7,25),('C-DETAIL-MARKING',7,35),
                              ('C-DETAIL-HIDDEN',8,13),('C-ANNO-TEXT',7,18),
                              ('C-ANNO-DIMS',7,13),('C-ANNO-LEADER',7,13),
                              ('C-ANNO-FRAME',7,18)]:
            self.doc.layers.new(name,dxfattribs={'color':color,'lineweight':lw})
        self.doc.styles.new('ALBERT-SANS',dxfattribs={'font':FONT})
        self.doc.header['$TEXTSTYLE']='ALBERT-SANS'
        self.doc.header['$MEASUREMENT']=0
        self.doc.header['$LUNITS']=2
        self.doc.header['$LUPREC']=4
        self.doc.header['$INSBASE']=(0,0,0)
        self.doc.header['$LIMMIN']=(0,0)
        self.doc.header['$LIMMAX']=(W,H)
        self.msp=self.doc.modelspace()
        self.block_name=re.sub(r'[^A-Z0-9_]', '_',f'BURBANK_{code}_S{number:02}_GEOMETRY')
        self.geom=self.doc.blocks.new(self.block_name)
        self.msp.add_blockref(self.block_name,(0,0),dxfattribs={'layer':'C-DETAIL-GEOM'})
        self.text_boxes=[]
        self.issues=[]
        self.symbol_sources=[]
        self.traffic_arrows=[]
        self._frame()

    def _frame(self):
        self.poly([(1,1),(99,1),(99,139),(1,139)],closed=True,anno=True,layer='C-ANNO-FRAME')
        self.line((1,128),(99,128),anno=True,layer='C-ANNO-FRAME')
        self.text('CITY OF BURBANK | TRAFFIC STANDARD DETAIL',4,136.8,h=1.1,width=90)
        self.text(self.code,4,134.4,h=2.0,width=23)
        self.text(self.title,28,134.1,h=1.65,width=67)
        self.line((1,8),(99,8),anno=True,layer='C-ANNO-FRAME')
        self.text(f'SOURCE: {self.code} | SHEET {self.number} OF {self.total} | {self.date}',4,6.5,h=.86,width=92)
        self.text('EDITABLE RECONSTRUCTION | SCHEMATIC / NTS | DIMENSIONS AS NOTED',4,4.8,h=.86,width=92)
        self.text('Geometry block + independent MTEXT annotations | Street Design Studio',4,3.1,h=.82,width=92)

    def _target(self,anno): return self.msp if anno else self.geom
    def line(self,a,b,anno=False,layer=None):
        return self._target(anno).add_line(a,b,dxfattribs={'layer':layer or ('C-ANNO-DIMS' if anno else 'C-DETAIL-GEOM')})
    def poly(self,pts,closed=False,anno=False,layer=None,width=0):
        at={'layer':layer or ('C-ANNO-DIMS' if anno else 'C-DETAIL-GEOM')}
        if width: at['const_width']=width
        return self._target(anno).add_lwpolyline(pts,close=closed,dxfattribs=at)
    def rect(self,x,y,w,h,anno=False,layer=None,fill=False):
        pts=[(x,y),(x+w,y),(x+w,y+h),(x,y+h)]
        e=self.poly(pts,closed=True,anno=anno,layer=layer)
        if fill: self.fill(pts,anno=anno,layer=layer)
        return e
    def circle(self,x,y,r,anno=False,layer=None):
        return self._target(anno).add_circle((x,y),r,dxfattribs={'layer':layer or ('C-ANNO-DIMS' if anno else 'C-DETAIL-GEOM')})
    def arc(self,x,y,r,start,end,anno=False,layer=None):
        return self._target(anno).add_arc((x,y),r,start,end,dxfattribs={'layer':layer or ('C-ANNO-DIMS' if anno else 'C-DETAIL-GEOM')})
    def fill(self,pts,anno=False,layer=None):
        # A single SOLID for a triangle/quad avoids internal raster seams.
        target=self._target(anno); lay=layer or ('C-ANNO-DIMS' if anno else 'C-DETAIL-MARKING')
        if len(pts) == 3:
            target.add_solid([pts[0],pts[1],pts[2],pts[2]],dxfattribs={'layer':lay})
        elif len(pts) == 4:
            target.add_solid([pts[0],pts[1],pts[3],pts[2]],dxfattribs={'layer':lay})
        else:
            for i in range(1,len(pts)-1):
                target.add_solid([pts[0],pts[i],pts[i+1],pts[i+1]],dxfattribs={'layer':lay})
    def dash(self,a,b,dash=1,gap=1,anno=False,layer=None):
        dx,dy=b[0]-a[0],b[1]-a[1]; l=math.hypot(dx,dy)
        if not l:return
        pos=0
        while pos<l:
            stop=min(l,pos+dash)
            self.line((a[0]+dx*pos/l,a[1]+dy*pos/l),(a[0]+dx*stop/l,a[1]+dy*stop/l),anno=anno,layer=layer)
            pos+=dash+gap
    def text(self,s,x,y,h=1.15,width=90,align='left',rot=0,layer='C-ANNO-TEXT',**kwargs):
        # R2000 readers preserve these ASCII CAD control codes exactly.
        s=str(s).replace('°','%%d').replace('±','%%p')
        s=s.translate(str.maketrans({'–':'-','—':'-','−':'-','′':"'",'″':'"','’':"'",'“':'"','”':'"','×':'x','≤':'<=','≥':'>='}))
        s=s.replace('\n','\\P')
        att={'left':1,'center':2,'right':3,'middle':5}.get(align,1)
        e=self.msp.add_mtext(s,dxfattribs={'insert':(x,y),'char_height':h,'width':width,
              'attachment_point':att,'rotation':rot,'style':'ALBERT-SANS','layer':layer,
              'line_spacing_factor':1.08})
        self.text_boxes.append({'text':s,'x':x,'y':y,'height':h,'width':width,'align':align,'rotation':rot})
        return e
    def heading(self,s,x,y,width=90,h=1.35):
        return self.text(str(s).upper(),x,y,h=h,width=width)
    def paragraph(self,s,x,y,width=90,h=1.1):
        # Measure the native MTEXT layout with the actual installed font. Manual
        # character-count wrapping caused duplicate wrapping and overlapping notes.
        e = self.text(str(s),x,y,h=h,width=width)
        measured = mtext_size(e)
        return y - measured.total_height - h*.35
    def notes(self,items,x,y,width=90,h=1.1,gap=.7):
        if isinstance(items,str):items=items.split('\n')
        for item in items:
            if item.strip():y=self.paragraph(item,x,y,width,h)-gap
        return y
    def dim_h(self,x1,x2,y_from,y_dim,label,h=1.0):
        for x in (x1,x2):self.line((x,y_from),(x,y_dim+.6*(1 if y_dim>y_from else -1)),anno=True)
        self.line((x1,y_dim),(x2,y_dim),anno=True)
        for x in (x1,x2):self.line((x-.35,y_dim-.5),(x+.35,y_dim+.5),anno=True)
        self.text(label,(x1+x2)/2,y_dim+1.55,h=h,width=max(7,abs(x2-x1)+4),align='center')
    def dim_v(self,y1,y2,x_from,x_dim,label,h=1.0):
        for y in (y1,y2):self.line((x_from,y),(x_dim+.6*(1 if x_dim>x_from else -1),y),anno=True)
        self.line((x_dim,y1),(x_dim,y2),anno=True)
        for y in (y1,y2):self.line((x_dim-.35,y-.5),(x_dim+.35,y+.5),anno=True)
        self.text(label,x_dim-1.2,(y1+y2)/2,h=h,width=max(8,abs(y2-y1)+4),align='middle',rot=90)
    def leader(self,pts,label=None,x=None,y=None,width=28,h=1.0):
        self.poly(pts,anno=True,layer='C-ANNO-LEADER')
        a,b=pts[0],pts[1];dx,dy=b[0]-a[0],b[1]-a[1];l=math.hypot(dx,dy)
        if l:
            ux,uy=dx/l,dy/l
            self.fill([a,(a[0]+ux*.9-uy*.25,a[1]+uy*.9+ux*.25),(a[0]+ux*.9+uy*.25,a[1]+uy*.9-ux*.25)],anno=True,layer='C-ANNO-LEADER')
        if label is not None:self.text(label,x if x is not None else pts[-1][0], y if y is not None else pts[-1][1]+1.5,h,width)
    def tag(self,n,x,y,r=1):
        self.circle(x,y,r,anno=True)
        self.text(str(n),x,y,h=1.05,width=2*r,align='middle')
    def table(self,headers,rows,x,y,colwidths,rowh=3.8,h=1.05,header_h=None):
        widths=colwidths; total=sum(widths); hh=header_h or rowh
        self.rect(x,y-hh-len(rows)*rowh,total,hh+len(rows)*rowh,anno=True)
        xx=x
        for w in widths[:-1]:xx+=w;self.line((xx,y),(xx,y-hh-len(rows)*rowh),anno=True)
        self.line((x,y-hh),(x+total,y-hh),anno=True)
        for i in range(1,len(rows)):self.line((x,y-hh-i*rowh),(x+total,y-hh-i*rowh),anno=True)
        for ir,row in enumerate([headers]+list(rows)):
            yy=y-hh/2 if ir==0 else y-hh-(ir-.5)*rowh
            xx=x
            for j,cell in enumerate(row):
                self.text(str(cell),xx+widths[j]/2,yy,h=h,width=widths[j]-.8,align='middle')
                xx+=widths[j]
        return y-hh-len(rows)*rowh
    def symbol(self,name,x,y,height=8,rotation=0):
        """Insert verified standard CAD contours, uniformly scaled, center at x/y."""
        if name in ('CT-A24A-TYPE-IV-L','CT-A24A-TYPE-IV-R'):
            from pipeline.mutcd_arrows import arrow_points
            kind='left' if name.endswith('-L') else 'right'
            raw, source = arrow_points(0,0,kind=kind,length=height,heading=0)
            angle=math.radians(rotation);co,si=math.cos(angle),math.sin(angle)
            pts=[(x+px*co+py*si,y+px*si-py*co) for px,py in raw]
            self.poly(pts,closed=True,layer='C-DETAIL-MARKING')
            hatch=self.geom.add_hatch(color=7,dxfattribs={'layer':'C-DETAIL-MARKING'})
            hatch.paths.add_polyline_path(pts,is_closed=True)
            self.traffic_arrows.append({'symbol':name,'source_id':source['id'],
                'source_contour_sha256':source['source_contour_sha256'],
                'source_url':source['official_url'],'kind':kind,'center':[x,y],
                'height':height,'rotation':rotation,'transform':'uniform scale; CAD y-up; rotation; source-approved mirror'})
            if name not in self.symbol_sources:self.symbol_sources.append(name)
            return
        path=SYMBOLS/(name+'.dxf.gz')
        if not path.exists():raise FileNotFoundError(f'Sourced CAD symbol missing: {path}')
        raw=gzip.open(path,'rt').read()
        if 'EOF' not in raw:
            raw='0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n'+raw.rstrip()+'\n0\nENDSEC\n0\nEOF\n'
        doc=ezdxf.read(io.StringIO(raw))
        ents=list(disassemble.recursive_decompose(doc.modelspace()))
        ents=[e for e in ents if e.dxftype() not in ('TEXT','MTEXT','ATTRIB','ATTDEF','POINT')]
        box=bbox.extents(ents); center=box.center; scale=height/box.size.y
        matrix=Matrix44.chain(Matrix44.translate(-center.x,-center.y,0),Matrix44.scale(scale,scale,scale),Matrix44.z_rotate(math.radians(rotation)),Matrix44.translate(x,y,0))
        for e in ents:
            e=e.copy();e.dxf.layer='C-DETAIL-MARKING'
            if e.dxf.hasattr('color'):e.dxf.color=256
            if e.dxf.hasattr('true_color'):e.dxf.discard('true_color')
            e.transform(matrix)
            self.geom.add_entity(e)
        if name not in self.symbol_sources:self.symbol_sources.append(name)

    def save(self,outdir=None):
        folder=Path(outdir or OUT);folder.mkdir(parents=True,exist_ok=True);META.mkdir(parents=True,exist_ok=True)
        path=folder/(self.stem+'.dxf')
        assert not self.geom.query('TEXT MTEXT ATTRIB ATTDEF DIMENSION LEADER'), 'Annotations entered geometry block'
        assert not self.msp.query('TEXT ATTRIB ATTDEF'), 'Non-MTEXT annotation text'
        audit=self.doc.audit()
        if audit.has_errors:raise ValueError(audit.errors)
        self.doc.set_modelspace_vport(height=H,center=(W/2,H/2))
        self.doc.saveas(path)
        record={'id':self.stem,'standard':self.code,'title':self.title,'source_page':self.page,
                'source_date':self.date,'sheet':self.number,'sheets':self.total,
                'geometry_block':self.block_name,'units':'feet','scale':'Schematic / NTS; dimensions as noted',
                'source_image':f'/figs/burbank/standard-plans/p{self.page:04}.webp',
                'detail_url':f'/details/burbank/burbank-std-plans-{self.code.lower()}/',
                'dxf':f'/cad/burbank/{self.stem}.dxf','dwg':f'/cad/burbank/{self.stem}.dwg',
                'preview':f'/cad/burbank/{self.stem}.svg','text_count':len(self.text_boxes),
                'geometry_entities':len(self.geom),'symbol_sources':self.symbol_sources,'traffic_arrows':self.traffic_arrows,'review_notes':self.issues,
                'annotations':self.text_boxes}
        (META/(self.stem+'.json')).write_text(json.dumps(record,indent=2)+'\n')
        return path

def render(path,outdir=None):
    from ezdxf.addons.drawing import Frontend,RenderContext,svg,layout,config
    path=Path(path);out=Path(outdir or path.parent)
    doc=ezdxf.readfile(path);backend=svg.SVGBackend()
    cfg=config.Configuration(background_policy=config.BackgroundPolicy.WHITE,
         color_policy=config.ColorPolicy.BLACK, lineweight_policy=config.LineweightPolicy.ABSOLUTE)
    Frontend(RenderContext(doc),backend,config=cfg).draw_layout(doc.modelspace(),finalize=True)
    content=backend.get_string(layout.Page(215.9,302.26,layout.Units.mm))
    svg_path=out/(path.stem+'.svg');svg_path.write_text(content)
    return svg_path
