"""Prepare guarded Burbank CAD HTML changes from a deployed artifact.

The baseline is read-only. Outputs are the text-replacement input consumed by
pipeline/targeted_publish.py and one complete catalog page using the deployed
Starlight shell. Conversion, packaging, release sealing and publication remain
separate steps.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit

from lxml import html

from .site import (
    ROOT, METADATA, BUNDLE_URL, CATALOG_URL, COLLECTION_URL,
    _marked, catalog_fragment, collection_fragment, detail_fragment,
    load_records, store_fragment,
)


OUTPUT = ROOT / "data/cad/burbank/release"
VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())


@dataclass
class Span:
    tag: str
    attrs: dict
    start: int
    open_end: int
    close_start: int
    end: int


class Spans(HTMLParser):
    """Locate elements without serializing or rewriting the deployed shell."""
    def __init__(self, raw: str):
        super().__init__(convert_charrefs=False)
        self.raw = raw
        self.lines = [0]
        self.lines.extend(m.end() for m in re.finditer("\n", raw))
        self.stack = []
        self.elements = []
        self.feed(raw)
        self.close()

    def position(self) -> int:
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        start = self.position()
        end = start + len(self.get_starttag_text())
        span = Span(tag, dict(attrs), start, end, end, end)
        if tag in VOID:
            self.elements.append(span)
        else:
            self.stack.append(span)

    def handle_startendtag(self, tag, attrs):
        start = self.position()
        end = start + len(self.get_starttag_text())
        self.elements.append(Span(tag, dict(attrs), start, end, end, end))

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index].tag == tag:
                span = self.stack[index]
                del self.stack[index:]
                span.close_start = self.position()
                span.end = self.raw.index(">", span.close_start) + 1
                self.elements.append(span)
                return

    def one(self, tag: str, *, cls: str | None = None, **attrs) -> Span:
        found = [e for e in self.elements if e.tag == tag
                 and (cls is None or cls in e.attrs.get("class", "").split())
                 and all(e.attrs.get(k) == v for k, v in attrs.items())]
        if len(found) != 1:
            raise ValueError(f"Expected one {tag} {cls or ''} {attrs}; found {len(found)}")
        return found[0]


def _route(url: str) -> str:
    return urlsplit(url).path.strip("/") + "/index.html"


def _replace_one(raw: str, before: str, after: str, label: str) -> str:
    if not before or raw.count(before) != 1:
        raise ValueError(f"{label}: expected one exact template match")
    return raw.replace(before, after, 1)


def _parse(raw: str):
    doc = html.document_fromstring(raw)
    if len(doc.xpath("//head")) != 1 or len(doc.xpath("//body")) != 1 or len(doc.xpath("//main")) != 1:
        raise ValueError("HTML must retain one head, body and main")
    return doc


def _patch(path: str, raw: str, before: str, after: str) -> dict:
    new = _replace_one(raw, before, after, path)
    if new.count(before) != 0:
        raise ValueError(f"{path}: insertion guard would still match after application")
    old_doc, new_doc = _parse(raw), _parse(new)
    for attr in ("id", "href", "src"):
        old = Counter(old_doc.xpath(f"//@{attr}"))
        added = Counter(new_doc.xpath(f"//@{attr}"))
        if old - added:
            raise ValueError(f"{path}: insertion removed an existing {attr}")
    new_ids = Counter(new_doc.xpath("//@id"))
    old_ids = Counter(old_doc.xpath("//@id"))
    if any(count > max(1, old_ids[key]) for key, count in new_ids.items()):
        raise ValueError(f"{path}: duplicate HTML IDs after insertion")
    return {"path": path, "before": before, "after": after, "expectedCount": 1}


def _heading_insertion(path: str, raw: str, pattern: str, key: str, fragment: str) -> dict:
    """Guard with preceding page-specific context, broken by the insertion."""
    matches = list(re.finditer(pattern, raw, re.S))
    if len(matches) != 1:
        raise ValueError(f"{path}: expected one insertion heading, found {len(matches)}")
    heading = matches[0]
    scan = Spans(raw)
    content = scan.one("div", cls="sl-markdown-content")
    prior = [e for e in scan.elements if e.tag == "p" and content.open_end <= e.start
             and e.end <= heading.start()]
    start = max(prior, key=lambda e: e.end).start if prior else content.open_end
    before = raw[start:heading.end()]
    after = raw[start:heading.start()] + _marked(key, fragment) + "\n" + heading[0]
    return _patch(path, raw, before, after)


def catalog_page(template: str, records: list[dict]) -> str:
    """Reuse the exact deployed shell and asset tags; replace page identity/body."""
    scan = Spans(template)
    content = scan.one("div", cls="sl-markdown-content")
    heading = scan.one("header", cls="section-heading")
    title = scan.one("title")
    canonical = scan.one("link", rel="canonical")
    canonical_url = urljoin(canonical.attrs["href"], CATALOG_URL)
    label = "Burbank CAD details"
    description = (f"{len(records)} editable Burbank standard detail sheets in DWG and DXF, "
                   "with separate MTEXT annotations and SVG previews.")

    old_content = template[content.open_end:content.close_start]
    first_lede = old_content.index('<p class="landing-lede">')
    prefix = old_content[:first_lede]
    prefix = prefix.replace("source:Guides and references", "source:Local cities")
    prefix = prefix.replace(' aria-current="page"', "")
    prefix_scan = Spans(prefix)
    tabs = prefix_scan.one("nav", cls="cad-tabs")
    active_tab = f'<a href="{CATALOG_URL}" aria-current="page">Burbank details</a>'
    prefix = prefix[:tabs.close_start] + active_tab + prefix[tabs.close_start:]
    new_content = prefix + _marked("catalog", catalog_fragment(records)) + "\n"

    old_heading = template[heading.start:heading.end]
    h1 = Spans(old_heading).one("h1")
    h1_open = old_heading[h1.start:h1.open_end]
    header_open = template[heading.start:heading.open_end]
    header_open = re.sub(r'data-section-identity="[^"]*"', 'data-section-identity="CAD details"', header_open)
    new_heading = (
        header_open + '<nav class="article-trail" aria-label="Breadcrumb">'
        '<a href="/cad/">CAD Store</a><a href="/burbank/standard-plans/">Burbank Standard Plans</a></nav>'
        '<div class="page-title-row">' + h1_open + label + '</h1></div>'
        '<p>Editable signing, striping, parking and traffic-control details from the Burbank source collection.</p></header>'
    )
    replacements = [
        (content.open_end, content.close_start, new_content),
        (heading.start, heading.end, new_heading),
        (title.start, title.end, f"<title>{label} | Street Design Studio</title>"),
        (canonical.start, canonical.end, f'<link rel="canonical" href="{escape(canonical_url, quote=True)}">'),
    ]
    for attribute, key, value in (
        ("property", "og:title", label), ("property", "og:url", canonical_url),
        ("property", "og:description", description), ("name", "description", description),
    ):
        span = scan.one("meta", **{attribute: key})
        replacements.append((span.start, span.end,
                             f'<meta {attribute}="{key}" content="{escape(value, quote=True)}">'))
    for key, value in (("twitter:title", label), ("twitter:description", description), ("twitter:url", canonical_url)):
        found = [e for e in scan.elements if e.tag == "meta" and e.attrs.get("name") == key]
        if len(found) > 1:
            raise ValueError(f"Duplicate {key} metadata")
        if found:
            span = found[0]
            replacements.append((span.start, span.end, f'<meta name="{key}" content="{escape(value, quote=True)}">'))
    result = template
    for start, end, replacement in sorted(replacements, reverse=True):
        result = result[:start] + replacement + result[end:]

    # The CAD category is still the current location; its home is not this page.
    def clear_home_current(match):
        return match[0].replace(' aria-current="page"', "")
    result = re.sub(r'<a\b[^>]*\bhref="/cad/"[^>]*>', clear_home_current, result)
    doc, baseline_doc = _parse(result), _parse(template)
    if doc.xpath("string(//h1)") != label or doc.xpath("string(//title)") != f"{label} | Street Design Studio":
        raise ValueError("Catalog title identity mismatch")
    if doc.xpath('//a[@href="/cad/" and @aria-current="page"]'):
        raise ValueError("Catalog incorrectly identifies the CAD Store home as current")
    if len(doc.xpath('//nav[contains(@class,"cad-tabs")]/a[@aria-current="page" and @href="/cad/burbank/"]')) != 1:
        raise ValueError("Catalog current-page tab is missing")
    for selector in ('//script[@src]/@src', '//link[@rel="stylesheet"]/@href'):
        if Counter(doc.xpath(selector)) != Counter(baseline_doc.xpath(selector)):
            raise ValueError("Catalog did not preserve deployed script/stylesheets")
    ids = Counter(doc.xpath("//@id"))
    if any(count != 1 for count in ids.values()):
        raise ValueError("Catalog has duplicate IDs")
    for link in doc.xpath('//a[starts-with(@href,"#")]/@href'):
        if link[1:] and link[1:] not in ids:
            raise ValueError(f"Catalog has a missing local anchor: {link}")
    return result


def _check_links(records: list[dict], catalog: str, baseline: Path, *, require_assets: bool) -> list[str]:
    doc = _parse(catalog)
    links = Counter(doc.xpath("//a/@href"))
    rows = doc.xpath('//table[contains(@class,"burbank-cad-table")]/tbody/tr')
    if len(rows) != len(records):
        raise ValueError("Catalog row count does not match CAD metadata")
    for record in records:
        for key in ("dwg", "dxf", "preview"):
            if links[record[key]] != 1:
                raise ValueError(f"Catalog requires exactly one {key} link for {record['id']}")
        if record["detail_url"] not in links or record["source_image"] not in links:
            raise ValueError(f"Catalog source/detail link is missing: {record['id']}")
    expected_assets = {r[k] for r in records for k in ("dwg", "dxf", "preview")} | {BUNDLE_URL}
    pending = []
    for target in sorted(set(links) | set(doc.xpath("//img/@src"))):
        parsed = urlsplit(target)
        if parsed.scheme or parsed.netloc or not parsed.path.startswith("/"):
            continue
        if parsed.path == CATALOG_URL:
            continue
        relative = parsed.path.lstrip("/")
        if parsed.path.endswith("/"):
            relative += "index.html"
        if (baseline / relative).is_file() or (ROOT / "public" / relative).is_file():
            continue
        if parsed.path in expected_assets:
            pending.append(parsed.path)
        else:
            raise FileNotFoundError(f"Catalog link target not present in baseline or public assets: {target}")
    if require_assets and pending:
        raise FileNotFoundError("CAD assets must exist before release: " + ", ".join(pending))
    return pending


def build(baseline: Path, output: Path = OUTPUT, metadata_root: Path = METADATA, *, require_assets: bool = False) -> dict:
    baseline, output = Path(baseline).resolve(), Path(output).resolve()
    if output == baseline or baseline in output.parents:
        raise ValueError("Release output must be outside the read-only baseline")
    records = load_records(Path(metadata_root))
    grouped = defaultdict(list)
    for record in records:
        grouped[record["detail_url"]].append(record)
    if not records:
        raise ValueError("No Burbank CAD metadata")
    paths = {_route(url) for url in grouped} | {"burbank/standard-plans/index.html", "cad/index.html"}
    raw = {path: (baseline / path).read_text() for path in sorted(paths)}
    hashes = {path: sha256((baseline / path).read_bytes()).hexdigest() for path in paths}
    patches = []
    for url, sheets in grouped.items():
        path = _route(url)
        patches.append(_heading_insertion(path, raw[path], r'<h2\b[^>]*\bid="sheets?"[^>]*>.*?</h2>',
                                          "detail", detail_fragment(sheets, len(records))))
    path = "burbank/standard-plans/index.html"
    patches.append(_heading_insertion(path, raw[path], r'<h2>Standard drawings</h2>',
                                      "collection", collection_fragment(records)))
    path = "cad/index.html"
    grid = Spans(raw[path]).one("div", cls="cad-hub-grid")
    before = raw[path][grid.start:grid.end]
    after = raw[path][grid.start:grid.close_start] + _marked("store", store_fragment(records)) + "\n" + raw[path][grid.close_start:grid.end]
    patches.append(_patch(path, raw[path], before, after))
    if len(patches) != len(grouped) + 2 or len({p["path"] for p in patches}) != len(patches):
        raise ValueError("Release must contain one patch for every detail, collection and store page")
    catalog = catalog_page(raw["cad/index.html"], records)
    pending = _check_links(records, catalog, baseline, require_assets=require_assets)
    # Ensure every detail's output carries the exact metadata links and table size.
    for patch in patches[:-2]:
        updated = raw[patch["path"]].replace(patch["before"], patch["after"], 1)
        doc = _parse(updated)
        section = doc.xpath('//section[@class="burbank-cad-downloads"]')
        sheets = grouped["/" + patch["path"].removesuffix("index.html")]
        if len(section) != 1 or len(section[0].xpath(".//tbody/tr")) != len(sheets):
            raise ValueError(f"Detail download rows are incomplete: {patch['path']}")
        hrefs = section[0].xpath(".//a/@href")
        for sheet in sheets:
            if any(sheet[k] not in hrefs for k in ("dwg", "dxf", "preview", "source_image")):
                raise ValueError(f"Detail download link missing: {sheet['id']}")
    if any(sha256((baseline / path).read_bytes()).hexdigest() != digest for path, digest in hashes.items()):
        raise ValueError("Read-only baseline changed during release preparation")
    output.mkdir(parents=True, exist_ok=True)
    replacement_path, catalog_path = output / "text-replacements.json", output / "catalog.html"
    replacement_path.write_text(json.dumps(patches, indent=2, ensure_ascii=False) + "\n")
    catalog_path.write_text(catalog)
    return {
        "sheets": len(records), "detail_pages": len(grouped), "patches": len(patches),
        "text_replacements": str(replacement_path), "catalog": str(catalog_path),
        "catalog_output": "cad/burbank/index.html", "baseline_unchanged": True,
        "guards": "Every before string matches once before application and zero times afterward",
        "pending_assets": pending,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", required=True, type=Path, help="Verified deployed artifact; read only")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--metadata-root", type=Path, default=METADATA)
    parser.add_argument("--require-assets", action="store_true", help="Require all DWG/DXF/SVG/ZIP targets before writing")
    args = parser.parse_args()
    print(json.dumps(build(args.baseline, args.output, args.metadata_root, require_assets=args.require_assets), indent=2))


if __name__ == "__main__":
    main()
