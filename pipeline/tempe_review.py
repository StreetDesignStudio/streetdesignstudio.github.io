"""Inspect Tempe and regional sources in memory without redistributing the contents."""
import hashlib
import io
import json
import re
import shutil
import subprocess
from urllib.request import urlopen
from urllib.parse import urlsplit
import zipfile

import pymupdf

SOURCES = [
    "https://www.tempe.gov/home/showpublisheddocument/108904/639197778602670000",
    "https://www.tempe.gov/home/showpublisheddocument/30113/635554405840100000",
    "https://azmag.gov/Portals/0/Documents/MagContent/2026-MAG-Details-for-Public-Works-Construction.pdf?ver=OnhWKN-iqrurs-yqFJKLRg%3D%3D",
    "https://azmag.gov/LinkClick.aspx?fileticket=YvSMJz7mxGE%3d&tabid=266&portalid=0&mid=2603",
    "https://azmag.gov/LinkClick.aspx?fileticket=kqwFuDN-9N8%3d&tabid=266&portalid=0&mid=2603",
    "https://azmag.gov/LinkClick.aspx?fileticket=jizkhMJwZxI%3d&tabid=266&portalid=0&mid=2603",
    "https://azmag.gov/LinkClick.aspx?fileticket=guenf5hiE-s%3d&tabid=266&portalid=0&mid=2603",
    "https://azmag.gov/LinkClick.aspx?fileticket=SjDgcwyW9K0%3d&tabid=266&portalid=0&mid=2603",
    "https://azmag.gov/LinkClick.aspx?fileticket=bqTYTxvpuOM%3d&tabid=266&portalid=0&mid=2603",
    "https://www.tempe.gov/home/showpublisheddocument/120014",
    "https://www.tempe.gov/home/showpublisheddocument/120018",
    "https://www.tempe.gov/home/showpublisheddocument/120012",
    "https://www.tempe.gov/home/showpublisheddocument/120016",
    "https://www.tempe.gov/home/showpublisheddocument/120020",
    "https://www.tempe.gov/home/showpublisheddocument/120010"
]


def read_source(url):
    with urlopen(url, timeout=18) as response:
        if urlsplit(response.url).hostname not in ('azmag.gov', 'www.azmag.gov', 'www.tempe.gov', 'tempe.gov'):
            raise ValueError('Check redirect')
        data = response.read(70000001)
    if len(data) > 70000000:
        raise ValueError('Check file size')
    return data


def review_tempe(page, decode, screen):
    for i, url in enumerate(SOURCES):
        try:
            data = read_source(url)
        except (ValueError, OSError) as exc:
            print('TEMPE_OPEN', i, type(exc).__name__)
            continue
        digest = hashlib.sha256(data).hexdigest()
        print('TEMPE_SOURCE', i, digest, len(data))
        if data.startswith(b'AC10'):
            check_file(i, data, page, decode, screen)
        elif data.startswith(b'PK'):
            with zipfile.ZipFile(io.BytesIO(data)) as book:
                dwgs = [m for m in book.infolist() if m.filename.lower().endswith('.dwg')]
                print('MAG_ARCHIVE', i, len(dwgs))
                for entry in dwgs:
                    if not re.search(r'(?<![0-9])(220|236|237|240)(?![0-9])', entry.filename):
                        continue
                    print('MAG_MEMBER', i, json.dumps(entry.filename[:160]), entry.file_size)
                    if entry.file_size < 6000000:
                        check_file(i, book.read(entry), page, decode, screen)
        elif data.startswith(b'%PDF'):
            with pymupdf.open(stream=data, filetype='pdf') as pdf:
                print('TEMPE_BOOK', i, len(pdf), ' '.join(pdf[0].get_text().split())[:110])
                for n, sheet in enumerate(pdf, 1):
                    text = ' '.join(sheet.get_text().split())
                    if i == 1 and not text and shutil.which('tesseract') and n <= 100:
                        # Read the title strip only. OCR candidates still require source review.
                        for rotation in [0,90] if sheet.rect.height > sheet.rect.width else [0]:
                            area = sheet.rect
                            clip = (0,area.height*.78,area.width,area.height) if not rotation else (0,0,area.width*.22,area.height)
                            pix = sheet.get_pixmap(matrix=pymupdf.Matrix(1.7,1.7).prerotate(rotation), clip=clip,
                                                   colorspace=pymupdf.csGRAY)
                            if pix.width*pix.height > 5000000:
                                continue
                            result = subprocess.run(['tesseract','stdin','stdout','--psm','6'],input=pix.tobytes('png'),
                                                    capture_output=True,timeout=12)
                            text += ' '.join(result.stdout.decode(errors='replace').split())+' '
                        print('TEMPE_SCAN',n,json.dumps(text[:240]))
                    if i == 0 and n in [36,43,44,49,50,51,53]:
                        print('TEMPE_CRITERIA',n,json.dumps(text[:160]))
                    if i in (1,2,3,4,5,6,7,8) and re.search(r'T-?(351|655)|220-1|236-3|237-3',text,re.I):
                        print('MAG_PAGE', i, n, json.dumps([text[:145],text[-200:]]))
                if i == 0:
                    for number, token in [(36,'T-320'),(43,'T-326'),(44,'236-5'),(49,'T-351'),(49,'220-1'),(50,'T-655'),(51,'T-654'),(53,'T-578')]:
                        assert token in ''.join(pdf[number-1].get_text().split()), (token, number)
        else:
            print('TEMPE_OPEN',i,'unsupported response')


def check_file(index, raw, page, decode, screen):
    row = dict(id='source-'+str(index),sha256=hashlib.sha256(raw).hexdigest())
    if not raw.startswith(b'AC10'):
        print('MAG_DWG_OPEN',index,'format')
        return
    try:
        doc, _ = decode(page, raw)
        report = screen(doc,row,compact=True)
        print('MAG_DWG_HELD',raw[:6].decode('ascii'),json.dumps(report))
    except Exception as error:
        print('MAG_DWG_OPEN',index,row['sha256'],type(error).__name__)
