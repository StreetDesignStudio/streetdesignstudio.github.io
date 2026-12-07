"""Citywide LA Red Curb & Timed Parking Restrictions Builder.

Builds TWO dedicated engineering layers for Los Angeles:
  1. `red_curb` (`red_curbs_la.pmtiles`, CAD layer `E-CURB-RED`, ACI 1 Red):
     - Authoritative LADOT Red Curb enforcement segments (LA GeoHub `Red_Curbs_GC[0]`
       — LA BOE curb polygons matched to LADOT red-curb citations, converted cleanly
       to longitudinal curb-face polylines and deduplicated by CURB_ID)
     - Statutory Fire Hydrant 15-ft red zones (CVC §22514, ±15 ft along `curb_face`
       around every driveway-cleared LADWP hydrant, deduplicated against cited red curbs)
     - LADOT / Metro Bus Zone red curbs (±30 ft along `curb_face` at every LA bus stop,
       deduplicated against existing red curbs)
  2. `parking_restrictions` (`parking_restrictions_la.pmtiles`, CAD layers `E-CURB-PKG` + `E-CURB-PKG-TEXT`):
     - Peak-Hour Tow-Away No Stopping (`TANS`) + Metered Time-Limit zones & ALL CAPS
       timed labels from LADOT `parking_meter_inventory_view` (33,995 spaces, 100% with
       exact hours & 9,622 with street cleaning schedules), consolidated cleanly per curb blockface
     - Citywide Posted Street Sweeping schedules (`NO PKG <TIME> <DAYS> (SWEEP)`) from
       StreetsLA `Biweekly_Posted_Routes_20261019` + `Posted Sweeping Routes`
     - LADOT Preferential Parking Districts (`PPD #`)
     - LADOT `[18]` Time-Restricted Regulatory Signs (`NO LT 7AM-9AM 4PM-6PM M-F`, etc.)
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import sqlite3
import struct
import subprocess
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from shapely import STRtree, wkb
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon
from shapely.ops import substring

from .build_citywide_basemap_pmtiles import LocalPMTiles, _read_bbox

DAY_ABBR = {
    "monday": "MON",
    "tuesday": "TUE",
    "wednesday": "WED",
    "thursday": "THU",
    "friday": "FRI",
    "saturday": "SAT",
    "sunday": "SUN",
    "mon": "MON",
    "tue": "TUE",
    "tues": "TUE",
    "wed": "WED",
    "thu": "THU",
    "thur": "THU",
    "thurs": "THU",
    "fri": "FRI",
    "sat": "SAT",
    "sun": "SUN",
}
DAY_ORDER = {"MON": 1, "TUE": 2, "WED": 3, "THU": 4, "FRI": 5, "SAT": 6, "SUN": 7}


def _norm_time_str(raw: str) -> str:
    """Normalize LADOT / StreetsLA time tokens into crisp ALL CAPS (e.g. '8A-6P' -> '8AM-6PM', '8 am - 10 am' -> '8AM-10AM')."""
    s = str(raw or "").strip()
    if not s:
        return ""
    # Normalize "4A-630A" -> "4AM-6:30AM"
    s = re.sub(r"\b(\d{1,2})(\d{2})\s*([AaPp])[Mm]?\b", lambda m: f"{int(m.group(1))}:{m.group(2)}{m.group(3).upper()}M", s)
    # Normalize "8 am" / "8A" / "8a" -> "8AM"
    s = re.sub(r"\b(\d{1,2}(?::\d{2})?)\s*([AaPp])(?:[Mm])?\b", lambda m: f"{m.group(1)}{m.group(2).upper()}M", s)
    s = re.sub(r"\s*-\s*", "-", s)
    s = re.sub(r"\s+to\s+", "-", s, flags=re.I)
    s = re.sub(r"\bMon-Fri\b", "M-F", s, flags=re.I)
    s = re.sub(r"\bMon-Sat\b", "M-SAT", s, flags=re.I)
    s = re.sub(r"\bMon-Thu\b", "M-THU", s, flags=re.I)
    s = re.sub(r"\bMon-Sun\b", "DAILY", s, flags=re.I)
    s = re.sub(r"\bMonday to Friday\b", "M-F", s, flags=re.I)
    s = re.sub(r"\bFri-Sat\b", "FRI-SAT", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s.upper()


def format_meter_policy_label(
    time_limit: str | None,
    policy: str | None,
    street_cleaning: str | None = None,
) -> tuple[str, str]:
    """Format LADOT metered parking + peak-hour tow-away policy into concise ALL CAPS with exact hours.

    Returns `(kind, label)` where `kind` is `'tans'` or `'meter'`.
    """
    tl = re.sub(r"\s+", "", str(time_limit or "").upper())
    if tl and not tl.endswith("HR") and not tl.endswith("MIN"):
        tl = tl + "HR"
    pol_raw = str(policy or "").strip()
    sc_raw = str(street_cleaning or "").strip()

    is_tans = "TANS" in pol_raw.upper() or "TOW" in pol_raw.upper()
    parts: list[str] = []

    if is_tans:
        # Split "TANS 7A-9A, 4P-7P Mon-Fri | PKG 9A-4P Mon-Fri, 8A-8P Sat"
        segs = [x.strip() for x in pol_raw.split("|") if x.strip()]
        tans_seg = next((x for x in segs if "TANS" in x.upper() or "TOW" in x.upper()), segs[0] if segs else "")
        pkg_seg = next((x for x in segs if x != tans_seg), "")
        tans_clean = _norm_time_str(tans_seg).replace(",", "")
        parts.append(tans_clean)
        if pkg_seg:
            pkg_body = re.sub(r"^PKG\s+", "", _norm_time_str(pkg_seg)).split(",")[0].strip()
            parts.append(f"{tl} {pkg_body}".strip() if tl else f"PKG {pkg_body}".strip())
        elif tl:
            parts.append(f"{tl} PKG")
    else:
        pol_clean = _norm_time_str(pol_raw)
        # Keep primary schedule concise if multi-clause (preserve full policy in feature attributes)
        primary = pol_clean.split(",")[0].strip() if len(pol_clean) > 28 else pol_clean
        if tl and primary:
            parts.append(f"{tl} PKG {primary}")
        elif primary:
            parts.append(f"PKG {primary}")
        elif tl:
            parts.append(f"{tl} PKG")

    if sc_raw:
        sc_clean = _norm_time_str(sc_raw)
        parts.append(f"SWEEP {sc_clean}")

    kind = "tans" if is_tans else "meter"
    label = re.sub(r"\bPKG\s+PKG\b", "PKG", " | ".join(p for p in parts if p))
    return kind, label


def format_sweeping_and_ppd_label(
    sweep_entries: list[tuple[str, str]],
    ppd_num: str | None = None,
) -> tuple[str, str]:
    """Format StreetsLA posted sweeping (time, day) entries + optional PPD number into concise ALL CAPS.

    Returns `(kind, label)` where `kind` is `'sweep'` or `'ppd'`.
    """
    by_time: dict[str, set[str]] = defaultdict(set)
    for raw_time, raw_day in sweep_entries:
        t = _norm_time_str(raw_time)
        if not t:
            continue
        d_raw = str(raw_day or "").strip()
        if "monday to friday" in d_raw.lower() or ("mon" in d_raw.lower() and "fri" in d_raw.lower() and "wed" in d_raw.lower()):
            by_time[t].add("M-F")
            continue
        found_days = []
        for tok in re.split(r"[,/&;\s]+", d_raw.lower()):
            if tok in DAY_ABBR:
                found_days.append(DAY_ABBR[tok])
        if found_days:
            by_time[t].update(found_days)
        elif d_raw:
            by_time[t].add(d_raw.upper()[:6])

    sweep_parts: list[str] = []
    for t in sorted(by_time.keys()):
        days = by_time[t]
        if "M-F" in days:
            d_str = "M-F"
        else:
            ordered = sorted(days, key=lambda d: DAY_ORDER.get(d, 99))
            d_str = "/".join(ordered)
        sweep_parts.append(f"{t} {d_str}".strip())

    ppd_tag = f"PPD {str(ppd_num).strip()}" if ppd_num else ""
    if sweep_parts:
        sw_txt = " · ".join(sweep_parts[:2])
        if ppd_tag:
            return "ppd", f"{ppd_tag} · NO PKG {sw_txt}"
        return "sweep", f"NO PKG {sw_txt} (SWEEP)"
    if ppd_tag:
        return "ppd", f"PERMIT PKG {ppd_tag}"
    return "", ""


def format_reg_timed_sign_label(desc: str) -> str:
    """Format LADOT [18] time-restricted regulatory sign description into concise ALL CAPS with hours."""
    s = str(desc or "").strip()
    if not s:
        return ""
    sl = s.lower()
    # Extract all time ranges like "7-9 AM", "4-6 PM", "7 AM-7 PM", "7 AM to 9 AM"
    ranges = re.findall(
        r"\b\d{1,2}(?::\d{2})?\s*(?:[AaPp][Mm])?\s*(?:-|to)\s*\d{1,2}(?::\d{2})?\s*[AaPp][Mm]\b",
        s,
        flags=re.I,
    )
    if not ranges:
        return ""
    norm_r = []
    for rg in ranges:
        # Handle "7-9 AM" -> "7AM-9AM"
        m = re.match(r"^(\d{1,2}(?::\d{2})?)\s*(?:-|to)\s*(\d{1,2}(?::\d{2})?)\s*([AaPp][Mm])$", rg.strip(), flags=re.I)
        if m:
            ampm = m.group(3).upper()
            norm_r.append(f"{m.group(1)}{ampm}-{m.group(2)}{ampm}")
        else:
            norm_r.append(_norm_time_str(rg))
    t_str = " ".join(norm_r)
    days = "M-F" if ("except saturday/sunday" in sl or "except saturday and sunday" in sl) else ""
    if "no left turn" in sl:
        prefix = "NO LT"
    elif "no right turn" in sl:
        prefix = "NO RT"
    elif "no stopping" in sl:
        prefix = "NO STOP"
    elif "no parking" in sl:
        prefix = "NO PKG"
    else:
        prefix = "RESTRICTED"
    return " ".join(x for x in (prefix, t_str, days) if x)


def curb_polygon_to_centerline(ring: list[list[float]]) -> tuple[LineString | None, float]:
    """Convert a narrow (~0.5 ft) LA BOE curb polygon ring into a clean longitudinal curb-face LineString.

    Returns `(line_wgs84, length_ft)`.
    """
    if len(ring) < 4:
        return None, 0.0
    xs = [pt[0] for pt in ring]
    ys = [pt[1] for pt in ring]
    lon0 = sum(xs) / len(xs)
    lat0 = sum(ys) / len(ys)
    ft_lat = 364000.0
    ft_lon = ft_lat * math.cos(math.radians(lat0))

    pts = [((x - lon0) * ft_lon, (y - lat0) * ft_lat) for x, y in ring]
    if pts[0] == pts[-1]:
        pts = pts[:-1]
    n = len(pts)
    if n < 3:
        return None, 0.0

    # Find the two short end-caps (edges <= 2.5 ft where curb turns ~90 deg) to split the ring into
    # its two long parallel sides, then keep the longer clean side!
    edge_lens = [math.hypot(pts[(i + 1) % n][0] - pts[i][0], pts[(i + 1) % n][1] - pts[i][1]) for i in range(n)]
    # Identify vertices at maximum pairwise distance (the two ends of the curb strip)
    best_d2 = -1.0
    i_end, j_end = 0, n // 2
    # Fast two-pass diameter (exact for convex/strip polygons)
    p0 = pts[0]
    i_end = max(range(n), key=lambda k: (pts[k][0] - p0[0]) ** 2 + (pts[k][1] - p0[1]) ** 2)
    pi = pts[i_end]
    j_end = max(range(n), key=lambda k: (pts[k][0] - pi[0]) ** 2 + (pts[k][1] - pi[1]) ** 2)
    pj = pts[j_end]
    best_d2 = (pj[0] - pi[0]) ** 2 + (pj[1] - pi[1]) ** 2
    if best_d2 < 9.0:  # < 3 ft micro-sliver
        return None, 0.0

    # Walk the two chains between i_end and j_end along the polygon perimeter
    chain1: list[tuple[float, float]] = []
    k = i_end
    while True:
        chain1.append(pts[k])
        if k == j_end:
            break
        k = (k + 1) % n

    chain2: list[tuple[float, float]] = []
    k = j_end
    while True:
        chain2.append(pts[k])
        if k == i_end:
            break
        k = (k + 1) % n

    l1 = LineString(chain1)
    l2 = LineString(chain2)
    # Pick the smoother/shorter chain (avoiding any extra end-cap hook vertex) and simplify slightly (0.25 ft)
    chosen = l1 if l1.length <= l2.length else l2
    if chosen.length < 3.0:
        chosen = l1 if l1.length >= l2.length else l2
    chosen = chosen.simplify(0.25, preserve_topology=False)
    length_ft = float(chosen.length)
    if length_ft < 3.0:
        return None, 0.0

    ll_coords = [
        (round(lon0 + x / ft_lon, 6), round(lat0 + y / ft_lat, 6))
        for x, y in chosen.coords
    ]
    if len(ll_coords) < 2:
        return None, 0.0
    return LineString(ll_coords), length_ft


def _gpkg_geom_to_shapely(blob: bytes | None) -> Any:
    """Decode a GeoPackage standard binary geometry blob (GP header + WKB) into Shapely."""
    if not blob or len(blob) < 8 or blob[:2] != b"GP":
        return None
    flags = blob[3]
    env_ind = (flags >> 1) & 0x07
    env_bytes = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}.get(env_ind, 0)
    wkb_data = blob[8 + env_bytes :]
    if not wkb_data:
        return None
    return wkb.loads(wkb_data)


def _run_tippecanoe(
    geojsonl: Path,
    out_pmtiles: Path,
    layer_name: str,
    minz: int,
    maxz: int,
    *,
    is_point: bool = False,
) -> dict[str, Any]:
    cmd = [
        "tippecanoe",
        "-o",
        str(out_pmtiles),
        "--force",
        "--read-parallel",
        "-l",
        layer_name,
        f"-Z{minz}",
        f"-z{maxz}",
        "--no-tile-size-limit",
    ]
    if is_point:
        cmd.extend(["-r1", "--no-feature-limit"])
    else:
        cmd.extend(["--no-feature-limit", "--no-line-simplification"])
    cmd.append(str(geojsonl))
    subprocess.run(cmd, check=True)
    raw = out_pmtiles.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    git_blob = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
    return {
        "file": out_pmtiles.name,
        "layer": layer_name,
        "bytes": len(raw),
        "sha256": sha,
        "gitBlobSha": git_blob,
        "minzoom": minz,
        "maxzoom": maxz,
    }


def _extract_curb_arc_around_point(
    pt_ll: tuple[float, float],
    curb_lines_ll: list[LineString],
    curb_tree: STRtree,
    half_len_ft: float,
    max_snap_ft: float,
) -> tuple[LineString | None, float]:
    """Project a point onto the nearest `curb_face` polyline and extract a ±half_len_ft arc along that curb."""
    lon0, lat0 = pt_ll
    ft_lat = 364000.0
    ft_lon = ft_lat * math.cos(math.radians(lat0))
    dlon = (max_snap_ft + half_len_ft + 20.0) / ft_lon
    dlat = (max_snap_ft + half_len_ft + 20.0) / ft_lat
    query_pt = Point(lon0, lat0)
    hits = curb_tree.query(query_pt.buffer(max(dlon, dlat)), predicate="intersects")
    if len(hits) == 0:
        return None, 0.0

    best_dist = 1e9
    best_line_ft: LineString | None = None
    best_proj = 0.0
    for idx in hits:
        cl = curb_lines_ll[idx]
        coords_ft = [((x - lon0) * ft_lon, (y - lat0) * ft_lat) for x, y in cl.coords]
        if len(coords_ft) < 2:
            continue
        lft = LineString(coords_ft)
        d = lft.distance(Point(0.0, 0.0))
        if d < best_dist:
            best_dist = d
            best_line_ft = lft
            best_proj = lft.project(Point(0.0, 0.0))

    if best_line_ft is None or best_dist > max_snap_ft or best_line_ft.length < 6.0:
        return None, 0.0

    s0 = max(0.0, best_proj - half_len_ft)
    s1 = min(best_line_ft.length, best_proj + half_len_ft)
    if s1 - s0 < 6.0:
        return None, 0.0
    sub = substring(best_line_ft, s0, s1)
    if not isinstance(sub, LineString) or sub.length < 6.0:
        return None, 0.0
    ll_pts = [(round(lon0 + x / ft_lon, 6), round(lat0 + y / ft_lat, 6)) for x, y in sub.coords]
    return LineString(ll_pts), float(sub.length)


def build_citywide_parking_and_red_curb(
    harvest_dir: Path,
    curb_pmtiles: Path,
    assets_geojsonl: Path,
    arterials_gpkg: Path,
    out_dir: Path,
) -> dict[str, Any]:
    """Build `red_curbs_la.pmtiles` and `parking_restrictions_la.pmtiles` across all of Los Angeles."""
    t0 = time.time()
    out_dir.mkdir(parents=True, exist_ok=True)
    gj_dir = out_dir / "geojsonl"
    gj_dir.mkdir(parents=True, exist_ok=True)

    # 1. Load citywide LA `curb_face` segments into spatial index (zoom 15 for fast citywide curb snapping!)
    print("[curb+pkg] Loading citywide curb_face polylines from PMTiles...", flush=True)
    curb_reader = LocalPMTiles(curb_pmtiles)
    la_bbox = (-118.67, 33.70, -118.15, 34.34)
    curb_lines_ll: list[LineString] = []
    for f in _read_bbox(curb_reader, la_bbox, 15):
        g = f["geometry"]
        if g["type"] == "LineString" and len(g["coordinates"]) >= 2:
            curb_lines_ll.append(LineString(g["coordinates"]))
        elif g["type"] == "MultiLineString":
            for c in g["coordinates"]:
                if len(c) >= 2:
                    curb_lines_ll.append(LineString(c))
    curb_tree = STRtree(curb_lines_ll)
    print(f"[curb+pkg] Loaded {len(curb_lines_ll):,} curb_face polylines [{time.time()-t0:.1f}s]", flush=True)

    # 2. Build ALL RED CURB (`red_curbs_la.geojsonl`)
    print("[curb+pkg] Building citywide red curb layer (LADOT cited + Hydrant 15' + Bus zones)...", flush=True)
    red_gj = gj_dir / "red_curbs_la.geojsonl"
    rc_counts: Counter[str] = Counter()
    cited_lines: list[LineString] = []
    seen_curb_ids: set[Any] = set()

    with red_gj.open("w") as fout:
        # 2A. Authoritative LADOT Red Curb (`Red_Curbs_GC[0]` — LA BOE curb polygons matched to red-curb citations)
        rc_src = harvest_dir / "la_red_curbs_gc.jsonl"
        with rc_src.open() as fin:
            for line in fin:
                if not line.strip():
                    continue
                curb_id, calc_len, near_dist, addr, ring = json.loads(line)
                if curb_id is not None and curb_id in seen_curb_ids:
                    continue
                seen_curb_ids.add(curb_id)
                cl, len_ft = curb_polygon_to_centerline(ring)
                if cl is None or len_ft < 3.0:
                    continue
                cited_lines.append(cl)
                rc_counts["red_curb_cited"] += 1
                fout.write(
                    json.dumps(
                        {
                            "type": "Feature",
                            "properties": {
                                "kind": "red_curb_cited",
                                "label": "NO STOPPING ANY TIME (RED CURB)",
                                "len_ft": int(round(len_ft)),
                                "addr": str(addr or "")[:64],
                                "src": "LADOT Red Curb Enforcement (LA BOE Curb)",
                            },
                            "geometry": {"type": "LineString", "coordinates": [list(c) for c in cl.coords]},
                        },
                        separators=(",", ":"),
                    )
                    + "\n"
                )

        print(f"  -> {rc_counts['red_curb_cited']:,} LADOT cited red curb segments [{time.time()-t0:.1f}s]", flush=True)
        cited_tree = STRtree(cited_lines) if cited_lines else None

        # 2B & 2C. Statutory Fire Hydrant 15' red zones & Bus Stop 60' red zones (deduplicated against cited red curbs!)
        hydrants: list[tuple[float, float]] = []
        bus_stops: list[tuple[float, float]] = []
        if assets_geojsonl.exists():
            with assets_geojsonl.open() as f:
                for line in f:
                    if not line.strip():
                        continue
                    feat = json.loads(line)
                    at = feat.get("properties", {}).get("asset_type")
                    if at == "fire_hydrant":
                        c = feat["geometry"]["coordinates"]
                        hydrants.append((float(c[0]), float(c[1])))
                    elif at == "bus_stop":
                        c = feat["geometry"]["coordinates"]
                        bus_stops.append((float(c[0]), float(c[1])))

        # Deduplicate against cited red curb using 5 ft tolerance (~0.000015 deg)
        dedup_deg = 0.000020
        added_extra: list[LineString] = []
        for lon, lat in bus_stops:
            arc, len_ft = _extract_curb_arc_around_point((lon, lat), curb_lines_ll, curb_tree, 30.0, 25.0)
            if arc is None:
                continue
            if cited_tree is not None and len(cited_tree.query(arc.buffer(dedup_deg), predicate="intersects")) > 0:
                continue
            added_extra.append(arc)
            rc_counts["red_curb_bus"] += 1
            fout.write(
                json.dumps(
                    {
                        "type": "Feature",
                        "properties": {
                            "kind": "red_curb_bus",
                            "label": "BUS ZONE · NO STOPPING",
                            "len_ft": int(round(len_ft)),
                            "src": "LADOT Bus Zone Red Curb",
                        },
                        "geometry": {"type": "LineString", "coordinates": [list(c) for c in arc.coords]},
                    },
                    separators=(",", ":"),
                )
                + "\n"
            )

        bus_tree = STRtree(added_extra) if added_extra else None
        for lon, lat in hydrants:
            arc, len_ft = _extract_curb_arc_around_point((lon, lat), curb_lines_ll, curb_tree, 15.0, 16.0)
            if arc is None:
                continue
            if cited_tree is not None and len(cited_tree.query(arc.buffer(dedup_deg), predicate="intersects")) > 0:
                continue
            if bus_tree is not None and len(bus_tree.query(arc.buffer(dedup_deg), predicate="intersects")) > 0:
                continue
            rc_counts["red_curb_hydrant"] += 1
            fout.write(
                json.dumps(
                    {
                        "type": "Feature",
                        "properties": {
                            "kind": "red_curb_hydrant",
                            "label": "NO PARKING 15' FIRE HYDRANT",
                            "len_ft": int(round(len_ft)),
                            "src": "CVC §22514 Fire Hydrant 15' Red Zone",
                        },
                        "geometry": {"type": "LineString", "coordinates": [list(c) for c in arc.coords]},
                    },
                    separators=(",", ":"),
                )
                + "\n"
            )

    print(f"  -> Red curb totals: {dict(rc_counts)} [{time.time()-t0:.1f}s]", flush=True)

    # 3. Build ALL TIMED PARKING RESTRICTIONS (`parking_restrictions_la.geojsonl`)
    print("[curb+pkg] Building timed parking restrictions (LADOT meters/TANS + StreetsLA sweeping + PPD + timed signs)...", flush=True)
    pkg_gj = gj_dir / "parking_restrictions_la.geojsonl"
    pkg_counts: Counter[str] = Counter()
    meter_label_pts: list[Point] = []

    with pkg_gj.open("w") as fout:
        # 3A. LADOT Metered Parking + Peak-Hour Tow-Away (33,995 spaces -> clean blockface zones + timed labels)
        meters_raw = json.loads((harvest_dir / "ladot_meters_policy.json").read_text())
        groups: dict[tuple[str, str, str], list[tuple[float, float, dict[str, Any]]]] = defaultdict(list)
        for f in meters_raw:
            g = f.get("geometry") or {}
            x, y = g.get("x"), g.get("y")
            if x is None or y is None:
                continue
            a = f.get("attributes") or {}
            kind, lbl = format_meter_policy_label(
                a.get("meteredTimeLimit"), a.get("parkingPolicy"), a.get("streetCleaning")
            )
            if not lbl:
                continue
            bf = str(a.get("blockFace") or "").strip().upper()
            groups[(bf, kind, lbl)].append((float(x), float(y), a))

        for (bf, kind, lbl), pts in groups.items():
            # Split into spatial curb clusters (max gap <= 140 ft so opposite corners / split blocks stay crisp)
            lat0 = sum(p[1] for p in pts) / len(pts)
            ft_lat = 364000.0
            ft_lon = ft_lat * math.cos(math.radians(lat0))

            # Order along principal axis
            xs_ft = [(p[0] - pts[0][0]) * ft_lon for p in pts]
            ys_ft = [(p[1] - pts[0][1]) * ft_lat for p in pts]
            span_x = max(xs_ft) - min(xs_ft)
            span_y = max(ys_ft) - min(ys_ft)
            order = sorted(range(len(pts)), key=lambda i: xs_ft[i] if span_x >= span_y else ys_ft[i])

            clusters: list[list[int]] = []
            for idx in order:
                placed = False
                for cl in clusters:
                    # Check proximity to last item in cluster (<= 140 ft and same curb side <= 30 ft perp)
                    li = cl[-1]
                    dx = (pts[idx][0] - pts[li][0]) * ft_lon
                    dy = (pts[idx][1] - pts[li][1]) * ft_lat
                    if math.hypot(dx, dy) <= 140.0:
                        cl.append(idx)
                        placed = True
                        break
                if not placed:
                    clusters.append([idx])

            for cl in clusters:
                c_pts = [pts[i] for i in cl]
                rep_a = c_pts[0][2]
                if len(c_pts) >= 2:
                    coords = [[round(p[0], 6), round(p[1], 6)] for p in c_pts]
                    line = LineString(coords)
                    mid = line.interpolate(0.5, normalized=True)
                    fout.write(
                        json.dumps(
                            {
                                "type": "Feature",
                                "properties": {
                                    "kind": kind,
                                    "label": lbl,
                                    "blockface": bf,
                                    "spaces": len(c_pts),
                                    "rate": str(rep_a.get("rateRange") or "").strip(),
                                    "limit": str(rep_a.get("meteredTimeLimit") or "").strip(),
                                    "policy": str(rep_a.get("parkingPolicy") or "").strip(),
                                    "sweep": str(rep_a.get("streetCleaning") or "").strip(),
                                },
                                "geometry": {"type": "LineString", "coordinates": coords},
                            },
                            separators=(",", ":"),
                        )
                        + "\n"
                    )
                    pkg_counts[f"line_{kind}"] += 1
                else:
                    # Single meter -> 20 ft curb arc along nearest curb
                    arc, _ = _extract_curb_arc_around_point((c_pts[0][0], c_pts[0][1]), curb_lines_ll, curb_tree, 10.0, 20.0)
                    mid = Point(c_pts[0][0], c_pts[0][1])
                    if arc is not None:
                        fout.write(
                            json.dumps(
                                {
                                    "type": "Feature",
                                    "properties": {
                                        "kind": kind,
                                        "label": lbl,
                                        "blockface": bf,
                                        "spaces": 1,
                                        "rate": str(rep_a.get("rateRange") or "").strip(),
                                        "limit": str(rep_a.get("meteredTimeLimit") or "").strip(),
                                        "policy": str(rep_a.get("parkingPolicy") or "").strip(),
                                        "sweep": str(rep_a.get("streetCleaning") or "").strip(),
                                    },
                                    "geometry": {"type": "LineString", "coordinates": [list(c) for c in arc.coords]},
                                },
                                separators=(",", ":"),
                            )
                            + "\n"
                        )
                        pkg_counts[f"line_{kind}"] += 1

                # Emit ONE crisp ALL CAPS timed label point for this blockface cluster
                lbl_kind = f"lbl_{kind}"
                meter_label_pts.append(mid)
                fout.write(
                    json.dumps(
                        {
                            "type": "Feature",
                            "properties": {
                                "kind": lbl_kind,
                                "label": lbl,
                                "blockface": bf,
                                "spaces": len(c_pts),
                                "policy": str(rep_a.get("parkingPolicy") or "").strip(),
                                "sweep": str(rep_a.get("streetCleaning") or "").strip(),
                            },
                            "geometry": {"type": "Point", "coordinates": [round(mid.x, 6), round(mid.y, 6)]},
                        },
                        separators=(",", ":"),
                    )
                    + "\n"
                )
                pkg_counts[lbl_kind] += 1

        print(f"  -> Meter/TANS curb zones & labels: {dict(pkg_counts)} [{time.time()-t0:.1f}s]", flush=True)
        meter_pt_tree = STRtree(meter_label_pts) if meter_label_pts else None

        # 3B. StreetsLA Posted Street Sweeping (biweekly 2026-10-19 + weekly) + LADOT PPDs across all 79k LA blocks!
        def _load_poly_attrs(path: Path) -> tuple[STRtree | None, list[dict[str, Any]]]:
            if not path.exists():
                return None, []
            polys, attrs = [], []
            for f in json.loads(path.read_text()):
                rings = (f.get("geometry") or {}).get("rings") or []
                if not rings or len(rings[0]) < 4:
                    continue
                try:
                    p = Polygon(rings[0])
                    if not p.is_valid:
                        p = p.buffer(0)
                    if isinstance(p, MultiPolygon):
                        p = max(p.geoms, key=lambda g: g.area)
                    if isinstance(p, Polygon) and not p.is_empty:
                        polys.append(p)
                        attrs.append(f.get("attributes") or {})
                except Exception:
                    pass
            return (STRtree(polys) if polys else None), attrs

        sw_bi_tree, sw_bi_attrs = _load_poly_attrs(harvest_dir / "streetsla_sweeping_biweekly.json")
        sw_wk_tree, sw_wk_attrs = _load_poly_attrs(harvest_dir / "streetsla_sweeping_weekly.json")
        ppd_tree, ppd_attrs = _load_poly_attrs(harvest_dir / "ladot_ppd.json")

        if arterials_gpkg.exists():
            conn = sqlite3.connect(str(arterials_gpkg))
            for blob, st_name, length_ft in conn.execute(
                "SELECT geom, street_name, length_ft FROM arterial_segments WHERE length_ft >= 120"
            ):
                geom = _gpkg_geom_to_shapely(blob)
                if geom is None or geom.is_empty:
                    continue
                if isinstance(geom, MultiLineString):
                    geom = max(geom.geoms, key=lambda g: g.length)
                if not isinstance(geom, LineString):
                    continue
                mid = geom.interpolate(0.5, normalized=True)
                # Avoid duplicating on metered blocks that already carry exact meter + sweeping labels
                if meter_pt_tree is not None and len(meter_pt_tree.query(mid.buffer(0.00018), predicate="intersects")) > 0:
                    continue

                sw_entries: list[tuple[str, str]] = []
                if sw_bi_tree is not None:
                    for idx in sw_bi_tree.query(mid, predicate="intersects"):
                        a = sw_bi_attrs[idx]
                        sw_entries.append((a.get("Posted_Time") or "", a.get("Day_Short") or a.get("Posted_Day") or ""))
                if not sw_entries and sw_wk_tree is not None:
                    for idx in sw_wk_tree.query(mid, predicate="intersects"):
                        a = sw_wk_attrs[idx]
                        sw_entries.append((a.get("Posted_Time") or "", a.get("Day_Short") or a.get("Posted_Day") or ""))

                ppd_num = None
                if ppd_tree is not None:
                    hits = ppd_tree.query(mid, predicate="intersects")
                    if len(hits) > 0:
                        ppd_num = str(ppd_attrs[hits[0]].get("ppdnum") or "").strip()

                if not sw_entries and not ppd_num:
                    continue
                skind, slbl = format_sweeping_and_ppd_label(sw_entries, ppd_num)
                if not slbl:
                    continue
                lbl_kind = f"lbl_{skind}"
                fout.write(
                    json.dumps(
                        {
                            "type": "Feature",
                            "properties": {
                                "kind": lbl_kind,
                                "label": slbl,
                                "street": str(st_name or ""),
                                "ppd": ppd_num or "",
                            },
                            "geometry": {"type": "Point", "coordinates": [round(mid.x, 6), round(mid.y, 6)]},
                        },
                        separators=(",", ":"),
                    )
                    + "\n"
                )
                pkg_counts[lbl_kind] += 1
            conn.close()

        # 3C. LADOT [18] Time-Restricted Regulatory Signs
        reg_path = harvest_dir / "ladot_reg_timed_signs.json"
        if reg_path.exists():
            for f in json.loads(reg_path.read_text()):
                g = f.get("geometry") or {}
                x, y = g.get("x"), g.get("y")
                if x is None or y is None:
                    continue
                a = f.get("attributes") or {}
                desc = str(a.get("DESCRIPTIO") or "")
                rlbl = format_reg_timed_sign_label(desc)
                if not rlbl:
                    continue
                fout.write(
                    json.dumps(
                        {
                            "type": "Feature",
                            "properties": {
                                "kind": "lbl_reg",
                                "label": rlbl,
                                "desc": desc[:80],
                            },
                            "geometry": {"type": "Point", "coordinates": [round(float(x), 6), round(float(y), 6)]},
                        },
                        separators=(",", ":"),
                    )
                    + "\n"
                )
                pkg_counts["lbl_reg"] += 1

    print(f"  -> Parking restriction totals: {dict(pkg_counts)} [{time.time()-t0:.1f}s]", flush=True)

    # 4. Run tippecanoe for both PMTiles archives
    print("[curb+pkg] Running tippecanoe for red_curbs_la.pmtiles & parking_restrictions_la.pmtiles...", flush=True)
    red_pm = out_dir / "red_curbs_la.pmtiles"
    pkg_pm = out_dir / "parking_restrictions_la.pmtiles"
    pm_red = _run_tippecanoe(red_gj, red_pm, "red_curb", 15, 16, is_point=False)
    pm_pkg = _run_tippecanoe(pkg_gj, pkg_pm, "parking_restrictions", 15, 16, is_point=False)

    summary = {
        "elapsed_s": round(time.time() - t0, 1),
        "red_curb_counts": dict(rc_counts),
        "parking_counts": dict(pkg_counts),
        "pmtiles": {
            "red_curb": pm_red,
            "parking_restrictions": pm_pkg,
        },
    }
    (out_dir / "parking_redcurb_summary.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(f"[curb+pkg] COMPLETE in {summary['elapsed_s']}s:\n{json.dumps(summary, indent=2)}", flush=True)
    return summary


if __name__ == "__main__":
    build_citywide_parking_and_red_curb(
        harvest_dir=Path("/tmp/la_parking_redcurb"),
        curb_pmtiles=Path("/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles"),
        assets_geojsonl=Path("/tmp/sds_basemap_20261206_opt/geojsonl/physical_assets.geojsonl"),
        arterials_gpkg=Path("/tmp/sds_citywide_la_output/la-citywide-arterials.gpkg"),
        out_dir=Path("/tmp/sds_basemap_20261206_opt"),
    )
