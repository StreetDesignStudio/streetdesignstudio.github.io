"""Single public service read per layer at a fixed LA City sample. No auth, extraction, cache or publication."""

import hashlib
import io
import json
import os
import pathlib
import sys
import urllib.request as u
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import numpy as np
from PIL import Image
from pipeline.curb_recon import imagery as im
from pipeline.jurisdictions.base import TO_2229_FROM_3857, TO_3857
from pyproj import Transformer


def require(v):
    if not v:
        raise ValueError("failed check")


class NoRedirect(u.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


opener = u.build_opener(NoRedirect)


class ReadOnly:
    def __init__(self):
        self.calls = set()

    def get(self, url, params, timeout):
        require(
            url in (im.LARIAC6_RGB_URL, im.LARIAC7_LC_URL) and url not in self.calls
        )
        self.calls.add(url)
        from urllib.parse import urlencode

        with opener.open(url + "?" + urlencode(params), timeout=timeout) as r:
            raw = r.read(2000000)
            expected = "image/jpeg" if url == im.LARIAC6_RGB_URL else "image/png"
            require(
                r.status == 200
                and r.headers.get_content_type() == expected
                and len(raw) < 2000000
            )
            print(expected, r.status, len(raw), flush=True)
            return SimpleNamespace(
                raise_for_status=lambda: None, headers=r.headers, content=raw
            )


def historical(path, image_dir):
    require(
        hashlib.sha256(path.read_bytes()).hexdigest()
        == "888070b4977f143f17f0ad23adbad81c91947ba445d34934595e8f8c727d908f"
    )
    v = json.loads(path.read_text())
    for row in v["rows"]:
        u = urlsplit(row["source"])
        require(
            u.netloc == "image.gis.lacounty.gov"
            and u.path.endswith("ImageServer/exportImage")
        )
        q = parse_qs(u.query)
        require(q["bboxSR"] == q["imageSR"] == ["3857"])
        b = (image_dir / (row["sample"] + ".jpg")).read_bytes()
        require(hashlib.sha256(b).hexdigest() == row["image_sha256"])
        with Image.open(io.BytesIO(b)) as img:
            img.load()
            require(
                img.size == tuple(map(int, q["size"][0].split(",")))
                and img.format == "JPEG"
            )
    print("Historical render checks", len(v["rows"]), "passed", flush=True)


def county():
    x, y = TO_3857(-118.443964, 34.058754)
    bbox = [round(p, 2) for p in (x - 32, y - 32, x + 32, y + 32)]
    params = {
        "bbox": ",".join(map(str, bbox)),
        "bboxSR": "3857",
        "imageSR": "3857",
        "size": "320,320",
        "f": "image",
    }
    s = ReadOnly()
    rgb = im._fetch_bytes(
        s,
        im.LARIAC6_RGB_URL,
        {**params, "format": "jpg", "compressionQuality": 90},
        retries=1,
    )
    with Image.open(io.BytesIO(rgb)) as a:
        a.load()
        require(a.format == "JPEG" and a.size == (320, 320) and a.mode == "RGB")
        print("RGB decode passed", flush=True)
    png = im._fetch_bytes(
        s,
        im.LARIAC7_LC_URL,
        {**params, "layers": "show:0", "format": "png8"},
        retries=1,
    )
    with Image.open(io.BytesIO(png)) as b:
        b.load()
        require(b.format == "PNG" and b.size == (320, 320))
        print("landcover decode passed", flush=True)
    ll = TO_2229_FROM_3857(*bbox[:2])
    ur = TO_2229_FROM_3857(*bbox[2:])
    # Transform test only, no pixel measurements or inferred geometry.
    m = im.AerialTile(
        "pv1",
        tuple(bbox),
        (*ll, *ur),
        None,
        320,
        320,
        None,
        None,
        None,
        None,
        None,
        None,
        im.SOURCE_IMAGE_NAME,
        None,
        im.PRIOR_IMAGE_NAME,
        None,
    )
    coord = Transformer.from_crs(4326, 2229, always_xy=True).transform(
        -118.443964, 34.058754
    )
    i, j = m.xy2229_to_px(*coord)
    d = float(np.hypot(*np.subtract(m.px_to_xy2229(i, j), coord)))
    print(
        "center (px)",
        round(float(i), 3),
        round(float(j), 3),
        "math inverse residual (US ft)",
        round(d, 6),
        "requests",
        len(s.calls),
    )
    require(abs(i - 159.5) < 0.05 and abs(j - 159.5) < 0.05 and d < 0.001)


if __name__ == "__main__":
    try:
        if len(sys.argv) == 4 and sys.argv[1] == "replay":
            historical(pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3]))
        elif len(sys.argv) == 3 and sys.argv[1] == "public-display-check":
            require(os.getenv("SDS_APPROVED_USE") == "public-display-check")
            with (pathlib.Path(sys.argv[2]) / "SDS-117-PV1-county.started").open(
                "x"
            ) as f:
                f.write("County service read")
            county()
        else:
            print("STOP choose replay or an approved public service check")
            sys.exit(2)
    except Exception as e:  # noqa: BLE001 - never log source response text
        print("STOP County", type(e).__name__)
        sys.exit(1)
