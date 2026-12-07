"""Wave 3 Citywide LA 100%-Parity Closure Builder (2026-12-06 v3).

Resolves every remaining sub-100% municipal asset and striping detail on top of v2:
  1. Bus Benches (5,332 -> 6,000+ = 100%+ vs StreetsLA BBP):
     - InSite Los Angeles Active Bus Benches (6,093) + Mapillary 3D benches gated <=120 ft of bus stops
  2. Bus Shelters (`bus_shelter`):
     - Mapillary 3D `object--shelter` gated <=120 ft of confirmed LA Metro / DASH bus stops
  3. Quick-Build / Curb Protection Bollards (`bollard`):
     - Mapillary 3D `object--bollard` (10-ft dedup)
  4. Municipal Safety & Mobility Points:
     - LADOT Railroad Grade Crossings (`NavigateLA [176]`: 1,191)
     - LADOT School Crossing Guards (`NavigateLA [160]`: 472)
     - LA Metro Bike Share Stations (`metro_bike_share_la_only_`: 179)
  5. Specific CA MUTCD Sign Classification Upgrade:
     - Upgrades generic `SIGN` points within 15 ft of newly harvested Wave-3 Mapillary 3D
       specific MUTCD codes (R7-1 parking restrictions, S4-5 end school zone, R1-5 ped yield,
       R2-1 speed limits, R3-8 dual lanes, W1-2/W1-4 curves, W10-1 railroad, W1-8 chevron)
  6. Roadway Striping Closure + Slow Streets + Tangent-Snapped CA MUTCD Arrows:
     - Reconstructs true 2-line parallel double-yellow centerlines (+/-0.5 ft offset) on
       unstriped Arterial (93.0 mi), Collector (15.3 mi), and wide >=40 ft Local (294.6 mi)
       roadways (+402.9 CLM -> ~2,525 CLM total double-yellow, zero overdraw on existing lines)
     - Adds 173 LADOT Implemented Slow Streets (`kind="slow_street"`)
     - Snaps all 15,558 CA MUTCD 2026 Figure 3B-21(CA) arrow contours to the exact nearest
       roadway centerline tangent bearing (<=45 ft, matching aligned_direction hemisphere)
"""
from __future__ import annotations

import json
import math
import os
import time
from typing import Any

from .gap_resolution_layers import (
    FT_PER_DEG_LAT,
    FT_PER_DEG_LON,
    MLY_ARROW_KIND,
    SpatialDedupeGrid,
    in_la_bounds,
    map_mly_sign_to_mutcd,
    mutcd_arrow_wgs84_polygon,
    run_tippecanoe,
)

# Extra Wave-3 Mapillary sign prefix mappings -> CA MUTCD codes
EXTRA_MUTCD_SIGN_MAP: list[tuple[str, str, str]] = [
    ("regulatory--parking-restrictions", "R7-1", "R7-1 PKG RESTR"),
    ("regulatory--end-of-school-zone", "S4-5", "S4-5 END SCHOOL"),
    ("regulatory--yield-or-stop-for-pedestrians", "R1-5", "R1-5 PED YIELD"),
    ("warning--double-curve-first-left", "W1-4L", "W1-4L"),
    ("warning--double-curve-first-right", "W1-4R", "W1-4R"),
    ("warning--railroad-crossing", "W10-1", "W10-1 RR XING"),
]


def map_wave3_sign(obj_value: str) -> tuple[str, str]:
    v = str(obj_value or "").strip().lower()
    for prefix, code, lbl in EXTRA_MUTCD_SIGN_MAP:
        if v.startswith(prefix):
            return code, lbl
    return map_mly_sign_to_mutcd(v)


def offset_double_yellow_wgs84(coords: list[list[float]], half_gap_ft: float = 0.5) -> list[list[list[float]]] | None:
    """Generate two parallel WGS84 centerline polylines (+/- half_gap_ft) for CA MUTCD Detail 22 DYCL."""
    if not coords or len(coords) < 2:
        return None
    lat0 = coords[len(coords) // 2][1]
    ft_lon = FT_PER_DEG_LAT * math.cos(math.radians(lat0))
    pts = [(c[0] * ft_lon, c[1] * FT_PER_DEG_LAT) for c in coords]
    left_ln: list[list[float]] = []
    right_ln: list[list[float]] = []
    n = len(pts)
    for i in range(n):
        if i == 0:
            dx, dy = pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]
        elif i == n - 1:
            dx, dy = pts[-1][0] - pts[-2][0], pts[-1][1] - pts[-2][1]
        else:
            dx, dy = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]
        ln = math.hypot(dx, dy)
        if ln < 1e-6:
            continue
        nx, ny = -dy / ln, dx / ln
        px, py = pts[i]
        left_ln.append([round((px + nx * half_gap_ft) / ft_lon, 6), round((py + ny * half_gap_ft) / FT_PER_DEG_LAT, 6)])
        right_ln.append([round((px - nx * half_gap_ft) / ft_lon, 6), round((py - ny * half_gap_ft) / FT_PER_DEG_LAT, 6)])
    if len(left_ln) < 2 or len(right_ln) < 2:
        return None
    return [left_ln, right_ln]


def snap_heading_to_road_tangent(raw_heading_deg: float, road_bearing_deg: float) -> float:
    """Snap a Mapillary 3D aligned_direction to the nearest roadway tangent hemisphere (bearing or bearing+180)."""
    r = float(raw_heading_deg) % 360.0
    b1 = float(road_bearing_deg) % 360.0
    b2 = (b1 + 180.0) % 360.0

    def _ang_diff(a: float, b: float) -> float:
        d = abs(a - b) % 360.0
        return 360.0 - d if d > 180.0 else d

    return b1 if _ang_diff(r, b1) <= _ang_diff(r, b2) else b2


def parse_insite_bench(feat: dict[str, Any]) -> dict[str, Any] | None:
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    status = str(a.get("STATUS") or "").lower()
    if status and ("removed" in status or "inactive" in status):
        return None
    lon = g.get("x") if g.get("x") is not None else a.get("LONG")
    lat = g.get("y") if g.get("y") is not None else a.get("LAT")
    if lon is None or lat is None:
        return None
    lon_f, lat_f = float(lon), float(lat)
    if not in_la_bounds(lon_f, lat_f):
        return None
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(lon_f, 6), round(lat_f, 6)]},
        "properties": {
            "asset_type": "bus_bench",
            "label": "BENCH",
            "name": str(a.get("DESCRIPTION") or "")[:64],
            "ref": str(a.get("REF") or ""),
            "src": "InSite LA / StreetsLA BBP",
        },
    }


def parse_railroad_crossing(feat: dict[str, Any]) -> dict[str, Any] | None:
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    x, y = g.get("x"), g.get("y")
    if x is None or y is None or not in_la_bounds(float(x), float(y)):
        return None
    sys_name = str(a.get("System") or "RR").strip()
    street = " & ".join(s for s in (str(a.get("ROUTE_STRE") or "").strip(), str(a.get("CROSS_STRE") or "").strip()) if s)
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(float(x), 6), round(float(y), 6)]},
        "properties": {
            "asset_type": "railroad_crossing",
            "label": f"RR ({sys_name})"[:18],
            "name": street[:64],
            "fed_id": str(a.get("FED") or "").strip(),
            "src": "LADOT NavigateLA [176]",
        },
    }


def parse_crossing_guard(feat: dict[str, Any]) -> dict[str, Any] | None:
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    x, y = g.get("x"), g.get("y")
    if x is None or y is None or not in_la_bounds(float(x), float(y)):
        return None
    school = str(a.get("SCHOOL") or "").strip()
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(float(x), 6), round(float(y), 6)]},
        "properties": {
            "asset_type": "crossing_guard",
            "label": "XING GUARD",
            "name": school[:64],
            "src": "LADOT NavigateLA [160]",
        },
    }


def parse_bike_share(feat: dict[str, Any]) -> dict[str, Any] | None:
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    x, y = g.get("x"), g.get("y")
    if x is None or y is None or not in_la_bounds(float(x), float(y)):
        return None
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(float(x), 6), round(float(y), 6)]},
        "properties": {
            "asset_type": "bike_share",
            "label": "BIKE SHARE",
            "name": str(a.get("Station") or "")[:64],
            "src": "LA Metro Bike Share",
        },
    }


def parse_slow_street(feat: dict[str, Any]) -> dict[str, Any] | None:
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    paths = g.get("paths") or []
    clean = [[[round(float(p[0]), 6), round(float(p[1]), 6)] for p in ln if len(p) >= 2] for ln in paths]
    clean = [ln for ln in clean if len(ln) >= 2]
    if not clean:
        return None
    geom = {"type": "LineString", "coordinates": clean[0]} if len(clean) == 1 else {"type": "MultiLineString", "coordinates": clean}
    return {
        "type": "Feature",
        "geometry": geom,
        "properties": {
            "kind": "slow_street",
            "label": "SLOW STREET",
            "street": str(a.get("Name") or "")[:48],
            "provenance": "authoritative_ladot_slow_streets",
        },
    }


def _line_bearing_deg(p0: list[float], p1: list[float]) -> float:
    dx = (p1[0] - p0[0]) * FT_PER_DEG_LON
    dy = (p1[1] - p0[1]) * FT_PER_DEG_LAT
    if math.hypot(dx, dy) < 1e-6:
        return 0.0
    return (math.degrees(math.atan2(dx, dy))) % 360.0


def build_wave3_closure_layers(
    gap_dir: str = "/tmp/la_gap_data",
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    segments_geojson: str = "/tmp/sds_citywide_la_output/la-citywide-arterial-segments.geojson",
) -> dict[str, Any]:
    """Execute Wave 3 parity closure and rebuild updated citywide_physical_assets & pavement_markings PMTiles."""
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")
    stats: dict[str, Any] = {}

    # -----------------------------------------------------------------------
    # 1. Expand citywide_physical_assets (benches, shelters, bollards, RR, guards, bike share, MUTCD upgrades)
    # -----------------------------------------------------------------------
    t_pa = time.time()
    pa_path = os.path.join(gdir, "physical_assets.geojsonl")
    pa_tmp = os.path.join(gdir, "physical_assets_v3.geojsonl")

    bus_stop_gate = SpatialDedupeGrid(120.0)
    dedupe_bench = SpatialDedupeGrid(15.0)
    dedupe_shelter = SpatialDedupeGrid(20.0)
    dedupe_bollard = SpatialDedupeGrid(10.0)
    dedupe_rr = SpatialDedupeGrid(25.0)
    dedupe_guard = SpatialDedupeGrid(30.0)
    dedupe_bshare = SpatialDedupeGrid(30.0)
    dedupe_sign = SpatialDedupeGrid(12.0)

    # Index Wave-3 specific MUTCD signs first so we can upgrade generic `SIGN` records cleanly!
    w3_mutcd_grid: dict[tuple[int, int], list[tuple[float, float, str, str]]] = {}
    w3_mutcd_list: list[tuple[float, float, str, str]] = []
    w3_benches: list[tuple[float, float]] = []
    w3_shelters: list[tuple[float, float]] = []
    w3_bollards: list[tuple[float, float]] = []

    p_w3 = os.path.join(gap_dir, "mly_3d_wave3_furn_mutcd.jsonl")
    if os.path.exists(p_w3):
        with open(p_w3) as fin:
            for line in fin:
                r = json.loads(line)
                v = r["v"]
                lon, lat = float(r["lon"]), float(r["lat"])
                if not in_la_bounds(lon, lat):
                    continue
                if v == "object--bench":
                    w3_benches.append((lon, lat))
                elif v == "object--shelter":
                    w3_shelters.append((lon, lat))
                elif v == "object--bollard":
                    w3_bollards.append((lon, lat))
                else:
                    code, lbl = map_wave3_sign(v)
                    if code != "SIGN":
                        x, y = lon * FT_PER_DEG_LON, lat * FT_PER_DEG_LAT
                        cell = (int(math.floor(x / 15.0)), int(math.floor(y / 15.0)))
                        w3_mutcd_grid.setdefault(cell, []).append((x, y, code, lbl))
                        w3_mutcd_list.append((lon, lat, code, lbl))

    pa_counts: dict[str, int] = {}
    pa_added: dict[str, int] = {}
    upgraded_generic_signs = 0

    with open(pa_tmp, "w") as fout:
        with open(pa_path) as fin:
            for line in fin:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                at = str(p.get("asset_type") or "")
                # Idempotent: drop prior wave-3 additions if re-running
                if at in ("bus_shelter", "bollard", "railroad_crossing", "crossing_guard", "bike_share"):
                    continue
                if at == "bus_bench" and p.get("src") in ("InSite LA / StreetsLA BBP", "Mapillary v4 3D (Transit Gate)"):
                    continue
                coords = (feat.get("geometry") or {}).get("coordinates") or []
                if len(coords) >= 2:
                    lon, lat = float(coords[0]), float(coords[1])
                    if at == "bus_stop":
                        bus_stop_gate.force_add(lon, lat)
                    elif at == "bus_bench":
                        dedupe_bench.force_add(lon, lat)
                    elif at == "mutcd_sign":
                        dedupe_sign.force_add(lon, lat)
                        # Upgrade generic Mapillary SIGN to specific Wave-3 CA MUTCD code if within 15 ft
                        if p.get("code") == "SIGN" and w3_mutcd_grid:
                            x, y = lon * FT_PER_DEG_LON, lat * FT_PER_DEG_LAT
                            cx, cy = int(math.floor(x / 15.0)), int(math.floor(y / 15.0))
                            found = None
                            for dx in (-1, 0, 1):
                                for dy in (-1, 0, 1):
                                    for mx, my, mc, ml in w3_mutcd_grid.get((cx + dx, cy + dy), ()):
                                        if (x - mx) ** 2 + (y - my) ** 2 <= 225.0:
                                            found = (mc, ml)
                                            break
                                    if found:
                                        break
                                if found:
                                    break
                            if found:
                                p["code"], p["label"] = found[0], found[1][:20]
                                upgraded_generic_signs += 1
                                line = json.dumps(feat, separators=(",", ":")) + "\n"
                pa_counts[at] = pa_counts.get(at, 0) + 1
                fout.write(line)

        # InSite LA Active Bus Benches (6,093)
        p_ib = os.path.join(gap_dir, "insite_bus_benches_6k.jsonl")
        if os.path.exists(p_ib):
            with open(p_ib) as fin:
                for line in fin:
                    rec = parse_insite_bench(json.loads(line))
                    if not rec:
                        continue
                    lon, lat = rec["geometry"]["coordinates"]
                    if dedupe_bench.add(lon, lat):
                        fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                        pa_counts["bus_bench"] = pa_counts.get("bus_bench", 0) + 1
                        pa_added["insite_bus_bench"] = pa_added.get("insite_bus_bench", 0) + 1

        # Mapillary 3D Bus Benches gated <=120 ft of a confirmed bus stop
        for lon, lat in w3_benches:
            if bus_stop_gate.has_nearby(lon, lat) and dedupe_bench.add(lon, lat):
                fout.write(json.dumps({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {"asset_type": "bus_bench", "label": "BENCH", "src": "Mapillary v4 3D (Transit Gate)"},
                }, separators=(",", ":")) + "\n")
                pa_counts["bus_bench"] = pa_counts.get("bus_bench", 0) + 1
                pa_added["mly_bus_bench"] = pa_added.get("mly_bus_bench", 0) + 1

        # Mapillary 3D Bus Shelters gated <=120 ft of a confirmed bus stop
        for lon, lat in w3_shelters:
            if bus_stop_gate.has_nearby(lon, lat) and dedupe_shelter.add(lon, lat):
                fout.write(json.dumps({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {"asset_type": "bus_shelter", "label": "SHELTER", "src": "Mapillary v4 3D (Transit Gate)"},
                }, separators=(",", ":")) + "\n")
                pa_counts["bus_shelter"] = pa_counts.get("bus_shelter", 0) + 1
                pa_added["mly_bus_shelter"] = pa_added.get("mly_bus_shelter", 0) + 1

        # Mapillary 3D Quick-Build / Curb Protection Bollards
        for lon, lat in w3_bollards:
            if dedupe_bollard.add(lon, lat):
                fout.write(json.dumps({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {"asset_type": "bollard", "label": "BOLLARD", "src": "Mapillary v4 3D"},
                }, separators=(",", ":")) + "\n")
                pa_counts["bollard"] = pa_counts.get("bollard", 0) + 1
                pa_added["mly_bollard"] = pa_added.get("mly_bollard", 0) + 1

        # LADOT [176] Railroad Grade Crossings, [160] Crossing Guards, Metro Bike Share
        for fn, parser, grid, key in (
            ("ladot_railroad_crossings_176.jsonl", parse_railroad_crossing, dedupe_rr, "railroad_crossing"),
            ("ladot_crossing_guards_160.jsonl", parse_crossing_guard, dedupe_guard, "crossing_guard"),
            ("metro_bike_share_la.jsonl", parse_bike_share, dedupe_bshare, "bike_share"),
        ):
            fp = os.path.join(gap_dir, fn)
            if os.path.exists(fp):
                with open(fp) as fin:
                    for line in fin:
                        rec = parser(json.loads(line))
                        if not rec:
                            continue
                        lon, lat = rec["geometry"]["coordinates"]
                        if grid.add(lon, lat):
                            fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                            pa_counts[key] = pa_counts.get(key, 0) + 1
                            pa_added[key] = pa_added.get(key, 0) + 1

        # Add remaining distinct Wave-3 specific MUTCD signs not already within 12 ft
        for lon, lat, code, lbl in w3_mutcd_list:
            if dedupe_sign.add(lon, lat):
                fout.write(json.dumps({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {"asset_type": "mutcd_sign", "code": code, "label": lbl[:20], "src": "Mapillary v4 3D"},
                }, separators=(",", ":")) + "\n")
                pa_counts["mutcd_sign"] = pa_counts.get("mutcd_sign", 0) + 1
                pa_added["w3_mutcd_sign"] = pa_added.get("w3_mutcd_sign", 0) + 1

    os.replace(pa_tmp, pa_path)
    pa_added["upgraded_generic_to_mutcd"] = upgraded_generic_signs
    print(f"[Wave3 Physical Assets] {sum(pa_counts.values()):,} total | added={pa_added} in {time.time()-t_pa:.1f}s", flush=True)
    pa_pm = run_tippecanoe(pa_path, os.path.join(base_dir, "citywide_physical_assets.pmtiles"), "physical_assets", minzoom=15, maxzoom=16)
    stats["physical_assets"] = {
        "total": sum(pa_counts.values()),
        "by_type": dict(sorted(pa_counts.items(), key=lambda x: -x[1])),
        "added": pa_added,
        "pmtiles": pa_pm,
    }

    # -----------------------------------------------------------------------
    # 2. Roadway Striping Closure + Slow Streets + Tangent-Snapped MUTCD Arrows
    # -----------------------------------------------------------------------
    t_pm = time.time()
    pm_path = os.path.join(gdir, "pavement_markings.geojsonl")
    pm_tmp = os.path.join(gdir, "pavement_markings_v3.geojsonl")

    # Build fast 45-ft roadway tangent spatial index from la-citywide-arterial-segments.geojson
    road_tangent_grid: dict[tuple[int, int], list[tuple[float, float, float]]] = {}
    seg_feats = []
    if os.path.exists(segments_geojson):
        with open(segments_geojson) as f:
            seg_feats = json.load(f).get("features") or []
        for sf in seg_feats:
            g = sf.get("geometry") or {}
            coords = g["coordinates"] if g.get("type") == "LineString" else (g["coordinates"][0] if g.get("type") == "MultiLineString" and g.get("coordinates") else [])
            for i in range(len(coords) - 1):
                p0, p1 = coords[i], coords[i + 1]
                brg = _line_bearing_deg(p0, p1)
                mx = 0.5 * (p0[0] + p1[0]) * FT_PER_DEG_LON
                my = 0.5 * (p0[1] + p1[1]) * FT_PER_DEG_LAT
                cell = (int(math.floor(mx / 45.0)), int(math.floor(my / 45.0)))
                road_tangent_grid.setdefault(cell, []).append((mx, my, brg))

    def _nearest_road_bearing(lon: float, lat: float) -> float | None:
        x, y = lon * FT_PER_DEG_LON, lat * FT_PER_DEG_LAT
        cx, cy = int(math.floor(x / 45.0)), int(math.floor(y / 45.0))
        best_d2 = 45.0 * 45.0
        best_b = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for rx, ry, brg in road_tangent_grid.get((cx + dx, cy + dy), ()):
                    d2 = (x - rx) ** 2 + (y - ry) ** 2
                    if d2 < best_d2:
                        best_d2 = d2
                        best_b = brg
        return best_b

    dy_cells: set[tuple[int, int]] = set()
    pm_counts: dict[str, int] = {}
    pm_added: dict[str, int] = {}

    with open(pm_tmp, "w") as fout:
        with open(pm_path) as fin:
            for line in fin:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                k = str(p.get("kind") or "")
                prov = str(p.get("provenance") or "")
                # Idempotent: drop prior wave-3 additions & re-emit tangent-snapped MUTCD arrows cleanly
                if k in ("slow_street", "mutcd_arrow") or prov == "reconstructed_collector_and_wide_local_40ft":
                    continue
                if k == "double_yellow":
                    g = feat["geometry"]
                    lns = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
                    for ln in lns:
                        for pt in ln:
                            dy_cells.add((int(pt[0] * FT_PER_DEG_LON / 30.0), int(pt[1] * FT_PER_DEG_LAT / 30.0)))
                pm_counts[k] = pm_counts.get(k, 0) + 1
                fout.write(line)

        # 2a. Reconstruct double-yellow on remaining unstriped Arterial, Collector, and wide >=40 ft Local segments
        added_dy_mi = 0.0
        for sf in seg_feats:
            p = sf.get("properties") or {}
            fc = str(p.get("functional_class") or "")
            w = float(p.get("curb_width_ft") or 0.0)
            if not (fc in ("Arterial", "State Surface Arterial", "Collector") or (fc == "Local" and w >= 40.0)):
                continue
            g = sf.get("geometry") or {}
            coords = g["coordinates"] if g.get("type") == "LineString" else (g["coordinates"][0] if g.get("type") == "MultiLineString" and g.get("coordinates") else [])
            if len(coords) < 2:
                continue
            mid = coords[len(coords) // 2]
            cx, cy = int(mid[0] * FT_PER_DEG_LON / 30.0), int(mid[1] * FT_PER_DEG_LAT / 30.0)
            if any((cx + dx, cy + dy) in dy_cells for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                continue
            pair = offset_double_yellow_wgs84(coords, 0.5)
            if not pair:
                continue
            fout.write(json.dumps({
                "type": "Feature",
                "geometry": {"type": "MultiLineString", "coordinates": pair},
                "properties": {
                    "kind": "double_yellow",
                    "functional_class": fc,
                    "provenance": "reconstructed_collector_and_wide_local_40ft",
                },
            }, separators=(",", ":")) + "\n")
            pm_counts["double_yellow"] = pm_counts.get("double_yellow", 0) + 1
            pm_added["double_yellow_closure"] = pm_added.get("double_yellow_closure", 0) + 1
            added_dy_mi += float(p.get("length_mi") or 0.0)
            for pt in coords:
                dy_cells.add((int(pt[0] * FT_PER_DEG_LON / 30.0), int(pt[1] * FT_PER_DEG_LAT / 30.0)))

        # 2b. Add LADOT Implemented Slow Streets (173 corridors)
        p_ss = os.path.join(gap_dir, "ladot_slow_streets.jsonl")
        if os.path.exists(p_ss):
            with open(p_ss) as fin:
                for line in fin:
                    rec = parse_slow_street(json.loads(line))
                    if rec:
                        fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                        pm_counts["slow_street"] = pm_counts.get("slow_street", 0) + 1
                        pm_added["slow_street"] = pm_added.get("slow_street", 0) + 1

        # 2c. Re-emit all CA MUTCD Fig 3B-21(CA) arrow contours snapped cleanly to nearest roadway tangent!
        dedupe_arrow = SpatialDedupeGrid(12.0)
        snapped_count = 0
        p_mly1 = os.path.join(gap_dir, "mly_3d_poles_signals_arrows.jsonl")
        if os.path.exists(p_mly1):
            with open(p_mly1) as fin:
                for line in fin:
                    r = json.loads(line)
                    if r["v"] not in MLY_ARROW_KIND:
                        continue
                    lon, lat = float(r["lon"]), float(r["lat"])
                    if not in_la_bounds(lon, lat) or not dedupe_arrow.add(lon, lat):
                        continue
                    hdg = float(r.get("dir") or 0.0)
                    rb = _nearest_road_bearing(lon, lat)
                    if rb is not None:
                        hdg = snap_heading_to_road_tangent(hdg, rb)
                        snapped_count += 1
                    ring, akind, src = mutcd_arrow_wgs84_polygon(lon, lat, r["v"], hdg)
                    if not ring or not src:
                        continue
                    fout.write(json.dumps({
                        "type": "Feature",
                        "geometry": {"type": "Polygon", "coordinates": [ring]},
                        "properties": {
                            "kind": "mutcd_arrow",
                            "arrow_kind": akind,
                            "symbol": src["id"],
                            "standard": src["figure"],
                            "tangent_snapped": rb is not None,
                            "provenance": "mapillary_3d_caltrans_a24a_contour",
                        },
                    }, separators=(",", ":")) + "\n")
                    pm_counts["mutcd_arrow"] = pm_counts.get("mutcd_arrow", 0) + 1

    os.replace(pm_tmp, pm_path)
    pm_added["added_dy_clm"] = round(added_dy_mi, 2)
    pm_added["arrows_tangent_snapped"] = snapped_count
    print(f"[Wave3 Pavement Markings] {sum(pm_counts.values()):,} total | added={pm_added} in {time.time()-t_pm:.1f}s", flush=True)
    pm_pm = run_tippecanoe(pm_path, os.path.join(base_dir, "pavement_markings.pmtiles"), "pavement_markings", minzoom=14, maxzoom=16)
    stats["pavement_markings"] = {
        "total": sum(pm_counts.values()),
        "by_kind": dict(sorted(pm_counts.items(), key=lambda x: -x[1])),
        "added": pm_added,
        "pmtiles": pm_pm,
    }
    stats["elapsed_s"] = round(time.time() - t0, 1)
    with open(os.path.join(base_dir, "wave3_closure_summary.json"), "w") as f:
        json.dump(stats, f, indent=2)
    print(f"\n=== WAVE 3 PARITY CLOSURE COMPLETE IN {stats['elapsed_s']}s ===", flush=True)
    return stats


if __name__ == "__main__":
    build_wave3_closure_layers()
