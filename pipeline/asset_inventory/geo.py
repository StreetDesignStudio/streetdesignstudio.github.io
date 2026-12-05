"""Exact EPSG:2229 (NAD83 / California Zone 5 US Survey Feet) projection & 2D engineering geometry."""
from __future__ import annotations

import math
from typing import Iterable, Sequence

DEG = math.pi / 180.0
RAD = 180.0 / math.pi
METRES_PER_US_SURVEY_FOOT = 1200.0 / 3937.0

# GRS80 ellipsoid + EPSG:2229 (NAD83 / California zone 5, US survey feet)
_GRS80_A = 6378137.0
_GRS80_E2 = 0.006694380022900787
_GRS80_E = math.sqrt(_GRS80_E2)
_LAT0 = 33.5 * DEG
_LON0 = -118.0 * DEG
_LAT1 = (35.0 + 28.0 / 60.0) * DEG
_LAT2 = (34.0 + 2.0 / 60.0) * DEG
_X0 = 6561666.667 * METRES_PER_US_SURVEY_FOOT
_Y0 = 1640416.667 * METRES_PER_US_SURVEY_FOOT


def _lcc_t(phi: float) -> float:
    s = math.sin(phi)
    return math.tan(math.pi / 4.0 - phi / 2.0) / (((1.0 - _GRS80_E * s) / (1.0 + _GRS80_E * s)) ** (_GRS80_E / 2.0))


def _lcc_m(phi: float) -> float:
    s = math.sin(phi)
    return math.cos(phi) / math.sqrt(1.0 - _GRS80_E2 * s * s)


_N = (math.log(_lcc_m(_LAT1)) - math.log(_lcc_m(_LAT2))) / (math.log(_lcc_t(_LAT1)) - math.log(_lcc_t(_LAT2)))
_F = _lcc_m(_LAT1) / (_N * (_lcc_t(_LAT1) ** _N))
_RHO0 = _GRS80_A * _F * (_lcc_t(_LAT0) ** _N)


def wgs84_to_epsg2229(lon: float, lat: float) -> tuple[float, float]:
    """Project WGS84 (lon, lat) degrees to NAD83 / California Zone 5 (Easting, Northing) in US survey feet."""
    rho = _GRS80_A * _F * (_lcc_t(lat * DEG) ** _N)
    theta = _N * (lon * DEG - _LON0)
    x = (_X0 + rho * math.sin(theta)) / METRES_PER_US_SURVEY_FOOT
    y = (_Y0 + _RHO0 - rho * math.cos(theta)) / METRES_PER_US_SURVEY_FOOT
    return (x, y)


def epsg2229_to_wgs84(easting_ft: float, northing_ft: float) -> tuple[float, float]:
    """Inverse project NAD83 / California Zone 5 (US survey feet) to WGS84 (lon, lat) degrees."""
    xm = easting_ft * METRES_PER_US_SURVEY_FOOT - _X0
    ym = _RHO0 - (northing_ft * METRES_PER_US_SURVEY_FOOT - _Y0)
    rho = math.copysign(math.hypot(xm, ym), _N)
    theta = math.atan2(xm, ym)
    lon = (_LON0 + theta / _N) * RAD
    t = (rho / (_GRS80_A * _F)) ** (1.0 / _N)
    phi = math.pi / 2.0 - 2.0 * math.atan(t)
    for _ in range(8):
        s = math.sin(phi)
        nxt = math.pi / 2.0 - 2.0 * math.atan(t * (((1.0 - _GRS80_E * s) / (1.0 + _GRS80_E * s)) ** (_GRS80_E / 2.0)))
        if abs(nxt - phi) < 1e-12:
            phi = nxt
            break
        phi = nxt
    return (lon, phi * RAD)


def dist_ft(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot(b[0] - a[0], b[1] - a[1])


def bearing_deg(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Azimuth bearing in degrees clockwise from North [0, 360)."""
    return (math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) + 360.0) % 360.0


def angle_diff_deg(a: float, b: float, undirected: bool = True) -> float:
    d = abs(((a - b + 180.0) % 360.0) - 180.0)
    return min(d, 180.0 - d) if undirected else d


def point_to_segment_projection(
    p: tuple[float, float], a: tuple[float, float], b: tuple[float, float]
) -> tuple[tuple[float, float], float, float]:
    """Return (closest_point, distance_ft, t_param in [0,1])."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    l2 = dx * dx + dy * dy
    if l2 <= 1e-12:
        return a, dist_ft(p, a), 0.0
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
    proj = (a[0] + t * dx, a[1] + t * dy)
    return proj, dist_ft(p, proj), t


def project_point_to_polyline(
    p: tuple[float, float], pts: Sequence[tuple[float, float]]
) -> tuple[tuple[float, float], float, float]:
    """Return (snapped_point, perpendicular_distance_ft, station_ft_along_polyline)."""
    best_pt = pts[0]
    best_d = float("inf")
    best_sta = 0.0
    cum = 0.0
    for i in range(len(pts) - 1):
        seg_len = dist_ft(pts[i], pts[i + 1])
        proj, d, t = point_to_segment_projection(p, pts[i], pts[i + 1])
        if d < best_d:
            best_d = d
            best_pt = proj
            best_sta = cum + t * seg_len
        cum += seg_len
    return best_pt, best_d, best_sta


def slice_polyline_by_station(
    pts: Sequence[tuple[float, float]], start_sta: float, end_sta: float
) -> list[tuple[float, float]]:
    """Extract clean sub-polyline along pts between start_sta and end_sta (in feet)."""
    if start_sta > end_sta:
        start_sta, end_sta = end_sta, start_sta
    out: list[tuple[float, float]] = []
    cum = 0.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        seg_len = dist_ft(a, b)
        if seg_len <= 1e-9:
            continue
        seg_end = cum + seg_len
        if seg_end >= start_sta - 1e-6 and cum <= end_sta + 1e-6:
            t0 = max(0.0, min(1.0, (start_sta - cum) / seg_len))
            t1 = max(0.0, min(1.0, (end_sta - cum) / seg_len))
            p0 = (a[0] + t0 * (b[0] - a[0]), a[1] + t0 * (b[1] - a[1]))
            p1 = (a[0] + t1 * (b[0] - a[0]), a[1] + t1 * (b[1] - a[1]))
            if not out or dist_ft(out[-1], p0) > 1e-4:
                out.append(p0)
            if dist_ft(out[-1], p1) > 1e-4:
                out.append(p1)
        cum = seg_end
    return out


def douglas_peucker(pts: Sequence[tuple[float, float]], tol_ft: float) -> list[tuple[float, float]]:
    """Simplify polyline while preserving endpoints and geometric fidelity within tol_ft."""
    if len(pts) <= 2:
        return list(pts)
    a, b = pts[0], pts[-1]
    max_d, idx = -1.0, 0
    for i in range(1, len(pts) - 1):
        _, d, _ = point_to_segment_projection(pts[i], a, b)
        if d > max_d:
            max_d, idx = d, i
    if max_d > tol_ft:
        left = douglas_peucker(pts[: idx + 1], tol_ft)
        right = douglas_peucker(pts[idx:], tol_ft)
        return left[:-1] + right
    return [a, b]


def offset_polyline(pts: Sequence[tuple[float, float]], offset_ft: float) -> list[tuple[float, float]]:
    """Compute a clean lateral parallel offset (positive = right of travel direction)."""
    if len(pts) < 2:
        return list(pts)
    normals: list[tuple[float, float]] = []
    for i in range(len(pts) - 1):
        dx, dy = pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]
        L = math.hypot(dx, dy)
        if L <= 1e-9:
            normals.append((0.0, 0.0))
        else:
            normals.append((dy / L, -dx / L))
    result: list[tuple[float, float]] = []
    for i, p in enumerate(pts):
        if i == 0:
            nx, ny = normals[0]
        elif i == len(pts) - 1:
            nx, ny = normals[-1]
        else:
            nx = normals[i - 1][0] + normals[i][0]
            ny = normals[i - 1][1] + normals[i][1]
            m = math.hypot(nx, ny)
            if m > 1e-6:
                nx, ny = nx / m, ny / m
                dot = max(0.35, nx * normals[i][0] + ny * normals[i][1])
                nx, ny = nx / dot, ny / dot
            else:
                nx, ny = normals[i]
        result.append((p[0] + nx * offset_ft, p[1] + ny * offset_ft))
    return result


def fit_circle_least_squares(
    pts: Sequence[tuple[float, float]]
) -> tuple[tuple[float, float], float, float] | None:
    """Fit a circle (center_xy, radius_ft, rmse_ft) via algebraic Kasa least squares (pure stdlib)."""
    n = len(pts)
    if n < 3:
        return None
    mx = sum(p[0] for p in pts) / n
    my = sum(p[1] for p in pts) / n
    u = [p[0] - mx for p in pts]
    v = [p[1] - my for p in pts]
    suu = sum(x * x for x in u)
    suv = sum(x * y for x, y in zip(u, v))
    svv = sum(y * y for y in v)
    suuu = sum(x * x * x for x in u)
    svvv = sum(y * y * y for y in v)
    suvv = sum(x * y * y for x, y in zip(u, v))
    svuu = sum(y * x * x for x, y in zip(u, v))
    det = suu * svv - suv * suv
    if abs(det) < 1e-9:
        return None
    rhs1 = 0.5 * (suuu + suvv)
    rhs2 = 0.5 * (svvv + svuu)
    uc = (rhs1 * svv - rhs2 * suv) / det
    vc = (suu * rhs2 - suv * rhs1) / det
    cx, cy = mx + uc, my + vc
    r = math.sqrt(uc * uc + vc * vc + (suu + svv) / n)
    if not math.isfinite(r) or r <= 0.5:
        return None
    rmse = math.sqrt(sum((math.hypot(p[0] - cx, p[1] - cy) - r) ** 2 for p in pts) / n)
    return ((cx, cy), r, rmse)


def arc_bulge(start: tuple[float, float], end: tuple[float, float], center: tuple[float, float], mid: tuple[float, float]) -> float:
    """Compute AutoCAD LWPOLYLINE bulge = tan(sweep/4) matching the orientation through mid."""
    a0 = math.atan2(start[1] - center[1], start[0] - center[0])
    a1 = math.atan2(end[1] - center[1], end[0] - center[0])
    am = math.atan2(mid[1] - center[1], mid[0] - center[0])
    ccw_total = (a1 - a0) % (2.0 * math.pi)
    ccw_mid = (am - a0) % (2.0 * math.pi)
    sweep = ccw_total if ccw_mid <= ccw_total else ccw_total - 2.0 * math.pi
    return math.tan(sweep / 4.0)


def oriented_rectangle(
    center: tuple[float, float], length_ft: float, width_ft: float, bearing_deg_val: float
) -> list[tuple[float, float]]:
    """Build a closed 5-point rectangle centered at center oriented along bearing_deg_val (clockwise from N)."""
    rad = math.radians(bearing_deg_val)
    ux, uy = math.sin(rad), math.cos(rad)
    vx, vy = math.cos(rad), -math.sin(rad)
    hl, hw = length_ft / 2.0, width_ft / 2.0
    corners = [
        (center[0] - ux * hl - vx * hw, center[1] - uy * hl - vy * hw),
        (center[0] + ux * hl - vx * hw, center[1] + uy * hl - vy * hw),
        (center[0] + ux * hl + vx * hw, center[1] + uy * hl + vy * hw),
        (center[0] - ux * hl + vx * hw, center[1] - uy * hl + vy * hw),
    ]
    corners.append(corners[0])
    return corners


def round_half(value: float) -> float:
    """Global sitewide engineering rounding to the nearest 0.5 or 0.0."""
    return round(float(value) * 2.0) / 2.0


def line_intersection_2d(
    p1: tuple[float, float],
    p2: tuple[float, float],
    p3: tuple[float, float],
    p4: tuple[float, float],
) -> tuple[float, float, float, float] | None:
    """Intersect infinite lines (p1->p2) and (p3->p4). Returns (x, y, t, u) or None if parallel."""
    dx1, dy1 = p2[0] - p1[0], p2[1] - p1[1]
    dx2, dy2 = p4[0] - p3[0], p4[1] - p3[1]
    denom = dx1 * dy2 - dy1 * dx2
    if abs(denom) < 1e-9:
        return None
    rx, ry = p3[0] - p1[0], p3[1] - p1[1]
    t = (rx * dy2 - ry * dx2) / denom
    u = (rx * dy1 - ry * dx1) / denom
    return (p1[0] + t * dx1, p1[1] + t * dy1, t, u)


def segment_intersection_2d(
    p1: tuple[float, float],
    p2: tuple[float, float],
    p3: tuple[float, float],
    p4: tuple[float, float],
    tol: float = 1e-6,
) -> tuple[float, float, float, float] | None:
    """Intersect finite segments [p1, p2] and [p3, p4]. Returns (x, y, t, u) if both in [0, 1]."""
    hit = line_intersection_2d(p1, p2, p3, p4)
    if hit is None:
        return None
    x, y, t, u = hit
    if -tol <= t <= 1.0 + tol and -tol <= u <= 1.0 + tol:
        return (x, y, max(0.0, min(1.0, t)), max(0.0, min(1.0, u)))
    return None


def ray_to_segment_intersection(
    origin: tuple[float, float],
    direction: tuple[float, float],
    a: tuple[float, float],
    b: tuple[float, float],
    max_dist_ft: float = 30.0,
) -> tuple[float, float, float] | None:
    """Cast a ray from origin along unit direction to finite segment [a, b].
    Returns (x, y, distance_ft) for the forward hit within max_dist_ft, or None."""
    p2 = (origin[0] + direction[0], origin[1] + direction[1])
    hit = line_intersection_2d(origin, p2, a, b)
    if hit is None:
        return None
    x, y, t, u = hit
    if 0.0 <= t <= max_dist_ft and -1e-4 <= u <= 1.0 + 1e-4:
        return (x, y, t)
    return None

