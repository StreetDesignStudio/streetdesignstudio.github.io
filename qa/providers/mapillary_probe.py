"""Read-only LA City API check. No retained imagery, redirect, retry or raw provider output."""

import http.client
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

# Same two Graph operations and auth scheme as SDS. One small LA City query.
ORIGIN = "graph.mapillary.com"
AREA = (-118.4449, 34.0580, -118.4430, 34.0595)
BOX = ",".join(str(x) for x in AREA)
FEATURES = "id,object_value,object_type,geometry,first_seen_at,last_seen_at"
IMAGES = "id,captured_at,compass_angle,geometry,thumb_1024_url"


def require(value):
    if not value:
        raise ValueError()


def get(host, path, mime, auth=None):
    max_size = 2 * 1024 * 1024
    conn = http.client.HTTPSConnection(host, timeout=15)
    headers = {"User-Agent": "StreetDesignStudio-ProviderQA/1"}
    try:
        if auth is not None:
            require(host == ORIGIN)
            headers["Authorization"] = "Bearer " + auth
        conn.request("GET", path, headers=headers)
        with conn.getresponse() as res:
            if res.status != 200:
                print("STOP HTTP", int(res.status))
                raise ValueError()
            require(res.headers.get_content_type() == mime)
            body = res.read(max_size + 1)
            require(0 < len(body) <= max_size)
            return body
    finally:
        conn.close()


def rows(endpoint, fields, auth):
    params = urllib.parse.urlencode({"bbox": BOX, "fields": fields, "limit": 5})
    data = json.loads(
        get(ORIGIN, "/" + endpoint + "?" + params, "application/json", auth)
    )
    require(
        isinstance(data, dict)
        and "error" not in data
        and type(data.get("data")) is list
    )
    if not data["data"]:
        print("STOP empty sample")
        raise ValueError()
    for row in data["data"]:
        require(str(row.get("id", "")).isdigit() and row["geometry"]["type"] == "Point")
        x, y = row["geometry"]["coordinates"][:2]
        require(AREA[0] <= x <= AREA[2] and AREA[1] <= y <= AREA[3])
    return data["data"]


def preview(url):
    p = urllib.parse.urlsplit(url)
    require(p.scheme == "https" and p.netloc == p.hostname and not p.fragment)
    require(p.hostname.endswith((".fbcdn.net", ".fbsbx.com", ".mapillary.com")))
    require(p.path.startswith("/") and not p.path.startswith("//"))
    jpeg = get(p.hostname, p.path + ("?" + p.query if p.query else ""), "image/jpeg")
    require(jpeg.startswith(b"\xff\xd8") and b"\xff\xd9" in jpeg)
    # Use only a trusted decoder and the bytes, with no key, URL or process environment.
    java = """
import javax.imageio.ImageIO;
class Preview {
    public static void main(String[] args) throws Exception {
        ImageIO.setUseCache(false);
        try (var src = ImageIO.createImageInputStream(System.in)) {
            var jpeg = ImageIO.getImageReadersByFormatName("JPEG").next();
            jpeg.setInput(src, true, true);
            int w = jpeg.getWidth(0), h = jpeg.getHeight(0);
            if (Math.min(w,h) < 32 || Math.max(w,h) > 2048) System.exit(1);
            var im = jpeg.read(0);
            if (im.getWidth()!=w || im.getHeight()!=h) System.exit(1);
        }
    }
}
"""
    with tempfile.TemporaryDirectory() as d:
        src = Path(d) / "Preview.java"
        src.write_text(java)
        result = subprocess.run(
            ["java", "-Xmx160m", "-Djava.awt.headless=true", str(src)],
            input=jpeg,
            check=True,
            capture_output=True,
            cwd=d,
            env={"PATH": "/usr/bin:/bin"},
            timeout=14,
        )
        require(result.returncode == 0)


def check():
    auth = os.environ.pop("MAPILLARY_ACCESS_TOKEN", "").strip()
    if not auth:
        print("BLOCKED no runtime binding")
        return 2
    try:
        require(not os.environ.get("SSLKEYLOGFILE"))
        photos = rows("images", IMAGES, auth)
        photo = next(
            r
            for r in photos
            if 1262304000000 < int(r.get("captured_at") or 0) <= time.time() * 1000
            and r.get("thumb_1024_url")
        )
        print("PASS dated image metadata")
        features = rows("map_features", FEATURES, auth)
        require(any(f.get("object_value") and f.get("object_type") for f in features))
        print("PASS feature schema")
        preview(photo["thumb_1024_url"])
        print("PASS thumbnail decode. No asset, extraction or rights decision.")
        return 0
    except Exception:  # noqa: BLE001 - provider errors can contain sensitive URLs
        print("STOP incomplete response chain")
        return 1


if __name__ == "__main__":
    if os.getenv("SDS_APPROVED_USE") != "single-preview" or not os.getenv(
        "MAPILLARY_ACCESS_TOKEN"
    ):
        print("BLOCKED no approved runtime binding")
        sys.exit(2)
    if len(sys.argv) != 2:
        print("BLOCKED no private run directory")
        sys.exit(2)
    try:
        (Path(sys.argv[1]) / "SDS-117-PV1-mapillary.started").touch(exist_ok=False)
    except OSError:
        print("STOP unavailable or previously claimed")
        sys.exit(1)
    sys.exit(check())
