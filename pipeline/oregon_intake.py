"""Read-only Oregon agency intake. Requires curl, lxml, PyMuPDF and Tesseract (English, Beaverton scanned sheets).
From an empty working directory, run
python oregon_intake.py /path/to/public/js/west-index.json --fetch
or omit --fetch to check the downloaded cache. No repository changes.
The result is a candidate set for review. No DWG geometry or insertion claims.
"""

import subprocess, concurrent.futures as cf, pathlib, json, re, os, hashlib
from lxml import html
from urllib.parse import urljoin

P = "https://www.portland.gov/bes/stormwater/2025-stormwater-management-manual/design-details-and-cad-support-files"
B = "https://www.beavertonoregon.gov/2025-amended-engineering-standard-drawings"


def parse(index):
    p = {}
    for a in html.parse("p.html").xpath('//a[contains(.,"SW-")]'):
        t = " ".join(a.text_content().split()).removesuffix(" (.dwg)")
        if re.fullmatch(r"SW-\d{3} .+", t):
            p.setdefault(t, []).append(urljoin(P, a.get("href")))
    for t, u in sorted(p.items(), reverse=True):
        if len(u) == 2:
            yield (t.split()[0], t.split(" ", 1)[1], *u)
    existing = {r["code"] for r in index if r["agency"] == "City of Beaverton"}
    for t in html.parse("b.html").xpath("//tr[td]"):
        a = t.xpath(".//a")
        if len(a) != 2:
            continue
        ids = [
            re.match(
                r"(\d+[A-Za-z]?(?:-\d+[A-Za-z]?)?)\s*\((PDF|DWG)\)",
                e.text_content().strip(),
                re.I,
            )
            for e in a
        ]
        if (
            not all(ids)
            or ids[0][2].upper() != "PDF"
            or ids[1][2].upper() != "DWG"
            or ids[0][1] != ids[1][1]
            or ids[0][1] in existing
        ):
            continue
        yield (
            ids[0][1],
            " ".join(t.xpath("./td")[1].text_content().split()),
            a[0].get("href"),
            a[1].get("href"),
        )


def download(task):
    code, kind, url = task
    path = pathlib.Path("bytes", code + "." + kind)
    if path.exists() and pathlib.Path(str(path) + ".url").exists():
        return
    assert url.startswith(
        (
            "https://www.portland.gov/",
            "https://www.beavertonoregon.gov/asset/",
            "https://content.civicplus.com/api/assets/",
        )
    )
    s = subprocess.run(
        [
            "curl",
            "-fsSL",
            "--proto",
            "=https",
            "--max-time",
            "35",
            "--max-filesize",
            "25000000",
            "-o",
            str(path) + ".part",
            "-w",
            "%{url_effective}",
            url,
        ],
        capture_output=True,
        text=True,
    )
    if s.returncode == 0:
        os.replace(str(path) + ".part", path)
        pathlib.Path(str(path) + ".url").write_text(s.stdout)
    print(
        code,
        kind,
        s.returncode,
        path.stat().st_size if path.exists() else 0,
        flush=True,
    )


import fitz

from collections import Counter
from urllib.parse import urlsplit


def ocr(page, small=False):
    pix = page.get_pixmap(
        matrix=fitz.Matrix(4, 4),
        clip=fitz.Rect(
            0,
            page.rect.height * (0.92 if small else 0.88),
            page.rect.width * (0.47 if small else 1),
            page.rect.height,
        ),
    )
    s = subprocess.run(
        ["tesseract", "stdin", "stdout", "--psm", "11" if small else "6"],
        input=pix.tobytes("png"),
        capture_output=True,
        timeout=15,
        env=dict(os.environ, OMP_THREAD_LIMIT="1"),
        check=True,
    )
    return s.stdout.decode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def verify(index, records, prefix):
    used = {r.get("cad", {}).get("sha256") for r in index}
    links = {r.get("cad", {}).get("url") for r in index}
    sources = {r["url"] for r in index}
    codes = {r["code"].strip().casefold() for r in index if r.get("state") == "OR"}
    dwg_hashes = Counter(
        sha(d.read_bytes())
        for code, *_ in records
        if (d := pathlib.Path("bytes", code + ".dwg")).is_file()
    )
    acount = Counter(row[3] for row in records)
    verified = []
    evidence = []
    fail = []
    for code, title, pdf, dwg in records:
        folder = pathlib.Path("bytes")
        dl = folder / (code + ".dwg")
        sheet = folder / (code + ".pdf")
        if not all(pathlib.Path(str(p) + ".url").is_file() for p in [dl, sheet]):
            continue
        try:
            if acount[dwg] != 1:
                raise ValueError("more than one sheet links to DWG")
            port = code.startswith("SW-")
            if code.strip().casefold() in codes:
                raise ValueError("existing Oregon code")
            if not port:
                dwg = pathlib.Path(str(dl) + ".url").read_text()
                pdf = pathlib.Path(str(sheet) + ".url").read_text()
            allowed = (
                "www.portland.gov",
                "www.beavertonoregon.gov",
                "content.civicplus.com",
            )
            for p in [dl, sheet]:
                u = urlsplit(pathlib.Path(str(p) + ".url").read_text())
                if u.scheme != "https" or u.hostname not in allowed:
                    raise ValueError("unrecognized redirect")
            b = dl.read_bytes()
            p = sheet.read_bytes()
            if not p.startswith(b"%PDF-"):
                raise ValueError("not a PDF")
            if len(b) < 4096 or not re.match(rb"AC10(?:15|18|21|24|27|32)\x00", b):
                raise ValueError("not a supported DWG")
            with fitz.open(stream=p, filetype="pdf") as doc:
                if doc.page_count != 1 or doc.is_repaired:
                    raise ValueError("unexpected PDF structure")
                txt = doc[0].get_text()
                if re.search(r"\bDRAFT\b", txt, re.I):
                    raise ValueError("sheet marked DRAFT")
                stamp = re.search(r"DATE:\s*([A-Z]+ \d{4})", " ".join(txt.split()))
                method = "text"
                if not port:
                    pattern = re.compile(
                        r"(?:Drawing No\.\s*"
                        + re.escape(code)
                        + r"(?![\w-])|(?<![\w-])"
                        + re.escape(code)
                        + r" SCALE: NONE|^SCALE: NONE DATE: [A-Z]+ \d{4} ENGINEERING "
                        + re.escape(code)
                        + r"(?![\w-]))",
                        re.I,
                    )
                    if not pattern.search(" ".join(txt.split())):
                        txt = ocr(doc[0])
                        method = "ocr"
                        if not pattern.search(" ".join(txt.split())):
                            txt = ocr(doc[0], True)
                        if not pattern.search(" ".join(txt.split())):
                            raise ValueError("title block code not confirmed")
            if port:
                if code.startswith("SW-3"):
                    match = re.search(r"(03[-/]01[-/]2025)\s+(SW-\d{3})\s", txt)
                    if not match or match[2] != code:
                        raise ValueError("green street sheet code mismatch")
                    date = match[1].replace("-", "/")
                else:
                    tags = re.findall(r"SW-\d{3}", txt)
                    ds = re.findall(r"\d{1,2}/\d{1,2}/\d{2,4}", txt)
                    if (
                        not tags
                        or tags[-1] != code
                        or not ds
                        or "PRIVATE PROPERTY" not in txt
                    ):
                        raise ValueError(
                            "private facility sheet code or revision mismatch"
                        )
                    date = ds[-1]
            h = sha(b)
            if dwg_hashes[h] != 1:
                raise ValueError("identical DWG bytes on multiple candidate rows")
            if h in used or dwg in links or pdf in sources:
                raise ValueError("duplicate DWG hash or link")
            codes.add(code.strip().casefold())
            used.add(h)
            links.add(dwg)
            sources.add(pdf)
            agency = (
                "Portland Bureau of Environmental Services"
                if port
                else "City of Beaverton"
            )
            series = (
                {
                    "1": "Simplified Approach",
                    "2": "Presumptive and Performance Approach",
                    "3": "Green Street",
                }[code[3]]
                if port
                else "Engineering standard drawings"
            )
            note = (
                "Cite this detail in plan sets. The designer is responsible for applicability and modifications. See sheet disclaimer."
                if port
                else "Schematic, not to scale. Verify site suitability. City modification rules apply. Commercial redistribution requires written permission."
            )
            if code.startswith(("SW-1", "SW-2")):
                note = "Private property detail. Do not scale the drawing. Check the 2025 SWMM for applicability."
            verified.append(
                dict(
                    agency=agency,
                    state="OR",
                    category="Standard plan",
                    code=code,
                    title=title,
                    url=pdf,
                    sourceUrl=P if port else B,
                    format="PDF",
                    edition=(
                        "2025 SWMM · sheet " + date
                        if port
                        else "2025 amended" + (" · sheet " + stamp[1] if stamp else "")
                    ),
                    keywords=[
                        "Oregon",
                        series,
                        "Portland BES stormwater" if port else "Beaverton",
                        "CAD",
                        "DWG",
                        "AutoCAD",
                    ],
                    region="nw" if port else "other",
                    pdf=pdf,
                    cad=dict(
                        format="DWG",
                        url=dwg,
                        sha256=h,
                        bytes=len(b),
                        version=b[:6].decode(),
                        note=note,
                    ),
                )
            )
            evidence.append(
                dict(
                    code=code,
                    titleCheck=method,
                    pdfSHA256=sha(p),
                    pdfBytes=len(p),
                    dwgSHA256=h,
                    dwgBytes=len(b),
                    url=dwg,
                )
            )
        except Exception as e:
            fail.append([code, str(e)])
    for f, v in [("verified", verified), ("proof", evidence), ("excluded", fail)]:
        pathlib.Path(prefix + f + ".json").write_text(
            json.dumps(v, ensure_ascii=False, indent=2)
        )
    print(len(verified), "accepted", len(fail), "excluded", fail[:8])


if __name__ == "__main__":
    import argparse

    args = argparse.ArgumentParser()
    args.add_argument("index")
    args.add_argument("--fetch", action="store_true")
    args.add_argument(
        "--scope", choices=["portland", "beaverton", "both"], default="both"
    )
    a = args.parse_args()
    idx = json.load(open(a.index))
    if a.fetch:
        for url, f in [(P, "p.html"), (B, "b.html")]:
            subprocess.run(
                [
                    "curl",
                    "-fsSL",
                    "--proto",
                    "=https",
                    "--max-time",
                    "60",
                    url,
                    "-o",
                    f,
                ],
                check=True,
            )
    records = [
        x
        for x in parse(idx)
        if a.scope == "both" or x[0].startswith("SW-") == (a.scope == "portland")
    ]
    if a.fetch:
        pathlib.Path("bytes").mkdir(exist_ok=True)
        jobs = [
            (r[0], fmt, r[i]) for r in records for i, fmt in [(3, "dwg"), (2, "pdf")]
        ]
        with cf.ThreadPoolExecutor(6) as pool:
            list(pool.map(download, jobs))
    verify(idx, records, a.scope + "-")
    missing = [
        r[0]
        for r in records
        if any(
            not pathlib.Path("bytes", r[0] + "." + fmt + ".url").is_file()
            for fmt in ("dwg", "pdf")
        )
    ]
    print(len(records), "candidates", len(missing), "incomplete", missing[:6])
