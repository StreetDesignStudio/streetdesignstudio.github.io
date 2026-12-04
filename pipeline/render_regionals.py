"""Render the exact agency PDFs catalogued in the regional reader."""
import gzip
import hashlib
import json
import os
import zipfile
import time
from multiprocessing import get_context
from pathlib import Path
from urllib.request import Request, urlopen
from municipal_scope import active_records

CATALOG = Path('data/reference/regional/catalog.json.gz')
ASSETS = Path('public/regional-sheets')

def render_records(records):
    """Use one process on constrained hosts; retain the existing parallel default."""
    configured = os.environ.get('SSS_RENDER_WORKERS')
    try:
        workers = int(configured) if configured is not None else min(5, os.cpu_count() or 1)
    except ValueError as err:
        raise ValueError('SSS_RENDER_WORKERS must be a positive integer') from err
    if workers < 1:
        raise ValueError('SSS_RENDER_WORKERS must be a positive integer')
    if workers == 1:
        for record in records:
            render(record)
        return
    # Concurrent PyMuPDF documents require separate processes, not threads.
    from concurrent.futures import ProcessPoolExecutor
    with ProcessPoolExecutor(mp_context=get_context('fork'), max_workers=workers) as pool:
        list(pool.map(render, records))

def render(reg):
    import pymupdf
    from PIL import Image
    key = reg['key']
    target = ASSETS/key
    marker = target/'.digest'
    pages = reg['active_pages']
    if marker.exists() and marker.read_text()==reg['sha256'] and all((target/f'{i}.avif').is_file() for i in pages):
        return
    cache = Path('.regional-cache')/(key+'.pdf')
    cache.parent.mkdir(exist_ok=True)
    for attempt in range(3):
        try:
            data = cache.read_bytes() if cache.exists() else urlopen(Request(reg['source'], headers={'User-Agent':'Mozilla/5.0'}),timeout=60).read()
            if hashlib.sha256(data).hexdigest()!=reg['sha256']:
                raise ValueError('Edition differs from indexed source')
            cache.write_bytes(data)
            break
        except (OSError, ValueError) as err:
            cache.unlink(missing_ok=True)
            if attempt==2:raise RuntimeError(f"{reg['agency']} · {key}: {err}") from err
            time.sleep(2**attempt)
    target.mkdir(exist_ok=True,parents=True)
    with pymupdf.open(cache) as doc:
        assert len(doc)==reg['pages']
        for i in pages:
            page=doc[i-1]
            scale=1440/max(page.rect.width,page.rect.height)
            pix=page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),alpha=False)
            Image.frombytes('RGB',(pix.width,pix.height),pix.samples).save(target/f'{i}.avif','AVIF',quality=43,speed=8,max_threads=1)
    marker.write_text(reg['sha256'])

def prepare():
    import shutil
    import tempfile
    records = active_records()  # Review the exact source edition before publishing any sheets.
    for bank in ('anaheim', 'sheets'):
        parts = sorted((CATALOG.parent/bank).glob('part-*'))
        if parts:
            with tempfile.TemporaryFile() as joined:
                for part in parts:
                    with part.open('rb') as stream:
                        shutil.copyfileobj(stream, joined)
                with zipfile.ZipFile(joined) as archive:
                    archive.extractall(ASSETS)
    render_records(records)
    return records
