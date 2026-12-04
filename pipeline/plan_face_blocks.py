"""Publish legend-only drawings separately from the dimensioned native collection."""
import json
import speed_faces
import sign_cells
from cad_block_package import clean_path
import sign_names
from pathlib import Path
from zipfile import ZipFile

PACK = Path('data/reference/plan-face-blocks.zip')

def publish():
    rows=[]
    for pack in (PACK,Path('data/reference/additional-sign-blocks.zip')):
        rows.extend(publish_pack(pack))
    Path('public/data/plan-face-options.json').write_text(json.dumps(rows))
    return rows

def publish_pack(pack):
    with ZipFile(pack) as archive, ZipFile(speed_faces.PACK) as speeds:
        metadata=json.loads(speeds.read('metadata.json'))
        rows=[row for row in json.loads(archive.read('records.json')) if not sign_names.retired(row)]   # one drawing per sign
        for row in rows:
            row['aliases']=[*row.get('aliases',[]),*sign_names.absorbed(row)]
            n=speed_faces.value(row)
            if n:speed_faces.standardize(row,metadata)
            web=sign_names.file_path(clean_path(row['file']),sign_names.rename(row))
            for member,destination in [(row['file'],Path('public/downloads/sign-blocks')/web), (row['preview'][1:],Path('public')/row['preview'][1:])]:
                destination.parent.mkdir(parents=True,exist_ok=True)
                data=speeds.read(str(n)+destination.suffix) if n else archive.read(member)
                if destination.suffix=='.dwg':data=sign_cells.apply(row,data)
                if destination.suffix=='.webp':
                    from weight_sign_faces import preview
                    data=preview(row,data)
                destination.write_bytes(data)
            row['file']=web
        return rows

def publish_geometry():
    folder=Path('public/data/cad-sign-entities')
    path=folder/'index.json'
    for pack in (PACK,Path('data/reference/additional-sign-blocks.zip')):
        add_geometry(pack,folder,path)
    speed_faces.geometry(folder)
    # the browser builds legend drawings from these definitions: they carry the standard block names
    index=json.loads(path.read_text())
    names=sign_names.all_names()
    records=index.get('records',index)
    for key,entry in records.items():
        if key in names and isinstance(entry,dict) and 'name' in entry:entry['name']=names[key]
    path.write_text(json.dumps(index,separators=(',',':')))
    from native_sign_identity import apply_geometry
    apply_geometry(folder)
    from weight_sign_faces import apply_geometry as apply_weight_geometry
    apply_weight_geometry(folder)

def add_geometry(pack,folder,path):
    with ZipFile(pack) as archive:
        index=json.loads(path.read_text())
        extra=json.loads(archive.read('geometry.json'))
        for key in extra:
            name=key+'.dxf.gz'
            (folder/name).write_bytes(archive.read('geometry/'+name))
        path.write_text(json.dumps(index|extra,separators=(',',':')))
