"""Hydrate exact FHWA sign faces and layout PDFs missing from the combined book.

The official Release 5 archive contains the issued files under zero-padded sign
codes. Read only the reviewed member ranges; keep each original SVG/PDF intact
and verify its SHA-256, CRC32, and byte length before publishing it.
"""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import zlib


MANIFEST = Path('data/reference/fhwa-release5-artwork.json')
ARCHIVE = ('https://mutcd.fhwa.dot.gov/kno-shs_2024-release-status/zip_files/'
           '2024_SHS_Release_5-Guide_Signs_Vector_Graphics.zip')


def load_manifest():
    data = json.loads(MANIFEST.read_text())
    if data.get('version') != 1 or data.get('source') != ARCHIVE:
        raise ValueError('Unreviewed FHWA source-art manifest')
    seen = set()
    for code, sign in data['signs'].items():
        for kind, prefix, extension in [('faces', '/signs/fhwa-release-5/', '.svg'),
                                         ('layouts', '/downloads/fhwa-release-5/', '.pdf')]:
            if not sign.get(kind):
                raise ValueError(f'FHWA {code} has no reviewed {kind}')
            for member in sign[kind]:
                original = PurePosixPath(member['name'])
                target = PurePosixPath(member['public'])
                if (original.is_absolute() or '..' in original.parts
                        or not member['public'].startswith(prefix)
                        or '..' in target.parts or target.suffix != extension
                        or original.suffix != extension or member['public'] in seen):
                    raise ValueError('Invalid FHWA member path: ' + member['name'])
                seen.add(member['public'])
                if (member['method'] not in (0, 8) or member['flags'] & 1
                        or not re.fullmatch('[a-f0-9]{64}', member['sha256'])
                        or not re.fullmatch('[a-f0-9]{8}', member['crc32'])
                        or not 0 < member['bytes'] <= 16 * 1024 * 1024
                        or not 0 < member['compressed_bytes'] <= 16 * 1024 * 1024
                        or not 0 <= member['data_offset'] < data['archive_bytes']
                        or member['data_offset'] + member['compressed_bytes'] > data['archive_bytes']):
                    raise ValueError('Invalid FHWA member verification metadata: ' + member['name'])
                if kind == 'layouts':
                    preview = member['preview']
                    if (not preview.startswith('/figs/fhwa-shs/individual/')
                            or '..' in PurePosixPath(preview).parts
                            or not preview.endswith('.webp')):
                        raise ValueError('Invalid FHWA layout preview path: ' + preview)
    return data


def verify_bytes(payload, member):
    if (len(payload) != member['bytes']
            or f'{zlib.crc32(payload) & 0xffffffff:08x}' != member['crc32']
            or sha256(payload).hexdigest() != member['sha256']):
        raise ValueError('FHWA source member differs from the reviewed original: ' + member['name'])


def fetch_member(data, member):
    first = member['data_offset']
    last = first + member['compressed_bytes'] - 1
    request = Request(data['source'], headers={
        'Range': f'bytes={first}-{last}', 'If-Range': data['archive_etag'],
        'Accept-Encoding': 'identity', 'User-Agent': 'StreetDesignStudio-source-art/1.0',
    })
    for attempt in range(3):
        try:
            with urlopen(request, timeout=40) as response:
                expected = f'bytes {first}-{last}/{data["archive_bytes"]}'
                if response.status != 206 or response.headers.get('Content-Range') != expected:
                    raise ValueError('FHWA archive range/edition changed: ' + member['name'])
                packed = response.read(member['compressed_bytes'] + 1)
            break
        except (URLError, TimeoutError) as error:
            if (attempt == 2 or isinstance(error, HTTPError)
                    and error.code not in (408, 429, 500, 502, 503, 504)):
                raise
            time.sleep(attempt + 1)
    if len(packed) != member['compressed_bytes']:
        raise ValueError('Incomplete FHWA archive range: ' + member['name'])
    if member['method'] == 8:
        decoder = zlib.decompressobj(-15)
        payload = decoder.decompress(packed, member['bytes'] + 1)
        if not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
            raise ValueError('Invalid FHWA ZIP member stream: ' + member['name'])
    else:
        payload = packed
    verify_bytes(payload, member)
    return payload


def hydrate(cache, public=Path('public')):
    data = load_manifest()
    cache = Path(cache) / 'individual-release-5'
    cache.mkdir(parents=True, exist_ok=True)
    members = [member for sign in data['signs'].values()
               for kind in ('faces', 'layouts') for member in sign[kind]]

    def publish(member):
        cached = cache / (member['sha256'] + PurePosixPath(member['public']).suffix)
        if cached.is_file():
            verify_bytes(cached.read_bytes(), member)
        else:
            payload = fetch_member(data, member)
            with tempfile.NamedTemporaryFile(dir=cache, delete=False) as temp:
                temp.write(payload)
                temporary = Path(temp.name)
            temporary.replace(cached)
        target = Path(public) / member['public'].lstrip('/')
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(cached, target)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(publish, members))

    import pymupdf
    from PIL import Image
    for sign in data['signs'].values():
        for member in sign['layouts']:
            path = Path(public) / member['public'].lstrip('/')
            with pymupdf.open(path) as document:
                if document.page_count != 1:
                    raise ValueError('FHWA individual layout page count changed: ' + member['name'])
                pix = document[0].get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
            target = Path(public) / member['preview'].lstrip('/')
            target.parent.mkdir(parents=True, exist_ok=True)
            Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(target, 'WEBP', quality=76, method=6)
    print(f'FHWA individual originals: {len(data["signs"])} signs, '
          f'{sum(len(sign["faces"]) for sign in data["signs"].values())} SVG faces, '
          f'{sum(len(sign["layouts"]) for sign in data["signs"].values())} dimensioned layout PDFs verified.')
    return data
