"""Extract the user-approved Wide-S artwork without redrawing paths or retyping it."""
from copy import deepcopy
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import re

import fitz
from lxml import etree
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path(__file__).with_name('Street-Design-Studio-Wide-S.pdf')
SOURCE_SHA256 = '75050f2168e088cd417959aa9ae9e7d442edc976e2c320397e56935a88ddedc1'
SVG = 'http://www.w3.org/2000/svg'
XLINK = 'http://www.w3.org/1999/xlink'


def matrix(element):
    value = element.get('transform', '')
    return [float(n) for n in re.findall(r'-?\d+(?:\.\d+)?|-?\.\d+', value)]


def document(nodes, viewbox):
    result = etree.Element(f'{{{SVG}}}svg', nsmap={None: SVG, 'xlink': XLINK},
                           viewBox=viewbox, role='img')
    etree.SubElement(result, f'{{{SVG}}}title').text = 'Street Design Studio'
    etree.SubElement(result, f'{{{SVG}}}desc').text = 'Original Wide-S artwork from the supplied PDF; SHA-256 ' + SOURCE_SHA256
    references = {e.get(f'{{{XLINK}}}href', '')[1:] for e in nodes if e.tag == f'{{{SVG}}}use'}
    if references:
        defs = etree.SubElement(result, f'{{{SVG}}}defs')
        for glyph in original[0]:
            if glyph.get('id') in references:
                defs.append(deepcopy(glyph))
    result.extend(deepcopy(nodes))
    return etree.tostring(result, encoding='unicode') + '\n'


def symbol(source_transform):
    nodes = [deepcopy(e) for e in original if e.tag == f'{{{SVG}}}path' and e.get('transform') == source_transform]
    assert len(nodes) == 3, (source_transform, len(nodes))
    for node in nodes:
        node.set('transform', 'matrix(1,0,0,-1,0,100)')
    return document(nodes, '0 0 100 100')


def lockup(top, bottom):
    nodes = [e for e in original if e.tag == f'{{{SVG}}}path' and matrix(e) == [.74, 0, 0, -.74, 724, bottom]]
    nodes += [e for e in original if e.tag == f'{{{SVG}}}use' and len(matrix(e)) == 6
              and matrix(e)[4] >= 815 and top < matrix(e)[5] < bottom]
    assert len(nodes) == 23, (top, len(nodes))
    assert ''.join(e.get('data-text', '') for e in nodes) == 'street design studio'
    return document(nodes, f'724 {top} 340 74')


def raster(rect, size):
    # MuPDF's SVG importer drops dash arrays. Rasterize the original PDF directly.
    doc = fitz.open()
    page = doc.new_page(width=100, height=100)
    page.show_pdf_page(page.rect, pdf, 0, clip=fitz.Rect(rect))
    pix = page.get_pixmap(matrix=fitz.Matrix(size / 100, size / 100), alpha=False)
    assert pix.width == pix.height == size
    return Image.open(BytesIO(pix.tobytes('png'))).convert('RGB')


if __name__ == '__main__':
    assert sha256(SOURCE.read_bytes()).hexdigest() == SOURCE_SHA256
    pdf = fitz.open(SOURCE)
    assert len(pdf) == 1
    original = etree.fromstring(pdf[0].get_svg_image(text_as_path=True).encode())
    primary = symbol('matrix(2.54,0,0,-2.54,230,435)')
    small = symbol('matrix(.12,0,0,-.12,40,722)')
    assets = {
        'src/assets/logo.svg': primary, 'public/brand/symbol.svg': primary,
        'public/brand/symbol-small.svg': small, 'public/favicon.svg': small,
        'public/brand/wordmark.svg': lockup(145, 219),
        'public/brand/wordmark-reversed.svg': lockup(328, 402),
    }
    for path, artwork in assets.items():
        (ROOT / path).write_text(artwork)
    for path, size in [('apple-touch-icon.png', 180), ('icon-192.png', 192), ('icon-512.png', 512)]:
        raster((230, 181, 484, 435), size).save(ROOT / 'public' / path)
    sizes = [(size, size) for size in (16, 32, 48, 64)]
    frames = [raster((40, 710, 52, 722), size[0]) for size in sizes]
    frames[-1].save(ROOT / 'public/favicon.ico', format='ICO', sizes=sizes, append_images=frames[:-1])
    print(f'Extracted {len(assets)} SVG assets and four icon files from {SOURCE.name} ({SOURCE_SHA256}).')
