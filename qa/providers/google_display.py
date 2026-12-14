"""SDS #117. Single, local, attributed Google service check. No asset or image export."""

import csv
import datetime as dt
import http.client
import io
import json
import math
import os
import sys
import urllib.parse
from decimal import Decimal
from pathlib import Path

LAT, LON = 34.058754, -118.443964
MAPS, TILES = "maps.googleapis.com", "tile.googleapis.com"
PRODUCTS = {"street": ("static_street_view", "7.00"), "2d": ("map_tiles_2d", "0.60")}


def require(ok):
    if not ok:
        raise ValueError()


def reservation(product, path, now):
    # Read only a fresh copy of the shared ledger. Never append, sync, or assume a blank ledger.
    sku, floor = PRODUCTS[product]
    purpose = "SDS-117-PV1-LA-display-" + product
    count = 0
    total = Decimal(0)
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            cost = Decimal(row["cost_usd"])
            events = int(row["events"])
            price = Decimal(row["unit_price_per_1k"])
            require(events > 0 and price >= 0 and cost == events * price / 1000)
            total += cost
            require(total == Decimal(row["running_total_usd"]))
            if row["purpose"] == purpose:
                count += 1
                stamp = dt.datetime.fromisoformat(row["utc_time"])
                require(0 <= (now - stamp).total_seconds() <= 900)
                require(row["sku"] == sku and events == 1 and price >= Decimal(floor))
    # Private operator supplies the tighter of the two remaining stop limits, expressed
    # as a cumulative ledger total, after reviewing current rates and account usage.
    require(count == 1 and 0 < total < Decimal(os.environ["SDS_LEDGER_STOP_TOTAL"]))


def request(host, path, args, payload=None):
    require(host in (TILES, MAPS))
    params = urllib.parse.urlencode(dict(args, key=os.environ["GOOGLE_MAPS_API_KEY"]))
    client = http.client.HTTPSConnection(host, timeout=20)
    try:
        if payload is None:
            client.request("GET", path + "?" + params)
        else:
            client.request(
                "POST",
                path + "?" + params,
                json.dumps(payload),
                {"Content-Type": "application/json"},
            )
        with client.getresponse() as res:
            if res.status != 200:
                print("STOP HTTP", int(res.status))
                raise ValueError()
            raw = res.read(2000001)
            require(0 < len(raw) <= 2000000)
            mime = res.headers.get_content_type()
            if mime == "application/json":
                info = json.loads(raw)
                require(isinstance(info, dict) and "error" not in info)
                return info
            require(mime == "image/jpeg")
            return raw
    finally:
        client.close()


def street():
    meta = request(
        MAPS,
        "/maps/api/streetview/metadata",
        {"location": f"{LAT},{LON}", "source": "outdoor", "radius": 50},
    )
    require(meta["status"] == "OK" and meta["pano_id"] and meta["copyright"].strip())
    capture = dt.datetime.strptime(meta["date"], "%Y-%m").date()
    require(capture <= dt.date.today())
    pos = meta["location"]
    require(math.hypot((pos["lat"] - LAT) * 111320, (pos["lng"] - LON) * 92200) <= 51)
    print("PASS dated outdoor panorama metadata")
    raw = request(
        MAPS,
        "/maps/api/streetview",
        {
            "pano": meta["pano_id"],
            "size": "640x400",
            "heading": 72,
            "pitch": 0,
            "fov": 85,
            "return_error_code": "true",
        },
    )
    return raw, (640, 400), meta["copyright"]


def satellite():
    info = request(
        TILES,
        "/v1/createSession",
        {},
        {
            "mapType": "satellite",
            "language": "en-US",
            "region": "US",
            "imageFormat": "jpeg",
        },
    )
    now = dt.datetime.now(dt.UTC).timestamp()
    require(
        int(info["expiry"]) > now and info["session"] and info["imageFormat"] == "jpeg"
    )
    wh = int(info["tileWidth"]), int(info["tileHeight"])
    require(wh == (256, 256))
    z = 18
    n = 2**z
    x = int(n * (LON + 180) / 360)
    y = int(n * (1 - math.asinh(math.tan(math.radians(LAT))) / math.pi) / 2)

    def latitude(j):
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * j / n))))

    vp = {
        "session": info["session"],
        "zoom": z,
        "north": latitude(y),
        "south": latitude(y + 1),
        "east": (x + 1) * 360 / n - 180,
        "west": x * 360 / n - 180,
    }
    meta = request(TILES, "/tile/v1/viewport", vp)
    require(meta["copyright"].strip())
    require(
        any(
            b["maxZoom"] >= z
            and b["north"] >= vp["north"]
            and b["south"] <= vp["south"]
            and b["west"] <= vp["west"]
            and b["east"] >= vp["east"]
            for b in meta["maxZoomRects"]
        )
    )
    print("PASS session and viewport attribution")
    raw = request(TILES, f"/v1/2dtiles/{z}/{x}/{y}", {"session": info["session"]})
    return raw, wh, meta["copyright"]


def show_google(product, ledger, duration=90000):
    from PIL import Image
    from PySide6.QtCore import Qt, QTimer
    from PySide6.QtGui import QPixmap
    from PySide6.QtWidgets import QApplication, QLabel, QVBoxLayout, QWidget

    require(os.environ.get("SDS_APPROVED_USE") == "isolated-display")
    require(not os.environ.get("CI") and not os.environ.get("SSLKEYLOGFILE"))
    reservation(product, ledger, dt.datetime.now(dt.UTC))
    app = QApplication.instance() or QApplication([])
    # A failed check consumes its reservation. Never auto-retry or unblock a second host.
    with ledger.with_name("SDS-117-PV1-" + product + ".started").open("x") as f:
        f.write(dt.datetime.now(dt.UTC).isoformat())
    raw, size, copyright_text = (street if product == "street" else satellite)()
    with Image.open(io.BytesIO(raw)) as im:
        require(im.format == "JPEG" and im.size == size)
    photo = QPixmap()
    require(photo.loadFromData(raw, "JPEG"))
    win = QWidget()
    win.setWindowTitle("Google Maps")
    win.setStyleSheet("background:white;color:#202124;")
    layout = QVBoxLayout(win)
    content = QLabel()
    content.setPixmap(photo)
    layout.addWidget(content)
    for label in ("Google Maps", copyright_text):
        caption = QLabel()
        caption.setTextFormat(Qt.TextFormat.PlainText)
        caption.setText(label)
        caption.setWordWrap(True)
        caption.setFixedWidth(size[0])
        caption.setStyleSheet("font: 14px Arial;padding:4px;")
        layout.addWidget(caption)
    win.adjustSize()
    require(
        win.sizeHint().height() < app.primaryScreen().availableSize().height()
        and win.sizeHint().width() < app.primaryScreen().availableSize().width()
    )
    win.show()
    app.processEvents()
    require(
        content.isVisible()
        and content.width() >= size[0]
        and content.height() >= size[1]
    )
    print(
        "DISPLAY rendered. Check viewport and attribution in person. No asset approval."
    )
    QTimer.singleShot(duration, win.close)
    app.exec()


def main():
    if not os.environ.get("GOOGLE_MAPS_API_KEY", "").strip():
        print("BLOCKED no local Google binding")
        return 2
    try:
        require(len(sys.argv) == 3 and sys.argv[1] in PRODUCTS)
        require(os.getenv("QT_QPA_PLATFORM", "") not in ("offscreen", "minimal"))
        show_google(sys.argv[1], Path(sys.argv[2]))
        return 0
    except Exception:  # noqa: BLE001 - provider errors can contain sensitive URLs
        print("STOP reservation, display or response check incomplete")
        return 1


if __name__ == "__main__":
    sys.exit(main())
