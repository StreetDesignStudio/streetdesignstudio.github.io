"""Crop official Oregon MUTCD Supplement figures from MUTCD11R1-OR-Supplement.pdf.

Renders each "(OR)" figure and each revised federal figure directly from the
official ODOT PDF without redrawing. Crops strictly to the figure band on each
page, auto-trims outer whitespace with a clean margin, and writes crisp WebP
images to public/figs/or-mutcd/ plus a SHA-256 manifest.

Usage:
    python3 pipeline/crop_oregon_mutcd_figures.py /path/to/MUTCD11R1-OR-Supplement.pdf
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from PIL import Image, ImageChops
import pymupdf

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'public/figs/or-mutcd'

# Exact vertical bands (in PDF points, 612 x 792 page) for all 15 figure sheets
# in the June 2026 Oregon Supplement to the MUTCD 11th Edition Revision 1.
# Each band starts at the "Figure ..." title and ends safely below the figure
# notes/legend while excluding page headers, footers, and adjacent section text.
FIGURES = [
    ('fig-2b-2.webp',          11, (96, 710),  'Figure 2B-2. Unsignalized Pedestrian Crosswalk Signs'),
    ('fig-3b-16-or.webp',      17, (96, 590),  'Figure 3B-16(OR). Examples of Stop Line Applications'),
    ('fig-3i-1-sheet2.webp',   18, (165, 736), 'Figure 3I-1. Examples of Tubular Markers Supplementing Pavement Markings in Advance of an Unsignalized Crosswalk (Sheet 2 of 2)'),
    ('fig-4i-5-or.webp',       23, (245, 737), 'Figure 4I-5(OR). Pedestrian WALK Interval and Flashing Yellow Arrow Signal Face'),
    ('fig-7b-1-sheet2.webp',   26, (208, 730), 'Figure 7B-1. Signs in School Areas and at School Crossings (Sheet 2 of 2)'),
    ('fig-8b-2.webp',          30, (246, 686), 'Figure 8B-2. Crossbuck Assembly with a YIELD or STOP Sign on the Crossbuck Sign Support'),
    ('fig-8b-6-or.webp',       31, (209, 398), 'Figure 8B-6(OR). Private Crossing Sign'),
    ('fig-8b-7-or.webp',       32, (62, 695),  'Figure 8B-7(OR). Private Crossing Sign Placement'),
    ('fig-8d-3-or.webp',       35, (382, 494), 'Figure 8D-3(OR). Light Rail Transit and Bus Rapid Transit Signal Indications'),
    ('fig-9b-1-or.webp',       37, (302, 475), 'Figure 9B-1(OR). Regulatory Signs and Plaques for Bicycle Facilities'),
    ('fig-9d-1-or.webp',       39, (96, 286),  'Figure 9D-1(OR). Guide Signs for Bicycle Facilities'),
    ('fig-9e-1.webp',          41, (96, 560),  'Figure 9E-1. Word, Symbol, and Arrow Pavement Markings for Bicycle Lanes'),
    ('fig-9e-2-or.webp',       43, (96, 725),  'Figure 9E-2(OR). Example of Pavement Markings for Bicycle Lanes on a Two-Way Street'),
    ('fig-9e-12-or-sheet1.webp', 45, (96, 545), 'Figure 9E-12(OR). Examples of Intersection Bicycle Boxes (Sheet 1 of 2)'),
    ('fig-9e-12-or-sheet2.webp', 46, (62, 650), 'Figure 9E-12(OR). Examples of Intersection Bicycle Boxes (Sheet 2 of 2)'),
]


def trim_whitespace(img: Image.Image, pad: int = 24) -> Image.Image:
    rgb = img.convert('RGB')
    bg = Image.new('RGB', rgb.size, (255, 255, 255))
    diff = ImageChops.difference(rgb, bg)
    # Ignore negligible anti-aliasing noise (< 6)
    mask = diff.convert('L').point(lambda px: 255 if px > 6 else 0)
    bbox = mask.getbbox()
    if not bbox:
        return rgb
    x0, y0, x1, y1 = bbox
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(rgb.width, x1 + pad)
    y1 = min(rgb.height, y1 + pad)
    cropped = rgb.crop((x0, y0, x1, y1))
    # Add uniform clean white canvas padding if content touched the clip edge
    out = Image.new('RGB', (cropped.width + pad, cropped.height + pad), (255, 255, 255))
    out.paste(cropped, (pad // 2, pad // 2))
    return out


def crop_figures(pdf_path: Path, out_dir: Path = OUT_DIR, dpi: int = 240) -> list[dict]:
    out_dir.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(pdf_path)
    records = []
    for filename, pdf_page, (y0, y1), title in FIGURES:
        pg = doc[pdf_page - 1]
        # Horizontal margin 46..566 excludes edge artifacts while keeping full figure width
        clip = pymupdf.Rect(40, y0, pg.rect.width - 40, min(y1, 738))
        pix = pg.get_pixmap(dpi=dpi, clip=clip, alpha=False)
        img = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        img = trim_whitespace(img, pad=24)
        dest = out_dir / filename
        img.save(dest, format='WEBP', quality=90, method=6)
        raw = dest.read_bytes()
        records.append({
            'file': f'public/figs/or-mutcd/{filename}',
            'image': f'/figs/or-mutcd/{filename}',
            'pdf_page': pdf_page,
            'title': title,
            'width': img.width,
            'height': img.height,
            'bytes': len(raw),
            'sha256': hashlib.sha256(raw).hexdigest(),
        })
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', help='Path to official MUTCD11R1-OR-Supplement.pdf')
    parser.add_argument('--out-dir', default=str(OUT_DIR), help='Output directory')
    parser.add_argument('--dpi', type=int, default=240, help='Render DPI (default: 240)')
    args = parser.parse_args()

    records = crop_figures(Path(args.pdf), Path(args.out_dir), dpi=args.dpi)
    total = sum(r['bytes'] for r in records)
    print(f'Cropped {len(records)} Oregon figures ({total:,} bytes total):')
    for r in records:
        print(f"  {r['file']:44s} {r['width']:4d}x{r['height']:4d}  {r['bytes']:7d} B  {r['sha256']}")
    manifest_out = ROOT / 'data/state-mutcd/or-figures-manifest.json'
    manifest_out.write_text(json.dumps(records, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
