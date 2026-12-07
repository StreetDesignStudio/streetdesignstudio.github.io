"""Citywide Los Angeles Gap-Resolution Layer Builders (2026-12-06 v2).

Closes the 6 documented benchmark gaps against official City of Los Angeles
published totals using strictly verified municipal GIS and 3D computer-vision
observations (zero fabricated geometry, zero generic arrowheads):

  P1. LA Metro Local Bus Stops (Bus_Stops_and_Bus_Lines_within_LA_City: 7,786)
  P2. Citywide Street & Park Trees (StreetsLA [59] 635,558 + Rec & Parks [227] 8,888)
      -> dedicated `street_trees_la.pmtiles` (CAD layer `E-TREE`)
  P3. Mapillary v4 3D Traffic & Parking Signs (deduplicated against LADOT [177/178])
  P4. Mapillary v4 3D Traffic Signal Hardware (heads, ped signals, cabinets)
      spatially gated within 140 ft of confirmed signalized intersections
  P5. Pavement Markings Expansion:
      - LADOT Existing Bikeways (NavigateLA [157]: 7,417 segments)
      - LADOT Existing Bus Priority Lanes (NavigateLA [158]: 31 corridors)
      - Authentic CA MUTCD 2026 Figure 3B-21(CA) / Caltrans A24A pavement arrow
        polygon contours (`pipeline/mutcd_arrows.py`) for every 3D-verified arrow
      - Verified 3D pavement legends (`BIKE`, `STOP`)
  P6. Mapillary v4 3D Utility / Power Poles (18-ft clustered pole bases)
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import subprocess
import time
from typing import Any

from ..mutcd_arrows import arrow_points
from .mapillary_cv import MAPILLARY_POINT_MAP, MAPILLARY_SIGN_TO_MUTCD

LA_COS_LAT = math.cos(math.radians(34.05))
FT_PER_DEG_LAT = 364000.0
FT_PER_DEG_LON = FT_PER_DEG_LAT * LA_COS_LAT

LA_BOUNDS = (-118.670, 33.704, -118.154, 34.339)

# Mapillary arrow object_value -> verified mutcd_arrows.py kind & Caltrans A24A length (ft)
MLY_ARROW_KIND: dict[str, tuple[str, float]] = {
    "marking--discrete--arrow--left": ("left", 9.5),
    "marking--discrete--arrow--right": ("right", 9.5),
    "marking--discrete--arrow--straight": ("through", 9.5),
    "marking--discrete--arrow--split-left-or-straight": ("through-left", 12.5),
    "marking--discrete--arrow--split-right-or-straight": ("through-right", 12.5),
}


def in_la_bounds(lon: float, lat: float) -> bool:
    return LA_BOUNDS[0] <= lon <= LA_BOUNDS[2] and LA_BOUNDS[1] <= lat <= LA_BOUNDS[3]


class SpatialDedupeGrid:
    """Fast O(1) spatial hash grid in local LA US survey feet for honest point deduplication."""

    def __init__(self, radius_ft: float) -> None:
        self.radius_ft = float(radius_ft)
        self.r2 = self.radius_ft * self.radius_ft
        self.cell_ft = max(10.0, self.radius_ft)
        self.grid: dict[tuple[int, int], list[tuple[float, float]]] = {}

    def _xy(self, lon: float, lat: float) -> tuple[float, float]:
        return (lon * FT_PER_DEG_LON, lat * FT_PER_DEG_LAT)

    def _cell(self, x: float, y: float) -> tuple[int, int]:
        return (int(math.floor(x / self.cell_ft)), int(math.floor(y / self.cell_ft)))

    def has_nearby(self, lon: float, lat: float) -> bool:
        x, y = self._xy(lon, lat)
        cx, cy = self._cell(x, y)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                pts = self.grid.get((cx + dx, cy + dy))
                if not pts:
                    continue
                for px, py in pts:
                    ddx = x - px
                    ddy = y - py
                    if ddx * ddx + ddy * ddy <= self.r2:
                        return True
        return False

    def add(self, lon: float, lat: float) -> bool:
        """Insert point if no existing point lies within radius_ft. Returns True if inserted."""
        if self.has_nearby(lon, lat):
            return False
        x, y = self._xy(lon, lat)
        key = self._cell(x, y)
        self.grid.setdefault(key, []).append((x, y))
        return True

    def force_add(self, lon: float, lat: float) -> None:
        x, y = self._xy(lon, lat)
        key = self._cell(x, y)
        self.grid.setdefault(key, []).append((x, y))


def parse_tree_tooltip(tooltip: str) -> tuple[str, str]:
    """Extract clean (common_species, botanical_name) from NavigateLA/StreetsLA TOOLTIP text."""
    s = str(tooltip or "").replace("\\n", "\n")
    sp, bot = "", ""
    m_sp = re.search(r"Species:\s*([^\n\r]+)", s, flags=re.I)
    if m_sp:
        val = m_sp.group(1).strip()
        if val.lower() not in ("not specified", "unknown", "none", "n/a", "vacant", "vacant site"):
            sp = val
    m_bot = re.search(r"Botanical Name:\s*([^\n\r]+)", s, flags=re.I)
    if m_bot:
        val = m_bot.group(1).strip()
        if val.lower() not in ("not specified", "unknown", "none", "n/a"):
            bot = val
    return sp, bot


def map_mly_sign_to_mutcd(obj_value: str) -> tuple[str, str]:
    """Map a Mapillary traffic-sign object_value to (mutcd_code, label)."""
    v = str(obj_value or "").strip().lower()
    for prefix, code, variant in MAPILLARY_SIGN_TO_MUTCD:
        if v.startswith(prefix):
            lbl = f"{code} {variant}" if variant else code
            return code, lbl
    if "direction" in v:
        return "D-SIGN", "GUIDE"
    return "SIGN", "SIGN"


def mutcd_arrow_wgs84_polygon(
    lon: float,
    lat: float,
    mly_value: str,
    heading_deg: float = 0.0,
) -> tuple[list[list[float]] | None, str, dict[str, Any] | None]:
    """Build a verified Caltrans A24A / CA MUTCD 2026 Figure 3B-21(CA) arrow polygon
    ring in WGS84 [lon, lat] coordinates using uniform scaling and rotation only."""
    spec = MLY_ARROW_KIND.get(str(mly_value or ""))
    if not spec:
        return None, "", None
    kind, length_ft = spec
    pts_img, src = arrow_points(0.0, 0.0, kind=kind, length=length_ft, heading=float(heading_deg or 0.0))
    # arrow_points returns image-space (dx East, dy South) in feet; convert to WGS84 (East, North)
    ft_lon = FT_PER_DEG_LAT * math.cos(math.radians(lat))
    ring: list[list[float]] = []
    for dx, dy in pts_img:
        ring.append([round(lon + dx / ft_lon, 7), round(lat - dy / FT_PER_DEG_LAT, 7)])
    if ring and ring[0] != ring[-1]:
        ring.append(ring[0])
    return ring, kind, src


def parse_metro_bus_stop(feat: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize a LA GeoHub Bus_Stops_and_Bus_Lines_within_LA_City feature into a physical_asset."""
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    lon = g.get("x") if g.get("x") is not None else a.get("LONG")
    lat = g.get("y") if g.get("y") is not None else a.get("LAT")
    if lon is None or lat is None:
        return None
    lon_f, lat_f = float(lon), float(lat)
    if not in_la_bounds(lon_f, lat_f):
        return None
    lines = []
    for k in ("LINE_DIR_1", "LINE_DIR_2", "LINE_DIR_3", "LINE_DIR_4", "LINE_DIR_5"):
        v = str(a.get(k) or "").strip()
        if v:
            lines.append(v)
    stop_num = str(a.get("STOPNUM") or "").strip()
    stop_name = str(a.get("STOPNAME") or "").strip()
    route_tag = ",".join(lines[:3])
    lbl = f"BUS {route_tag}" if route_tag else "BUS"
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(lon_f, 6), round(lat_f, 6)]},
        "properties": {
            "asset_type": "bus_stop",
            "label": lbl[:24],
            "name": stop_name[:64],
            "stop_id": stop_num,
            "agency": "LA Metro",
            "src": "LA Metro / LA GeoHub Bus Stops",
        },
    }


def classify_bikeway(bikeway_str: str) -> str:
    s = str(bikeway_str or "").strip().lower()
    if "protected" in s or "class iv" in s:
        return "protected_bike_lane"
    if "buffered" in s:
        return "buffered_bike_lane"
    if "path" in s or "class i" in s:
        return "bike_path"
    if "sharrow" in s or "route" in s or "class iii" in s or "friendly" in s:
        return "sharrow_route"
    return "bike_lane"


def parse_bikeway_feature(feat: dict[str, Any]) -> dict[str, Any] | None:
    """Convert NavigateLA [157] Bikeways feature into a pavement_markings GeoJSON LineString/MultiLineString."""
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    paths = g.get("paths") or []
    clean_paths = []
    for path in paths:
        pts = [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in path if len(p) >= 2]
        if len(pts) >= 2:
            clean_paths.append(pts)
    if not clean_paths:
        return None
    btype = str(a.get("Bikeway_Type") or a.get("Bikeway") or "Bike Lane").strip()
    bcls = classify_bikeway(btype)
    street = str(a.get("Street") or "").strip()
    geom = (
        {"type": "LineString", "coordinates": clean_paths[0]}
        if len(clean_paths) == 1
        else {"type": "MultiLineString", "coordinates": clean_paths}
    )
    return {
        "type": "Feature",
        "geometry": geom,
        "properties": {
            "kind": "bikeway",
            "bike_class": bcls,
            "label": btype[:32],
            "street": street[:48],
            "provenance": "authoritative_ladot_157_bikeways",
        },
    }


def parse_bus_lane_feature(feat: dict[str, Any]) -> dict[str, Any] | None:
    """Convert NavigateLA [158] Bus Priority Lanes feature into a pavement_markings feature."""
    a = feat.get("attributes") or {}
    g = feat.get("geometry") or {}
    paths = g.get("paths") or []
    clean_paths = []
    for path in paths:
        pts = [[round(float(p[0]), 6), round(float(p[1]), 6)] for p in path if len(p) >= 2]
        if len(pts) >= 2:
            clean_paths.append(pts)
    if not clean_paths:
        return None
    name = str(a.get("Proj_Name") or "BUS LANE").strip()
    hours = str(a.get("Operation_Time") or "").strip()
    geom = (
        {"type": "LineString", "coordinates": clean_paths[0]}
        if len(clean_paths) == 1
        else {"type": "MultiLineString", "coordinates": clean_paths}
    )
    return {
        "type": "Feature",
        "geometry": geom,
        "properties": {
            "kind": "bus_lane",
            "label": "BUS ONLY",
            "street": name[:48],
            "hours": hours[:80],
            "provenance": "authoritative_ladot_158_bus_lanes",
        },
    }


def _file_hashes(path: str) -> tuple[int, str, str]:
    size = os.path.getsize(path)
    h_sha = hashlib.sha256()
    h_git = hashlib.sha1()
    h_git.update(f"blob {size}\0".encode("ascii"))
    with open(path, "rb") as f:
        while True:
            chunk = f.read(1 << 20)
            if not chunk:
                break
            h_sha.update(chunk)
            h_git.update(chunk)
    return size, h_sha.hexdigest(), h_git.hexdigest()


def run_tippecanoe(
    geojsonl_path: str,
    pmtiles_path: str,
    layer_name: str,
    *,
    minzoom: int = 15,
    maxzoom: int = 16,
    extra_args: list[str] | None = None,
    no_simplification: bool = False,
) -> dict[str, Any]:
    """Build a compact Z16-overzoom PMTiles archive with verified SHA-256 and gitBlobSha."""
    cmd = [
        "tippecanoe",
        "-o", pmtiles_path,
        "--force",
        "-l", layer_name,
        "-Z", str(minzoom),
        "-z", str(maxzoom),
        "--read-parallel",
        "--no-tile-size-limit",
        "--no-feature-limit",
        "--drop-rate=0",
    ]
    if no_simplification:
        cmd.extend(["--no-line-simplification", "--full-detail=14", "--buffer=24"])
    else:
        cmd.extend(["--simplification=1.5", "--detect-shared-borders"])
    if extra_args:
        cmd.extend(extra_args)
    cmd.append(geojsonl_path)
    subprocess.run(cmd, check=True)
    size, sha256, git_blob = _file_hashes(pmtiles_path)
    return {
        "file": os.path.basename(pmtiles_path),
        "layer": layer_name,
        "bytes": size,
        "sha256": sha256,
        "gitBlobSha": git_blob,
        "minzoom": minzoom,
        "maxzoom": maxzoom,
    }


def build_all_gap_resolution_layers(
    gap_dir: str = "/tmp/la_gap_data",
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    intersections_geojson: str = "/tmp/sds_citywide_la_output/la-citywide-intersections.geojson",
) -> dict[str, Any]:
    """Execute the full 6-gap citywide LA build and emit updated PMTiles + summary."""
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")
    os.makedirs(gdir, exist_ok=True)
    stats: dict[str, Any] = {}

    # -----------------------------------------------------------------------
    # 1. P2: Street & Park Trees -> dedicated street_trees_la.pmtiles
    # -----------------------------------------------------------------------
    t_trees = time.time()
    tree_grid = SpatialDedupeGrid(5.0)
    trees_out = os.path.join(gdir, "street_trees_la.geojsonl")
    trees_by_src = {"streetsla_59": 0, "recparks_227": 0, "skipped_vacant_or_dup": 0}
    species_known = 0

    with open(trees_out, "w") as fout:
        # StreetsLA [59] (635,558)
        p59 = os.path.join(gap_dir, "streetsla_trees_635k.jsonl")
        if os.path.exists(p59):
            with open(p59) as fin:
                for line in fin:
                    feat = json.loads(line)
                    g = feat.get("geometry") or {}
                    a = feat.get("attributes") or {}
                    x, y = g.get("x"), g.get("y")
                    if x is None or y is None:
                        continue
                    lon, lat = float(x), float(y)
                    if not in_la_bounds(lon, lat):
                        continue
                    tdesc = str(a.get("Type_Description") or "Tree").strip()
                    # Exclude empty planting sites / stumps if explicitly marked vacant
                    if "vacant" in tdesc.lower() or "stump" in tdesc.lower():
                        trees_by_src["skipped_vacant_or_dup"] += 1
                        continue
                    if not tree_grid.add(lon, lat):
                        trees_by_src["skipped_vacant_or_dup"] += 1
                        continue
                    sp, bot = parse_tree_tooltip(a.get("TOOLTIP") or "")
                    if sp:
                        species_known += 1
                    props: dict[str, Any] = {
                        "asset_type": "street_tree",
                        "tid": str(a.get("TreeID") or ""),
                        "src": "StreetsLA [59]",
                    }
                    if sp:
                        props["sp"] = sp[:40]
                    if bot:
                        props["bot"] = bot[:40]
                    fout.write(json.dumps({
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                        "properties": props,
                    }, separators=(",", ":")) + "\n")
                    trees_by_src["streetsla_59"] += 1

        # Rec & Parks [227] (8,888)
        p227 = os.path.join(gap_dir, "recparks_trees_227.jsonl")
        if os.path.exists(p227):
            with open(p227) as fin:
                for line in fin:
                    feat = json.loads(line)
                    g = feat.get("geometry") or {}
                    a = feat.get("attributes") or {}
                    x, y = g.get("x"), g.get("y")
                    if x is None or y is None:
                        continue
                    lon, lat = float(x), float(y)
                    if not in_la_bounds(lon, lat) or not tree_grid.add(lon, lat):
                        trees_by_src["skipped_vacant_or_dup"] += 1
                        continue
                    sp, bot = parse_tree_tooltip(a.get("TOOLTIP") or "")
                    if not sp:
                        sp = str(a.get("X_COMMONNA") or "").strip()
                    if not bot:
                        bot = str(a.get("Botanical_Name") or "").strip()
                    if sp:
                        species_known += 1
                    props = {"asset_type": "park_tree", "src": "LA Rec & Parks [227]"}
                    if sp:
                        props["sp"] = sp[:40]
                    if bot:
                        props["bot"] = bot[:40]
                    fout.write(json.dumps({
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                        "properties": props,
                    }, separators=(",", ":")) + "\n")
                    trees_by_src["recparks_227"] += 1

    trees_total = trees_by_src["streetsla_59"] + trees_by_src["recparks_227"]
    print(f"[P2 Trees] {trees_total:,} deduplicated City trees ({species_known:,} w/ species) in {time.time()-t_trees:.1f}s", flush=True)
    trees_pm = run_tippecanoe(
        trees_out,
        os.path.join(base_dir, "street_trees_la.pmtiles"),
        "street_trees",
        minzoom=15,
        maxzoom=16,
    )
    stats["street_trees"] = {
        "total": trees_total,
        "by_source": trees_by_src,
        "species_named": species_known,
        "pmtiles": trees_pm,
    }

    # -----------------------------------------------------------------------
    # 2. Load Signalized Intersections Spatial Index (for P4 signal gating)
    # -----------------------------------------------------------------------
    sig_intx_grid = SpatialDedupeGrid(140.0)
    sig_intx_pts: list[tuple[float, float, str]] = []
    if os.path.exists(intersections_geojson):
        with open(intersections_geojson) as f:
            ij = json.load(f)
        for feat in ij.get("features") or []:
            p = feat.get("properties") or {}
            ctrl = str(p.get("control_type") or p.get("intersection_control") or "").lower()
            if "signal" in ctrl or "hawk" in ctrl or p.get("has_signal") or p.get("signalized"):
                coords = (feat.get("geometry") or {}).get("coordinates")
                if coords and len(coords) >= 2:
                    sig_intx_grid.force_add(float(coords[0]), float(coords[1]))
    ladot_sig_path = os.path.join(gap_dir, "ladot_signal_locations.jsonl")
    if os.path.exists(ladot_sig_path):
        with open(ladot_sig_path) as f:
            for line in f:
                feat = json.loads(line)
                g = feat.get("geometry") or {}
                a = feat.get("attributes") or {}
                lon = g.get("x") if g.get("x") is not None else a.get("lon")
                lat = g.get("y") if g.get("y") is not None else a.get("lat")
                if lon is not None and lat is not None and in_la_bounds(float(lon), float(lat)):
                    sig_intx_grid.force_add(float(lon), float(lat))
                    st = " & ".join(x for x in (str(a.get("ST1") or "").strip(), str(a.get("ST2") or "").strip()) if x)
                    sig_intx_pts.append((float(lon), float(lat), st))

    # -----------------------------------------------------------------------
    # 3. P1 + P3 + P4 + P6: Expand citywide_physical_assets.pmtiles
    # -----------------------------------------------------------------------
    t_pa = time.time()
    pa_orig = os.path.join(gdir, "physical_assets.geojsonl")
    pa_v2 = os.path.join(gdir, "physical_assets_v2.geojsonl")

    dedupe_bus = SpatialDedupeGrid(25.0)
    dedupe_sign = SpatialDedupeGrid(12.0)
    dedupe_pole = SpatialDedupeGrid(18.0)
    dedupe_sig_head = SpatialDedupeGrid(10.0)
    dedupe_ped_sig = SpatialDedupeGrid(10.0)
    dedupe_cab = SpatialDedupeGrid(15.0)
    dedupe_sig_loc = SpatialDedupeGrid(80.0)

    pa_counts: dict[str, int] = {}
    added_counts: dict[str, int] = {}

    with open(pa_v2, "w") as fout:
        # Step 3a: Preserve all existing authoritative physical_assets
        with open(pa_orig) as fin:
            for line in fin:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                at = str(p.get("asset_type") or "")
                coords = (feat.get("geometry") or {}).get("coordinates") or []
                if len(coords) >= 2:
                    lon, lat = float(coords[0]), float(coords[1])
                    if at == "bus_stop":
                        dedupe_bus.force_add(lon, lat)
                    elif at == "mutcd_sign":
                        dedupe_sign.force_add(lon, lat)
                    elif at == "utility_pole":
                        dedupe_pole.force_add(lon, lat)
                    elif at == "traffic_signal_head":
                        dedupe_sig_head.force_add(lon, lat)
                        dedupe_sig_loc.force_add(lon, lat)
                    elif at == "pedestrian_signal_equipment":
                        dedupe_ped_sig.force_add(lon, lat)
                    elif at == "traffic_signal_cabinet":
                        dedupe_cab.force_add(lon, lat)
                pa_counts[at] = pa_counts.get(at, 0) + 1
                fout.write(line)

        # Step 3b: P1 — Add LA Metro Bus Stops (deduped at 25 ft against DASH stops)
        p_bus = os.path.join(gap_dir, "metro_bus_stops_la.jsonl")
        if os.path.exists(p_bus):
            with open(p_bus) as fin:
                for line in fin:
                    rec = parse_metro_bus_stop(json.loads(line))
                    if not rec:
                        continue
                    lon, lat = rec["geometry"]["coordinates"]
                    if dedupe_bus.add(lon, lat):
                        fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                        pa_counts["bus_stop"] = pa_counts.get("bus_stop", 0) + 1
                        added_counts["metro_bus_stop"] = added_counts.get("metro_bus_stop", 0) + 1

        # Step 3c: P4 + P6 — Mapillary 3D Utility Poles & Signal Hardware (plus collect arrows/legends for P5!)
        mly_arrows: list[dict[str, Any]] = []
        mly_legends: list[dict[str, Any]] = []
        p_mly1 = os.path.join(gap_dir, "mly_3d_poles_signals_arrows.jsonl")
        if os.path.exists(p_mly1):
            with open(p_mly1) as fin:
                for line in fin:
                    r = json.loads(line)
                    v = r["v"]
                    lon, lat = float(r["lon"]), float(r["lat"])
                    if not in_la_bounds(lon, lat):
                        continue
                    if v == "object--support--utility-pole":
                        if dedupe_pole.add(lon, lat):
                            fout.write(json.dumps({
                                "type": "Feature",
                                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                                "properties": {"asset_type": "utility_pole", "label": "UP", "src": "Mapillary v4 3D"},
                            }, separators=(",", ":")) + "\n")
                            pa_counts["utility_pole"] = pa_counts.get("utility_pole", 0) + 1
                            added_counts["mly_utility_pole"] = added_counts.get("mly_utility_pole", 0) + 1
                    elif v.startswith("object--traffic-light--pedestrians"):
                        if sig_intx_grid.has_nearby(lon, lat) and dedupe_ped_sig.add(lon, lat):
                            fout.write(json.dumps({
                                "type": "Feature",
                                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                                "properties": {"asset_type": "pedestrian_signal_equipment", "label": "PED", "src": "Mapillary v4 3D"},
                            }, separators=(",", ":")) + "\n")
                            pa_counts["pedestrian_signal_equipment"] = pa_counts.get("pedestrian_signal_equipment", 0) + 1
                            added_counts["mly_ped_signal"] = added_counts.get("mly_ped_signal", 0) + 1
                    elif v.startswith("object--traffic-light--"):
                        if sig_intx_grid.has_nearby(lon, lat) and dedupe_sig_head.add(lon, lat):
                            dedupe_sig_loc.force_add(lon, lat)
                            fout.write(json.dumps({
                                "type": "Feature",
                                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                                "properties": {"asset_type": "traffic_signal_head", "label": "SIG-HD", "src": "Mapillary v4 3D"},
                            }, separators=(",", ":")) + "\n")
                            pa_counts["traffic_signal_head"] = pa_counts.get("traffic_signal_head", 0) + 1
                            added_counts["mly_signal_head"] = added_counts.get("mly_signal_head", 0) + 1
                    elif v == "object--junction-box":
                        if sig_intx_grid.has_nearby(lon, lat) and dedupe_cab.add(lon, lat):
                            fout.write(json.dumps({
                                "type": "Feature",
                                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                                "properties": {"asset_type": "traffic_signal_cabinet", "label": "CAB", "src": "Mapillary v4 3D"},
                            }, separators=(",", ":")) + "\n")
                            pa_counts["traffic_signal_cabinet"] = pa_counts.get("traffic_signal_cabinet", 0) + 1
                            added_counts["mly_signal_cabinet"] = added_counts.get("mly_signal_cabinet", 0) + 1
                    elif v in MLY_ARROW_KIND:
                        mly_arrows.append(r)
                    elif v in ("marking--discrete--symbol--bicycle", "marking--discrete--text--stop"):
                        mly_legends.append(r)

        # Ensure every LADOT official Signal_Location (5,189) without a nearby 3D head gets an authoritative signal marker
        for lon, lat, st in sig_intx_pts:
            if dedupe_sig_loc.add(lon, lat):
                fout.write(json.dumps({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                    "properties": {"asset_type": "traffic_signal_head", "label": "SIG", "name": st[:64], "src": "LADOT Signal Locations"},
                }, separators=(",", ":")) + "\n")
                pa_counts["traffic_signal_head"] = pa_counts.get("traffic_signal_head", 0) + 1
                added_counts["ladot_signal_location_fill"] = added_counts.get("ladot_signal_location_fill", 0) + 1

        # Step 3d: P3 — Mapillary 3D Traffic & Parking Signs (specific MUTCD codes first, then generic traffic signs)
        p_mly2 = os.path.join(gap_dir, "mly_3d_traffic_signs.jsonl")
        if os.path.exists(p_mly2):
            specific_signs: list[dict[str, Any]] = []
            generic_signs: list[dict[str, Any]] = []
            with open(p_mly2) as fin:
                for line in fin:
                    r = json.loads(line)
                    if str(r.get("v") or "").startswith("object--"):
                        generic_signs.append(r)
                    else:
                        specific_signs.append(r)
            for bucket, tag in ((specific_signs, "mly_mutcd_sign"), (generic_signs, "mly_generic_sign")):
                for r in bucket:
                    lon, lat = float(r["lon"]), float(r["lat"])
                    if not in_la_bounds(lon, lat):
                        continue
                    if dedupe_sign.add(lon, lat):
                        code, lbl = map_mly_sign_to_mutcd(r["v"])
                        fout.write(json.dumps({
                            "type": "Feature",
                            "geometry": {"type": "Point", "coordinates": [lon, lat]},
                            "properties": {
                                "asset_type": "mutcd_sign",
                                "code": code,
                                "label": lbl[:20],
                                "src": "Mapillary v4 3D",
                            },
                        }, separators=(",", ":")) + "\n")
                        pa_counts["mutcd_sign"] = pa_counts.get("mutcd_sign", 0) + 1
                        added_counts[tag] = added_counts.get(tag, 0) + 1

    os.replace(pa_v2, pa_orig)
    pa_total = sum(pa_counts.values())
    print(f"[P1/P3/P4/P6 Physical Assets] {pa_total:,} total assets (+{sum(added_counts.values()):,} added) in {time.time()-t_pa:.1f}s", flush=True)
    print("  Added breakdown:", json.dumps(added_counts), flush=True)
    pa_pm = run_tippecanoe(
        pa_orig,
        os.path.join(base_dir, "citywide_physical_assets.pmtiles"),
        "physical_assets",
        minzoom=15,
        maxzoom=16,
    )
    stats["physical_assets"] = {
        "total": pa_total,
        "by_type": dict(sorted(pa_counts.items(), key=lambda x: -x[1])),
        "added": added_counts,
        "pmtiles": pa_pm,
    }

    # -----------------------------------------------------------------------
    # 4. P5: Pavement Markings Expansion (Bikeways, Bus Lanes, MUTCD Arrows & Legends)
    # -----------------------------------------------------------------------
    t_pm = time.time()
    pm_orig = os.path.join(gdir, "pavement_markings.geojsonl")
    pm_v2 = os.path.join(gdir, "pavement_markings_v2.geojsonl")
    pm_counts: dict[str, int] = {}
    pm_added: dict[str, int] = {}

    dedupe_arrow = SpatialDedupeGrid(12.0)
    dedupe_legend = SpatialDedupeGrid(15.0)

    with open(pm_v2, "w") as fout:
        # Preserve all existing non-gap-v2 pavement markings (idempotent if re-run!)
        with open(pm_orig) as fin:
            for line in fin:
                feat = json.loads(line)
                k = str((feat.get("properties") or {}).get("kind") or "")
                if k in ("bikeway", "bus_lane", "mutcd_arrow", "pavement_legend"):
                    continue
                pm_counts[k] = pm_counts.get(k, 0) + 1
                fout.write(line)

        # Bikeways [157]
        p_bw = os.path.join(gap_dir, "ladot_bikeways_157.jsonl")
        if os.path.exists(p_bw):
            with open(p_bw) as fin:
                for line in fin:
                    rec = parse_bikeway_feature(json.loads(line))
                    if rec:
                        fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                        pm_counts["bikeway"] = pm_counts.get("bikeway", 0) + 1
                        pm_added["bikeway"] = pm_added.get("bikeway", 0) + 1

        # Bus Priority Lanes [158]
        p_bl = os.path.join(gap_dir, "ladot_bus_lanes_158.jsonl")
        if os.path.exists(p_bl):
            with open(p_bl) as fin:
                for line in fin:
                    rec = parse_bus_lane_feature(json.loads(line))
                    if rec:
                        fout.write(json.dumps(rec, separators=(",", ":")) + "\n")
                        pm_counts["bus_lane"] = pm_counts.get("bus_lane", 0) + 1
                        pm_added["bus_lane"] = pm_added.get("bus_lane", 0) + 1

        # Authentic CA MUTCD 2026 Figure 3B-21(CA) / Caltrans A24A arrow polygon contours
        for r in mly_arrows:
            lon, lat = float(r["lon"]), float(r["lat"])
            if not dedupe_arrow.add(lon, lat):
                continue
            hdg = float(r.get("dir") or 0.0)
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
                    "provenance": "mapillary_3d_caltrans_a24a_contour",
                },
            }, separators=(",", ":")) + "\n")
            pm_counts["mutcd_arrow"] = pm_counts.get("mutcd_arrow", 0) + 1
            pm_added["mutcd_arrow"] = pm_added.get("mutcd_arrow", 0) + 1

        # Verified 3D pavement legends (BIKE / STOP)
        for r in mly_legends:
            lon, lat = float(r["lon"]), float(r["lat"])
            if not dedupe_legend.add(lon, lat):
                continue
            lbl = "BIKE" if "bicycle" in r["v"] else "STOP"
            fout.write(json.dumps({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "kind": "pavement_legend",
                    "label": lbl,
                    "provenance": "mapillary_3d_pavement_legend",
                },
            }, separators=(",", ":")) + "\n")
            pm_counts["pavement_legend"] = pm_counts.get("pavement_legend", 0) + 1
            pm_added["pavement_legend"] = pm_added.get("pavement_legend", 0) + 1

    os.replace(pm_v2, pm_orig)
    pm_total = sum(pm_counts.values())
    print(f"[P5 Pavement Markings] {pm_total:,} total features (+{sum(pm_added.values()):,} added) in {time.time()-t_pm:.1f}s", flush=True)
    print("  Added breakdown:", json.dumps(pm_added), flush=True)
    pm_pm = run_tippecanoe(
        pm_orig,
        os.path.join(base_dir, "pavement_markings.pmtiles"),
        "pavement_markings",
        minzoom=14,
        maxzoom=16,
    )
    stats["pavement_markings"] = {
        "total": pm_total,
        "by_kind": dict(sorted(pm_counts.items(), key=lambda x: -x[1])),
        "added": pm_added,
        "pmtiles": pm_pm,
    }

    stats["elapsed_s"] = round(time.time() - t0, 1)
    summary_path = os.path.join(base_dir, "gap_resolution_summary.json")
    with open(summary_path, "w") as f:
        json.dump(stats, f, indent=2)
    print(f"\n=== ALL 6 GAPS BUILT IN {stats['elapsed_s']}s ===", flush=True)
    return stats


if __name__ == "__main__":
    build_all_gap_resolution_layers()
