"""Reissue the six-library pack from the reviewed expanded master and earlier pack.
Run from the repository root with an input directory containing all.zip, old.csv,
bl.json (BlockLab catalog), sign-block-options.json, master.dwg and icons/<id>.webp.
The previous icons are reused for existing signs. Added previews must match the
catalog hash. No drawing conversion, invented panel dimensions or inferred subset membership.
"""
from pathlib import Path
import csv, json, sys, zipfile, io
from urllib.parse import quote
from xml.etree import ElementTree as ET
import block_catalog as bc
import tool_palettes as tp
import sign_collection as sc

def require(test, message):
    if not test:
        raise ValueError(message)

def build(inputs, output, pin_path=Path(sc.PIN)):
    config=json.loads(tp.CONFIG.read_bytes())
    pin=json.loads(pin_path.read_bytes())
    master=sc.verify_dwg((inputs/'master.dwg').read_bytes(),pin)
    options=json.loads((inputs/'sign-block-options.json').read_bytes())
    require(sc.inventory(options)==pin['inventory'],'Unexpected master inventory')
    records={r['id']:r for r in json.loads((inputs/'bl.json').read_bytes())['blocks'] if r['kind']=='sign'}
    require(len(records)==len(options)==pin['blocks'],'Missing sign records')
    with (inputs/'old.csv').open(encoding='utf-8-sig',newline='') as f:
        rows=list(csv.DictReader(f))
    old={r['Block']:r for r in rows if r['Discipline']=='Signs'}
    base=config['folder'].split('\\')[-1]+'/'
    tab='TOOL-PALETTES/Palettes/'
    source=config['folder']+'\\'+config['signs']['file']
    with zipfile.ZipFile(inputs/'all.zip') as z:
        data={p[len(base):]:z.read(p) for p in z.namelist() if p.startswith(base)}
    require(sc.digest(data[config['signs']['file']])==pin['from'],'Unexpected baseline master')
    require(len(old)==pin['blocks']-pin['added'],'Unexpected baseline signs')
    data[config['signs']['file']]=master
    groups={g:[] for g in config['signs']['palettes']}
    images=set()
    for o in options:
        r=records[o['id']]
        name=r['blockName']
        require(o['blockName']==name and o['sha256']==r['sha256'] and o['sizeStatus']==r['sizeStatus'],name)
        image=tp.picture_name(name)
        require(image.casefold() not in images,'Ambiguous image '+image)
        images.add(image.casefold())
        key=tab+'Images/'+image
        if name not in old:
            icon=inputs/'icons'/(r['id']+'.webp')
            require(sc.digest(icon.read_bytes())==r['previewSha256'],'Preview drift '+name)
            data[key]=tp.picture('sign',icon.name,icon.parent,None)
        require(data[key].startswith(b'\x89PNG'),name)
        groups[r['group']].append(r)
    table=[]
    palette_counts=[]
    for g,title in config['signs']['palettes'].items():
        tools=[]
        for r in sorted(groups[g],key=lambda r:tp.natural(r['blockName'])):
            name=r['blockName']
            size=r['sizeStatus']
            detail={'Reference size unknown':'Size unverified','Normalized block: size not published':'Normalized artwork, size unverified'}.get(size)
            if not detail:
                require(size in ('published reference size','source dimensions'),name)
                detail=f"{r['width']} x {r['height']} {r['units']} ({size})"
            desc=r['name']+' | '+detail
            if name.upper() in ('G85-4(CA)','G85-11(CA)'):
                desc+=' | Check clipped destination lettering against the published sheet'
            tools.append(tp.block_tool(title,name,source,desc,False,config['signs']['rotate']))
            entry=old.get(name,{})
            entry.update({'Block':name,'Description':desc,'Discipline':'Signs','Group':g,
                          'Library drawing':config['signs']['file'],'Tool palette':title,'Dynamic':'No',
                          'Block page':bc.SITE+'/signs/cad/?q='+quote(name,safe=''),
                          'Single drawing':bc.SITE+r['dwg'],'Whole libraries':bc.SITE+'/cad/'})
            table.append(entry)
        data[tab+tp.file_stem(title)+'.atc']=tp.palette_file(title,tools).encode()
        palette_counts.append((None,title,None,None,len(tools)))
    table.extend(r for r in rows if r['Discipline']!='Signs')
    for lib in config['libraries']:
        title=lib['palette']
        palette_counts.append((None,title,None,None,sum(r['Tool palette']==title for r in table)))
    data['INSTALL.txt']=tp.install_text(config,palette_counts).encode()
    data['SIZE-NOTES.txt']=('Use the sign tooltip or workbook to check dimensions before inserting. '
        'Unverified and normalized signs need a source size check. Empty master membership cells indicate '
        'unchecked subset membership. Replace the six library drawings together when updating.\r\n').encode()
    output.mkdir(parents=True,exist_ok=True)
    (output/'BLOCK-CATALOG.csv').write_bytes(bc.csv_bytes(table))
    (output/'BLOCK-CATALOG.xlsx').write_bytes(bc.xlsx_bytes(table))
    for key in ('pack','palettesOnly'):
        with zipfile.ZipFile(output/Path(config[key]).name,'w') as z:
            for path,content in data.items():
                if key=='pack' or not path.endswith('.dwg'):
                    tp.entry(z,(base if key=='pack' else '')+path,content)
    with zipfile.ZipFile(output/Path(config['pack']).name) as z:
        require(z.testzip() is None,'Bad archive CRC')
        seen=set()
        for f in z.namelist():
            if not f.endswith('.atc'): continue
            for t in ET.fromstring(z.read(f)).findall('./Tools/Tool[ToolType="1"]'):
                block=t.findtext('./Data/Block/BlockName')
                dwg=t.findtext('./Data/Block/SourceFile')
                identity=(dwg.split('\\')[-1],block)
                require(identity not in seen and base+identity[0] in z.namelist(),identity)
                seen.add(identity)
                for img in t.findall('./Properties/Images/Image'):
                    require(base+tab+img.get('src').replace('\\','/') in z.namelist(),block)
        require(len(seen)==len(table) and seen=={(r['Library drawing'],r['Block']) for r in table},'Catalog mismatch')
    print('PASS',len(seen),'tools',len(options),'signs',[(r[1],r[-1]) for r in palette_counts])

if __name__=='__main__':
    build(Path(sys.argv[1]),Path(sys.argv[2]),*(Path(p) for p in sys.argv[3:]))

