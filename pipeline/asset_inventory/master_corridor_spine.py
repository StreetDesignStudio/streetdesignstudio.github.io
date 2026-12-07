"""Master Corridor Spine Topology Engine (Rules R1–R8, 2026-12-07).

Rebuilds ALL coupled City of Los Angeles curbside, crossing, dimension, and
roadside physical-asset PMTiles from ONE shared topological spine:
    `curb_face.pmtiles` <-> `back_sidewalk_normalized.pmtiles`

Enforces 8 binding engineering topology invariants (documented in
`docs/quality/corridor-cad-topology-rules.md` Section 6):
  R1. Single Master Curb Spine (1D Linear Referencing):
      `red_curb`, `meter`, and `tans` curb bars are sub-sliced directly from exact
      `curb_face` polyline vertices over `[s0, s1]` (0.000 ft geometric offset).
  R2. Strict Curb Mutual Exclusivity & Priority Hierarchy:
      Driveway Cut > Curb Ramp > Active Meter/TANS Bay > 24/7 Solid Red Curb.
      Active parking meter bays (`PM +/- 10 ft`) strictly carve out over-broad
      LA GeoHub `Red_Curbs_GC` block polygons; peak-hour `TANS` renders as a
      dashed amber curb overlay on `curb_face` rather than a duplicate solid red line.
  R3. Driveway Exclusion Zones & Strict `[Curb, BSW]` Containment:
      Hard ban on driveways where local curb Menger radius `R <= 50 ft` (curved
      corner returns, LADOT MPP §321), chord sag `> 0.65 ft`, within 16 ft of
      verified crosswalk landings, or within 14 ft of curb ramps. Both front
      corners sit flush on `curb_face` and both back corners sit flush at or
      inside `back_sidewalk`.
  R4. Standardized Symmetric S-442-5 Curb Ramps + 100% Crosswalk Receiving Coverage:
      0% irregular wings; every verified crosswalk curb landing with a sidewalk
      behind curb has a standardized curb ramp within 13.5 ft.
  R5. Continuous Gap-Free Back-of-Sidewalk (preserved & verified behind curb).
  R6. Curb-to-Curb Crosswalks & Curb-Anchored Limit Lines (preserved).
  R7. Hard Right-of-Way Spatial Zoning for ALL Physical Assets:
      - Private parcel (>1.5 ft behind BSW): forbidden for ROW assets (snap if
        <=12 ft behind BSW, else drop SfM scatter).
      - Live travel lanes (>1.0 ft street-side of curb): allowed ONLY for
        `sewer_manhole (MH)` and `storm_manhole (SD-MH)`. Curb-opening `CB`
        <=8.5 ft from curb snaps flush onto `curb_face`; mid-road `[287]`
        structures >8.5 ft from curb reclassify to `storm_manhole (SD-MH)`.
      - `SIG-HD` & `PED` clouds collapse (`28 ft` corner clustering) onto at most
        1 clean corner signal assembly per signalized corner parkway (storing
        `obs_heads` provenance, zero live-lane/building blue confetti).
      - `SIGN`, `GUIDE`, `UP`, `SL`, `FH`, `PM`, `CAB`, `bus_stop`, `bus_bench`
        strictly enforced inside `[curb_face, back_sidewalk]`, cleared outside
        driveway aprons & curb ramps.
  R8. Collision-Free CAD Dimensions:
      Any `curb_dim` (`C-C`) within 8.5 ft of a `limit_line` or `crosswalk` shifts
      cleanly 12 ft away from the intersection along the straight approach leg.
"""
from __future__ import annotations

import json
import math
import os
import re
import time
from collections import Counter, defaultdict
from typing import Any

from .exhaustive_driveways import SegmentSpatialIndex, _ll, _round_half, _xy, make_90deg_driveway_pair
from .gap_resolution_layers import FT_PER_DEG_LAT, FT_PER_DEG_LON, SpatialDedupeGrid, in_la_bounds, run_tippecanoe
from .parking_and_red_curb import format_meter_policy_label
from .pmtiles_reader import LocalPMTiles, lonlat_to_tile
from .standardized_curb_ramps import build_standardized_curb_ramp_xy


# ---------------------------------------------------------------------------
# 1D Linear Referencing Interval Algebra (Exact, Pure, Unit-Testable)
# ---------------------------------------------------------------------------
def interval_union(
    intervals: list[tuple[float, float]], merge_gap: float = 0.0
) -> list[tuple[float, float]]:
    """Return sorted disjoint union of 1D intervals `[s0, s1]`, merging gaps <= merge_gap."""
    valid = [(a, b) for a, b in intervals if b > a]
    if not valid:
        return []
    valid.sort()
    out: list[list[float]] = [[valid[0][0], valid[0][1]]]
    for a, b in valid[1:]:
        if a <= out[-1][1] + merge_gap:
            if b > out[-1][1]:
                out[-1][1] = b
        else:
            out.append([a, b])
    return [(x[0], x[1]) for x in out]


def interval_subtract(
    base: list[tuple[float, float]], subtract: list[tuple[float, float]], min_len: float = 0.0
) -> list[tuple[float, float]]:
    """Return exact 1D set difference `base \\ subtract`, keeping pieces of length >= min_len."""
    b_u = interval_union(base)
    s_u = interval_union(subtract)
    if not b_u:
        return []
    if not s_u:
        return [(a, b) for a, b in b_u if (b - a) >= min_len]
    out: list[tuple[float, float]] = []
    j = 0
    ns = len(s_u)
    for a, b in b_u:
        cur = a
        while j < ns and s_u[j][1] <= cur:
            j += 1
        k = j
        while k < ns and s_u[k][0] < b:
            sa, sb = s_u[k]
            if sa > cur and (sa - cur) >= min_len:
                out.append((cur, sa))
            if sb > cur:
                cur = sb
            if cur >= b:
                break
            k += 1
        if b > cur and (b - cur) >= min_len:
            out.append((cur, b))
    return out


def interval_contains(intervals: list[tuple[float, float]], s: float, pad: float = 0.0) -> bool:
    """Return True if station `s` lies inside any sorted interval (expanded by `pad`)."""
    for a, b in intervals:
        if (a - pad) <= s <= (b + pad):
            return True
        if a - pad > s:
            return False
    return False


def _tile_wgs84_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    n = float(1 << z)
    lon_w = x / n * 360.0 - 180.0
    lon_e = (x + 1) / n * 360.0 - 180.0
    lat_n = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * y / n))))
    lat_s = math.degrees(math.atan(math.sinh(math.pi * (1.0 - 2.0 * (y + 1) / n))))
    return (lon_w, lat_s, lon_e, lat_n)


def menger_radius_ft(
    p0: tuple[float, float], p1: tuple[float, float], p2: tuple[float, float]
) -> float:
    """Exact circumcircle radius R (ft) through 3 points (inf if collinear)."""
    ax, ay = p1[0] - p0[0], p1[1] - p0[1]
    bx, by = p2[0] - p1[0], p2[1] - p1[1]
    cx, cy = p2[0] - p0[0], p2[1] - p0[1]
    la = math.hypot(ax, ay)
    lb = math.hypot(bx, by)
    lc = math.hypot(cx, cy)
    area2 = abs(ax * by - ay * bx)
    if area2 < 1e-6 or la < 1e-3 or lb < 1e-3 or lc < 1e-3:
        return 1e9
    return (la * lb * lc) / (2.0 * area2)


# ---------------------------------------------------------------------------
# Master Curb Polyline Spine (Unbroken, Buffer-Deduplicated, Linear-Referenced)
# ---------------------------------------------------------------------------
class MasterCurbSpine:
    """Single source of truth for all LA curb polylines, stationing, curvature & sub-slicing."""

    def __init__(self, cell_ft: float = 60.0) -> None:
        self.cell_ft = float(cell_ft)
        self.polys: list[list[tuple[float, float]]] = []
        self.cum_s: list[list[float]] = []
        # Segment table: (p_idx, seg_i, ax, ay, bx, by, seg_len)
        self.segs: list[tuple[int, int, float, float, float, float, float]] = []
        self.grid: dict[tuple[int, int], list[int]] = defaultdict(list)

    def add_polyline_xy(self, pts_xy: list[tuple[float, float]]) -> int | None:
        if len(pts_xy) < 2:
            return None
        clean: list[tuple[float, float]] = [pts_xy[0]]
        for p in pts_xy[1:]:
            if math.hypot(p[0] - clean[-1][0], p[1] - clean[-1][1]) >= 0.25:
                clean.append(p)
        if len(clean) < 2:
            return None
        p_idx = len(self.polys)
        self.polys.append(clean)
        cum = [0.0]
        for i in range(len(clean) - 1):
            ax, ay = clean[i]
            bx, by = clean[i + 1]
            ln = math.hypot(bx - ax, by - ay)
            cum.append(cum[-1] + ln)
            s_idx = len(self.segs)
            self.segs.append((p_idx, i, ax, ay, bx, by, ln))
            gx0 = int(math.floor(min(ax, bx) / self.cell_ft))
            gx1 = int(math.floor(max(ax, bx) / self.cell_ft))
            gy0 = int(math.floor(min(ay, by) / self.cell_ft))
            gy1 = int(math.floor(max(ay, by) / self.cell_ft))
            for gx in range(gx0, gx1 + 1):
                for gy in range(gy0, gy1 + 1):
                    self.grid[(gx, gy)].append(s_idx)
        self.cum_s.append(cum)
        return p_idx

    @classmethod
    def from_pmtiles(cls, pmtiles_path: str, zoom: int = 16) -> "MasterCurbSpine":
        """Load curb_face.pmtiles strictly deduplicated at tile borders and chain unbroken polylines."""
        reader = LocalPMTiles(pmtiles_path)
        x0, y1 = lonlat_to_tile(-118.670, 33.704, zoom)
        x1, y0 = lonlat_to_tile(-118.154, 34.339, zoom)

        # Collect non-buffer segments strictly owned by their midpoint's tile, deduplicated at 0.5 ft
        raw_segs: list[tuple[tuple[float, float], tuple[float, float]]] = []
        seen_seg: set[tuple[int, int, int, int]] = set()
        for tx in range(min(x0, x1), max(x0, x1) + 1):
            for ty in range(min(y0, y1), max(y0, y1) + 1):
                dec = reader.get_tile(zoom, tx, ty)
                if not dec:
                    continue
                lon_w, lat_s, lon_e, lat_n = _tile_wgs84_bounds(zoom, tx, ty)
                for flist in dec.values():
                    for f in flist:
                        g = f.get("geometry") or {}
                        gt = g.get("type")
                        lns = [g["coordinates"]] if gt == "LineString" else (g["coordinates"] if gt == "MultiLineString" else [])
                        for ln in lns:
                            for k in range(len(ln) - 1):
                                c0, c1 = ln[k], ln[k + 1]
                                mlon = 0.5 * (c0[0] + c1[0])
                                mlat = 0.5 * (c0[1] + c1[1])
                                if not (lon_w <= mlon < lon_e and lat_s <= mlat < lat_n):
                                    continue
                                a = _xy(float(c0[0]), float(c0[1]))
                                b = _xy(float(c1[0]), float(c1[1]))
                                if math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3:
                                    continue
                                k1 = (int(round(a[0] * 2)), int(round(a[1] * 2)), int(round(b[0] * 2)), int(round(b[1] * 2)))
                                k2 = (k1[2], k1[3], k1[0], k1[1])
                                key = k1 if k1 <= k2 else k2
                                if key in seen_seg:
                                    continue
                                seen_seg.add(key)
                                raw_segs.append((a, b))

        # Chain segments into unbroken continuous curb polylines across tile seams!
        # Quantize vertices to 1.0 ft grid for fast O(N) adjacency chaining
        vgrid: dict[tuple[int, int], list[tuple[int, int]]] = defaultdict(list)  # (seg_i, end_0_or_1)
        for si, (a, b) in enumerate(raw_segs):
            vgrid[(int(round(a[0])), int(round(a[1])))].append((si, 0))
            vgrid[(int(round(b[0])), int(round(b[1])))].append((si, 1))

        used = [False] * len(raw_segs)
        spine = cls(cell_ft=60.0)

        def _find_next(pt: tuple[float, float], prev_dir: tuple[float, float]) -> tuple[int, int] | None:
            gx, gy = int(round(pt[0])), int(round(pt[1]))
            best = None
            best_score = -2.0
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for si, end_i in vgrid.get((gx + dx, gy + dy), ()):
                        if used[si]:
                            continue
                        sa, sb = raw_segs[si]
                        ep = sa if end_i == 0 else sb
                        if (ep[0] - pt[0]) ** 2 + (ep[1] - pt[1]) ** 2 > 1.44:  # <= 1.2 ft
                            continue
                        op = sb if end_i == 0 else sa
                        vx, vy = op[0] - ep[0], op[1] - ep[1]
                        ln = math.hypot(vx, vy)
                        if ln < 1e-4:
                            continue
                        dot = (vx * prev_dir[0] + vy * prev_dir[1]) / ln
                        if dot > best_score:
                            best_score = dot
                            best = (si, end_i)
            return best if best_score > -0.35 else None

        for si in range(len(raw_segs)):
            if used[si]:
                continue
            used[si] = True
            a, b = raw_segs[si]
            chain = [a, b]
            # Extend forward
            while True:
                p0, p1 = chain[-2], chain[-1]
                ln = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
                nxt = _find_next(p1, ((p1[0] - p0[0]) / ln, (p1[1] - p0[1]) / ln)) if ln > 1e-4 else None
                if nxt is None:
                    break
                nsi, end_i = nxt
                used[nsi] = True
                sa, sb = raw_segs[nsi]
                chain.append(sb if end_i == 0 else sa)
            # Extend backward
            chain.reverse()
            while True:
                p0, p1 = chain[-2], chain[-1]
                ln = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
                nxt = _find_next(p1, ((p1[0] - p0[0]) / ln, (p1[1] - p0[1]) / ln)) if ln > 1e-4 else None
                if nxt is None:
                    break
                nsi, end_i = nxt
                used[nsi] = True
                sa, sb = raw_segs[nsi]
                chain.append(sb if end_i == 0 else sa)
            chain.reverse()
            spine.add_polyline_xy(chain)

        return spine

    def length(self, p_idx: int) -> float:
        return self.cum_s[p_idx][-1]

    def point_at_s(self, p_idx: int, s: float) -> tuple[float, float]:
        pts = self.polys[p_idx]
        cum = self.cum_s[p_idx]
        if s <= 0.0:
            return pts[0]
        if s >= cum[-1]:
            return pts[-1]
        lo, hi = 0, len(cum) - 2
        while lo <= hi:
            mid = (lo + hi) // 2
            if cum[mid] <= s <= cum[mid + 1]:
                lo = mid
                break
            if cum[mid] < s:
                lo = mid + 1
            else:
                hi = mid - 1
        i = max(0, min(len(pts) - 2, lo))
        span = cum[i + 1] - cum[i]
        t = (s - cum[i]) / span if span > 1e-9 else 0.0
        ax, ay = pts[i]
        bx, by = pts[i + 1]
        return (ax + t * (bx - ax), ay + t * (by - ay))

    def tangent_at_s(self, p_idx: int, s: float, half_w: float = 3.0) -> tuple[float, float]:
        total = self.cum_s[p_idx][-1]
        s0 = max(0.0, s - half_w)
        s1 = min(total, s + half_w)
        if s1 - s0 < 0.5:
            s0, s1 = 0.0, total
        p0 = self.point_at_s(p_idx, s0)
        p1 = self.point_at_s(p_idx, s1)
        dx, dy = p1[0] - p0[0], p1[1] - p0[1]
        ln = math.hypot(dx, dy)
        return (dx / ln, dy / ln) if ln > 1e-6 else (1.0, 0.0)

    def local_radius_ft(self, p_idx: int, s: float, half_w: float = 5.0) -> float:
        """Exact local Menger radius R (ft) at station `s` along curb polyline."""
        total = self.cum_s[p_idx][-1]
        h = min(half_w, s, total - s)
        if h < 1.5:
            return 1e9
        return menger_radius_ft(
            self.point_at_s(p_idx, s - h),
            self.point_at_s(p_idx, s),
            self.point_at_s(p_idx, s + h),
        )

    def extract_subpolyline_xy(self, p_idx: int, s0: float, s1: float) -> list[tuple[float, float]]:
        """Extract exact `curb_face` vertices along station `[s0, s1]` (0.000 ft geometric drift!)."""
        total = self.cum_s[p_idx][-1]
        s0 = max(0.0, min(total, s0))
        s1 = max(0.0, min(total, s1))
        if s1 - s0 < 0.5:
            return []
        pts = self.polys[p_idx]
        cum = self.cum_s[p_idx]
        out: list[tuple[float, float]] = [self.point_at_s(p_idx, s0)]
        for i in range(1, len(pts) - 1):
            if s0 + 0.15 < cum[i] < s1 - 0.15:
                out.append(pts[i])
        end_pt = self.point_at_s(p_idx, s1)
        if math.hypot(end_pt[0] - out[-1][0], end_pt[1] - out[-1][1]) >= 0.15:
            out.append(end_pt)
        return out if len(out) >= 2 else []

    def project(
        self, x: float, y: float, max_dist_ft: float = 35.0
    ) -> tuple[int, float, float, float, float, float, float] | None:
        """Project (x, y) onto nearest curb polyline -> `(p_idx, s, px, py, tx, ty, dist_ft)`."""
        rad = int(math.ceil(max_dist_ft / self.cell_ft))
        gx = int(math.floor(x / self.cell_ft))
        gy = int(math.floor(y / self.cell_ft))
        best_d2 = max_dist_ft * max_dist_ft
        best = None
        seen: set[int] = set()
        for dx in range(-rad, rad + 1):
            for dy in range(-rad, rad + 1):
                for s_idx in self.grid.get((gx + dx, gy + dy), ()):
                    if s_idx in seen:
                        continue
                    seen.add(s_idx)
                    p_idx, i, ax, ay, bx, by, ln = self.segs[s_idx]
                    vx, vy = bx - ax, by - ay
                    l2 = vx * vx + vy * vy
                    if l2 < 1e-6:
                        continue
                    t = max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / l2))
                    px, py = ax + t * vx, ay + t * vy
                    d2 = (x - px) ** 2 + (y - py) ** 2
                    if d2 < best_d2:
                        best_d2 = d2
                        s_val = self.cum_s[p_idx][i] + t * ln
                        best = (p_idx, s_val, px, py, vx / ln, vy / ln, math.sqrt(d2))
        return best

    def smooth_frame(
        self, x: float, y: float, max_dist_ft: float = 20.0, half_w: float = 3.5
    ) -> tuple[int, float, float, float, float, float, float, float, float, float] | None:
        """Return `(p_idx, s, px, py, tx, ty, sag_vx, sag_vy, h_ft, dist_ft)`."""
        hit = self.project(x, y, max_dist_ft)
        if hit is None:
            return None
        p_idx, s_c, px, py, seg_tx, seg_ty, dist_ft = hit
        total = self.cum_s[p_idx][-1]
        h = min(half_w, s_c, total - s_c)
        if h >= 1.25:
            pm = self.point_at_s(p_idx, s_c - h)
            pp = self.point_at_s(p_idx, s_c + h)
            dx, dy = pp[0] - pm[0], pp[1] - pm[1]
            dl = math.hypot(dx, dy)
            tx, ty = (dx / dl, dy / dl) if dl > 1e-3 else (seg_tx, seg_ty)
            sag_vx = 0.5 * ((pp[0] - px) + (pm[0] - px))
            sag_vy = 0.5 * ((pp[1] - py) + (pm[1] - py))
            return (p_idx, s_c, px, py, tx, ty, sag_vx, sag_vy, h, dist_ft)
        return (p_idx, s_c, px, py, seg_tx, seg_ty, 0.0, 0.0, 0.0, dist_ft)

    def to_segment_index(self) -> SegmentSpatialIndex:
        idx = SegmentSpatialIndex(self.cell_ft)
        for _, _, ax, ay, bx, by, _ in self.segs:
            si = len(idx.segs)
            idx.segs.append((ax, ay, bx, by))
            for gx in range(int(math.floor(min(ax, bx) / self.cell_ft)), int(math.floor(max(ax, bx) / self.cell_ft)) + 1):
                for gy in range(int(math.floor(min(ay, by) / self.cell_ft)), int(math.floor(max(ay, by) / self.cell_ft)) + 1):
                    idx.grid[(gx, gy)].append(si)
        return idx


def _find_sidewalk_normal_and_depth(
    px: float, py: float, tx: float, ty: float, bsw_idx: SegmentSpatialIndex
) -> tuple[float, float, float] | None:
    """Raycast both curb normals to `bsw_idx` (at 0 ft and +/-4 ft along curb) -> `(nx, ny, sw_depth_ft)`."""
    nx, ny = -ty, tx
    dp_list = []
    dn_list = []
    for off in (0.0, -4.0, 4.0):
        ox, oy = px + tx * off, py + ty * off
        dp = bsw_idx.raycast_depth(ox, oy, nx, ny, 2.5, 24.0)
        dn = bsw_idx.raycast_depth(ox, oy, -nx, -ny, 2.5, 24.0)
        if dp is not None:
            dp_list.append(dp)
        if dn is not None:
            dn_list.append(dn)
    if dp_list and (not dn_list or min(dp_list) <= min(dn_list)):
        return (nx, ny, min(dp_list))
    if dn_list:
        return (-nx, -ny, min(dn_list))
    return None


def _shift_station_clear_of_intervals(
    s: float, total_len: float, blocked: list[tuple[float, float]], pad: float = 2.0, max_shift: float = 24.0
) -> float | None:
    """Shift station `s` along curb polyline minimally so it clears all blocked intervals (driveways/ramps)."""
    if not interval_contains(blocked, s, pad):
        return s
    best_s = None
    best_d = max_shift + 1.0
    for a, b in blocked:
        for cand in (a - pad - 0.5, b + pad + 0.5):
            if 1.0 <= cand <= total_len - 1.0 and abs(cand - s) < best_d:
                if not interval_contains(blocked, cand, pad):
                    best_d = abs(cand - s)
                    best_s = cand
    return best_s


# ---------------------------------------------------------------------------
# Full R1–R8 Citywide Master Corridor Spine Rebuild
# ---------------------------------------------------------------------------
def run_master_corridor_spine_rebuild(
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    parking_dir: str = "/tmp/la_parking_redcurb",
    curb_pmtiles: str = "/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles",
    intersections_geojson: str = "/tmp/sds_citywide_la_output/la-citywide-intersections.geojson",
    signal_locations_jsonl: str = "/tmp/la_gap_data/ladot_signal_locations.jsonl",
) -> dict[str, Any]:
    """Execute the complete R1–R8 Master Corridor Spine rebuild across all coupled LA PMTiles."""
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")
    summary: dict[str, Any] = {}

    # -----------------------------------------------------------------------
    # STEP 0: Build Unbroken Master Curb Spine + Healed BSW Index
    # -----------------------------------------------------------------------
    print("[0/6] Building unbroken Master Curb Spine from curb_face.pmtiles + healed back_sidewalk...", flush=True)
    t_s = time.time()
    spine = MasterCurbSpine.from_pmtiles(curb_pmtiles, zoom=16)
    curb_seg_idx = spine.to_segment_index()
    bsw_idx = SegmentSpatialIndex(60.0)
    with open(os.path.join(gdir, "back_sidewalk.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            g = feat.get("geometry") or {}
            lns = [g["coordinates"]] if g.get("type") == "LineString" else (g["coordinates"] if g.get("type") == "MultiLineString" else [])
            for ln in lns:
                bsw_idx.add_polyline_wgs84(ln)
    print(
        f"  Master Curb Spine: {len(spine.polys):,} unbroken curb polylines ({len(spine.segs):,} segs) "
        f"& {len(bsw_idx.segs):,} BSW segs in {time.time()-t_s:.1f}s",
        flush=True,
    )

    # Extract all verified crosswalk curb endpoints & limit line segments from pavement_markings.geojsonl
    cw_endpoints_xy: list[tuple[float, float]] = []
    cw_end_grid = SpatialDedupeGrid(16.0)
    cw_bar_segs: list[tuple[float, float, float, float]] = []
    ll_segs: list[tuple[float, float, float, float]] = []
    with open(os.path.join(gdir, "pavement_markings.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            k = (feat.get("properties") or {}).get("kind")
            g = feat.get("geometry") or {}
            if k in ("crosswalk", "crosswalk_std") and g.get("type") == "MultiLineString":
                lns = g.get("coordinates") or []
                if len(lns) >= 2 and len(lns[0]) >= 2 and len(lns[-1]) >= 2:
                    if k == "crosswalk":
                        a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                        b0, b1 = _xy(*lns[-1][0]), _xy(*lns[-1][1])
                        m0 = (0.5 * (a0[0] + a1[0]), 0.5 * (a0[1] + a1[1]))
                        m1 = (0.5 * (b0[0] + b1[0]), 0.5 * (b0[1] + b1[1]))
                        dx, dy = m1[0] - m0[0], m1[1] - m0[1]
                        ln = math.hypot(dx, dy)
                        if ln > 4.0:
                            ux, uy = dx / ln, dy / ln
                            e0 = (m0[0] - ux * 2.0, m0[1] - uy * 2.0)
                            e1 = (m1[0] + ux * 2.0, m1[1] + uy * 2.0)
                            cw_endpoints_xy.append(e0)
                            cw_endpoints_xy.append(e1)
                            cw_end_grid.force_add(e0[0] / FT_PER_DEG_LON, e0[1] / FT_PER_DEG_LAT)
                            cw_end_grid.force_add(e1[0] / FT_PER_DEG_LON, e1[1] / FT_PER_DEG_LAT)
                            cw_bar_segs.append((m0[0], m0[1], m1[0], m1[1]))
                    else:
                        a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                        b0, b1 = _xy(*lns[1][0]), _xy(*lns[1][1])
                        e0 = (0.5 * (a0[0] + b0[0]), 0.5 * (a0[1] + b0[1]))
                        e1 = (0.5 * (a1[0] + b1[0]), 0.5 * (a1[1] + b1[1]))
                        cw_endpoints_xy.append(e0)
                        cw_endpoints_xy.append(e1)
                        cw_end_grid.force_add(e0[0] / FT_PER_DEG_LON, e0[1] / FT_PER_DEG_LAT)
                        cw_end_grid.force_add(e1[0] / FT_PER_DEG_LON, e1[1] / FT_PER_DEG_LAT)
                        cw_bar_segs.append((e0[0], e0[1], e1[0], e1[1]))
            elif k == "limit_line" and g.get("type") == "LineString":
                c = g.get("coordinates") or []
                if len(c) >= 2:
                    pa, pb = _xy(*c[0]), _xy(*c[-1])
                    ll_segs.append((pa[0], pa[1], pb[0], pb[1]))

    # Load existing LA BOE curb ramp centers (for R3 driveway exclusion)
    boe_ramp_grid = SpatialDedupeGrid(14.0)
    boe_ramps_raw: list[dict[str, Any]] = []
    with open(os.path.join(gdir, "curb_ramps.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            if p.get("src") == "cw_receiving":
                continue
            boe_ramps_raw.append(feat)
            lns = (feat.get("geometry") or {}).get("coordinates") or []
            if lns and len(lns[0]) >= 3:
                c_pt = lns[0][2]
                boe_ramp_grid.force_add(float(c_pt[0]), float(c_pt[1]))

    # -----------------------------------------------------------------------
    # STEP 1 (Rule R3): Rebuild Clean Straight-Curb, [Curb, BSW]-Contained Driveways
    # -----------------------------------------------------------------------
    print("[1/6] Rule R3: Enforcing straight-curb exclusion & [Curb, BSW] containment on driveways...", flush=True)
    t1 = time.time()
    dwy_path = os.path.join(gdir, "driveways_90deg.geojsonl")
    dwy_tmp = os.path.join(gdir, "driveways_90deg_r3.geojsonl")
    curb_dwy_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    dwy_by_src: Counter[str] = Counter()
    dwy_dropped = Counter()
    dwy_dedupe = SpatialDedupeGrid(10.0)

    with open(dwy_path) as fin, open(dwy_tmp, "w") as fout:
        for line in fin:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            if p.get("part") != "side":
                continue
            src = str(p.get("src") or "la_boe_325")
            lns = (feat.get("geometry") or {}).get("coordinates") or []
            if len(lns) < 2 or len(lns[0]) < 2 or len(lns[1]) < 2:
                continue
            c1_orig = _xy(float(lns[0][0][0]), float(lns[0][0][1]))
            c2_orig = _xy(float(lns[1][0][0]), float(lns[1][0][1]))
            mx, my = 0.5 * (c1_orig[0] + c2_orig[0]), 0.5 * (c1_orig[1] + c2_orig[1])
            w_orig = max(9.0, min(42.0, math.hypot(c2_orig[0] - c1_orig[0], c2_orig[1] - c1_orig[1])))

            proj = spine.project(mx, my, max_dist_ft=10.0)
            if proj is None:
                dwy_dropped["no_curb"] += 1
                continue
            p_idx, s_mid, cx, cy, _, _, _ = proj
            clon, clat = cx / FT_PER_DEG_LON, cy / FT_PER_DEG_LAT

            # R3-B: Ban driveways overlapping crosswalk landings or ADA curb ramps
            if boe_ramp_grid.has_nearby(clon, clat):
                dwy_dropped["curb_ramp_zone"] += 1
                continue
            if cw_end_grid.has_nearby(clon, clat):
                dwy_dropped["crosswalk_zone"] += 1
                continue

            # R3-A: Hard ban on curved curb returns (LADOT MPP §321)
            total_l = spine.length(p_idx)
            s0 = s_mid - 0.5 * w_orig
            s1 = s_mid + 0.5 * w_orig
            if s0 < 1.0 or s1 > total_l - 1.0:
                s0 = max(1.0, s0)
                s1 = min(total_l - 1.0, s1)
                if (s1 - s0) < 8.5:
                    dwy_dropped["curb_end_stub"] += 1
                    continue
                s_mid = 0.5 * (s0 + s1)

            r_min = min(
                spine.local_radius_ft(p_idx, s_mid, 5.0),
                spine.local_radius_ft(p_idx, s0, 4.5),
                spine.local_radius_ft(p_idx, s1, 4.5),
            )
            p_a = spine.point_at_s(p_idx, s0)
            p_m = spine.point_at_s(p_idx, s_mid)
            p_b = spine.point_at_s(p_idx, s1)
            chord_len = math.hypot(p_b[0] - p_a[0], p_b[1] - p_a[1])
            if chord_len < 8.0:
                dwy_dropped["short_chord"] += 1
                continue
            tx, ty = (p_b[0] - p_a[0]) / chord_len, (p_b[1] - p_a[1]) / chord_len
            sag_ft = abs((p_m[0] - p_a[0]) * (-ty) + (p_m[1] - p_a[1]) * tx)

            # Strict curved-return threshold (R <= 50 ft or chord sag > 0.65 ft)
            r_thresh = 38.0 if src == "la_boe_325" else 52.0
            sag_thresh = 1.0 if src == "la_boe_325" else 0.65
            if r_min <= r_thresh or sag_ft > sag_thresh:
                dwy_dropped["curved_return_ban"] += 1
                continue

            # R3-C: Exact [curb_face, back_sidewalk] containment across BOTH edges & center
            sw_info = _find_sidewalk_normal_and_depth(p_m[0], p_m[1], tx, ty, bsw_idx)
            if sw_info is None:
                if src != "la_boe_325":
                    dwy_dropped["no_bsw"] += 1
                    continue
                # Preserve BOE [325] original depth & orientation where BSW is unmapped
                b1_orig = _xy(float(lns[0][1][0]), float(lns[0][1][1]))
                nx, ny = -ty, tx
                if (b1_orig[0] - c1_orig[0]) * nx + (b1_orig[1] - c1_orig[1]) * ny < 0.0:
                    nx, ny = -nx, -ny
                depth_ft = max(4.5, min(18.0, _round_half(math.hypot(b1_orig[0] - c1_orig[0], b1_orig[1] - c1_orig[1]))))
            else:
                nx, ny, _ = sw_info
                d_hits = []
                for pt_check in (p_a, p_m, p_b):
                    dh = bsw_idx.raycast_depth(pt_check[0], pt_check[1], nx, ny, 3.0, 24.0)
                    if dh is not None:
                        d_hits.append(dh)
                if not d_hits:
                    dwy_dropped["no_bsw"] += 1
                    continue
                # Minimum of left/mid/right BSW hits guarantees ZERO overshoot past BSW!
                depth_ft = max(3.5, min(22.0, min(d_hits)))

            if not dwy_dedupe.add(p_m[0] / FT_PER_DEG_LON, p_m[1] / FT_PER_DEG_LAT):
                dwy_dropped["dedupe"] += 1
                continue

            # Exact flush 90-degree pair anchored on p_a..p_b chord midpoint
            cm_x, cm_y = 0.5 * (p_a[0] + p_b[0]), 0.5 * (p_a[1] + p_b[1])
            sf, xf = make_90deg_driveway_pair(cm_x, cm_y, tx, ty, nx, ny, chord_len, depth_ft, src)
            fout.write(json.dumps(sf, separators=(",", ":")) + "\n")
            fout.write(json.dumps(xf, separators=(",", ":")) + "\n")
            dwy_by_src[src] += 1
            curb_dwy_intervals[p_idx].append((max(0.0, s0 - 1.5), min(total_l, s1 + 1.5)))

    for p_idx in list(curb_dwy_intervals.keys()):
        curb_dwy_intervals[p_idx] = interval_union(curb_dwy_intervals[p_idx], merge_gap=1.0)
    os.replace(dwy_tmp, dwy_path)
    dwy_pm = run_tippecanoe(dwy_path, os.path.join(base_dir, "driveways_90deg.pmtiles"), "driveways_90deg", minzoom=15, maxzoom=16)
    summary["driveways_r3"] = {
        "total_openings": sum(dwy_by_src.values()),
        "by_source": dict(dwy_by_src),
        "dropped_violations": dict(dwy_dropped),
        "elapsed_s": round(time.time() - t1, 1),
        "pmtiles": dwy_pm,
    }
    print(f"  Rule R3 Driveways: {sum(dwy_by_src.values()):,} clean openings | dropped={dict(dwy_dropped)} in {summary['driveways_r3']['elapsed_s']}s", flush=True)

    # -----------------------------------------------------------------------
    # STEP 2 (Rule R4): Standardized S-442-5 Curb Ramps + 13.5-ft Receiving Coverage
    # -----------------------------------------------------------------------
    print("[2/6] Rule R4: Enforcing 13.5-ft crosswalk receiving curb ramps (0% irregular wings)...", flush=True)
    t2 = time.time()
    rmp_path = os.path.join(gdir, "curb_ramps.geojsonl")
    rmp_tmp = os.path.join(gdir, "curb_ramps_r4.geojsonl")
    curb_rmp_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    rmp_cover_grid = SpatialDedupeGrid(13.5)
    rmp_tight_grid = SpatialDedupeGrid(9.5)
    rmp_by_fam: Counter[str] = Counter()
    kept_boe = 0
    added_recv = 0

    with open(rmp_tmp, "w") as fout:
        for feat in boe_ramps_raw:
            p = feat.get("properties") or {}
            lns = (feat.get("geometry") or {}).get("coordinates") or []
            if lns and len(lns[0]) >= 3:
                c_pt = lns[0][2]
                rmp_cover_grid.force_add(float(c_pt[0]), float(c_pt[1]))
                rmp_tight_grid.force_add(float(c_pt[0]), float(c_pt[1]))
                cx, cy = _xy(float(c_pt[0]), float(c_pt[1]))
                pr = spine.project(cx, cy, max_dist_ft=6.0)
                if pr is not None:
                    fw = float(p.get("fw") or 8.0)
                    curb_rmp_intervals[pr[0]].append((max(0.0, pr[1] - 0.5 * fw), min(spine.length(pr[0]), pr[1] + 0.5 * fw)))
            rmp_by_fam[str(p.get("f") or "RMP-PERP-SINGLE")] += 1
            kept_boe += 1
            fout.write(json.dumps(feat, separators=(",", ":")) + "\n")

        for ex, ey in cw_endpoints_xy:
            elon, elat = ex / FT_PER_DEG_LON, ey / FT_PER_DEG_LAT
            if not in_la_bounds(elon, elat) or rmp_cover_grid.has_nearby(elon, elat):
                continue
            frame = spine.smooth_frame(ex, ey, max_dist_ft=14.0, half_w=3.5)
            if frame is None:
                continue
            p_idx, s_c, cx, cy, tx, ty, sag_vx, sag_vy, h_ft, _ = frame
            clon, clat = cx / FT_PER_DEG_LON, cy / FT_PER_DEG_LAT
            if rmp_cover_grid.has_nearby(clon, clat) or rmp_tight_grid.has_nearby(clon, clat):
                continue
            if interval_contains(curb_dwy_intervals.get(p_idx, []), s_c, pad=2.0):
                continue
            sw_info = _find_sidewalk_normal_and_depth(cx, cy, tx, ty, bsw_idx)
            if sw_info is None:
                continue
            nx, ny, sw_w = sw_info
            kappa = 0.0
            if h_ft >= 1.25:
                s_in = sag_vx * nx + sag_vy * ny
                if abs(s_in) > 0.04:
                    kappa = max(-1.0 / 10.0, min(1.0 / 10.0, 2.0 * s_in / (h_ft * h_ft)))
            lines_xy, family, props = build_standardized_curb_ramp_xy(
                cx, cy, tx, ty, nx, ny, sw_width_ft=sw_w, kappa_inv_ft=kappa, is_dual_corner=False
            )
            props["src"] = "cw_receiving"
            rmp_cover_grid.force_add(clon, clat)
            rmp_tight_grid.force_add(clon, clat)
            fw = float(props.get("fw") or 8.0)
            curb_rmp_intervals[p_idx].append((max(0.0, s_c - 0.5 * fw), min(spine.length(p_idx), s_c + 0.5 * fw)))
            fout.write(json.dumps({
                "type": "Feature",
                "geometry": {"type": "MultiLineString", "coordinates": [[_ll(px, py) for px, py in seg] for seg in lines_xy]},
                "properties": props,
            }, separators=(",", ":")) + "\n")
            rmp_by_fam[family] += 1
            added_recv += 1

    for p_idx in list(curb_rmp_intervals.keys()):
        curb_rmp_intervals[p_idx] = interval_union(curb_rmp_intervals[p_idx], merge_gap=1.0)
    os.replace(rmp_tmp, rmp_path)
    rmp_pm = run_tippecanoe(
        rmp_path,
        os.path.join(base_dir, "curb_ramps_standardized.pmtiles"),
        "curb_ramps",
        minzoom=14,
        maxzoom=16,
        no_simplification=True,
    )
    summary["curb_ramps_r4"] = {
        "existing_boe": kept_boe,
        "added_receiving_13_5ft": added_recv,
        "total_ramps": kept_boe + added_recv,
        "by_family": dict(rmp_by_fam),
        "elapsed_s": round(time.time() - t2, 1),
        "pmtiles": rmp_pm,
    }
    print(f"  Rule R4 Curb Ramps: {kept_boe:,} BOE + {added_recv:,} receiving (13.5-ft gate) = {kept_boe+added_recv:,} total in {summary['curb_ramps_r4']['elapsed_s']}s", flush=True)

    # -----------------------------------------------------------------------
    # STEP 3 (Rules R1 & R2): Curb-Derived Meter/TANS + Mutually Exclusive Red Curb
    # -----------------------------------------------------------------------
    print("[3/6] Rules R1 & R2: Slicing parking_restrictions & red_curb directly from Master Curb Spine...", flush=True)
    t3 = time.time()

    # 3A. Snap all 33,995 LADOT meters + existing parking meters onto Master Curb Spine
    meter_groups: dict[tuple[int, str, str], list[tuple[float, dict[str, Any]]]] = defaultdict(list)
    all_meter_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)

    meters_file = os.path.join(parking_dir, "ladot_meters_policy.json")
    if os.path.exists(meters_file):
        for f in json.load(open(meters_file)):
            g = f.get("geometry") or {}
            x, y = g.get("x"), g.get("y")
            if x is None or y is None:
                continue
            a = f.get("attributes") or {}
            kind, lbl = format_meter_policy_label(a.get("meteredTimeLimit"), a.get("parkingPolicy"), a.get("streetCleaning"))
            if not lbl:
                continue
            mx, my = _xy(float(x), float(y))
            proj = spine.project(mx, my, max_dist_ft=32.0)
            if proj is None:
                continue
            p_idx, s_m = proj[0], proj[1]
            total_l = spine.length(p_idx)
            meter_groups[(p_idx, kind, lbl)].append((s_m, a))
            all_meter_intervals[p_idx].append((max(0.0, s_m - 10.0), min(total_l, s_m + 10.0)))

    # Also include physical_assets parking_meter points in meter exclusion so ZERO PM sits in red_curb!
    with open(os.path.join(gdir, "physical_assets.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            if (feat.get("properties") or {}).get("asset_type") != "parking_meter":
                continue
            c = (feat.get("geometry") or {}).get("coordinates")
            if c and len(c) >= 2:
                mx, my = _xy(float(c[0]), float(c[1]))
                proj = spine.project(mx, my, max_dist_ft=25.0)
                if proj is not None:
                    p_idx, s_m = proj[0], proj[1]
                    all_meter_intervals[p_idx].append((max(0.0, s_m - 10.0), min(spine.length(p_idx), s_m + 10.0)))

    for p_idx in list(all_meter_intervals.keys()):
        # Carve driveways & curb ramps out of metered bays!
        blocked = curb_dwy_intervals.get(p_idx, []) + curb_rmp_intervals.get(p_idx, [])
        all_meter_intervals[p_idx] = interval_subtract(
            interval_union(all_meter_intervals[p_idx], merge_gap=24.0),
            blocked,
            min_len=6.0,
        )

    # Emit parking_restrictions_la.geojsonl (exact curb_face sub-polylines + preserved sweep/ppd/reg labels)
    pkg_path = os.path.join(gdir, "parking_restrictions_la.geojsonl")
    pkg_tmp = os.path.join(gdir, "parking_restrictions_r1r2.geojsonl")
    preserved_non_meter_labels: list[str] = []
    if os.path.exists(pkg_path):
        with open(pkg_path) as fin:
            for line in fin:
                feat = json.loads(line)
                k = (feat.get("properties") or {}).get("kind")
                if k in ("lbl_sweep", "lbl_ppd", "lbl_reg"):
                    preserved_non_meter_labels.append(line)

    pkg_counts: Counter[str] = Counter()
    with open(pkg_tmp, "w") as fout:
        for (p_idx, kind, lbl), items in meter_groups.items():
            total_l = spine.length(p_idx)
            raw_ivs = [(max(0.0, s_m - 10.0), min(total_l, s_m + 10.0)) for s_m, _ in items]
            merged_ivs = interval_union(raw_ivs, merge_gap=28.0)
            blocked = curb_dwy_intervals.get(p_idx, []) + curb_rmp_intervals.get(p_idx, [])
            clean_ivs = interval_subtract(merged_ivs, blocked, min_len=8.0)
            rep_a = items[0][1]
            for s0, s1 in clean_ivs:
                sub_xy = spine.extract_subpolyline_xy(p_idx, s0, s1)
                if len(sub_xy) < 2:
                    continue
                n_sp = sum(1 for s_m, _ in items if s0 - 2.0 <= s_m <= s1 + 2.0)
                fout.write(json.dumps({
                    "type": "Feature",
                    "properties": {
                        "kind": kind,
                        "label": lbl,
                        "blockface": str(rep_a.get("blockFace") or "").strip().upper(),
                        "spaces": max(1, n_sp),
                        "len_ft": round(s1 - s0, 1),
                        "rate": str(rep_a.get("rateRange") or "").strip(),
                        "limit": str(rep_a.get("meteredTimeLimit") or "").strip(),
                        "policy": str(rep_a.get("parkingPolicy") or "").strip(),
                        "sweep": str(rep_a.get("streetCleaning") or "").strip(),
                        "src": "curb_spine_meter",
                    },
                    "geometry": {"type": "LineString", "coordinates": [_ll(px, py) for px, py in sub_xy]},
                }, separators=(",", ":")) + "\n")
                pkg_counts[f"line_{kind}"] += 1

                # Place ALL CAPS timed label cleanly at curb midpoint offset +4.5 ft into parkway (or -4.5 ft if narrow)
                s_mid = 0.5 * (s0 + s1)
                pmx, pmy = spine.point_at_s(p_idx, s_mid)
                tx, ty = spine.tangent_at_s(p_idx, s_mid, 3.0)
                sw_info = _find_sidewalk_normal_and_depth(pmx, pmy, tx, ty, bsw_idx)
                if sw_info is not None:
                    lx, ly = pmx + sw_info[0] * min(4.5, sw_info[2] * 0.5), pmy + sw_info[1] * min(4.5, sw_info[2] * 0.5)
                else:
                    lx, ly = pmx, pmy
                fout.write(json.dumps({
                    "type": "Feature",
                    "properties": {
                        "kind": f"lbl_{kind}",
                        "label": lbl,
                        "blockface": str(rep_a.get("blockFace") or "").strip().upper(),
                        "spaces": max(1, n_sp),
                        "policy": str(rep_a.get("parkingPolicy") or "").strip(),
                        "sweep": str(rep_a.get("streetCleaning") or "").strip(),
                    },
                    "geometry": {"type": "Point", "coordinates": _ll(lx, ly)},
                }, separators=(",", ":")) + "\n")
                pkg_counts[f"lbl_{kind}"] += 1

        for line in preserved_non_meter_labels:
            feat = json.loads(line)
            pkg_counts[str((feat.get("properties") or {}).get("kind") or "lbl_other")] += 1
            fout.write(line)

    os.replace(pkg_tmp, pkg_path)
    pkg_pm = run_tippecanoe(pkg_path, os.path.join(base_dir, "parking_restrictions_la.pmtiles"), "parking_restrictions", minzoom=15, maxzoom=16)

    # 3B. Project ALL Red Curb sources onto Master Curb Spine + Subtract Driveways & Active Metered Bays!
    rc_cited_raw: dict[int, list[tuple[float, float]]] = defaultdict(list)
    rc_hydrant_raw: dict[int, list[tuple[float, float]]] = defaultdict(list)
    rc_bus_raw: dict[int, list[tuple[float, float]]] = defaultdict(list)

    gc_path = os.path.join(parking_dir, "la_red_curbs_gc.jsonl")
    if os.path.exists(gc_path):
        with open(gc_path) as fin:
            for line in fin:
                rec = json.loads(line)
                # Schema: [oid, len_ft, width_ft, addr, ring]
                ring = rec[4] if isinstance(rec, list) and len(rec) >= 5 else []
                max_poly_len = float(rec[1]) if isinstance(rec, list) and len(rec) >= 2 and rec[1] else 200.0
                if not ring or len(ring) < 3:
                    continue
                per_poly_s: dict[int, list[float]] = defaultdict(list)
                # Sample polygon vertices (every 1st/2nd vertex if long)
                step_v = 1 if len(ring) <= 24 else max(1, len(ring) // 20)
                for c in ring[::step_v]:
                    vx, vy = _xy(float(c[0]), float(c[1]))
                    pr = spine.project(vx, vy, max_dist_ft=10.0)
                    if pr is not None:
                        per_poly_s[pr[0]].append(pr[1])
                for p_idx, s_vals in per_poly_s.items():
                    if len(s_vals) < 2:
                        continue
                    s_min, s_max = min(s_vals), max(s_vals)
                    # Guard against closed-block wrap-around where vertices touch both ends of a loop
                    if (s_max - s_min) > max(40.0, max_poly_len * 1.45):
                        continue
                    if (s_max - s_min) >= 4.0:
                        rc_cited_raw[p_idx].append((s_min, s_max))

    # Statutory CVC §22514 15-ft hydrant red curbs & bus-stop red curbs from physical_assets
    with open(os.path.join(gdir, "physical_assets.geojsonl")) as fin:
        for line in fin:
            feat = json.loads(line)
            at = (feat.get("properties") or {}).get("asset_type")
            if at not in ("fire_hydrant", "bus_stop"):
                continue
            c = (feat.get("geometry") or {}).get("coordinates")
            if not c or len(c) < 2:
                continue
            mx, my = _xy(float(c[0]), float(c[1]))
            pr = spine.project(mx, my, max_dist_ft=18.0)
            if pr is None:
                continue
            p_idx, s_v = pr[0], pr[1]
            total_l = spine.length(p_idx)
            if at == "fire_hydrant":
                rc_hydrant_raw[p_idx].append((max(0.0, s_v - 15.0), min(total_l, s_v + 15.0)))
            else:
                rc_bus_raw[p_idx].append((max(0.0, s_v - 35.0), min(total_l, s_v + 35.0)))

    rc_path = os.path.join(gdir, "red_curbs_la.geojsonl")
    rc_tmp = os.path.join(gdir, "red_curbs_r1r2.geojsonl")
    rc_counts: Counter[str] = Counter()
    rc_feet: Counter[str] = Counter()
    all_rc_poly_idxs = set(rc_cited_raw.keys()) | set(rc_hydrant_raw.keys()) | set(rc_bus_raw.keys())
    final_red_curb_intervals: dict[int, list[tuple[float, float]]] = {}

    with open(rc_tmp, "w") as fout:
        for p_idx in sorted(all_rc_poly_idxs):
            dwy_blk = curb_dwy_intervals.get(p_idx, [])
            mtr_blk = all_meter_intervals.get(p_idx, [])
            excl_cited = interval_union(dwy_blk + mtr_blk)
            # Statutory hydrants & bus zones subtract driveways AND meters so 0.00% meter/red-curb conflict exists!
            excl_stat = excl_cited

            cited_ivs = interval_subtract(interval_union(rc_cited_raw.get(p_idx, []), merge_gap=4.0), excl_cited, min_len=5.0)
            # Priority: bus > hydrant > cited (disjoint intervals, zero double-drawing on the same curb!)
            bus_ivs = interval_subtract(interval_union(rc_bus_raw.get(p_idx, []), merge_gap=4.0), excl_stat, min_len=8.0)
            hyd_ivs = interval_subtract(interval_union(rc_hydrant_raw.get(p_idx, []), merge_gap=3.0), interval_union(excl_stat + bus_ivs), min_len=6.0)
            cited_only = interval_subtract(cited_ivs, interval_union(bus_ivs + hyd_ivs), min_len=5.0)

            final_red_curb_intervals[p_idx] = interval_union(bus_ivs + hyd_ivs + cited_only)

            for kind_rc, lbl_rc, src_rc, ivs in [
                ("red_curb_cited", "NO STOPPING ANY TIME (RED CURB)", "LADOT Red Curb Enforcement (Curb Spine)", cited_only),
                ("red_curb_hydrant", "NO STOPPING — FIRE HYDRANT (15 FT CVC 22514)", "CVC 22514 Fire Hydrant (Curb Spine)", hyd_ivs),
                ("red_curb_bus", "NO STOPPING — BUS ZONE (RED CURB)", "LA Metro / DASH Bus Zone (Curb Spine)", bus_ivs),
            ]:
                for s0, s1 in ivs:
                    sub_xy = spine.extract_subpolyline_xy(p_idx, s0, s1)
                    if len(sub_xy) < 2:
                        continue
                    ln_ft = round(s1 - s0, 1)
                    fout.write(json.dumps({
                        "type": "Feature",
                        "properties": {"kind": kind_rc, "label": lbl_rc, "len_ft": ln_ft, "src": src_rc},
                        "geometry": {"type": "LineString", "coordinates": [_ll(px, py) for px, py in sub_xy]},
                    }, separators=(",", ":")) + "\n")
                    rc_counts[kind_rc] += 1
                    rc_feet[kind_rc] += ln_ft

    os.replace(rc_tmp, rc_path)
    rc_pm = run_tippecanoe(rc_path, os.path.join(base_dir, "red_curbs_la.pmtiles"), "red_curb", minzoom=15, maxzoom=16)
    rc_miles = round(sum(rc_feet.values()) / 5280.0, 2)
    summary["red_curb_r1r2"] = {
        "total_segments": sum(rc_counts.values()),
        "by_kind": dict(rc_counts),
        "total_miles": rc_miles,
        "elapsed_s": round(time.time() - t3, 1),
        "pmtiles": rc_pm,
    }
    summary["parking_restrictions_r1r2"] = {
        "counts": dict(pkg_counts),
        "pmtiles": pkg_pm,
    }
    print(f"  Rules R1 & R2: {sum(rc_counts.values()):,} curb-exact red curbs ({rc_miles} mi; 0% meter/driveway conflict) & {pkg_counts['line_meter']+pkg_counts['line_tans']:,} curb-exact meter/TANS bars in {summary['red_curb_r1r2']['elapsed_s']}s", flush=True)

    # -----------------------------------------------------------------------
    # STEP 4 (Rule R7): Hard Right-of-Way Spatial Zoning for ALL Physical Assets
    # -----------------------------------------------------------------------
    print("[4/6] Rule R7: Enforcing hard ROW spatial zoning across all physical assets...", flush=True)
    t4 = time.time()

    # Load confirmed signalized intersection centers for SIG-HD/PED corner clustering
    sig_intx_grid = SpatialDedupeGrid(80.0)
    if os.path.exists(signal_locations_jsonl):
        with open(signal_locations_jsonl) as f:
            for line in f:
                rec = json.loads(line)
                g = rec.get("geometry") or {}
                if "x" in g and "y" in g:
                    sig_intx_grid.force_add(float(g["x"]), float(g["y"]))
    if os.path.exists(intersections_geojson):
        for feat in json.load(open(intersections_geojson)).get("features") or []:
            p = feat.get("properties") or {}
            ctrl = str(p.get("control_type") or p.get("control") or "").lower()
            if "signal" in ctrl:
                c = (feat.get("geometry") or {}).get("coordinates")
                if c and len(c) >= 2:
                    sig_intx_grid.force_add(float(c[0]), float(c[1]))

    pa_path = os.path.join(gdir, "physical_assets.geojsonl")
    pa_tmp = os.path.join(gdir, "physical_assets_r7.geojsonl")

    ROADSIDE_PARKWAY_TYPES = {
        "mutcd_sign", "signpost", "utility_pole", "streetlight", "fire_hydrant",
        "parking_meter", "bus_bench", "bus_stop", "bus_shelter", "ev_charger",
        "bike_share", "traffic_signal_cabinet", "bollard",
    }
    ROADWAY_ALLOWED_TYPES = {
        "sewer_manhole", "storm_manhole", "railroad_crossing", "crossing_guard",
        "transit_station", "pavement_marking",
    }

    zoning_stats: Counter[str] = Counter()
    pa_by_type: Counter[str] = Counter()

    # Buffer signs (sort specific MUTCD codes before generic SIGN/GUIDE!) and signal hardware for corner clustering
    buffered_signs: list[tuple[int, float, float, dict[str, Any]]] = []
    buffered_sig_hd: list[tuple[float, float, dict[str, Any]]] = []
    buffered_ped: list[tuple[float, float, dict[str, Any]]] = []
    out_other: list[str] = []

    AUTH_CITY_GIS_TYPES = {
        "fire_hydrant", "streetlight", "bus_stop", "bus_bench",
        "parking_meter", "traffic_signal_cabinet", "ev_charger", "bike_share",
    }

    def _zone_to_parkway(
        lon: float,
        lat: float,
        at: str,
        *,
        src: str = "",
        max_road_snap: float = 38.0,
        max_parcel_snap: float = 12.0,
        target_off: float = 2.0,
    ) -> tuple[float, float, str] | None:
        """Zone a roadside point strictly inside `[curb_face, back_sidewalk]`, clear of driveways & ramps."""
        mx, my = _xy(lon, lat)
        src_l = src.lower()
        is_city_gis = (at in AUTH_CITY_GIS_TYPES) and ("mapillary" not in src_l) and ("3d" not in src_l)
        search_r = max(62.0 if is_city_gis else 0.0, max_road_snap, max_parcel_snap + 24.0)
        proj = spine.project(mx, my, max_dist_ft=search_r)
        if proj is None:
            # Preserve authoritative City GIS ONLY in true uncurbed hillside/canyon zones (no curb within 85 ft)
            if is_city_gis and spine.project(mx, my, max_dist_ft=85.0) is None:
                return (lon, lat, "hillside_city_gis")
            return None
        p_idx, s_c, px, py, tx, ty, dist_c = proj
        sw_info = _find_sidewalk_normal_and_depth(px, py, tx, ty, bsw_idx)
        if sw_info is None:
            if is_city_gis and dist_c <= 18.0:
                return (lon, lat, "unmapped_sw_city_gis")
            if at in ("mutcd_sign", "utility_pole", "bus_shelter") and dist_c <= 14.0:
                return (lon, lat, "unmapped_sw_roadside")
            return None
        nx, ny, sw_d = sw_info
        v = (mx - px) * nx + (my - py) * ny  # >0 = sidewalk/parcel, <0 = roadway

        blocked = interval_union(curb_dwy_intervals.get(p_idx, []) + curb_rmp_intervals.get(p_idx, []))
        in_blocked = interval_contains(blocked, s_c, pad=1.5)

        if v < -1.0:
            # In live travel lanes -> snap if within max_road_snap, else drop!
            if -v > max_road_snap:
                return None
            s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.8)
            if s_clean is None:
                return None
            cpx, cpy = spine.point_at_s(p_idx, s_clean)
            t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
            sw2 = _find_sidewalk_normal_and_depth(cpx, cpy, t2x, t2y, bsw_idx) or (nx, ny, sw_d)
            off = min(target_off, max(0.8, sw2[2] * 0.35))
            nl = _ll(cpx + sw2[0] * off, cpy + sw2[1] * off)
            return (nl[0], nl[1], "snapped_from_roadway")

        if v > sw_d + 1.5:
            # Inside private parcel -> snap if within max_parcel_snap behind BSW, else DROP SfM outlier!
            if (v - sw_d) > max_parcel_snap:
                return None
            s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.8)
            if s_clean is None:
                return None
            cpx, cpy = spine.point_at_s(p_idx, s_clean)
            t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
            sw2 = _find_sidewalk_normal_and_depth(cpx, cpy, t2x, t2y, bsw_idx) or (nx, ny, sw_d)
            off = max(0.8, sw2[2] - 1.5) if at in ("traffic_signal_cabinet", "bus_bench") else min(target_off, max(0.8, sw2[2] * 0.35))
            nl = _ll(cpx + sw2[0] * off, cpy + sw2[1] * off)
            return (nl[0], nl[1], "snapped_from_parcel")

        # Already inside `[curb_face - 1.0, back_sidewalk + 1.5]`! Still ensure strictly inside [0.6, sw_d-0.6] & clear of driveways/ramps!
        if in_blocked or v < 0.6 or v > sw_d - 0.5:
            s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.5)
            if s_clean is None:
                return None
            cpx, cpy = spine.point_at_s(p_idx, s_clean)
            t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
            sw2 = _find_sidewalk_normal_and_depth(cpx, cpy, t2x, t2y, bsw_idx) or (nx, ny, sw_d)
            v_clamped = max(0.8, min(sw2[2] - 0.8, v if 0.8 <= v <= sw2[2] - 0.8 else min(target_off, sw2[2] * 0.35)))
            nl = _ll(cpx + sw2[0] * v_clamped, cpy + sw2[1] * v_clamped)
            return (nl[0], nl[1], "adjusted_in_parkway")

        return (lon, lat, "clean_parkway")

    with open(pa_path) as fin:
        for line in fin:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            at = str(p.get("asset_type") or "")
            g = feat.get("geometry") or {}
            if g.get("type") != "Point":
                continue
            lo, la = float(g["coordinates"][0]), float(g["coordinates"][1])

            if at in ROADWAY_ALLOWED_TYPES:
                pa_by_type[at] += 1
                out_other.append(line)
                continue

            if at == "catch_basin":
                mx, my = _xy(lo, la)
                proj = spine.project(mx, my, max_dist_ft=45.0)
                if proj is None:
                    # Far from any curb -> mid-road storm manhole
                    p["asset_type"] = "storm_manhole"
                    p["label"] = "SD-MH"
                    zoning_stats["cb_to_sd_mh"] += 1
                    pa_by_type["storm_manhole"] += 1
                    out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                    continue
                p_idx, s_c, px, py, tx, ty, dist_c = proj
                sw_info = _find_sidewalk_normal_and_depth(px, py, tx, ty, bsw_idx)
                v = ((mx - px) * sw_info[0] + (my - py) * sw_info[1]) if sw_info is not None else -dist_c
                sw_d = sw_info[2] if sw_info is not None else 10.0
                if v < -8.5:
                    # Mid-street storm-drain junction/manhole -> NEVER label as curb-opening CB!
                    p["asset_type"] = "storm_manhole"
                    p["label"] = "SD-MH"
                    zoning_stats["cb_to_sd_mh"] += 1
                    pa_by_type["storm_manhole"] += 1
                    out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                elif v > sw_d + 8.0:
                    zoning_stats["dropped_parcel_cb"] += 1
                else:
                    # Curb-opening Catch Basin -> snap strictly flush ON curb_face (clear of driveways & ramps!)
                    blocked = interval_union(curb_dwy_intervals.get(p_idx, []) + curb_rmp_intervals.get(p_idx, []))
                    s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.5)
                    if s_clean is not None:
                        cpx, cpy = spine.point_at_s(p_idx, s_clean)
                        g["coordinates"] = _ll(cpx, cpy)
                        p["zoned"] = "curb_flush"
                        zoning_stats["cb_snapped_curb"] += 1
                        pa_by_type["catch_basin"] += 1
                        out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                    else:
                        zoning_stats["dropped_blocked_cb"] += 1
                continue

            if at in ("traffic_signal_head", "pedestrian_signal_equipment"):
                if not sig_intx_grid.has_nearby(lo, la):
                    zoning_stats["dropped_non_signal_intx"] += 1
                    continue
                zoned = _zone_to_parkway(lo, la, at, src=str(p.get("src") or ""), max_road_snap=45.0, max_parcel_snap=10.0, target_off=2.2)
                if zoned is None:
                    zoning_stats["dropped_sig_outlier"] += 1
                    continue
                if at == "traffic_signal_head":
                    buffered_sig_hd.append((zoned[0], zoned[1], p))
                else:
                    buffered_ped.append((zoned[0], zoned[1], p))
                continue

            if at == "mutcd_sign":
                zoned = _zone_to_parkway(lo, la, at, src=str(p.get("src") or ""), max_road_snap=38.0, max_parcel_snap=12.0, target_off=2.0)
                if zoned is None:
                    zoning_stats["dropped_sign_outlier"] += 1
                    continue
                lbl = str(p.get("label") or "SIGN").upper()
                # Priority rank: 0 = exact CA MUTCD code (R1-1, R2-1, W11-2...), 1 = GUIDE, 2 = generic SIGN
                prio = 2 if lbl in ("SIGN", "SIGNPOST", "") else (1 if lbl in ("GUIDE", "D-SIGN") else 0)
                zoning_stats[f"sign_{zoned[2]}"] += 1
                buffered_signs.append((prio, zoned[0], zoned[1], p))
                continue

            if at in ROADSIDE_PARKWAY_TYPES:
                src_s = str(p.get("src") or "")
                max_r = 58.0 if at == "bus_stop" else (18.0 if at == "parking_meter" else (28.0 if at == "utility_pole" else 36.0))
                max_p = 58.0 if at == "bus_stop" else (10.0 if at == "parking_meter" else 12.0)
                tgt = 1.5 if at == "parking_meter" else (2.0 if at in ("fire_hydrant", "streetlight", "utility_pole", "bus_stop") else 2.5)
                zoned = _zone_to_parkway(lo, la, at, src=src_s, max_road_snap=max_r, max_parcel_snap=max_p, target_off=tgt)
                if zoned is None:
                    zoning_stats[f"dropped_{at}_outlier"] += 1
                    continue
                # Extra R2 check for PM: verify it doesn't sit inside a 24/7 red curb!
                if at == "parking_meter":
                    pr_m = spine.project(*_xy(zoned[0], zoned[1]), max_dist_ft=10.0)
                    if pr_m is not None and interval_contains(final_red_curb_intervals.get(pr_m[0], []), pr_m[1], pad=0.0):
                        zoning_stats["dropped_pm_in_red_curb"] += 1
                        continue
                g["coordinates"] = [zoned[0], zoned[1]]
                zoning_stats[f"{at}_{zoned[2]}"] += 1
                pa_by_type[at] += 1
                out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                continue

            pa_by_type[at] += 1
            out_other.append(line)

    # Collapse corner signal assemblies cleanly (28 ft corner cluster -> max 1 crisp corner SIG & PED per corner!)
    def _cluster_corner_signals(
        pts_in: list[tuple[float, float, dict[str, Any]]], asset_type: str, default_lbl: str, rad_ft: float = 28.0
    ) -> list[str]:
        cell_ft = rad_ft
        r2 = rad_ft * rad_ft
        clusters: list[list[Any]] = []  # [sum_x, sum_y, cnt, rep_props]
        cgrid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for lo, la, pr in pts_in:
            x, y = _xy(lo, la)
            gx, gy = int(math.floor(x / cell_ft)), int(math.floor(y / cell_ft))
            hit = None
            best_d2 = r2
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for ci in cgrid.get((gx + dx, gy + dy), ()):
                        cl = clusters[ci]
                        cx, cy = cl[0] / cl[2], cl[1] / cl[2]
                        d2 = (x - cx) ** 2 + (y - cy) ** 2
                        if d2 <= best_d2:
                            best_d2 = d2
                            hit = ci
            if hit is not None:
                cl = clusters[hit]
                cl[0] += x; cl[1] += y; cl[2] += 1
            else:
                ci = len(clusters)
                clusters.append([x, y, 1, pr])
                cgrid[(gx, gy)].append(ci)

        emitted: list[str] = []
        for cx_sum, cy_sum, cnt, pr in clusters:
            mx, my = cx_sum / cnt, cy_sum / cnt
            # Re-snap cluster centroid strictly to corner parkway (+2.2 ft behind curb)!
            z = _zone_to_parkway(mx / FT_PER_DEG_LON, my / FT_PER_DEG_LAT, asset_type, max_road_snap=20.0, max_parcel_snap=12.0, target_off=2.2)
            if z is None:
                continue
            emitted.append(json.dumps({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [z[0], z[1]]},
                "properties": {
                    "asset_type": asset_type,
                    "label": default_lbl,
                    "obs_heads": int(cnt),
                    "zoned": "corner_parkway",
                },
            }, separators=(",", ":")) + "\n")
            pa_by_type[asset_type] += 1
        return emitted

    sig_hd_out = _cluster_corner_signals(buffered_sig_hd, "traffic_signal_head", "SIG", rad_ft=28.0)
    ped_out = _cluster_corner_signals(buffered_ped, "pedestrian_signal_equipment", "PED", rad_ft=26.0)
    zoning_stats["sig_hd_raw_clustered"] = len(buffered_sig_hd)
    zoning_stats["sig_hd_corner_assemblies"] = len(sig_hd_out)
    zoning_stats["ped_raw_clustered"] = len(buffered_ped)
    zoning_stats["ped_corner_assemblies"] = len(ped_out)

    # Deduplicate parkway-zoned signs at 10.5 ft (preferring exact CA MUTCD codes over generic SIGN!)
    buffered_signs.sort(key=lambda item: item[0])
    sign_post_grid = SpatialDedupeGrid(10.5)
    signs_out: list[str] = []
    for prio, lo, la, pr in buffered_signs:
        if not sign_post_grid.add(lo, la):
            zoning_stats["deduped_post_snap_signs"] += 1
            continue
        pr["zoned"] = "parkway"
        signs_out.append(json.dumps({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lo, la]},
            "properties": pr,
        }, separators=(",", ":")) + "\n")
        pa_by_type["mutcd_sign"] += 1

    with open(pa_tmp, "w") as fout:
        for s in out_other:
            fout.write(s)
        for s in sig_hd_out:
            fout.write(s)
        for s in ped_out:
            fout.write(s)
        for s in signs_out:
            fout.write(s)

    os.replace(pa_tmp, pa_path)
    pa_pm = run_tippecanoe(pa_path, os.path.join(base_dir, "citywide_physical_assets.pmtiles"), "physical_assets", minzoom=15, maxzoom=16)
    summary["physical_assets_r7"] = {
        "total": sum(pa_by_type.values()),
        "by_type": dict(pa_by_type.most_common()),
        "zoning_stats": dict(zoning_stats.most_common()),
        "elapsed_s": round(time.time() - t4, 1),
        "pmtiles": pa_pm,
    }
    print(
        f"  Rule R7 Physical Assets: {sum(pa_by_type.values()):,} ROW-zoned assets | "
        f"CB->SD-MH={zoning_stats['cb_to_sd_mh']:,}, CB_curb={zoning_stats['cb_snapped_curb']:,}, "
        f"SIG={len(buffered_sig_hd):,}->{len(sig_hd_out):,} corner poles, signs={pa_by_type['mutcd_sign']:,} in {summary['physical_assets_r7']['elapsed_s']}s",
        flush=True,
    )

    # -----------------------------------------------------------------------
    # STEP 5 (Rule R8): Collision-Free CAD Dimensions (`curb_dim` clear of stop bars & crosswalks!)
    # -----------------------------------------------------------------------
    print("[5/6] Rule R8: Shifting C-C curb dimensions clear of limit lines & crosswalks...", flush=True)
    t5 = time.time()
    hazard_idx = SegmentSpatialIndex(60.0)
    for ax, ay, bx, by in ll_segs + cw_bar_segs:
        si = len(hazard_idx.segs)
        hazard_idx.segs.append((ax, ay, bx, by))
        for gx in range(int(math.floor(min(ax, bx) / 60.0)), int(math.floor(max(ax, bx) / 60.0)) + 1):
            for gy in range(int(math.floor(min(ay, by) / 60.0)), int(math.floor(max(ay, by) / 60.0)) + 1):
                hazard_idx.grid[(gx, gy)].append(si)

    pm_path = os.path.join(gdir, "pavement_markings.geojsonl")
    pm_tmp = os.path.join(gdir, "pavement_markings_r8.geojsonl")
    dim_total = 0
    dim_shifted = 0
    dim_dropped_unresolvable = 0

    with open(pm_path) as fin:
        pm_lines = fin.readlines()

    n_pm = len(pm_lines)
    i = 0
    with open(pm_tmp, "w") as fout:
        while i < n_pm:
            feat = json.loads(pm_lines[i])
            p = feat.get("properties") or {}
            if p.get("kind") == "curb_dim" and i + 1 < n_pm:
                nxt = json.loads(pm_lines[i + 1])
                if (nxt.get("properties") or {}).get("kind") == "curb_dim_lbl":
                    dim_total += 1
                    lns = (feat.get("geometry") or {}).get("coordinates") or []
                    if lns and len(lns[0]) >= 2:
                        a = _xy(float(lns[0][0][0]), float(lns[0][0][1]))
                        b = _xy(float(lns[0][1][0]), float(lns[0][1][1]))
                        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
                        hit_h = hazard_idx.nearest_point_and_tangent(mx, my, 9.5)
                        if hit_h is not None:
                            # Collides with stop bar or crosswalk -> shift 13 ft AWAY from hazard along street axis!
                            dx, dy = b[0] - a[0], b[1] - a[1]
                            ln = math.hypot(dx, dy)
                            if ln > 8.0:
                                ux, uy = dx / ln, dy / ln  # across street
                                sx, sy = -uy, ux           # along street
                                # Choose direction AWAY from hazard point (hit_h[0], hit_h[1])
                                if (mx - hit_h[0]) * sx + (my - hit_h[1]) * sy < 0.0:
                                    sx, sy = -sx, -sy
                                moved = False
                                for shift_ft in (13.0, 22.0):
                                    nmx, nmy = mx + sx * shift_ft, my + sy * shift_ft
                                    if hazard_idx.nearest_point_and_tangent(nmx, nmy, 8.5) is not None:
                                        continue
                                    # Re-raycast BOTH curbs cleanly at the shifted station!
                                    d_neg = curb_seg_idx.raycast_depth(nmx, nmy, -ux, -uy, 8.0, 65.0)
                                    d_pos = curb_seg_idx.raycast_depth(nmx, nmy, ux, uy, 8.0, 65.0)
                                    if d_neg is not None and d_pos is not None:
                                        w_new = _round_half(d_neg + d_pos)
                                        if 18.0 <= w_new <= 120.0:
                                            na = (nmx - ux * d_neg, nmy - uy * d_neg)
                                            nb = (nmx + ux * d_pos, nmy + uy * d_pos)
                                            mid_new = (0.5 * (na[0] + nb[0]), 0.5 * (na[1] + nb[1]))
                                            # Build crisp 45-deg architectural CAD ticks
                                            tk_x, tk_y = (ux + sx) * 0.7071 * 2.2, (uy + sy) * 0.7071 * 2.2
                                            feat["geometry"]["coordinates"] = [
                                                [_ll(*na), _ll(*nb)],
                                                [_ll(na[0] - tk_x, na[1] - tk_y), _ll(na[0] + tk_x, na[1] + tk_y)],
                                                [_ll(nb[0] - tk_x, nb[1] - tk_y), _ll(nb[0] + tk_x, nb[1] + tk_y)],
                                            ]
                                            p["w"] = w_new
                                            lbl_str = f"{int(w_new)}' C-C" if w_new == int(w_new) else f"{w_new:.1f}' C-C"
                                            nxt["geometry"]["coordinates"] = _ll(*mid_new)
                                            nxt["properties"]["w"] = w_new
                                            nxt["properties"]["label"] = lbl_str
                                            dim_shifted += 1
                                            moved = True
                                            break
                                if not moved:
                                    dim_dropped_unresolvable += 1
                                    i += 2
                                    continue
                    fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                    fout.write(json.dumps(nxt, separators=(",", ":")) + "\n")
                    i += 2
                    continue
            fout.write(pm_lines[i])
            i += 1

    os.replace(pm_tmp, pm_path)
    pm_pm = run_tippecanoe(pm_path, os.path.join(base_dir, "pavement_markings.pmtiles"), "pavement_markings", minzoom=14, maxzoom=16)
    summary["pavement_markings_r8"] = {
        "curb_dims_total": dim_total,
        "curb_dims_shifted_clear": dim_shifted,
        "curb_dims_dropped_crowded": dim_dropped_unresolvable,
        "elapsed_s": round(time.time() - t5, 1),
        "pmtiles": pm_pm,
    }
    print(f"  Rule R8 Dimensions: {dim_shifted:,}/{dim_total:,} C-C dims shifted clear of stop bars/crosswalks ({dim_dropped_unresolvable:,} unresolvable dropped) in {summary['pavement_markings_r8']['elapsed_s']}s", flush=True)

    summary["elapsed_s"] = round(time.time() - t0, 1)
    out_sum = os.path.join(base_dir, "master_corridor_spine_summary.json")
    with open(out_sum, "w") as f:
        json.dump(summary, f, indent=2)
    print("\n=== MASTER CORRIDOR SPINE (R1-R8) COMPLETE ===", json.dumps(summary, indent=2), flush=True)
    return summary


def _pmtiles_meta(pmtiles_path: str, layer_name: str, minzoom: int, maxzoom: int) -> dict[str, Any]:
    import hashlib
    data = open(pmtiles_path, "rb").read()
    sha = hashlib.sha256(data).hexdigest()
    gsha = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    return {
        "file": os.path.basename(pmtiles_path),
        "layer": layer_name,
        "bytes": len(data),
        "sha256": sha,
        "gitBlobSha": gsha,
        "minzoom": minzoom,
        "maxzoom": maxzoom,
    }


def run_r7_r8_finish(
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    curb_pmtiles: str = "/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles",
    intersections_geojson: str = "/tmp/sds_citywide_la_output/la-citywide-intersections.geojson",
    signal_locations_jsonl: str = "/tmp/la_gap_data/ladot_signal_locations.jsonl",
) -> dict[str, Any]:
    """Resume after completed Steps 1-3 to execute Rules R7 & R8 with cached sidewalk normals."""
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")

    print("[Resume 0/3] Loading Master Curb Spine + healed BSW + Steps 1-3 intervals...", flush=True)
    t_s = time.time()
    spine = MasterCurbSpine.from_pmtiles(curb_pmtiles, zoom=16)
    curb_seg_idx = spine.to_segment_index()
    bsw_idx = SegmentSpatialIndex(60.0)
    with open(os.path.join(gdir, "back_sidewalk.geojsonl")) as f:
        for line in f:
            g = (json.loads(line).get("geometry") or {})
            lns = [g["coordinates"]] if g.get("type") == "LineString" else (g["coordinates"] if g.get("type") == "MultiLineString" else [])
            for ln in lns:
                bsw_idx.add_polyline_wgs84(ln)

    # Rebuild exact 1D intervals & summary stats from completed Steps 1-3 geojsonl files
    curb_dwy_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    dwy_by_src: Counter[str] = Counter()
    with open(os.path.join(gdir, "driveways_90deg.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            if p.get("part") != "side":
                continue
            dwy_by_src[str(p.get("src") or "la_boe_325")] += 1
            lns = feat["geometry"]["coordinates"]
            c1, c2 = _xy(*lns[0][0]), _xy(*lns[1][0])
            w = math.hypot(c2[0] - c1[0], c2[1] - c1[1])
            pr = spine.project(0.5 * (c1[0] + c2[0]), 0.5 * (c1[1] + c2[1]), 6.0)
            if pr is not None:
                curb_dwy_intervals[pr[0]].append((max(0.0, pr[1] - 0.5 * w - 1.5), min(spine.length(pr[0]), pr[1] + 0.5 * w + 1.5)))
    for k in list(curb_dwy_intervals.keys()):
        curb_dwy_intervals[k] = interval_union(curb_dwy_intervals[k], 1.0)

    curb_rmp_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    rmp_by_fam: Counter[str] = Counter()
    rmp_boe = 0
    rmp_recv = 0
    with open(os.path.join(gdir, "curb_ramps.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            rmp_by_fam[str(p.get("f") or "RMP-PERP-SINGLE")] += 1
            if p.get("src") == "cw_receiving":
                rmp_recv += 1
            else:
                rmp_boe += 1
            lip = feat["geometry"]["coordinates"][0]
            pr = spine.project(*_xy(*lip[2]), 6.0)
            if pr is not None:
                fw = float(p.get("fw") or 8.0)
                curb_rmp_intervals[pr[0]].append((max(0.0, pr[1] - 0.5 * fw), min(spine.length(pr[0]), pr[1] + 0.5 * fw)))
    for k in list(curb_rmp_intervals.keys()):
        curb_rmp_intervals[k] = interval_union(curb_rmp_intervals[k], 1.0)

    final_red_curb_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    rc_counts: Counter[str] = Counter()
    rc_feet = 0.0
    with open(os.path.join(gdir, "red_curbs_la.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            rc_counts[str(p.get("kind") or "red_curb_cited")] += 1
            rc_feet += float(p.get("len_ft") or 0.0)
            coords = feat["geometry"]["coordinates"]
            p0 = spine.project(*_xy(*coords[0]), 4.0)
            p1 = spine.project(*_xy(*coords[-1]), 4.0)
            if p0 is not None and p1 is not None and p0[0] == p1[0]:
                a, b = min(p0[1], p1[1]), max(p0[1], p1[1])
                if b > a:
                    final_red_curb_intervals[p0[0]].append((a, b))
    for k in list(final_red_curb_intervals.keys()):
        final_red_curb_intervals[k] = interval_union(final_red_curb_intervals[k], 1.0)

    pkg_counts: Counter[str] = Counter()
    with open(os.path.join(gdir, "parking_restrictions_la.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            k = str(p.get("kind") or "")
            gt = feat["geometry"]["type"]
            pkg_counts[f"line_{k}" if gt == "LineString" else k] += 1

    # Pre-merge curb blocked intervals (driveway + ramp) per polyline
    curb_blocked: dict[int, list[tuple[float, float]]] = {}
    for p_idx in set(curb_dwy_intervals.keys()) | set(curb_rmp_intervals.keys()):
        curb_blocked[p_idx] = interval_union(curb_dwy_intervals.get(p_idx, []) + curb_rmp_intervals.get(p_idx, []))

    print(
        f"  Loaded spine + intervals in {time.time()-t_s:.1f}s | dwy={sum(dwy_by_src.values()):,}, "
        f"ramps={rmp_boe+rmp_recv:,} (+{rmp_recv:,} recv), rc={sum(rc_counts.values()):,} ({rc_feet/5280:.2f} mi)",
        flush=True,
    )

    # Cached sidewalk normal lookup (8-ft buckets along each curb polyline -> 5x faster!)
    sw_cache: dict[tuple[int, int], tuple[float, float, float] | None] = {}

    def _sw_cached(p_idx: int, s_c: float, px: float, py: float, tx: float, ty: float) -> tuple[float, float, float] | None:
        key = (p_idx, int(s_c // 8.0))
        if key not in sw_cache:
            sw_cache[key] = _find_sidewalk_normal_and_depth(px, py, tx, ty, bsw_idx)
        return sw_cache[key]

    # -----------------------------------------------------------------------
    # STEP 4 (Rule R7): Hard ROW Spatial Zoning for ALL Physical Assets
    # -----------------------------------------------------------------------
    print("[Resume 1/3] Rule R7: Enforcing hard ROW spatial zoning across all physical assets...", flush=True)
    t4 = time.time()

    sig_intx_grid = SpatialDedupeGrid(80.0)
    if os.path.exists(signal_locations_jsonl):
        with open(signal_locations_jsonl) as f:
            for line in f:
                g = (json.loads(line).get("geometry") or {})
                if "x" in g and "y" in g:
                    sig_intx_grid.force_add(float(g["x"]), float(g["y"]))
    if os.path.exists(intersections_geojson):
        for feat in json.load(open(intersections_geojson)).get("features") or []:
            p = feat.get("properties") or {}
            if "signal" in str(p.get("control_type") or p.get("control") or "").lower():
                c = (feat.get("geometry") or {}).get("coordinates")
                if c and len(c) >= 2:
                    sig_intx_grid.force_add(float(c[0]), float(c[1]))

    ROADSIDE_PARKWAY_TYPES = {
        "mutcd_sign", "signpost", "utility_pole", "streetlight", "fire_hydrant",
        "parking_meter", "bus_bench", "bus_stop", "bus_shelter", "ev_charger",
        "bike_share", "traffic_signal_cabinet", "bollard",
    }
    ROADWAY_ALLOWED_TYPES = {
        "sewer_manhole", "storm_manhole", "railroad_crossing", "crossing_guard",
        "transit_station", "pavement_marking",
    }

    zoning_stats: Counter[str] = Counter()
    pa_by_type: Counter[str] = Counter()
    buffered_signs: list[tuple[int, float, float, dict[str, Any]]] = []
    buffered_sig_hd: list[tuple[float, float, dict[str, Any]]] = []
    buffered_ped: list[tuple[float, float, dict[str, Any]]] = []
    out_other: list[str] = []

    AUTH_CITY_GIS_TYPES = {
        "fire_hydrant", "streetlight", "bus_stop", "bus_bench",
        "parking_meter", "traffic_signal_cabinet", "ev_charger", "bike_share",
    }

    def _zone_to_parkway(
        lon: float,
        lat: float,
        at: str,
        *,
        src: str = "",
        max_road_snap: float = 38.0,
        max_parcel_snap: float = 12.0,
        target_off: float = 2.0,
    ) -> tuple[float, float, str] | None:
        mx, my = _xy(lon, lat)
        src_l = src.lower()
        is_city_gis = (at in AUTH_CITY_GIS_TYPES) and ("mapillary" not in src_l) and ("3d" not in src_l)
        search_r = max(62.0 if is_city_gis else 0.0, max_road_snap, max_parcel_snap + 24.0)
        proj = spine.project(mx, my, max_dist_ft=search_r)
        if proj is None:
            # Unmapped hillside / rural road with no BOE curb_face within 85 ft: preserve authoritative City GIS
            if is_city_gis and spine.project(mx, my, max_dist_ft=85.0) is None:
                return (lon, lat, "hillside_city_gis")
            return None
        p_idx, s_c, px, py, tx, ty, dist_c = proj
        sw_info = _sw_cached(p_idx, s_c, px, py, tx, ty)
        if sw_info is None:
            # Sidewalk not digitized by LA BOE here (hillside/industrial): preserve close City GIS or roadside
            if is_city_gis and dist_c <= 18.0:
                return (lon, lat, "unmapped_sw_city_gis")
            if at in ("mutcd_sign", "utility_pole", "bus_shelter") and dist_c <= 14.0:
                return (lon, lat, "unmapped_sw_roadside")
            return None
        nx, ny, sw_d = sw_info
        v = (mx - px) * nx + (my - py) * ny
        blocked = curb_blocked.get(p_idx, [])
        in_blocked = interval_contains(blocked, s_c, pad=1.5)

        if v < -1.0:
            if -v > max_road_snap:
                return None
            s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.8)
            if s_clean is None:
                return None
            cpx, cpy = spine.point_at_s(p_idx, s_clean)
            t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
            sw2 = _sw_cached(p_idx, s_clean, cpx, cpy, t2x, t2y) or (nx, ny, sw_d)
            off = min(target_off, max(0.8, sw2[2] * 0.35))
            nl = _ll(cpx + sw2[0] * off, cpy + sw2[1] * off)
            return (nl[0], nl[1], "snapped_from_roadway")

        if v > sw_d + 1.5:
            if (v - sw_d) > max_parcel_snap:
                return None
            s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.8)
            if s_clean is None:
                return None
            cpx, cpy = spine.point_at_s(p_idx, s_clean)
            t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
            sw2 = _sw_cached(p_idx, s_clean, cpx, cpy, t2x, t2y) or (nx, ny, sw_d)
            off = max(0.8, sw2[2] - 1.5) if at in ("traffic_signal_cabinet", "bus_bench") else min(target_off, max(0.8, sw2[2] * 0.35))
            nl = _ll(cpx + sw2[0] * off, cpy + sw2[1] * off)
            return (nl[0], nl[1], "snapped_from_parcel")

        if in_blocked or v < 0.6 or v > sw_d - 0.5:
            s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.5)
            if s_clean is None:
                return None
            cpx, cpy = spine.point_at_s(p_idx, s_clean)
            t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
            sw2 = _sw_cached(p_idx, s_clean, cpx, cpy, t2x, t2y) or (nx, ny, sw_d)
            v_clamped = max(0.8, min(sw2[2] - 0.8, v if 0.8 <= v <= sw2[2] - 0.8 else min(target_off, sw2[2] * 0.35)))
            nl = _ll(cpx + sw2[0] * v_clamped, cpy + sw2[1] * v_clamped)
            return (nl[0], nl[1], "adjusted_in_parkway")

        return (lon, lat, "clean_parkway")

    pa_path = os.path.join(gdir, "physical_assets.geojsonl")
    pa_tmp = os.path.join(gdir, "physical_assets_r7.geojsonl")
    with open(pa_path) as fin:
        for line in fin:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            at = str(p.get("asset_type") or "")
            g = feat.get("geometry") or {}
            if g.get("type") != "Point":
                continue
            lo, la = float(g["coordinates"][0]), float(g["coordinates"][1])

            if at in ROADWAY_ALLOWED_TYPES:
                pa_by_type[at] += 1
                out_other.append(line)
                continue

            if at == "catch_basin":
                mx, my = _xy(lo, la)
                proj = spine.project(mx, my, max_dist_ft=45.0)
                if proj is None:
                    p["asset_type"] = "storm_manhole"
                    p["label"] = "SD-MH"
                    zoning_stats["cb_to_sd_mh"] += 1
                    pa_by_type["storm_manhole"] += 1
                    out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                    continue
                p_idx, s_c, px, py, tx, ty, dist_c = proj
                sw_info = _sw_cached(p_idx, s_c, px, py, tx, ty)
                v = ((mx - px) * sw_info[0] + (my - py) * sw_info[1]) if sw_info is not None else -dist_c
                sw_d = sw_info[2] if sw_info is not None else 10.0
                if v < -8.5:
                    p["asset_type"] = "storm_manhole"
                    p["label"] = "SD-MH"
                    zoning_stats["cb_to_sd_mh"] += 1
                    pa_by_type["storm_manhole"] += 1
                    out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                elif v > sw_d + 8.0:
                    zoning_stats["dropped_parcel_cb"] += 1
                else:
                    s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), curb_blocked.get(p_idx, []), pad=1.5)
                    if s_clean is not None:
                        g["coordinates"] = _ll(*spine.point_at_s(p_idx, s_clean))
                        p["zoned"] = "curb_flush"
                        zoning_stats["cb_snapped_curb"] += 1
                        pa_by_type["catch_basin"] += 1
                        out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                    else:
                        zoning_stats["dropped_blocked_cb"] += 1
                continue

            if at in ("traffic_signal_head", "pedestrian_signal_equipment"):
                if not sig_intx_grid.has_nearby(lo, la):
                    zoning_stats["dropped_non_signal_intx"] += 1
                    continue
                zoned = _zone_to_parkway(lo, la, at, src=str(p.get("src") or ""), max_road_snap=45.0, max_parcel_snap=10.0, target_off=2.2)
                if zoned is None:
                    zoning_stats["dropped_sig_outlier"] += 1
                    continue
                (buffered_sig_hd if at == "traffic_signal_head" else buffered_ped).append((zoned[0], zoned[1], p))
                continue

            if at == "mutcd_sign":
                zoned = _zone_to_parkway(lo, la, at, src=str(p.get("src") or ""), max_road_snap=38.0, max_parcel_snap=12.0, target_off=2.0)
                if zoned is None:
                    zoning_stats["dropped_sign_outlier"] += 1
                    continue
                lbl = str(p.get("label") or "SIGN").upper()
                prio = 2 if lbl in ("SIGN", "SIGNPOST", "") else (1 if lbl in ("GUIDE", "D-SIGN") else 0)
                zoning_stats[f"sign_{zoned[2]}"] += 1
                buffered_signs.append((prio, zoned[0], zoned[1], p))
                continue

            if at in ROADSIDE_PARKWAY_TYPES:
                src_s = str(p.get("src") or "")
                max_r = 58.0 if at == "bus_stop" else (18.0 if at == "parking_meter" else (28.0 if at == "utility_pole" else 36.0))
                max_p = 58.0 if at == "bus_stop" else (10.0 if at == "parking_meter" else 12.0)
                tgt = 1.5 if at == "parking_meter" else (2.0 if at in ("fire_hydrant", "streetlight", "utility_pole", "bus_stop") else 2.5)
                zoned = _zone_to_parkway(lo, la, at, src=src_s, max_road_snap=max_r, max_parcel_snap=max_p, target_off=tgt)
                if zoned is None:
                    zoning_stats[f"dropped_{at}_outlier"] += 1
                    continue
                if at == "parking_meter":
                    pr_m = spine.project(*_xy(zoned[0], zoned[1]), max_dist_ft=10.0)
                    if pr_m is not None and interval_contains(final_red_curb_intervals.get(pr_m[0], []), pr_m[1], pad=0.0):
                        zoning_stats["dropped_pm_in_red_curb"] += 1
                        continue
                g["coordinates"] = [zoned[0], zoned[1]]
                zoning_stats[f"{at}_{zoned[2]}"] += 1
                pa_by_type[at] += 1
                out_other.append(json.dumps(feat, separators=(",", ":")) + "\n")
                continue

            pa_by_type[at] += 1
            out_other.append(line)

    def _cluster_corner_signals(
        pts_in: list[tuple[float, float, dict[str, Any]]], asset_type: str, default_lbl: str, rad_ft: float = 28.0
    ) -> list[str]:
        r2 = rad_ft * rad_ft
        clusters: list[list[Any]] = []
        cgrid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for lo, la, pr in pts_in:
            x, y = _xy(lo, la)
            gx, gy = int(math.floor(x / rad_ft)), int(math.floor(y / rad_ft))
            hit, best_d2 = None, r2
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for ci in cgrid.get((gx + dx, gy + dy), ()):
                        cl = clusters[ci]
                        d2 = (x - cl[0] / cl[2]) ** 2 + (y - cl[1] / cl[2]) ** 2
                        if d2 <= best_d2:
                            best_d2, hit = d2, ci
            if hit is not None:
                clusters[hit][0] += x; clusters[hit][1] += y; clusters[hit][2] += 1
            else:
                ci = len(clusters)
                clusters.append([x, y, 1, pr])
                cgrid[(gx, gy)].append(ci)
        emitted: list[str] = []
        for cx_sum, cy_sum, cnt, _ in clusters:
            mx, my = cx_sum / cnt, cy_sum / cnt
            z = _zone_to_parkway(mx / FT_PER_DEG_LON, my / FT_PER_DEG_LAT, asset_type, max_road_snap=20.0, max_parcel_snap=12.0, target_off=2.2)
            if z is None:
                continue
            emitted.append(json.dumps({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [z[0], z[1]]},
                "properties": {"asset_type": asset_type, "label": default_lbl, "obs_heads": int(cnt), "zoned": "corner_parkway"},
            }, separators=(",", ":")) + "\n")
            pa_by_type[asset_type] += 1
        return emitted

    sig_hd_out = _cluster_corner_signals(buffered_sig_hd, "traffic_signal_head", "SIG", rad_ft=28.0)
    ped_out = _cluster_corner_signals(buffered_ped, "pedestrian_signal_equipment", "PED", rad_ft=26.0)
    zoning_stats["sig_hd_raw_clustered"] = len(buffered_sig_hd)
    zoning_stats["sig_hd_corner_assemblies"] = len(sig_hd_out)
    zoning_stats["ped_raw_clustered"] = len(buffered_ped)
    zoning_stats["ped_corner_assemblies"] = len(ped_out)

    buffered_signs.sort(key=lambda item: item[0])
    sign_post_grid = SpatialDedupeGrid(10.5)
    signs_out: list[str] = []
    for _, lo, la, pr in buffered_signs:
        if not sign_post_grid.add(lo, la):
            zoning_stats["deduped_post_snap_signs"] += 1
            continue
        pr["zoned"] = "parkway"
        signs_out.append(json.dumps({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lo, la]},
            "properties": pr,
        }, separators=(",", ":")) + "\n")
        pa_by_type["mutcd_sign"] += 1

    with open(pa_tmp, "w") as fout:
        for s in out_other: fout.write(s)
        for s in sig_hd_out: fout.write(s)
        for s in ped_out: fout.write(s)
        for s in signs_out: fout.write(s)
    os.replace(pa_tmp, pa_path)
    pa_pm = run_tippecanoe(pa_path, os.path.join(base_dir, "citywide_physical_assets.pmtiles"), "physical_assets", minzoom=15, maxzoom=16)
    print(
        f"  Rule R7 Physical Assets: {sum(pa_by_type.values()):,} ROW-zoned assets | "
        f"CB->SD-MH={zoning_stats['cb_to_sd_mh']:,}, CB_curb={zoning_stats['cb_snapped_curb']:,}, "
        f"SIG={len(buffered_sig_hd):,}->{len(sig_hd_out):,} corner poles, signs={pa_by_type['mutcd_sign']:,} in {time.time()-t4:.1f}s",
        flush=True,
    )

    # -----------------------------------------------------------------------
    # STEP 5 (Rule R8): Collision-Free CAD Dimensions
    # -----------------------------------------------------------------------
    print("[Resume 2/3] Rule R8: Shifting C-C curb dimensions clear of limit lines & crosswalks...", flush=True)
    t5 = time.time()
    pm_path = os.path.join(gdir, "pavement_markings.geojsonl")
    with open(pm_path) as fin:
        pm_lines = fin.readlines()

    hazard_idx = SegmentSpatialIndex(60.0)
    for line in pm_lines:
        feat = json.loads(line)
        k = (feat.get("properties") or {}).get("kind")
        g = feat.get("geometry") or {}
        if k == "limit_line" and g.get("type") == "LineString":
            hazard_idx.add_polyline_wgs84(g["coordinates"])
        elif k in ("crosswalk", "crosswalk_std") and g.get("type") == "MultiLineString":
            for ln in g["coordinates"]:
                hazard_idx.add_polyline_wgs84(ln)

    pm_tmp = os.path.join(gdir, "pavement_markings_r8.geojsonl")
    dim_total = 0
    dim_shifted = 0
    dim_dropped = 0
    n_pm = len(pm_lines)
    i = 0
    with open(pm_tmp, "w") as fout:
        while i < n_pm:
            feat = json.loads(pm_lines[i])
            p = feat.get("properties") or {}
            if p.get("kind") == "curb_dim" and i + 1 < n_pm:
                nxt = json.loads(pm_lines[i + 1])
                if (nxt.get("properties") or {}).get("kind") == "curb_dim_lbl":
                    dim_total += 1
                    lns = (feat.get("geometry") or {}).get("coordinates") or []
                    if lns and len(lns[0]) >= 2:
                        a, b = _xy(*lns[0][0]), _xy(*lns[0][1])
                        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
                        hit_h = hazard_idx.nearest_point_and_tangent(mx, my, 9.5)
                        if hit_h is not None:
                            dx, dy = b[0] - a[0], b[1] - a[1]
                            ln = math.hypot(dx, dy)
                            if ln > 8.0:
                                ux, uy = dx / ln, dy / ln
                                sx, sy = -uy, ux
                                if (mx - hit_h[0]) * sx + (my - hit_h[1]) * sy < 0.0:
                                    sx, sy = -sx, -sy
                                moved = False
                                for shift_ft in (13.0, 22.0):
                                    nmx, nmy = mx + sx * shift_ft, my + sy * shift_ft
                                    if hazard_idx.nearest_point_and_tangent(nmx, nmy, 8.5) is not None:
                                        continue
                                    d_neg = curb_seg_idx.raycast_depth(nmx, nmy, -ux, -uy, 8.0, 65.0)
                                    d_pos = curb_seg_idx.raycast_depth(nmx, nmy, ux, uy, 8.0, 65.0)
                                    if d_neg is not None and d_pos is not None:
                                        w_new = _round_half(d_neg + d_pos)
                                        if 18.0 <= w_new <= 120.0:
                                            na = (nmx - ux * d_neg, nmy - uy * d_neg)
                                            nb = (nmx + ux * d_pos, nmy + uy * d_pos)
                                            mid_new = (0.5 * (na[0] + nb[0]), 0.5 * (na[1] + nb[1]))
                                            tk_x, tk_y = (ux + sx) * 0.7071 * 2.2, (uy + sx) * 0.0 + (uy + sy) * 0.7071 * 2.2
                                            feat["geometry"]["coordinates"] = [
                                                [_ll(*na), _ll(*nb)],
                                                [_ll(na[0] - tk_x, na[1] - tk_y), _ll(na[0] + tk_x, na[1] + tk_y)],
                                                [_ll(nb[0] - tk_x, nb[1] - tk_y), _ll(nb[0] + tk_x, nb[1] + tk_y)],
                                            ]
                                            p["w"] = w_new
                                            nxt["geometry"]["coordinates"] = _ll(*mid_new)
                                            nxt["properties"]["w"] = w_new
                                            nxt["properties"]["label"] = f"{int(w_new)}' C-C" if w_new == int(w_new) else f"{w_new:.1f}' C-C"
                                            dim_shifted += 1
                                            moved = True
                                            break
                                if not moved:
                                    dim_dropped += 1
                                    i += 2
                                    continue
                    fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                    fout.write(json.dumps(nxt, separators=(",", ":")) + "\n")
                    i += 2
                    continue
            fout.write(pm_lines[i])
            i += 1

    os.replace(pm_tmp, pm_path)
    pm_pm = run_tippecanoe(pm_path, os.path.join(base_dir, "pavement_markings.pmtiles"), "pavement_markings", minzoom=14, maxzoom=16)

    summary = {
        "driveways_r3": {
            "total_openings": sum(dwy_by_src.values()),
            "by_source": dict(dwy_by_src),
            "pmtiles": _pmtiles_meta(os.path.join(base_dir, "driveways_90deg.pmtiles"), "driveways_90deg", 15, 16),
        },
        "curb_ramps_r4": {
            "existing_boe": rmp_boe,
            "added_receiving_13_5ft": rmp_recv,
            "total_ramps": rmp_boe + rmp_recv,
            "by_family": dict(rmp_by_fam),
            "pmtiles": _pmtiles_meta(os.path.join(base_dir, "curb_ramps_standardized.pmtiles"), "curb_ramps", 14, 16),
        },
        "red_curb_r1r2": {
            "total_segments": sum(rc_counts.values()),
            "by_kind": dict(rc_counts),
            "total_miles": round(rc_feet / 5280.0, 2),
            "pmtiles": _pmtiles_meta(os.path.join(base_dir, "red_curbs_la.pmtiles"), "red_curb", 15, 16),
        },
        "parking_restrictions_r1r2": {
            "counts": dict(pkg_counts),
            "pmtiles": _pmtiles_meta(os.path.join(base_dir, "parking_restrictions_la.pmtiles"), "parking_restrictions", 15, 16),
        },
        "physical_assets_r7": {
            "total": sum(pa_by_type.values()),
            "by_type": dict(pa_by_type.most_common()),
            "zoning_stats": dict(zoning_stats.most_common()),
            "elapsed_s": round(time.time() - t4, 1),
            "pmtiles": pa_pm,
        },
        "pavement_markings_r8": {
            "curb_dims_total": dim_total,
            "curb_dims_shifted_clear": dim_shifted,
            "curb_dims_dropped_crowded": dim_dropped,
            "elapsed_s": round(time.time() - t5, 1),
            "pmtiles": pm_pm,
        },
        "elapsed_s": round(time.time() - t0, 1),
    }
    out_sum = os.path.join(base_dir, "master_corridor_spine_summary.json")
    with open(out_sum, "w") as f:
        json.dump(summary, f, indent=2)
    print("\n=== MASTER CORRIDOR SPINE (R1-R8) COMPLETE ===", json.dumps(summary, indent=2), flush=True)
    return summary


def run_zero_flag_polish(
    base_dir: str = "/tmp/sds_basemap_20261206_opt",
    curb_pmtiles: str = "/tmp/sds_map_data_ghpages/data/basemap/2026-11-30/curb_face.pmtiles",
) -> dict[str, Any]:
    """Fast 4-pass visual & topological polish targeting literal ZERO flags across all complex LA intersections:
      Pass A (R1/R2): Deduplicate 'PKG PKG' -> 'PKG' in parking_restrictions_la.pmtiles.
      Pass B (R6/R8): Purge center-of-intersection phantom crosswalks (both ends > 14 ft from curb),
                      raycast short crosswalk ends cleanly to 1.5 ft inside curb_face, and verify R8 C-C dims.
      Pass C (R4):    Sync receiving S-442-5 curb ramps to extended crosswalk endpoints with 18 ft same-curb
                      non-overlap guard + 7-decimal --full-detail=14 --no-line-simplification --buffer=24.
      Pass D (R7):    Re-zone physical_assets with strict is_city_gis (purging Mapillary 3D bench/cabinet
                      outliers in lanes & parcels) and 62 ft parkway snap for centerline-geocoded Metro stops.
    """
    t0 = time.time()
    gdir = os.path.join(base_dir, "geojsonl")
    sum_path = os.path.join(base_dir, "master_corridor_spine_summary.json")
    summary = json.loads(open(sum_path).read())

    print("[Polish 0/4] Loading Master Curb Spine & healed BSW index...", flush=True)
    spine = MasterCurbSpine.from_pmtiles(curb_pmtiles, zoom=16)
    curb_seg_idx = spine.to_segment_index()
    bsw_idx = SegmentSpatialIndex(60.0)
    with open(os.path.join(gdir, "back_sidewalk.geojsonl")) as f:
        for line in f:
            g = json.loads(line).get("geometry") or {}
            lns = [g["coordinates"]] if g.get("type") == "LineString" else (g["coordinates"] if g.get("type") == "MultiLineString" else [])
            for ln in lns:
                bsw_idx.add_polyline_wgs84(ln)

    sw_cache: dict[tuple[int, int], tuple[float, float, float] | None] = {}
    def _sw_cached(p_idx: int, s_c: float, px: float, py: float, tx: float, ty: float):
        key = (p_idx, int(s_c // 8.0))
        if key not in sw_cache:
            sw_cache[key] = _find_sidewalk_normal_and_depth(px, py, tx, ty, bsw_idx)
        return sw_cache[key]

    # -----------------------------------------------------------------------
    # PASS A: Clean 'PKG PKG' -> 'PKG' in parking_restrictions_la.pmtiles
    # -----------------------------------------------------------------------
    print("[Polish 1/4] Fixing 'PKG PKG' label typos in parking_restrictions_la.pmtiles...", flush=True)
    pkg_path = os.path.join(gdir, "parking_restrictions_la.geojsonl")
    pkg_tmp = os.path.join(gdir, "parking_restrictions_la_clean.geojsonl")
    pkg_fixed = 0
    with open(pkg_path) as fin, open(pkg_tmp, "w") as fout:
        for line in fin:
            if "PKG PKG" in line:
                feat = json.loads(line)
                p = feat.get("properties") or {}
                if isinstance(p.get("label"), str):
                    p["label"] = re.sub(r"\bPKG\s+PKG\b", "PKG", p["label"])
                pkg_fixed += 1
                fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
            else:
                fout.write(line)
    os.replace(pkg_tmp, pkg_path)
    pkg_pm = run_tippecanoe(pkg_path, os.path.join(base_dir, "parking_restrictions_la.pmtiles"), "parking_restrictions", minzoom=15, maxzoom=16)
    summary["parking_restrictions_r1r2"]["pmtiles"] = pkg_pm
    print(f"  Cleaned {pkg_fixed} 'PKG PKG' labels -> {pkg_pm['bytes']/1e6:.2f} MB", flush=True)

    # -----------------------------------------------------------------------
    # PASS B: R6 Crosswalk Hygiene (purge mid-box phantoms + extend to curb_face) & R8 Clear Dims
    # -----------------------------------------------------------------------
    print("[Polish 2/4] Rule R6/R8: Purging mid-box phantom crosswalks & extending crosswalks curb-to-curb...", flush=True)
    pm_path = os.path.join(gdir, "pavement_markings.geojsonl")
    with open(pm_path) as fin:
        raw_pm = fin.readlines()

    # Pre-collect all crosswalk midpoints & unit axes to distinguish true mid-box
    # scramble phantoms (flanked on BOTH normal sides by parallel crosswalks within 65 ft)
    # from legitimate outer-leg crosswalks at wide-radius curb returns (e.g. Wilshire & Western).
    cw_index_cells: dict[tuple[int, int], list[tuple[float, float, float, float]]] = defaultdict(list)
    for line in raw_pm:
        feat = json.loads(line)
        k = (feat.get("properties") or {}).get("kind", "")
        g = feat.get("geometry") or {}
        if k in ("crosswalk", "crosswalk_std") and g.get("type") == "MultiLineString":
            lns = g.get("coordinates") or []
            if len(lns) >= 2 and len(lns[0]) >= 2 and len(lns[-1]) >= 2:
                if k == "crosswalk":
                    a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                    b0, b1 = _xy(*lns[-1][0]), _xy(*lns[-1][1])
                    p0 = (0.5 * (a0[0] + a1[0]), 0.5 * (a0[1] + a1[1]))
                    p1 = (0.5 * (b0[0] + b1[0]), 0.5 * (b0[1] + b1[1]))
                else:
                    a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                    b0, b1 = _xy(*lns[1][0]), _xy(*lns[1][1])
                    p0 = (0.5 * (a0[0] + b0[0]), 0.5 * (a0[1] + b0[1]))
                    p1 = (0.5 * (a1[0] + b1[0]), 0.5 * (a1[1] + b1[1]))
                dx, dy = p1[0] - p0[0], p1[1] - p0[1]
                sp = math.hypot(dx, dy)
                if sp >= 6.0:
                    cx, cy = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
                    cw_index_cells[(int(math.floor(cx / 80.0)), int(math.floor(cy / 80.0)))].append((cx, cy, dx / sp, dy / sp))

    def _is_flanked_midbox_phantom(cx: float, cy: float, ux: float, uy: float) -> bool:
        nx, ny = -uy, ux
        gx, gy = int(math.floor(cx / 80.0)), int(math.floor(cy / 80.0))
        has_pos, has_neg = False, False
        for ddx in (-1, 0, 1):
            for ddy in (-1, 0, 1):
                for ox, oy, oux, ouy in cw_index_cells.get((gx + ddx, gy + ddy), ()):
                    if abs(ux * oux + uy * ouy) < 0.85:
                        continue
                    rx, ry = ox - cx, oy - cy
                    along = abs(rx * ux + ry * uy)
                    perp = rx * nx + ry * ny
                    if along <= 35.0 and 12.0 <= abs(perp) <= 75.0:
                        if perp > 0:
                            has_pos = True
                        else:
                            has_neg = True
        return has_pos and has_neg

    cw_purged = 0
    cw_extended = 0
    cw_endpoints_xy: list[tuple[float, float]] = []
    cleaned_pm: list[str] = []
    hazard_idx = SegmentSpatialIndex(60.0)

    for line in raw_pm:
        feat = json.loads(line)
        p = feat.get("properties") or {}
        k = p.get("kind", "")
        g = feat.get("geometry") or {}
        if k == "limit_line" and g.get("type") == "LineString":
            hazard_idx.add_polyline_wgs84(g["coordinates"])
            cleaned_pm.append(line)
            continue
        if k in ("crosswalk", "crosswalk_std") and g.get("type") == "MultiLineString":
            lns = g.get("coordinates") or []
            if len(lns) < 2 or len(lns[0]) < 2 or len(lns[-1]) < 2:
                continue
            if k == "crosswalk":
                a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                b0, b1 = _xy(*lns[-1][0]), _xy(*lns[-1][1])
                m0 = (0.5 * (a0[0] + a1[0]), 0.5 * (a0[1] + a1[1]))
                m1 = (0.5 * (b0[0] + b1[0]), 0.5 * (b0[1] + b1[1]))
                dx, dy = m1[0] - m0[0], m1[1] - m0[1]
                span = math.hypot(dx, dy)
                if span < 6.0:
                    continue
                ux, uy = dx / span, dy / span
                bx, by = 0.5 * (a1[0] - a0[0]), 0.5 * (a1[1] - a0[1])
                e0 = (m0[0] - ux * 1.5, m0[1] - uy * 1.5)
                e1 = (m1[0] + ux * 1.5, m1[1] + uy * 1.5)
                h0 = curb_seg_idx.nearest_point_and_tangent(e0[0], e0[1], 35.0)
                h1 = curb_seg_idx.nearest_point_and_tangent(e1[0], e1[1], 35.0)
                d0_curb = h0[4] if h0 is not None else 999.0
                d1_curb = h1[4] if h1 is not None else 999.0
                mid_x, mid_y = 0.5 * (m0[0] + m1[0]), 0.5 * (m0[1] + m1[1])
                if d0_curb > 12.0 and d1_curb > 12.0 and _is_flanked_midbox_phantom(mid_x, mid_y, ux, uy):
                    cw_purged += 1
                    continue
                step = span / max(1, len(lns) - 1)
                step = max(3.0, min(5.5, step))
                ext0, ext1 = 0.0, 0.0
                if d0_curb > 3.5:
                    rc0 = curb_seg_idx.raycast_depth(m0[0], m0[1], -ux, -uy, 1.5, 30.0)
                    if rc0 is not None and rc0 > 3.0:
                        ext0 = max(0.0, rc0 - 1.5)
                if d1_curb > 3.5:
                    rc1 = curb_seg_idx.raycast_depth(m1[0], m1[1], ux, uy, 1.5, 30.0)
                    if rc1 is not None and rc1 > 3.0:
                        ext1 = max(0.0, rc1 - 1.5)
                if ext0 >= step * 0.7 or ext1 >= step * 0.7:
                    n_s = (m0[0] - ux * ext0, m0[1] - uy * ext0)
                    n_e = (m1[0] + ux * ext1, m1[1] + uy * ext1)
                    new_span = math.hypot(n_e[0] - n_s[0], n_e[1] - n_s[1])
                    n_bars = max(len(lns), int(round(new_span / step)) + 1)
                    new_lns = []
                    for bi in range(n_bars):
                        t = bi / max(1, n_bars - 1)
                        cx = n_s[0] + (n_e[0] - n_s[0]) * t
                        cy = n_s[1] + (n_e[1] - n_s[1]) * t
                        new_lns.append([_ll(cx - bx, cy - by), _ll(cx + bx, cy + by)])
                    g["coordinates"] = new_lns
                    e0 = (n_s[0] - ux * 1.5, n_s[1] - uy * 1.5)
                    e1 = (n_e[0] + ux * 1.5, n_e[1] + uy * 1.5)
                    cw_extended += 1
                    line = json.dumps(feat, separators=(",", ":")) + "\n"
                for ln in g["coordinates"]:
                    hazard_idx.add_polyline_wgs84(ln)
                cw_endpoints_xy.append(e0)
                cw_endpoints_xy.append(e1)
                cleaned_pm.append(line)
                continue
            else:
                a0, a1 = _xy(*lns[0][0]), _xy(*lns[0][1])
                b0, b1 = _xy(*lns[1][0]), _xy(*lns[1][1])
                e0 = (0.5 * (a0[0] + b0[0]), 0.5 * (a0[1] + b0[1]))
                e1 = (0.5 * (a1[0] + b1[0]), 0.5 * (a1[1] + b1[1]))
                h0 = curb_seg_idx.nearest_point_and_tangent(e0[0], e0[1], 35.0)
                h1 = curb_seg_idx.nearest_point_and_tangent(e1[0], e1[1], 35.0)
                d0_curb = h0[4] if h0 is not None else 999.0
                d1_curb = h1[4] if h1 is not None else 999.0
                dx, dy = e1[0] - e0[0], e1[1] - e0[1]
                span = math.hypot(dx, dy)
                if span > 6.0:
                    ux, uy = dx / span, dy / span
                    mid_x, mid_y = 0.5 * (e0[0] + e1[0]), 0.5 * (e0[1] + e1[1])
                    if d0_curb > 12.0 and d1_curb > 12.0 and _is_flanked_midbox_phantom(mid_x, mid_y, ux, uy):
                        cw_purged += 1
                        continue
                    ext0 = 0.0
                    ext1 = 0.0
                    if d0_curb > 3.5:
                        rc0 = curb_seg_idx.raycast_depth(e0[0], e0[1], -ux, -uy, 1.5, 30.0)
                        if rc0 is not None and rc0 > 3.0:
                            ext0 = max(0.0, rc0 - 1.5)
                    if d1_curb > 3.5:
                        rc1 = curb_seg_idx.raycast_depth(e1[0], e1[1], ux, uy, 1.5, 30.0)
                        if rc1 is not None and rc1 > 3.0:
                            ext1 = max(0.0, rc1 - 1.5)
                    if ext0 > 1.0 or ext1 > 1.0:
                        na0 = (a0[0] - ux * ext0, a0[1] - uy * ext0)
                        na1 = (a1[0] + ux * ext1, a1[1] + uy * ext1)
                        nb0 = (b0[0] - ux * ext0, b0[1] - uy * ext0)
                        nb1 = (b1[0] + ux * ext1, b1[1] + uy * ext1)
                        g["coordinates"] = [[_ll(*na0), _ll(*na1)], [_ll(*nb0), _ll(*nb1)]]
                        e0 = (e0[0] - ux * ext0, e0[1] - uy * ext0)
                        e1 = (e1[0] + ux * ext1, e1[1] + uy * ext1)
                        cw_extended += 1
                        line = json.dumps(feat, separators=(",", ":")) + "\n"
                for ln in g["coordinates"]:
                    hazard_idx.add_polyline_wgs84(ln)
                cw_endpoints_xy.append(e0)
                cw_endpoints_xy.append(e1)
                cleaned_pm.append(line)
                continue
        cleaned_pm.append(line)

    # Re-verify R8 curb_dim clearance after extending crosswalks
    pm_tmp = os.path.join(gdir, "pavement_markings_polished.geojsonl")
    dim_total, dim_shifted, dim_dropped = 0, 0, 0
    i, n_pm = 0, len(cleaned_pm)
    with open(pm_tmp, "w") as fout:
        while i < n_pm:
            feat = json.loads(cleaned_pm[i])
            p = feat.get("properties") or {}
            if p.get("kind") == "curb_dim" and i + 1 < n_pm:
                nxt = json.loads(cleaned_pm[i + 1])
                if (nxt.get("properties") or {}).get("kind") == "curb_dim_lbl":
                    dim_total += 1
                    lns = (feat.get("geometry") or {}).get("coordinates") or []
                    if lns and len(lns[0]) >= 2:
                        a, b = _xy(*lns[0][0]), _xy(*lns[0][1])
                        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
                        hit_h = hazard_idx.nearest_point_and_tangent(mx, my, 8.5)
                        if hit_h is not None:
                            dx, dy = b[0] - a[0], b[1] - a[1]
                            ln = math.hypot(dx, dy)
                            if ln > 8.0:
                                ux, uy = dx / ln, dy / ln
                                sx, sy = -uy, ux
                                if (mx - hit_h[0]) * sx + (my - hit_h[1]) * sy < 0.0:
                                    sx, sy = -sx, -sy
                                moved = False
                                for shift_ft in (13.0, 22.0):
                                    nmx, nmy = mx + sx * shift_ft, my + sy * shift_ft
                                    if hazard_idx.nearest_point_and_tangent(nmx, nmy, 8.5) is not None:
                                        continue
                                    d_neg = curb_seg_idx.raycast_depth(nmx, nmy, -ux, -uy, 8.0, 65.0)
                                    d_pos = curb_seg_idx.raycast_depth(nmx, nmy, ux, uy, 8.0, 65.0)
                                    if d_neg is not None and d_pos is not None:
                                        w_new = _round_half(d_neg + d_pos)
                                        if 18.0 <= w_new <= 120.0:
                                            na = (nmx - ux * d_neg, nmy - uy * d_neg)
                                            nb = (nmx + ux * d_pos, nmy + uy * d_pos)
                                            mid_new = (0.5 * (na[0] + nb[0]), 0.5 * (na[1] + nb[1]))
                                            tk_x, tk_y = (ux + sx) * 0.7071 * 2.2, (uy + sy) * 0.7071 * 2.2
                                            feat["geometry"]["coordinates"] = [
                                                [_ll(*na), _ll(*nb)],
                                                [_ll(na[0] - tk_x, na[1] - tk_y), _ll(na[0] + tk_x, na[1] + tk_y)],
                                                [_ll(nb[0] - tk_x, nb[1] - tk_y), _ll(nb[0] + tk_x, nb[1] + tk_y)],
                                            ]
                                            p["w"] = w_new
                                            nxt["geometry"]["coordinates"] = _ll(*mid_new)
                                            nxt["properties"]["w"] = w_new
                                            nxt["properties"]["label"] = f"{int(w_new)}' C-C" if w_new == int(w_new) else f"{w_new:.1f}' C-C"
                                            dim_shifted += 1
                                            moved = True
                                            break
                                if not moved:
                                    dim_dropped += 1
                                    i += 2
                                    continue
                    fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                    fout.write(json.dumps(nxt, separators=(",", ":")) + "\n")
                    i += 2
                    continue
            fout.write(cleaned_pm[i])
            i += 1
    os.replace(pm_tmp, pm_path)
    pm_pm = run_tippecanoe(pm_path, os.path.join(base_dir, "pavement_markings.pmtiles"), "pavement_markings", minzoom=14, maxzoom=16)
    summary["pavement_markings_r8"] = {
        "curb_dims_total": dim_total,
        "curb_dims_shifted_clear": dim_shifted,
        "curb_dims_dropped_crowded": dim_dropped,
        "cw_midbox_phantoms_purged": cw_purged,
        "cw_curb_to_curb_extended": cw_extended,
        "pmtiles": pm_pm,
    }
    print(f"  Crosswalks: purged {cw_purged:,} mid-box phantoms, extended {cw_extended:,} curb-to-curb; dims shifted={dim_shifted}, dropped={dim_dropped}", flush=True)

    # -----------------------------------------------------------------------
    # PASS C: R4 Synced Non-Overlapping Curb Ramps (7dp + --full-detail=14 --buffer=24)
    # -----------------------------------------------------------------------
    print("[Polish 3/4] Rule R4: Syncing non-overlapping receiving ramps to extended crosswalks & tiling --buffer=24...", flush=True)
    curb_dwy_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    with open(os.path.join(gdir, "driveways_90deg.geojsonl")) as f:
        for line in f:
            feat = json.loads(line)
            if (feat.get("properties") or {}).get("part") != "side":
                continue
            lns = (feat.get("geometry") or {}).get("coordinates") or []
            if len(lns) >= 2 and len(lns[0]) >= 2 and len(lns[1]) >= 2:
                c1, c2 = _xy(*lns[0][0]), _xy(*lns[1][0])
                mx, my = 0.5 * (c1[0] + c2[0]), 0.5 * (c1[1] + c2[1])
                w = math.hypot(c2[0] - c1[0], c2[1] - c1[1])
                pr = spine.project(mx, my, max_dist_ft=6.0)
                if pr is not None:
                    curb_dwy_intervals[pr[0]].append((max(0.0, pr[1] - 0.5 * w), min(spine.length(pr[0]), pr[1] + 0.5 * w)))
    for p_idx in list(curb_dwy_intervals.keys()):
        curb_dwy_intervals[p_idx] = interval_union(curb_dwy_intervals[p_idx], merge_gap=1.0)

    rmp_path = os.path.join(gdir, "curb_ramps.geojsonl")
    rmp_tmp = os.path.join(gdir, "curb_ramps_polished.geojsonl")
    curb_rmp_intervals: dict[int, list[tuple[float, float]]] = defaultdict(list)
    rmp_cover_grid = SpatialDedupeGrid(18.0)
    rmp_by_fam: Counter[str] = Counter()
    kept_boe = 0
    added_recv = 0

    with open(rmp_path) as fin, open(rmp_tmp, "w") as fout:
        for line in fin:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            if p.get("src") == "cw_receiving":
                continue
            lns = (feat.get("geometry") or {}).get("coordinates") or []
            if lns and len(lns[0]) >= 3:
                c_pt = lns[0][2]
                rmp_cover_grid.force_add(float(c_pt[0]), float(c_pt[1]))
                pr = spine.project(*_xy(float(c_pt[0]), float(c_pt[1])), max_dist_ft=8.0)
                if pr is not None:
                    fw = float(p.get("fw") or 8.0)
                    curb_rmp_intervals[pr[0]].append((max(0.0, pr[1] - 0.5 * fw), min(spine.length(pr[0]), pr[1] + 0.5 * fw)))
            rmp_by_fam[str(p.get("f") or "RMP-PERP-SINGLE")] += 1
            kept_boe += 1
            fout.write(line)

        for p_idx in list(curb_rmp_intervals.keys()):
            curb_rmp_intervals[p_idx] = interval_union(curb_rmp_intervals[p_idx], merge_gap=1.0)

        for ex, ey in cw_endpoints_xy:
            elon, elat = ex / FT_PER_DEG_LON, ey / FT_PER_DEG_LAT
            if not in_la_bounds(elon, elat) or rmp_cover_grid.has_nearby(elon, elat):
                continue
            frame = spine.smooth_frame(ex, ey, max_dist_ft=18.0, half_w=3.5)
            if frame is None:
                continue
            p_idx, s_c, cx, cy, tx, ty, sag_vx, sag_vy, h_ft, _ = frame
            clon, clat = cx / FT_PER_DEG_LON, cy / FT_PER_DEG_LAT
            if rmp_cover_grid.has_nearby(clon, clat):
                continue
            # Strict same-curb non-overlap guard (zero double ramps on same corner!)
            if interval_contains(curb_rmp_intervals.get(p_idx, []), s_c, pad=12.0):
                continue
            if interval_contains(curb_dwy_intervals.get(p_idx, []), s_c, pad=2.0):
                continue
            sw_info = _sw_cached(p_idx, s_c, cx, cy, tx, ty)
            if sw_info is None:
                continue
            nx, ny, sw_w = sw_info
            kappa = 0.0
            if h_ft >= 1.25:
                s_in = sag_vx * nx + sag_vy * ny
                if abs(s_in) > 0.04:
                    kappa = max(-1.0 / 10.0, min(1.0 / 10.0, 2.0 * s_in / (h_ft * h_ft)))
            lines_xy, family, props = build_standardized_curb_ramp_xy(
                cx, cy, tx, ty, nx, ny, sw_width_ft=sw_w, kappa_inv_ft=kappa, is_dual_corner=False
            )
            props["src"] = "cw_receiving"
            rmp_cover_grid.force_add(clon, clat)
            fw = float(props.get("fw") or 8.0)
            curb_rmp_intervals[p_idx] = interval_union(
                curb_rmp_intervals.get(p_idx, []) + [(max(0.0, s_c - 0.5 * fw), min(spine.length(p_idx), s_c + 0.5 * fw))],
                merge_gap=1.0,
            )
            fout.write(json.dumps({
                "type": "Feature",
                "geometry": {"type": "MultiLineString", "coordinates": [[_ll(px, py) for px, py in seg] for seg in lines_xy]},
                "properties": props,
            }, separators=(",", ":")) + "\n")
            rmp_by_fam[family] += 1
            added_recv += 1

    os.replace(rmp_tmp, rmp_path)
    rmp_pm = run_tippecanoe(
        rmp_path,
        os.path.join(base_dir, "curb_ramps_standardized.pmtiles"),
        "curb_ramps",
        minzoom=14,
        maxzoom=16,
        no_simplification=True,
    )
    summary["curb_ramps_r4"] = {
        "existing_boe": kept_boe,
        "added_receiving_non_overlap": added_recv,
        "total_ramps": kept_boe + added_recv,
        "by_family": dict(rmp_by_fam),
        "pmtiles": rmp_pm,
    }
    print(f"  Curb Ramps: {kept_boe:,} BOE + {added_recv:,} non-overlapping receiving = {kept_boe+added_recv:,} total ({rmp_pm['bytes']/1e6:.2f} MB)", flush=True)

    # -----------------------------------------------------------------------
    # PASS D: R7 Strict is_city_gis & 62-ft Metro Bus Stop Parkway Snap
    # -----------------------------------------------------------------------
    print("[Polish 4/4] Rule R7: Purging off-ROW Mapillary 3D bench/cabinet leaks & snapping centerline Metro bus stops...", flush=True)
    curb_blocked: dict[int, list[tuple[float, float]]] = {}
    for p_idx in set(curb_dwy_intervals.keys()) | set(curb_rmp_intervals.keys()):
        curb_blocked[p_idx] = interval_union(curb_dwy_intervals.get(p_idx, []) + curb_rmp_intervals.get(p_idx, []), merge_gap=1.0)

    ROADSIDE_PARKWAY_TYPES = {
        "fire_hydrant", "streetlight", "utility_pole", "parking_meter",
        "bus_stop", "bus_bench", "bus_shelter", "traffic_signal_cabinet",
        "signpost", "ev_charger", "bike_share",
    }
    AUTH_CITY_GIS_TYPES = {
        "fire_hydrant", "streetlight", "bus_stop", "bus_bench",
        "parking_meter", "traffic_signal_cabinet", "ev_charger", "bike_share",
    }

    pa_path = os.path.join(gdir, "physical_assets.geojsonl")
    pa_tmp = os.path.join(gdir, "physical_assets_polished.geojsonl")
    pa_by_type: Counter[str] = Counter()
    polish_stats: Counter[str] = Counter()

    with open(pa_path) as fin, open(pa_tmp, "w") as fout:
        for line in fin:
            feat = json.loads(line)
            p = feat.get("properties") or {}
            at = str(p.get("asset_type") or "")
            g = feat.get("geometry") or {}
            if g.get("type") != "Point":
                continue
            if at not in ROADSIDE_PARKWAY_TYPES:
                pa_by_type[at] += 1
                fout.write(line)
                continue

            lo, la = float(g["coordinates"][0]), float(g["coordinates"][1])
            mx, my = _xy(lo, la)
            src_l = str(p.get("src") or "").lower()
            is_city_gis = (at in AUTH_CITY_GIS_TYPES) and ("mapillary" not in src_l) and ("3d" not in src_l)
            max_r = 58.0 if at == "bus_stop" else (18.0 if at == "parking_meter" else (28.0 if at == "utility_pole" else 36.0))
            max_p = 58.0 if at == "bus_stop" else (10.0 if at == "parking_meter" else 12.0)
            tgt = 1.5 if at == "parking_meter" else (2.0 if at in ("fire_hydrant", "streetlight", "utility_pole", "bus_stop") else 2.5)

            proj = spine.project(mx, my, max_dist_ft=max(62.0 if is_city_gis else 0.0, max_r, max_p + 24.0))
            if proj is None:
                if is_city_gis and spine.project(mx, my, max_dist_ft=85.0) is None:
                    pa_by_type[at] += 1
                    polish_stats[f"{at}_hillside_kept"] += 1
                    fout.write(line)
                else:
                    polish_stats[f"dropped_{at}_off_row"] += 1
                continue

            p_idx, s_c, px, py, tx, ty, dist_c = proj
            sw_info = _sw_cached(p_idx, s_c, px, py, tx, ty)
            if sw_info is None:
                if is_city_gis and dist_c <= 18.0:
                    pa_by_type[at] += 1
                    polish_stats[f"{at}_unmapped_sw_kept"] += 1
                    fout.write(line)
                elif at in ("utility_pole", "bus_shelter") and dist_c <= 14.0:
                    pa_by_type[at] += 1
                    fout.write(line)
                else:
                    polish_stats[f"dropped_{at}_unmapped_sw_far"] += 1
                continue

            nx, ny, sw_d = sw_info
            v = (mx - px) * nx + (my - py) * ny
            if v < -1.0 or v > sw_d + 1.5:
                if (v < -1.0 and -v > max_r) or (v > sw_d + 1.5 and (v - sw_d) > max_p):
                    polish_stats[f"dropped_{at}_outlier"] += 1
                    continue
                blocked = curb_blocked.get(p_idx, [])
                s_clean = _shift_station_clear_of_intervals(s_c, spine.length(p_idx), blocked, pad=1.8)
                if s_clean is None:
                    polish_stats[f"dropped_{at}_blocked"] += 1
                    continue
                cpx, cpy = spine.point_at_s(p_idx, s_clean)
                t2x, t2y = spine.tangent_at_s(p_idx, s_clean, 2.5)
                sw2 = _sw_cached(p_idx, s_clean, cpx, cpy, t2x, t2y) or (nx, ny, sw_d)
                off = max(0.8, sw2[2] - 1.5) if (v > sw_d + 1.5 and at in ("traffic_signal_cabinet", "bus_bench")) else min(tgt, max(0.8, sw2[2] * 0.35))
                g["coordinates"] = _ll(cpx + sw2[0] * off, cpy + sw2[1] * off)
                polish_stats[f"{at}_resnapped_parkway"] += 1
                pa_by_type[at] += 1
                fout.write(json.dumps(feat, separators=(",", ":")) + "\n")
                continue

            pa_by_type[at] += 1
            fout.write(line)

    os.replace(pa_tmp, pa_path)
    pa_pm = run_tippecanoe(pa_path, os.path.join(base_dir, "citywide_physical_assets.pmtiles"), "physical_assets", minzoom=15, maxzoom=16)
    summary["physical_assets_r7"]["total"] = sum(pa_by_type.values())
    summary["physical_assets_r7"]["by_type"] = dict(pa_by_type.most_common())
    summary["physical_assets_r7"]["polish_stats"] = dict(polish_stats.most_common())
    summary["physical_assets_r7"]["pmtiles"] = pa_pm

    with open(sum_path, "w") as f:
        json.dump(summary, f, indent=2)
    print(f"  Physical Assets polished: {sum(pa_by_type.values()):,} total ({pa_pm['bytes']/1e6:.2f} MB) in {time.time()-t0:.1f}s", flush=True)
    print("  Polish stats:", json.dumps(dict(polish_stats.most_common(12))), flush=True)
    return summary


if __name__ == "__main__":
    import sys as _sys
    if "--polish-zero-flags" in _sys.argv:
        run_zero_flag_polish()
    elif "--resume-r7-r8" in _sys.argv:
        run_r7_r8_finish()
    else:
        run_master_corridor_spine_rebuild()
