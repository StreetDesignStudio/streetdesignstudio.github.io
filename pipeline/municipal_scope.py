"""Select reviewed street-design sheets without changing source publications.

The source catalogs are archives, not an automatic publication allowlist.  Mixed
municipal books contain sewer, water, drainage-structure, and building details.
Every source edition needs a reviewed page selection before entering the active
reader, drawing catalog, agency registry, or search.  Original PDF page numbers
and hashes are retained; this module never rewrites or deletes source assets.
"""
from collections import defaultdict
import csv
from functools import lru_cache
import gzip
import io
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
POLICY = ROOT / "data/reference/municipal-scope.json"
TITLES = ROOT / "data/reference/atlas/regional-sheet-titles.json"


@lru_cache(maxsize=1)
def source_records():
    with gzip.open(ROOT / "data/reference/regional/catalog.json.gz", "rt", encoding="utf-8") as stream:
        records = json.load(stream)
    records += json.loads((ROOT / "data/reference/atlas/county-publications.json").read_text())
    return records


@lru_cache(maxsize=1)
def policy():
    data = json.loads(POLICY.read_text())
    if data.get("version") != 1:
        raise ValueError("Unsupported municipal street-design scope version")
    return data


@lru_cache(maxsize=1)
def reviewed_titles():
    return json.loads(TITLES.read_text())


def selection(record):
    """Fail closed when a publication is new or its reviewed edition changed."""
    entry = policy()["publications"].get(record["key"])
    if entry is None:
        raise ValueError(f"Municipal scope review required for {record['agency']}: {record['key']}")
    if (entry["source_sha256"], entry["source_pages"]) != (record["sha256"], record["pages"]):
        raise ValueError(f"Municipal scope review is stale for {record['key']}; review the new PDF edition")
    pages = []
    for first, last in entry["include"]:
        if not (1 <= first <= last <= record["pages"]):
            raise ValueError(f"Invalid municipal scope range {first}-{last} for {record['key']}")
        pages.extend(range(first, last + 1))
    if pages != sorted(set(pages)):
        raise ValueError(f"Municipal scope ranges overlap or are out of order for {record['key']}")
    if len(record["labels"]) != record["pages"] or len(record["texts"]) != record["pages"]:
        raise ValueError(f"Municipal source page metadata is incomplete for {record['key']}")
    titles = entry.get("title_overrides", {})
    for number in pages:
        title = titles.get(str(number), "")
        if not isinstance(title, str) or not 4 <= len(title) <= 110:
            raise ValueError(f"Reviewed municipal sheet title required: {record['key']} PDF page {number}")
    return pages


def active_records(records=None):
    """Return copies with original arrays/counts and explicit active PDF pages."""
    active = []
    for record in source_records() if records is None else records:
        pages = selection(record)
        if pages:
            active.append({**record, "active_pages": pages, "active_page_count": len(pages)})
    return active


def publication_title(record):
    return policy()["publications"][record["key"]].get("display_title", record["title"])


def page_title(record, number):
    entry = policy()["publications"][record["key"]]
    title = entry.get("title_overrides", {}).get(str(number))
    if title:
        return title
    if number in selection(record):
        raise ValueError(f"Reviewed municipal sheet title required: {record['key']} PDF page {number}")
    return reviewed_titles().get(record["key"], {}).get(str(number)) or record["labels"][number - 1]


def active_sheets(record):
    for number in record["active_pages"] if "active_pages" in record else selection(record):
        yield number, page_title(record, number), record["texts"][number - 1]


@lru_cache(maxsize=1)
def active_routes():
    routes = {}
    for record in source_records():
        agency = re.sub("[^a-z0-9]+", "-", record["agency"].lower()).strip("-")
        routes[f"/regions/{agency}/{record['key']}/"] = frozenset(selection(record))
    return routes


def is_active_url(url):
    """Keep stale aliases from republishing an excluded publication/sheet."""
    parsed = urlsplit(url)
    path = parsed.path.rstrip("/") + "/"
    pages = active_routes().get(path)
    if pages is None:
        return True
    if not pages:
        return False
    page = re.fullmatch(r"p-(\d+)", parsed.fragment)
    return page is None or int(page[1]) in pages


def review_rows():
    """One auditable decision for every original PDF page, including exclusions."""
    for record in source_records():
        entry = policy()["publications"][record["key"]]
        included = set(selection(record))
        for number in range(1, record["pages"] + 1):
            keep = number in included
            yield {
                "agency": record["agency"], "publication_key": record["key"],
                "publication_title": record["title"], "pdf_page": number,
                "decision": "included" if keep else "excluded",
                "sheet_title": page_title(record, number),
                "original_imported_label": reviewed_titles().get(record["key"], {}).get(str(number)) or record["labels"][number-1],
                "review_basis": entry["included_basis" if keep else "excluded_basis"],
                "source_pdf": record["source"], "source_sha256": record["sha256"],
            }


def counts():
    agencies = defaultdict(lambda: dict(publications=0, active_publications=0, included_pages=0, excluded_pages=0))
    for record in source_records():
        selected = selection(record)
        row = agencies[record["agency"]]
        row["publications"] += 1
        row["active_publications"] += bool(selected)
        row["included_pages"] += len(selected)
        row["excluded_pages"] += record["pages"] - len(selected)
    return dict(sorted(agencies.items()))


def write_review():
    destination = ROOT / "data/reference/municipal-scope-review.csv.gz"
    rows = list(review_rows())
    with destination.open("wb") as output:
        with gzip.GzipFile(filename="", mode="wb", fileobj=output, mtime=0) as compressed:
            with io.TextIOWrapper(compressed, newline="", encoding="utf-8") as stream:
                writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
                writer.writeheader()
                writer.writerows(rows)
    summary = {"version": policy()["version"], "reviewed": policy()["reviewed"], "agencies": counts()}
    (ROOT / "data/reference/municipal-scope-counts.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n")
    return destination


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write-review", action="store_true", help="Regenerate the tracked all-sheet audit and agency counts")
    args = parser.parse_args()
    if args.write_review:
        print(write_review().relative_to(ROOT))
    print(json.dumps(counts(), indent=2))
