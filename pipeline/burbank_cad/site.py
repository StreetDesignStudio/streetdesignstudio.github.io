"""Publish Burbank CAD catalog links into the site's generated reference pages.

The CAD metadata is the single source of truth for sheet grouping and downloads.
This module writes Markdown/HTML only; CAD conversion and ZIP packaging are
separate release steps. Run again after metadata changes or page regeneration.
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from html import escape
import json
from pathlib import Path
import re
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "src/content/docs"
METADATA = ROOT / "data/cad/burbank"
CATALOG_URL = "/cad/burbank/"
BUNDLE_URL = "/cad/burbank/BURBANK-CAD-DETAILS.zip"
COLLECTION_URL = "/burbank/standard-plans/"
BEGIN = "<!-- burbank-cad:{key}:start -->"
END = "<!-- burbank-cad:{key}:end -->"


def load_records(metadata_root: Path = METADATA) -> list[dict]:
    """Read completed sheet metadata; exclude the helper's test drawing."""
    records = []
    for path in sorted(Path(metadata_root).glob("BURBANK-*.json")):
        record = json.loads(path.read_text())
        if path.stem.startswith("BURBANK-TEST") or record.get("id", "").startswith("BURBANK-TEST"):
            continue
        for field in ("id", "standard", "title", "source_page", "sheet", "sheets",
                      "source_date", "detail_url", "source_image", "dwg", "dxf", "preview"):
            if field not in record:
                raise ValueError(f"{path}: missing CAD metadata field {field}")
        for field in ("detail_url", "source_image", "dwg", "dxf", "preview"):
            url = urlsplit(record[field])
            if url.scheme or url.netloc or not url.path.startswith("/") or ".." in Path(url.path).parts:
                raise ValueError(f"{path}: expected a local site URL for {field}")
        records.append(record)
    records.sort(key=lambda r: (int(r["source_page"]), r["id"]))
    if len({r["id"] for r in records}) != len(records):
        raise ValueError("Duplicate Burbank CAD sheet IDs")
    return records


def _a(url: str, label: str, *, download: bool = False) -> str:
    attr = " download" if download else ""
    return f'<a href="{escape(url, quote=True)}"{attr}>{escape(label)}</a>'


def _files(record: dict) -> str:
    return " · ".join((
        _a(record["dwg"], "DWG", download=True),
        _a(record["dxf"], "DXF", download=True),
        _a(record["preview"], "SVG preview"),
    ))


def _sheet(record: dict) -> str:
    return f'Sheet {record["sheet"]} of {record["sheets"]}'


def _source_notes(records: list[dict]) -> str:
    notes = list(dict.fromkeys(note for record in records for note in record.get("review_notes", []) if note))
    if not notes:
        return ""
    items = "".join(f"<li>{escape(note)}</li>" for note in notes)
    return ("<details><summary>Source notes retained in the CAD sheets</summary>"
            f"<ul>{items}</ul></details>\n")


def catalog_fragment(records: list[dict]) -> str:
    """HTML body usable by Astro or a targeted static artifact release."""
    details = len({r["detail_url"] for r in records})
    rows = []
    for r in records:
        detail = (_a(r["detail_url"], r["standard"]) + "<br>" + escape(r["title"]))
        source = _a(r["source_image"], f'Source page {r["source_page"]}')
        rows.append(f'<tr><td>{detail}</td><td>{escape(_sheet(r))}<br>{source}</td>'
                    f'<td>{escape(r["source_date"])}</td><td>{_files(r)}</td></tr>')
    return (
        '<section class="burbank-cad-catalog" aria-label="Burbank CAD details">\n'
        f'<p>{_a("/cad/", "CAD Store")} · {_a(COLLECTION_URL, "Burbank source collection")}</p>\n'
        f'<p class="landing-lede">{len(records)} editable sheets covering {details} Burbank standard details. '
        'Open a preview or download each sheet as DWG or DXF.</p>\n'
        f'<p><strong>{_a(BUNDLE_URL, "Download all Burbank CAD details (ZIP)", download=True)}</strong></p>\n'
        '<h2 id="drawing-setup">Drawing setup</h2>\n'
        '<p>Each sheet contains one geometry block and editable Albert Sans MTEXT in modelspace outside the block. '
        'Copy the geometry and its separate annotations together when reusing a detail. Modelspace units are feet.</p>\n'
        '<p>The ZIP includes the Albert Sans font. Install it before opening the drawings to preserve the annotation font.</p>\n'
        '<p>These are schematic / NTS reconstructions of the listed source sheets. Dimension labels control; '
        'use the linked original sheet to check the published dimensions, notes, and date.</p>\n'
        '<h2 id="cad-sheets">Sheets and downloads</h2>\n'
        '<table class="dwtab burbank-cad-table"><thead><tr><th scope="col">Detail</th>'
        '<th scope="col">Sheet and source</th><th scope="col">Source date</th>'
        '<th scope="col">Download or preview</th></tr></thead><tbody>\n'
        + "\n".join(rows) + '\n</tbody></table>\n</section>\n'
    )


def detail_fragment(records: list[dict], total_sheets: int) -> str:
    rows = []
    for r in records:
        source = _a(r["source_image"], f'Original page {r["source_page"]}')
        rows.append(f'<tr><td>{escape(_sheet(r))}</td><td>{source}</td>'
                    f'<td>{escape(r["source_date"])}</td><td>{_files(r)}</td></tr>')
    return (
        '<section class="burbank-cad-downloads" aria-labelledby="editable-cad">\n'
        '<h2 id="editable-cad">Editable CAD</h2>\n'
        '<p>One geometry block per sheet, with editable Albert Sans MTEXT outside the block. '
        'Schematic / NTS; dimension labels control. Drawing units are feet.</p>\n'
        '<table class="dwtab"><thead><tr><th scope="col">Sheet</th><th scope="col">Source</th>'
        '<th scope="col">Source date</th><th scope="col">Download or preview</th></tr></thead><tbody>\n'
        + "\n".join(rows) + '\n</tbody></table>\n'
        + _source_notes(records)
        + f'<p>{_a(CATALOG_URL, "Browse all Burbank CAD details")} · '
          f'{_a(BUNDLE_URL, f"Download all {total_sheets} sheets (ZIP)", download=True)}</p>\n'
        '</section>'
    )


def collection_fragment(records: list[dict]) -> str:
    return (
        '<section class="burbank-cad-link" aria-labelledby="burbank-cad">\n'
        '<h2 id="burbank-cad">Editable CAD details</h2>\n'
        f'<p>{len(records)} sheets with one geometry block per sheet and separate editable MTEXT annotations. '
        'Schematic / NTS; dimension labels control.</p>\n'
        f'<p>{_a(CATALOG_URL, "Browse DWG, DXF and SVG previews")} · '
        f'{_a(BUNDLE_URL, "Download the complete CAD bundle (ZIP)", download=True)}</p>\n</section>'
    )


def store_fragment(records: list[dict]) -> str:
    return (
        f'<a class="cad-hub-card" href="{CATALOG_URL}">'
        '<img src="/cad/burbank/BURBANK-BT-404.svg" alt="" loading="lazy">'
        '<strong>Burbank standard details</strong>'
        f'<span>{len(records)} editable DWG and DXF sheets, with independent MTEXT and SVG previews; schematic / NTS</span></a>'
    )


def _marked(key: str, body: str) -> str:
    return BEGIN.format(key=key) + "\n" + body.strip() + "\n" + END.format(key=key)


def _upsert(text: str, key: str, body: str, position: int | None = None) -> str:
    """Replace one owned block; preserve all surrounding source content."""
    begin, end = BEGIN.format(key=key), END.format(key=key)
    pattern = re.compile(re.escape(begin) + ".*?" + re.escape(end), re.S)
    found = list(pattern.finditer(text))
    if len(found) > 1:
        raise ValueError(f"Duplicate Burbank CAD markers: {key}")
    block = _marked(key, body)
    if found:
        return pattern.sub(lambda _: block, text, count=1)
    if begin in text or end in text:
        raise ValueError(f"Incomplete Burbank CAD markers: {key}")
    if position is None:
        position = len(text)
    left, right = text[:position].rstrip(), text[position:].lstrip()
    return left + "\n\n" + block + ("\n\n" + right if right else "\n")


def _before_content(text: str) -> int:
    """Place downloads after the page introduction, before source sheet content."""
    match = re.search(r"(?m)^##\s+|<h2\b|<figure\b", text)
    if match:
        return match.start()
    frontmatter = re.match(r"\A---\n.*?\n---\n", text, re.S)
    return frontmatter.end() if frontmatter else 0


def _page(docs_root: Path, url: str) -> Path:
    route = urlsplit(url).path.strip("/")
    for path in (docs_root / (route + ".md"), docs_root / route / "index.md"):
        if path.is_file():
            return path
    raise FileNotFoundError(f"Burbank CAD destination page not found: {url} in {docs_root}")


def build(docs_root: Path = DOCS, metadata_root: Path = METADATA, *, fragment_path: Path | None = None) -> dict:
    """Update the catalog, 20 detail pages, collection link and CAD Store card."""
    docs_root = Path(docs_root)
    records = load_records(Path(metadata_root))
    if not records:
        return {"sheets": 0, "details": 0, "written": []}
    grouped = defaultdict(list)
    for record in records:
        grouped[record["detail_url"]].append(record)

    # Resolve destinations before writing so a missing detail cannot leave a
    # partially integrated set of download links.
    detail_pages = {url: _page(docs_root, url) for url in grouped}
    collection = _page(docs_root, COLLECTION_URL)
    store = _page(docs_root, "/cad/")
    changes = {}
    for url, sheets in grouped.items():
        page = detail_pages[url]
        text = page.read_text()
        changes[page] = _upsert(text, "detail", detail_fragment(sheets, len(records)), _before_content(text))

    collection_text = collection.read_text()
    collection_body = collection_fragment(records)
    changes[collection] = _upsert(collection_text, "collection", collection_body, _before_content(collection_text))

    store_text = store.read_text()
    grid = re.search(r'<div class="cad-hub-grid">.*?</div>', store_text, re.S)
    card = store_fragment(records)
    position = grid.end() - len("</div>") if grid else _before_content(store_text)
    changes[store] = _upsert(store_text, "store", card, position)

    catalog = docs_root / "cad/burbank/index.md"
    body = catalog_fragment(records)
    changes[catalog] = (
        '---\ntitle: "Burbank CAD details"\n'
        f'description: "{len(records)} editable Burbank standard detail sheets in DWG and DXF, '
        'with separate MTEXT annotations and SVG previews."\n'
        'tableOfContents: false\n---\n\n' + _marked("catalog", body) + "\n"
    )
    if fragment_path is not None:
        changes[Path(fragment_path)] = body
    written = []
    for path, text in changes.items():
        if not path.is_file() or path.read_text() != text:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
            written.append(str(path))
    return {"sheets": len(records), "details": len(grouped), "written": written}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docs-root", type=Path, default=DOCS)
    parser.add_argument("--metadata-root", type=Path, default=METADATA)
    parser.add_argument("--fragment", type=Path, help="Also write a catalog HTML body for a targeted release")
    args = parser.parse_args()
    print(json.dumps(build(args.docs_root, args.metadata_root, fragment_path=args.fragment), indent=2))


if __name__ == "__main__":
    main()
