"""Run the SDS Mapillary connector over two small LA windows. Print counts only."""
import os
import sys

from pipeline.asset_inventory.geo import wgs84_to_epsg2229
from pipeline.asset_inventory.la_corridors_poc import MAP_DATA_BASE, _build_segment_grid, _tiles_in_bbox
from pipeline.asset_inventory.mapillary_cv import fetch_mapillary_corridor_features
from pipeline.asset_inventory.pmtiles_reader import RemotePMTiles

SAMPLES = (
    ("Westwood-Wilshire", -118.443964, 34.058754, "south"),
    ("Sunset-Hollywood", -118.287100, 34.098164, "north"),
)


def street_grid(bounds, side):
    url = f"{MAP_DATA_BASE}/data/basemap/2026-11-30/county_street_centerlines_{side}.pmtiles"
    archive = RemotePMTiles(url)
    segments = []
    for x, y in _tiles_in_bbox(bounds, 14):
        tile = archive.get_tile(14, x, y)
        for row in tile.get("county_street_centerlines", []):
            geom = row["geometry"]
            if geom["type"] not in ("MultiLineString", "LineString"):
                continue
            lines = geom["coordinates"]
            if geom["type"] == "LineString":
                lines = [lines]
            for line in lines:
                points = [wgs84_to_epsg2229(*pt[:2]) for pt in line]
                segments.extend(zip(points, points[1:]))
    return _build_segment_grid(segments)


def main():
    token = os.environ.pop("MAPILLARY_ACCESS_TOKEN", "").strip()
    if not token:
        sys.exit("CHECK missing Mapillary client token")
    failed = False
    for label, x, y, side in SAMPLES:
        bounds = (x - 0.00065, y - 0.00055, x + 0.00065, y + 0.00055)
        try:
            grid = street_grid(bounds, side)
        except Exception as exc:
            print("CHECK", label, "street centerline error", type(exc).__name__)
            grid = {}
        got = fetch_mapillary_corridor_features([], grid, bbox=bounds, token=token)
        if not got["available"]:
            print("CHECK", label, got["status"], got["reason"])
            failed = True
            continue
        attrs = [f["properties"] for src in got["sources"] for f in src["geojson"]["features"]]
        dated_links = sum(bool(a.get("nearest_photo_date")) for a in attrs)
        print("CHECK", label, "graph", got["status"], "images", got["provider_images"],
              "features", got["provider_features"], "centerlines", bool(grid),
              "matchedPhotos", got["photo_count"], "dated", got["dated_photos"],
              "first", got["first_photo_date"], "last", got["last_photo_date"],
              "candidates", len(attrs), "withDatedLinks", dated_links)
        if not (grid and got["photo_count"] and got["photo_count"] == got["dated_photos"]
                and got["provider_features"] and dated_links
                and all(a.get("review_required") and a.get("mapillary_evidence") for a in attrs)
                and all(s["source_system"] == "street_cv" and s["capture_date"] is None for s in got["sources"])):
            failed = True
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
