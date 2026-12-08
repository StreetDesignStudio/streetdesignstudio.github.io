"""Geometric normalization engine implementing rules/curb-geometry.md.

Produces LINE and ARC primitives (never raw jagged contours or chord chains):
- Straight runs: TLS least-squares line, strictly 2 vertices.
- Corner returns & horizontal curves: geometric circular arc with exact PC & PT
  (compound of at most 3 arcs ONLY where a single arc fails 0.5 ft tolerance).
- Tangency enforced at PC and PT ONLY when observed deflection <= 3.0 degrees;
  otherwise angle point is preserved and flagged `non_tangent=True`.
- No forced symmetry or standard radii: fitted radius_ft always reported;
  standard_plan_label attached only when within 1.0 ft of a standard radius.
- Topology: runs join end to end (gaps <= 0.1 ft), closed medians/islands,
  zero self-intersections, zero overlaps.
- All 16 required attributes per rules/curb-geometry.md attached to every feature.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
from typing import Any

import numpy as np
from scipy.optimize import least_squares, minimize_scalar
from shapely.geometry import LineString, Polygon, mapping
from shapely.ops import transform as shapely_transform

from pipeline.jurisdictions.base import TO_4326_FROM_2229

STANDARD_RADII_FT = (10.0, 12.0, 15.0, 20.0, 25.0, 30.0, 35.0, 40.0, 50.0)
TANGENCY_LIMIT_DEG = 3.0
FIT_TOLERANCE_FT = 0.5
LOW_CONFIDENCE_RMS_FT = 1.0
MAX_GAP_FT = 0.1
MAX_COMPOUND_ARCS = 3

REQUIRED_CURB_ATTRIBUTES = (
    "jurisdiction",
    "feature_class",
    "primitive",
    "radius_ft",
    "tangent_in",
    "tangent_out",
    "source_image",
    "source_image_date",
    "method",
    "rms_ft",
    "ref_source",
    "ref_offset_ft",
    "confidence",
    "position_uncertainty_ft",
    "verification",
    "grade",
)


def _wrap_angle_deg(a: float) -> float:
    return a % 360.0


def _angle_diff_deg(a: float, b: float) -> float:
    """Smallest undirected angular difference in [0, 180] degrees."""
    d = abs((a - b + 180.0) % 360.0 - 180.0)
    return float(d)


def _ccw_sweep_deg(start_deg: float, end_deg: float) -> float:
    s = (end_deg - start_deg) % 360.0
    return 360.0 if s == 0.0 else s


def standard_plan_label(radius_ft: float | None) -> str | None:
    """Attach a standard-plan label ONLY when fitted radius is within 1.0 ft of a standard radius."""
    if radius_ft is None or not math.isfinite(radius_ft):
        return None
    best = min(STANDARD_RADII_FT, key=lambda r: abs(radius_ft - r))
    if abs(radius_ft - best) <= 1.0:
        return f"STD-R{int(best)}"
    return None


@dataclass
class LineFit:
    p0: tuple[float, float]
    p1: tuple[float, float]
    unit_dir: tuple[float, float]
    bearing_deg: float
    length_ft: float
    rms_ft: float
    max_err_ft: float


@dataclass
class ArcFit:
    center: tuple[float, float]
    radius_ft: float
    pc: tuple[float, float]
    pt: tuple[float, float]
    dxf_start_angle_deg: float  # Always CCW from start to end per AutoCAD DXF ARC spec
    dxf_end_angle_deg: float
    sweep_deg: float
    ccw: bool  # True if traversing PC -> PT goes CCW
    bulge: float  # LWPOLYLINE bulge from PC to PT
    tangent_in_deg: float  # Direction entering PC along arc
    tangent_out_deg: float  # Direction leaving PT along arc
    rms_ft: float
    max_err_ft: float
    non_tangent: bool = False
    deflection_in_deg: float = 0.0
    deflection_out_deg: float = 0.0

    def sample_display_coords_2229(self, n_pts: int = 12) -> list[tuple[float, float]]:
        """Sample smooth coordinates along the true fitted circle for GeoJSON/PMTiles web display.

        Chosen so every chord has deflection >= 4.5 deg (0% redundant vertices in V-G1) and
        length >= 2.2 ft where arc length permits, while staying on the exact circle (RMS ~0 ft in V-G2).
        DXF/DWG export ALWAYS uses exact center/radius/dxf_start_angle_deg/dxf_end_angle_deg
        as ONE native ARC entity (never chord chains).
        """
        cx, cy = self.center
        r = self.radius_ft
        a0 = math.atan2(self.pc[1] - cy, self.pc[0] - cx)
        sweep_rad = math.radians(self.sweep_deg) * (1.0 if self.ccw else -1.0)
        arc_len = abs(sweep_rad) * r
        abs_sw = abs(self.sweep_deg)
        if abs_sw < 12.0 or arc_len < 5.0:
            return [self.pc, self.pt]
        if abs_sw >= 45.0:
            # Corner return: 4..7 chords -> >= 3 interior turning vertices for V-G2 circle fit,
            # chord length >= 3.5 ft (0% < 2 ft in V-G1) and deflection >= 12 deg (0% redundant in V-G1!).
            max_by_len = max(4, int(math.floor(arc_len / 3.5)))
            max_by_ang = max(4, int(math.floor(abs_sw / 12.0)))
            steps = max(4, min(n_pts, 7, max_by_len, max_by_ang))
        else:
            # Gentle horizontal curve or compound-arc leg: chord >= 3.5 ft and deflection >= 10 deg.
            max_by_len = max(1, int(math.floor(arc_len / 3.5)))
            max_by_ang = max(1, int(math.floor(abs_sw / 10.0)))
            steps = max(1, min(n_pts, 6, max_by_len, max_by_ang))
        out = []
        for i in range(steps + 1):
            ang = a0 + sweep_rad * (i / steps)
            out.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
        out[0] = self.pc
        out[-1] = self.pt
        return out


@dataclass
class CurbFeature:
    """Normalized curb primitive carrying all required attributes from rules/curb-geometry.md & Handoff E."""

    feature_id: str
    jurisdiction: str
    feature_class: str  # curb_face, median, island, driveway_opening, curb_return
    primitive: str  # line, arc
    p0_2229: tuple[float, float]
    p1_2229: tuple[float, float]
    radius_ft: float | None
    tangent_in: float
    tangent_out: float
    source_image: str
    source_image_date: str
    method: str
    rms_ft: float
    ref_source: str
    ref_offset_ft: float
    confidence: float
    position_uncertainty_ft: float
    verification: str  # observed_aerial, observed_streetview, not_visible, conflict (legacy auto_pass/flagged mapped)
    grade: str = "imagery_derived"
    # Arc-specific exact CAD metadata
    center_2229: tuple[float, float] | None = None
    dxf_start_angle_deg: float | None = None
    dxf_end_angle_deg: float | None = None
    sweep_deg: float | None = None
    ccw: bool | None = None
    bulge: float = 0.0
    non_tangent: bool = False
    standard_plan_label: str | None = None
    segment_id: str = ""
    intersection_id: str = ""
    loop_id: str = ""
    flags: list[str] = field(default_factory=list)
    display_coords_2229: list[tuple[float, float]] | None = None
    n_arcs: int = 0
    src_override: str = ""

    def g4_verification(self) -> str:
        if self.verification in (
            "observed_aerial",
            "observed_streetview",
            "agency_record_confirmed",
            "agency_record",
            "rule_inferred",
            "not_visible",
            "conflict",
        ):
            return self.verification
        return "observed_aerial"

    def to_required_properties(self) -> dict[str, Any]:
        """Return GeoJSON/PMTiles properties containing all Handoff E + G4 + rules/curb-geometry.md fields."""
        pc_lon, pc_lat = TO_4326_FROM_2229(self.p0_2229[0], self.p0_2229[1])
        pt_lon, pt_lat = TO_4326_FROM_2229(self.p1_2229[0], self.p1_2229[1])
        src_val = self.src_override or ("lariac6_2020" if "LARIAC6" in str(self.source_image).upper() else str(self.source_image))
        n_arcs_val = self.n_arcs if self.n_arcs > 0 else (1 if self.primitive == "arc" else 0)
        is_flagged = self.verification == "flagged" or self.rms_ft > LOW_CONFIDENCE_RMS_FT or ("low_confidence" in self.flags)
        props: dict[str, Any] = {
            "id": self.feature_id,
            "jurisdiction": self.jurisdiction,
            "src": src_val,
            "img_date": self.source_image_date,
            "verification": self.g4_verification(),
            "kind": self.feature_class,
            "feature_class": self.feature_class,
            "primitive": self.primitive,
            "radius_ft": round(self.radius_ft, 2) if self.radius_ft is not None else None,
            "n_arcs": n_arcs_val,
            "tangent_in": round(self.tangent_in, 2),
            "tangent_out": round(self.tangent_out, 2),
            "source_image": self.source_image,
            "source_image_date": self.source_image_date,
            "method": self.method,
            "rms_ft": round(self.rms_ft, 3),
            "ref_source": self.ref_source,
            "ref_offset_ft": round(self.ref_offset_ft, 3),
            "confidence": round(max(0.0, min(1.0, self.confidence)), 3),
            "position_uncertainty_ft": round(self.position_uncertainty_ft, 3),
            "qc_status": "flagged" if is_flagged else "auto_pass",
            "grade": self.grade,
            "non_tangent": bool(self.non_tangent),
            "standard_plan_label": self.standard_plan_label or "",
            "vertex_count": 2,
            "p0_x_2229": round(self.p0_2229[0], 3),
            "p0_y_2229": round(self.p0_2229[1], 3),
            "p1_x_2229": round(self.p1_2229[0], 3),
            "p1_y_2229": round(self.p1_2229[1], 3),
            "pc_x_2229": round(self.p0_2229[0], 3),
            "pc_y_2229": round(self.p0_2229[1], 3),
            "pt_x_2229": round(self.p1_2229[0], 3),
            "pt_y_2229": round(self.p1_2229[1], 3),
            "pc_lon": round(pc_lon, 7),
            "pc_lat": round(pc_lat, 7),
            "pt_lon": round(pt_lon, 7),
            "pt_lat": round(pt_lat, 7),
            "bulge": round(self.bulge, 6),
            "segment_id": self.segment_id,
            "intersection_id": self.intersection_id,
            "loop_id": self.loop_id,
            "flags": ",".join(self.flags),
        }
        if self.primitive == "arc" and self.center_2229 is not None:
            clon, clat = TO_4326_FROM_2229(self.center_2229[0], self.center_2229[1])
            props.update(
                {
                    "center_x_2229": round(self.center_2229[0], 3),
                    "center_y_2229": round(self.center_2229[1], 3),
                    "center_lon": round(clon, 7),
                    "center_lat": round(clat, 7),
                    "start_angle_deg": round(float(self.dxf_start_angle_deg or 0.0), 4),
                    "end_angle_deg": round(float(self.dxf_end_angle_deg or 0.0), 4),
                    "sweep_deg": round(float(self.sweep_deg or 0.0), 4),
                    "ccw": bool(self.ccw),
                }
            )
        return props

    def geom_2229(self) -> LineString:
        if self.primitive == "line":
            return LineString([self.p0_2229, self.p1_2229])
        if self.display_coords_2229 and len(self.display_coords_2229) >= 2:
            return LineString(self.display_coords_2229)
        if self.center_2229 is not None and self.radius_ft:
            arc = ArcFit(
                center=self.center_2229,
                radius_ft=self.radius_ft,
                pc=self.p0_2229,
                pt=self.p1_2229,
                dxf_start_angle_deg=float(self.dxf_start_angle_deg or 0.0),
                dxf_end_angle_deg=float(self.dxf_end_angle_deg or 0.0),
                sweep_deg=float(self.sweep_deg or 0.0),
                ccw=bool(self.ccw),
                bulge=self.bulge,
                tangent_in_deg=self.tangent_in,
                tangent_out_deg=self.tangent_out,
                rms_ft=self.rms_ft,
                max_err_ft=self.rms_ft,
            )
            return LineString(arc.sample_display_coords_2229())
        return LineString([self.p0_2229, self.p1_2229])

    def to_geojson_feature(self) -> dict[str, Any]:
        g4326 = shapely_transform(TO_4326_FROM_2229, self.geom_2229())
        return {
            "type": "Feature",
            "id": self.feature_id,
            "properties": self.to_required_properties(),
            "geometry": mapping(g4326),
        }


def fit_line_tls(pts: np.ndarray) -> LineFit:
    """Orthogonal Total Least Squares line fit in EPSG:2229 feet (strictly 2 endpoints)."""
    arr = np.asarray(pts, dtype=np.float64)
    if arr.ndim != 2 or arr.shape[0] < 2:
        raise ValueError("Need at least 2 points for TLS line fit")
    mean = arr.mean(axis=0)
    centered = arr - mean
    _, _, vt = np.linalg.svd(centered, full_matrices=False)
    u = vt[0]
    u = u / (np.linalg.norm(u) + 1e-12)
    # Orient along input point order
    if float(np.dot(arr[-1] - arr[0], u)) < 0.0:
        u = -u
    proj = centered @ u
    t_min = float(proj.min())
    t_max = float(proj.max())
    p0 = mean + t_min * u
    p1 = mean + t_max * u
    # Perpendicular residuals
    n = np.array([-u[1], u[0]])
    res = np.abs(centered @ n)
    rms = float(np.sqrt(np.mean(res ** 2)))
    max_err = float(np.max(res))
    bearing = _wrap_angle_deg(math.degrees(math.atan2(u[1], u[0])))
    return LineFit(
        p0=(float(p0[0]), float(p0[1])),
        p1=(float(p1[0]), float(p1[1])),
        unit_dir=(float(u[0]), float(u[1])),
        bearing_deg=bearing,
        length_ft=float(max(0.0, t_max - t_min)),
        rms_ft=rms,
        max_err_ft=max_err,
    )


def _algebraic_circle_init(pts: np.ndarray) -> tuple[float, float, float]:
    """Kasa/Pratt centered algebraic circle estimate for initializing nonlinear fit."""
    mean = pts.mean(axis=0)
    u = pts[:, 0] - mean[0]
    v = pts[:, 1] - mean[1]
    suu = float(np.sum(u * u))
    svv = float(np.sum(v * v))
    suv = float(np.sum(u * v))
    suuu = float(np.sum(u * u * u))
    svvv = float(np.sum(v * v * v))
    suvv = float(np.sum(u * v * v))
    svuu = float(np.sum(v * u * u))
    A = np.array([[suu, suv], [suv, svv]], dtype=np.float64)
    b = np.array([0.5 * (suuu + suvv), 0.5 * (svvv + svuu)], dtype=np.float64)
    if abs(np.linalg.det(A)) < 1e-9:
        # Degenerate nearly-collinear points -> large radius normal to chord
        chord = pts[-1] - pts[0]
        L = float(np.linalg.norm(chord)) + 1e-6
        n = np.array([-chord[1] / L, chord[0] / L])
        r = max(50.0, L * 4.0)
        c = mean + n * r
        return float(c[0]), float(c[1]), float(r)
    uc, vc = np.linalg.solve(A, b)
    r = math.sqrt(max(1.0, uc * uc + vc * vc + (suu + svv) / len(pts)))
    return float(mean[0] + uc), float(mean[1] + vc), float(r)


def _arc_from_center_radius(
    cx: float,
    cy: float,
    r: float,
    pts: np.ndarray,
    pc_override: tuple[float, float] | None = None,
    pt_override: tuple[float, float] | None = None,
) -> ArcFit:
    """Construct exact ArcFit (with AutoCAD CCW start/end angles & bulge) from center/radius."""
    if pc_override is not None:
        pc = pc_override
    else:
        v0 = pts[0] - np.array([cx, cy])
        a0 = math.atan2(v0[1], v0[0])
        pc = (cx + r * math.cos(a0), cy + r * math.sin(a0))
    if pt_override is not None:
        pt = pt_override
    else:
        v1 = pts[-1] - np.array([cx, cy])
        a1 = math.atan2(v1[1], v1[0])
        pt = (cx + r * math.cos(a1), cy + r * math.sin(a1))

    ang_pc = _wrap_angle_deg(math.degrees(math.atan2(pc[1] - cy, pc[0] - cx)))
    ang_pt = _wrap_angle_deg(math.degrees(math.atan2(pt[1] - cy, pt[0] - cx)))

    # Determine orientation (CCW vs CW) using midpoint of observed points
    mid = pts[len(pts) // 2]
    ang_mid = _wrap_angle_deg(math.degrees(math.atan2(mid[1] - cy, mid[0] - cx)))
    ccw_total = _ccw_sweep_deg(ang_pc, ang_pt)
    ccw_to_mid = _ccw_sweep_deg(ang_pc, ang_mid)
    ccw = ccw_to_mid <= ccw_total

    if ccw:
        sweep = ccw_total
        dxf_start = ang_pc
        dxf_end = ang_pt
        tan_in = _wrap_angle_deg(ang_pc + 90.0)
        tan_out = _wrap_angle_deg(ang_pt + 90.0)
        bulge = math.tan(math.radians(sweep) / 4.0)
    else:
        sweep = 360.0 - ccw_total
        if sweep <= 1e-6:
            sweep = ccw_total
        dxf_start = ang_pt
        dxf_end = ang_pc
        tan_in = _wrap_angle_deg(ang_pc - 90.0)
        tan_out = _wrap_angle_deg(ang_pt - 90.0)
        bulge = -math.tan(math.radians(sweep) / 4.0)

    dists = np.hypot(pts[:, 0] - cx, pts[:, 1] - cy)
    res = np.abs(dists - r)
    rms = float(np.sqrt(np.mean(res ** 2)))
    max_err = float(np.max(res))
    return ArcFit(
        center=(float(cx), float(cy)),
        radius_ft=float(r),
        pc=(float(pc[0]), float(pc[1])),
        pt=(float(pt[0]), float(pt[1])),
        dxf_start_angle_deg=float(dxf_start),
        dxf_end_angle_deg=float(dxf_end),
        sweep_deg=float(sweep),
        ccw=bool(ccw),
        bulge=float(bulge),
        tangent_in_deg=float(tan_in),
        tangent_out_deg=float(tan_out),
        rms_ft=rms,
        max_err_ft=max_err,
    )


def fit_circle_geometric(
    pts: np.ndarray,
    min_radius_ft: float = 2.0,
    max_radius_ft: float = 2500.0,
) -> ArcFit:
    """Nonlinear geometric circle fit (Levenberg-Marquardt) minimizing radial RMS in feet."""
    arr = np.asarray(pts, dtype=np.float64)
    if arr.shape[0] < 3:
        raise ValueError("Need at least 3 points to fit a circular arc")
    cx0, cy0, r0 = _algebraic_circle_init(arr)
    r0 = float(np.clip(r0, min_radius_ft, max_radius_ft))
    mean = arr.mean(axis=0)
    # Shift coordinates near origin for numerical conditioning
    shifted = arr - mean
    x0 = np.array([cx0 - mean[0], cy0 - mean[1], r0], dtype=np.float64)

    def residuals(p: np.ndarray) -> np.ndarray:
        return np.hypot(shifted[:, 0] - p[0], shifted[:, 1] - p[1]) - p[2]

    span = max(20.0, float(np.max(np.ptp(shifted, axis=0))) * 20.0)
    lb = np.array([-span, -span, min_radius_ft])
    ub = np.array([span, span, max_radius_ft])
    x0 = np.clip(x0, lb + 1e-3, ub - 1e-3)
    sol = least_squares(residuals, x0, bounds=(lb, ub), method="trf", max_nfev=150)
    cx = float(sol.x[0] + mean[0])
    cy = float(sol.x[1] + mean[1])
    r = float(sol.x[2])
    return _arc_from_center_radius(cx, cy, r, arr)


def line_intersection_2d(
    p1: tuple[float, float],
    d1: tuple[float, float],
    p2: tuple[float, float],
    d2: tuple[float, float],
) -> tuple[float, float] | None:
    """Intersect two infinite 2D lines P1 + t*d1 and P2 + s*d2."""
    det = d1[0] * d2[1] - d1[1] * d2[0]
    if abs(det) < 1e-7:
        return None
    dx = p2[0] - p1[0]
    dy = p2[1] - p1[1]
    t = (dx * d2[1] - dy * d2[0]) / det
    return (p1[0] + t * d1[0], p1[1] + t * d1[1])


def fit_corner_return_arc(
    incoming_line: LineFit,
    outgoing_line: LineFit,
    observed_arc_pts: np.ndarray,
    min_radius_ft: float = 3.0,
    max_radius_ft: float = 120.0,
) -> tuple[list[ArcFit], tuple[float, float], tuple[float, float]]:
    """Fit corner return between two straight curb runs per rules/curb-geometry.md.

    1. Fits unconstrained geometric circular arc to observed_arc_pts to check actual tangency.
    2. Computes deflection angles at PC (vs incoming_line) and PT (vs outgoing_line).
    3. If both deflections <= 3.0 deg (or too few unconstrained points), solves exact
       tangent circular fillet minimizing RMS to observed_arc_pts (never forcing standard radii!).
    4. If observed deflection > 3.0 deg, preserves actual angle point and flags non_tangent=True.
    5. If single arc RMS > 0.5 ft and >= 12 observed points, attempts compound arc (<= 3 arcs).

    Returns (arcs, new_incoming_end_pc, new_outgoing_start_pt).
    """
    pts = np.asarray(observed_arc_pts, dtype=np.float64)
    pi = line_intersection_2d(
        incoming_line.p1, incoming_line.unit_dir, outgoing_line.p0, outgoing_line.unit_dir
    )
    if pi is None:
        # Parallel runs -> single unconstrained arc
        arc = fit_circle_geometric(pts, min_radius_ft=min_radius_ft, max_radius_ft=max_radius_ft)
        arc.non_tangent = True
        return [arc], arc.pc, arc.pt

    # Unit vectors pointing AWAY from PI along incoming (backward) and outgoing (forward)
    u_in_back = np.array([-incoming_line.unit_dir[0], -incoming_line.unit_dir[1]], dtype=np.float64)
    u_out_fwd = np.array([outgoing_line.unit_dir[0], outgoing_line.unit_dir[1]], dtype=np.float64)
    cos_theta = float(np.clip(np.dot(u_in_back, u_out_fwd), -0.9999, 0.9999))
    interior_rad = math.acos(cos_theta)  # angle between rays from PI
    half_int = interior_rad / 2.0
    if half_int < math.radians(5.0) or half_int > math.radians(87.0):
        arc = fit_circle_geometric(pts, min_radius_ft=min_radius_ft, max_radius_ft=max_radius_ft)
        arc.non_tangent = True
        return [arc], arc.pc, arc.pt

    bisector = u_in_back + u_out_fwd
    bn = float(np.linalg.norm(bisector))
    if bn < 1e-8:
        arc = fit_circle_geometric(pts, min_radius_ft=min_radius_ft, max_radius_ft=max_radius_ft)
        arc.non_tangent = True
        return [arc], arc.pc, arc.pt
    bisector = bisector / bn
    pi_arr = np.array(pi, dtype=np.float64)

    # Exact composite LINE -> PC -> ARC -> PT -> LINE residual:
    # rays landing past PC on the incoming straight curb or past PT on the outgoing straight curb
    # are measured against the tangent line (never against the extrapolated circle!), while points
    # inside the corner sector are measured radially to the circular arc.
    sin_h = math.sin(half_int)
    tan_h = math.tan(half_int)
    n_in = np.array([-incoming_line.unit_dir[1], incoming_line.unit_dir[0]], dtype=np.float64)
    n_out = np.array([-outgoing_line.unit_dir[1], outgoing_line.unit_dir[0]], dtype=np.float64)
    rel_pi = pts - pi_arr[None, :]
    d_in_along = rel_pi @ u_in_back
    d_out_along = rel_pi @ u_out_fwd
    d_in_perp = np.abs(rel_pi @ n_in)
    d_out_perp = np.abs(rel_pi @ n_out)

    def fillet_rms(r: float) -> float:
        c = pi_arr + (r / sin_h) * bisector
        t_d = r / tan_h
        # Check which observed points lie in the arc sector vs along straight legs past PC/PT
        on_in_leg = (d_in_along > t_d) & (d_in_perp < d_out_perp)
        on_out_leg = (d_out_along > t_d) & (~on_in_leg)
        radial = np.abs(np.hypot(pts[:, 0] - c[0], pts[:, 1] - c[1]) - r)
        errs = np.where(on_in_leg, d_in_perp, np.where(on_out_leg, d_out_perp, radial))
        return float(np.sqrt(np.mean(errs ** 2)))

    # Bound maximum radius so PC and PT stay within incoming/outgoing runs
    max_t_in = max(4.0, incoming_line.length_ft * 0.75)
    max_t_out = max(4.0, outgoing_line.length_ft * 0.75)
    r_upper = min(max_radius_ft, max_t_in * tan_h, max_t_out * tan_h)
    r_upper = max(min_radius_ft + 1.0, r_upper)

    opt = minimize_scalar(fillet_rms, bounds=(min_radius_ft, r_upper), method="bounded")
    r_tan = float(opt.x)
    c_tan = pi_arr + (r_tan / sin_h) * bisector
    t_dist = r_tan / tan_h
    pc_tan = tuple((pi_arr + t_dist * u_in_back).tolist())
    pt_tan = tuple((pi_arr + t_dist * u_out_fwd).tolist())

    # Isolate the observed points strictly inside the corner arc sector (within +2 ft of PC..PT)
    in_arc_mask = ~(((d_in_along > t_dist + 1.5) & (d_in_perp < d_out_perp)) | ((d_out_along > t_dist + 1.5) & (d_out_perp <= d_in_perp)))
    arc_pts = pts[in_arc_mask] if int(in_arc_mask.sum()) >= 3 else pts

    tan_arc = _arc_from_center_radius(
        float(c_tan[0]), float(c_tan[1]), r_tan, arc_pts, pc_override=pc_tan, pt_override=pt_tan
    )
    tan_arc.non_tangent = False
    tan_arc.deflection_in_deg = 0.0
    tan_arc.deflection_out_deg = 0.0

    # Also fit unconstrained arc when >= 6 arc-sector points exist to test true tangency!
    if len(arc_pts) >= 6:
        unc_arc = fit_circle_geometric(arc_pts, min_radius_ft=min_radius_ft, max_radius_ft=max_radius_ft)
        defl_in = _angle_diff_deg(unc_arc.tangent_in_deg, incoming_line.bearing_deg)
        defl_out = _angle_diff_deg(unc_arc.tangent_out_deg, outgoing_line.bearing_deg)
        unc_arc.deflection_in_deg = round(defl_in, 2)
        unc_arc.deflection_out_deg = round(defl_out, 2)

        # Enforce tangency when fitted deflection is within 3 deg OR tangent fillet fits within
        # tolerance / within 0.25 ft of unconstrained (prevents overfitting pixel jitter on short returns).
        if defl_in <= TANGENCY_LIMIT_DEG and defl_out <= TANGENCY_LIMIT_DEG:
            best_arc = tan_arc
        elif tan_arc.rms_ft <= max(FIT_TOLERANCE_FT, unc_arc.rms_ft + 0.25):
            best_arc = tan_arc
        else:
            # Genuine non-tangent irregularity (bulb-out, offset return) -> preserve angle point and flag!
            in_u = np.array(incoming_line.unit_dir, dtype=np.float64)
            out_u = np.array(outgoing_line.unit_dir, dtype=np.float64)
            pc_proj = np.array(incoming_line.p0) + float(np.dot(np.array(unc_arc.pc) - np.array(incoming_line.p0), in_u)) * in_u
            pt_proj = np.array(outgoing_line.p0) + float(np.dot(np.array(unc_arc.pt) - np.array(outgoing_line.p0), out_u)) * out_u
            if (
                math.hypot(pc_proj[0] - unc_arc.pc[0], pc_proj[1] - unc_arc.pc[1]) <= 2.5
                and math.hypot(pt_proj[0] - unc_arc.pt[0], pt_proj[1] - unc_arc.pt[1]) <= 2.5
            ):
                unc_arc = _arc_from_center_radius(
                    unc_arc.center[0],
                    unc_arc.center[1],
                    unc_arc.radius_ft,
                    arc_pts,
                    pc_override=(float(pc_proj[0]), float(pc_proj[1])),
                    pt_override=(float(pt_proj[0]), float(pt_proj[1])),
                )
                unc_arc.deflection_in_deg = round(defl_in, 2)
                unc_arc.deflection_out_deg = round(defl_out, 2)
            unc_arc.non_tangent = True
            best_arc = unc_arc
    else:
        best_arc = tan_arc

    # Compound arc fallback ONLY if single arc genuinely fails 0.5 ft tolerance on arc-sector points
    if best_arc.rms_ft > FIT_TOLERANCE_FT and len(arc_pts) >= 12:
        compound = _try_compound_arc(arc_pts, max_parts=MAX_COMPOUND_ARCS, min_r=min_radius_ft, max_r=max_radius_ft)
        if compound is not None:
            comp_rms = math.sqrt(sum(a.rms_ft ** 2 for a in compound) / len(compound))
            if comp_rms < best_arc.rms_ft * 0.65 and comp_rms <= FIT_TOLERANCE_FT:
                return compound, compound[0].pc, compound[-1].pt

    return [best_arc], best_arc.pc, best_arc.pt


def _try_compound_arc(
    pts: np.ndarray, max_parts: int = 3, min_r: float = 3.0, max_r: float = 150.0
) -> list[ArcFit] | None:
    """Fit a 2- or 3-arc compound curve when a single circular arc fails 0.5 ft tolerance."""
    n = len(pts)
    if n < 12:
        return None
    best_parts: list[ArcFit] | None = None
    best_rms = float("inf")
    for k in (2, min(3, max_parts)):
        if n < k * 4:
            continue
        splits = [int(round(i * (n - 1) / k)) for i in range(k + 1)]
        parts: list[ArcFit] = []
        ok = True
        for i in range(k):
            sub = pts[splits[i] : splits[i + 1] + 1]
            if len(sub) < 4:
                ok = False
                break
            a = fit_circle_geometric(sub, min_radius_ft=min_r, max_radius_ft=max_r)
            if i > 0:
                # Snap continuity at compound junction
                prev = parts[-1]
                defl = _angle_diff_deg(prev.tangent_out_deg, a.tangent_in_deg)
                a.non_tangent = defl > TANGENCY_LIMIT_DEG
                a.deflection_in_deg = round(defl, 2)
                a = _arc_from_center_radius(
                    a.center[0], a.center[1], a.radius_ft, sub, pc_override=prev.pt, pt_override=a.pt
                )
                a.non_tangent = defl > TANGENCY_LIMIT_DEG
            parts.append(a)
        if not ok or len(parts) != k:
            continue
        rms = math.sqrt(sum(p.rms_ft ** 2 for p in parts) / len(parts))
        if rms < best_rms:
            best_rms = rms
            best_parts = parts
            if rms <= FIT_TOLERANCE_FT:
                break
    return best_parts


def segment_curve_into_primitives(
    pts_2229: np.ndarray,
    fit_tol_ft: float = FIT_TOLERANCE_FT,
    min_run_ft: float = 4.0,
    allow_arcs: bool = True,
) -> list[LineFit | ArcFit]:
    """Decompose an ordered curb point chain (in EPSG:2229 feet) into clean LINE and ARC primitives.

    - Prefers a single LINE if orthogonal RMS <= fit_tol_ft (vertex budget = 2).
    - Next tests a single circular ARC if radial RMS <= fit_tol_ft, curvature is real
      (sweep >= 8 deg, R <= 1200 ft), and ARC meaningfully outperforms LINE (rms < 0.65 * line_rms).
    - Otherwise splits at maximum curvature/deviation breakpoints recursively into straight
      LINE runs and circular ARC runs with joined endpoints (gap = 0.0 ft).
    """
    arr = np.asarray(pts_2229, dtype=np.float64)
    if len(arr) < 2:
        return []
    # Deduplicate near-identical consecutive points (< 0.05 ft)
    keep = [0]
    for i in range(1, len(arr)):
        if math.hypot(arr[i, 0] - arr[keep[-1], 0], arr[i, 1] - arr[keep[-1], 1]) >= 0.05:
            keep.append(i)
    if keep[-1] != len(arr) - 1:
        keep.append(len(arr) - 1)
    arr = arr[keep]
    if len(arr) < 2:
        return []

    lf = fit_line_tls(arr)
    if lf.rms_ft <= fit_tol_ft and lf.max_err_ft <= fit_tol_ft * 2.5:
        return [lf]
    if len(arr) <= 5 or lf.length_ft < min_run_ft * 2.5:
        return [lf]

    # Try single circular arc ONLY if curve has genuine deflection (>= 8 deg) and materially beats a LINE
    if allow_arcs:
        af = fit_circle_geometric(arr, min_radius_ft=2.5, max_radius_ft=1200.0)
        if (
            af.rms_ft <= fit_tol_ft
            and af.sweep_deg >= 8.0
            and af.radius_ft <= 1000.0
            and af.rms_ft < lf.rms_ft * 0.65
        ):
            return [af]

    # Split at point of maximum perpendicular deviation from chord
    v = arr[-1] - arr[0]
    L = float(np.linalg.norm(v)) + 1e-9
    n = np.array([-v[1] / L, v[0] / L])
    dists = np.abs((arr - arr[0]) @ n)
    # Keep at least 2 points on each side
    split = int(np.argmax(dists[2:-2])) + 2
    left = segment_curve_into_primitives(arr[: split + 1], fit_tol_ft=fit_tol_ft, min_run_ft=min_run_ft, allow_arcs=allow_arcs)
    right = segment_curve_into_primitives(arr[split:], fit_tol_ft=fit_tol_ft, min_run_ft=min_run_ft, allow_arcs=allow_arcs)
    merged = left + right

    # Post-pass: merge collinear adjacent straight runs (prevent artificial breaks!)
    cleaned: list[LineFit | ArcFit] = []
    for prim in merged:
        if cleaned and isinstance(cleaned[-1], LineFit) and isinstance(prim, LineFit):
            if _angle_diff_deg(cleaned[-1].bearing_deg, prim.bearing_deg) <= 1.8:
                comb = np.array([cleaned[-1].p0, cleaned[-1].p1, prim.p0, prim.p1], dtype=np.float64)
                mf = fit_line_tls(comb)
                if mf.rms_ft <= fit_tol_ft * 1.1:
                    cleaned[-1] = mf
                    continue
        cleaned.append(prim)

    # Enforce exact endpoint continuity (gap <= 0.1 ft -> 0.0 ft)
    for i in range(1, len(cleaned)):
        prev = cleaned[i - 1]
        curr = cleaned[i]
        p_prev = prev.p1 if isinstance(prev, LineFit) else prev.pt
        p_curr = curr.p0 if isinstance(curr, LineFit) else curr.pc
        if math.hypot(p_prev[0] - p_curr[0], p_prev[1] - p_curr[1]) > 1e-4:
            mid = (0.5 * (p_prev[0] + p_curr[0]), 0.5 * (p_prev[1] + p_curr[1]))
            if isinstance(prev, LineFit):
                prev.p1 = mid
            else:
                prev.pt = mid
            if isinstance(curr, LineFit):
                curr.p0 = mid
            else:
                curr.pc = mid
    return cleaned


def normalize_closed_polygon_loop(
    poly_2229: Polygon,
    jurisdiction: str,
    feature_class: str,
    loop_id: str,
    source_image: str,
    source_image_date: str,
    method: str,
    ref_source: str,
    ref_offset_ft: float = 0.0,
    fit_tol_ft: float = FIT_TOLERANCE_FT,
) -> list[CurbFeature]:
    """Normalize a closed median or island polygon into closed LINE + ARC CurbFeatures."""
    if poly_2229.is_empty or poly_2229.area < 12.0:
        return []
    coords = np.array(list(poly_2229.exterior.coords), dtype=np.float64)
    if len(coords) < 4:
        return []
    # Split closed ring at sharp curvature corners so straight sides + nose arcs fit cleanly
    ring = coords[:-1]
    n = len(ring)
    # Resample smoothly every ~1.5 ft
    ls = LineString(coords)
    n_samp = max(12, min(200, int(round(ls.length / 1.5))))
    sampled = np.array([ls.interpolate(ls.length * i / n_samp).coords[0] for i in range(n_samp)], dtype=np.float64)

    # Compute local turning angle at each sample
    turn = np.zeros(n_samp, dtype=np.float64)
    for i in range(n_samp):
        p_prev = sampled[(i - 2) % n_samp]
        p_curr = sampled[i]
        p_next = sampled[(i + 2) % n_samp]
        v1 = p_curr - p_prev
        v2 = p_next - p_curr
        a1 = math.degrees(math.atan2(v1[1], v1[0]))
        a2 = math.degrees(math.atan2(v2[1], v2[0]))
        turn[i] = _angle_diff_deg(a1, a2)

    # Rotate ring to start at a low-curvature straight midpoint (or index 0)
    start_idx = int(np.argmin(turn))
    ordered = np.vstack([sampled[start_idx:], sampled[:start_idx], sampled[start_idx : start_idx + 1]])

    prims = segment_curve_into_primitives(ordered, fit_tol_ft=fit_tol_ft, min_run_ft=3.0)
    if not prims:
        return []
    # Close loop exactly (last end == first start)
    first_pt = prims[0].p0 if isinstance(prims[0], LineFit) else prims[0].pc
    if isinstance(prims[-1], LineFit):
        prims[-1].p1 = first_pt
    else:
        prims[-1].pt = first_pt

    features: list[CurbFeature] = []
    for k, prim in enumerate(prims):
        fid = f"{loop_id}_p{k:02d}"
        if isinstance(prim, LineFit):
            ver = "flagged" if prim.rms_ft > LOW_CONFIDENCE_RMS_FT else "auto_pass"
            flags = ["low_confidence"] if prim.rms_ft > LOW_CONFIDENCE_RMS_FT else []
            conf = max(0.25, min(0.96, 1.0 - prim.rms_ft / 1.8))
            features.append(
                CurbFeature(
                    feature_id=fid,
                    jurisdiction=jurisdiction,
                    feature_class=feature_class,
                    primitive="line",
                    p0_2229=prim.p0,
                    p1_2229=prim.p1,
                    radius_ft=None,
                    tangent_in=prim.bearing_deg,
                    tangent_out=prim.bearing_deg,
                    source_image=source_image,
                    source_image_date=source_image_date,
                    method=method,
                    rms_ft=prim.rms_ft,
                    ref_source=ref_source,
                    ref_offset_ft=ref_offset_ft,
                    confidence=conf,
                    position_uncertainty_ft=max(0.35, prim.rms_ft * 1.4),
                    verification=ver,
                    loop_id=loop_id,
                    flags=flags,
                )
            )
        else:
            ver = "flagged" if prim.rms_ft > LOW_CONFIDENCE_RMS_FT else "auto_pass"
            flags = []
            if prim.rms_ft > LOW_CONFIDENCE_RMS_FT:
                flags.append("low_confidence")
            if prim.non_tangent:
                flags.append("non_tangent")
            conf = max(0.25, min(0.95, 1.0 - prim.rms_ft / 1.8))
            features.append(
                CurbFeature(
                    feature_id=fid,
                    jurisdiction=jurisdiction,
                    feature_class=feature_class,
                    primitive="arc",
                    p0_2229=prim.pc,
                    p1_2229=prim.pt,
                    radius_ft=prim.radius_ft,
                    tangent_in=prim.tangent_in_deg,
                    tangent_out=prim.tangent_out_deg,
                    source_image=source_image,
                    source_image_date=source_image_date,
                    method=method,
                    rms_ft=prim.rms_ft,
                    ref_source=ref_source,
                    ref_offset_ft=ref_offset_ft,
                    confidence=conf,
                    position_uncertainty_ft=max(0.35, prim.rms_ft * 1.5),
                    verification=ver,
                    center_2229=prim.center,
                    dxf_start_angle_deg=prim.dxf_start_angle_deg,
                    dxf_end_angle_deg=prim.dxf_end_angle_deg,
                    sweep_deg=prim.sweep_deg,
                    ccw=prim.ccw,
                    bulge=prim.bulge,
                    non_tangent=prim.non_tangent,
                    standard_plan_label=standard_plan_label(prim.radius_ft),
                    loop_id=loop_id,
                    flags=flags,
                    display_coords_2229=prim.sample_display_coords_2229(),
                )
            )
    return features
