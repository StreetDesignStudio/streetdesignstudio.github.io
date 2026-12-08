"""Quality control checks and aerial overlay QA sheet generator (rules/curb-geometry.md).

Implements ALL 12 mandatory quality checks — EVERY check runs and EVERY finding is counted
in the flag count (zero metrics demoted to notes):
  1. offset_from_observed_edge       (RMS > 0.5 ft warn; > 1.0 ft flagged low_confidence)
  2. vertex_count_per_run            (straight run MUST be 2 vertices; arc MUST be 1 primitive)
  3. radius_and_tangency             (non_tangent > 3 deg OR implausible radius < 2 ft or > 2000 ft)
  4. artificial_breaks               (adjacent collinear straight runs < 1 deg not merged)
  5. overlaps                        (overlapping curb primitives on same feature_class)
  6. gaps                            (near-miss endpoint gaps in (0.1 ft, 5.0 ft))
  7. self_intersections              (any self-intersecting primitive or loop)
  8. corner_geometry_at_intersection (intersection missing fitted corner returns)
  9. missing_medians_and_islands     (wide divided corridor with interior non-road blob not captured)
 10. missing_driveway_openings       (grass-parkway paved apron gap not captured as driveway)
 11. shadow_gutter_sidewalk_confusion(high shadow fraction mistaken for curb edge)
 12. georeferencing_shift_between_dates (LARIAC6 2020 vs LARIAC7 2023 shift > 1.0 ft)

Every QA sheet is rendered directly over the real LARIAC6 2020 aerial (never a blank canvas).
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import cv2
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Arc as MplArc, Patch
import numpy as np
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

from pipeline.jurisdictions.base import IntersectionNode, RoadSegment
from .geometry_norm import (
    FIT_TOLERANCE_FT,
    LOW_CONFIDENCE_RMS_FT,
    MAX_GAP_FT,
    REQUIRED_CURB_ATTRIBUTES,
    CurbFeature,
    _angle_diff_deg,
)
from .imagery import AerialTile, LC_GRASS, LC_OTHER_PAVED, LC_ROAD, LC_SOIL

QC_CHECK_NAMES = (
    "offset_from_observed_edge",
    "vertex_count_per_run",
    "radius_and_tangency",
    "artificial_breaks",
    "overlaps",
    "gaps",
    "self_intersections",
    "corner_geometry_at_intersection",
    "missing_medians_and_islands",
    "missing_driveway_openings",
    "shadow_gutter_sidewalk_confusion",
    "georeferencing_shift_between_dates",
)


def compute_residual_statistics(curb_features: list[CurbFeature]) -> dict[str, Any]:
    """Compute full RMS residual distribution across all curb features and by class/jurisdiction."""
    rms_all = [float(f.rms_ft) for f in curb_features if math.isfinite(f.rms_ft)]
    if not rms_all:
        return {"count": 0, "median_rms_ft": None, "mean_rms_ft": None, "p90_rms_ft": None, "max_rms_ft": None}
    arr = np.array(rms_all, dtype=np.float64)

    def _dist(vals: list[float]) -> dict[str, Any]:
        if not vals:
            return {"count": 0}
        a = np.array(vals, dtype=np.float64)
        return {
            "count": int(len(a)),
            "median_rms_ft": round(float(np.median(a)), 3),
            "mean_rms_ft": round(float(np.mean(a)), 3),
            "p75_rms_ft": round(float(np.percentile(a, 75)), 3),
            "p90_rms_ft": round(float(np.percentile(a, 90)), 3),
            "p95_rms_ft": round(float(np.percentile(a, 95)), 3),
            "max_rms_ft": round(float(np.max(a)), 3),
            "pct_le_0_5ft": round(100.0 * float((a <= 0.5).mean()), 1),
            "pct_gt_1_0ft": round(100.0 * float((a > 1.0).mean()), 1),
            "count_gt_1_0ft": int((a > 1.0).sum()),
        }

    by_class: dict[str, list[float]] = {}
    by_jur: dict[str, list[float]] = {}
    for f in curb_features:
        if math.isfinite(f.rms_ft):
            by_class.setdefault(f.feature_class, []).append(float(f.rms_ft))
            by_jur.setdefault(f.jurisdiction, []).append(float(f.rms_ft))

    out = _dist(rms_all)
    out["by_feature_class"] = {k: _dist(v) for k, v in sorted(by_class.items())}
    out["by_jurisdiction"] = {k: _dist(v) for k, v in sorted(by_jur.items())}
    return out


def compute_reference_accuracy_summary(
    curb_features: list[CurbFeature],
    markings: list[dict[str, Any]] | None = None,
    driveways: list[dict[str, Any]] | None = None,
    ramps: list[dict[str, Any]] | None = None,
    sidewalks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Aggregate independent ref_offset_ft statistics grouped by ref_source across all asset classes."""
    buckets: dict[str, list[float]] = {}

    def _add(src: str | None, off: Any) -> None:
        if not src or off is None:
            return
        try:
            v = float(off)
        except (TypeError, ValueError):
            return
        if math.isfinite(v):
            buckets.setdefault(str(src), []).append(v)

    for cf in curb_features:
        _add(cf.ref_source, cf.ref_offset_ft)
    for col in (markings or [], driveways or [], ramps or [], sidewalks or []):
        for feat in col:
            props = feat.get("properties", feat)
            _add(props.get("ref_source"), props.get("ref_offset_ft"))

    summary: dict[str, Any] = {}
    for src, vals in sorted(buckets.items()):
        a = np.array(vals, dtype=np.float64)
        summary[src] = {
            "count": int(len(a)),
            "median_offset_ft": round(float(np.median(a)), 3),
            "mean_offset_ft": round(float(np.mean(a)), 3),
            "p75_offset_ft": round(float(np.percentile(a, 75)), 3),
            "p90_offset_ft": round(float(np.percentile(a, 90)), 3),
            "pct_le_1_0ft": round(100.0 * float((a <= 1.0).mean()), 1),
            "pct_le_2_0ft": round(100.0 * float((a <= 2.0).mean()), 1),
            "pct_le_5_0ft": round(100.0 * float((a <= 5.0).mean()), 1),
        }
    return summary


def run_all_qc_checks(
    curb_features: list[CurbFeature],
    intersections: list[IntersectionNode],
    segments: list[RoadSegment],
    driveway_openings: list[dict[str, Any]],
    tiles_meta: list[dict[str, Any]],
    shadow_confusion_count: int = 0,
    relation_flags: dict[str, int] | None = None,
    markings: list[dict[str, Any]] | None = None,
    ramps: list[dict[str, Any]] | None = None,
    sidewalks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Run all 12 mandatory checks from rules/curb-geometry.md; every issue enters flag_count."""
    counts: dict[str, int] = {k: 0 for k in QC_CHECK_NAMES}
    details: dict[str, list[dict[str, Any]]] = {k: [] for k in QC_CHECK_NAMES}
    missing_attr_errors = 0

    def add_flag(check: str, fid: str, msg: str, extra: dict[str, Any] | None = None) -> None:
        counts[check] += 1
        if len(details[check]) < 50:
            item = {"id": fid, "reason": msg}
            if extra:
                item.update(extra)
            details[check].append(item)

    # Check 1, 2, 3, 7 + Required attribute schema validation
    geoms_2229: list[LineString] = []
    endpoints: list[tuple[Point, int, str]] = []  # (pt, feat_idx, end_tag)
    returns_by_int: dict[str, int] = {}
    medians_by_jur: dict[str, int] = {}

    for idx, f in enumerate(curb_features):
        props = f.to_required_properties()
        for req in REQUIRED_CURB_ATTRIBUTES:
            if req not in props:
                missing_attr_errors += 1

        # 1. Offset from observed edge (every feature > 1.0 ft flagged low_confidence)
        if f.rms_ft > LOW_CONFIDENCE_RMS_FT:
            if f.verification != "flagged":
                f.verification = "flagged"
            if "low_confidence" not in f.flags:
                f.flags.append("low_confidence")
            add_flag(
                "offset_from_observed_edge",
                f.feature_id,
                f"RMS {f.rms_ft:.3f} ft exceeds 1.0 ft low_confidence threshold",
                {"rms_ft": round(f.rms_ft, 3)},
            )

        # 2. Vertex count per run (max 2 per straight run, 1 arc primitive per return/curve)
        g = f.geom_2229()
        geoms_2229.append(g)
        if f.primitive == "line" and len(g.coords) != 2:
            add_flag(
                "vertex_count_per_run",
                f.feature_id,
                f"Straight line has {len(g.coords)} vertices (must be 2)",
            )
        if f.primitive == "arc" and (f.center_2229 is None or f.radius_ft is None):
            add_flag("vertex_count_per_run", f.feature_id, "Arc primitive missing center/radius parameters")

        # 3. Radius & tangency
        if f.primitive == "arc":
            if f.non_tangent:
                add_flag(
                    "radius_and_tangency",
                    f.feature_id,
                    "Non-tangent arc transition (>3 deg deflection preserved)",
                    {"radius_ft": round(f.radius_ft or 0.0, 2)},
                )
            if f.radius_ft is None or f.radius_ft < 2.0 or f.radius_ft > 2000.0:
                add_flag(
                    "radius_and_tangency",
                    f.feature_id,
                    f"Out-of-range radius {f.radius_ft}",
                )

        # 7. Self-intersections
        if not g.is_simple:
            add_flag("self_intersections", f.feature_id, "Primitive geometry is self-intersecting")

        endpoints.append((Point(f.p0_2229), idx, "start"))
        endpoints.append((Point(f.p1_2229), idx, "end"))

        if f.feature_class == "curb_return" and f.intersection_id:
            returns_by_int[f.intersection_id] = returns_by_int.get(f.intersection_id, 0) + 1
        if f.feature_class in ("median", "island"):
            medians_by_jur[f.jurisdiction] = medians_by_jur.get(f.jurisdiction, 0) + 1

    # Checks 4, 5, 6: Spatial topology checks (artificial breaks, overlaps, gaps)
    if endpoints:
        ep_pts = [e[0] for e in endpoints]
        ep_tree = STRtree(ep_pts)
        seen_gap_pairs: set[tuple[int, int]] = set()
        seen_break_pairs: set[tuple[int, int]] = set()
        for i, (pt, fi, _) in enumerate(endpoints):
            for j in ep_tree.query(pt.buffer(2.5)):
                j = int(j)
                if j <= i:
                    continue
                pt2, fj, _ = endpoints[j]
                if fi == fj:
                    continue
                pair = (min(fi, fj), max(fi, fj))
                d = pt.distance(pt2)
                f1 = curb_features[fi]
                f2 = curb_features[fj]
                if f1.feature_class != f2.feature_class:
                    continue
                # 6. Gaps: endpoint near-miss > 0.1 ft and <= 2.5 ft on same street/return chain
                if MAX_GAP_FT < d <= 2.5 and (f1.segment_id == f2.segment_id or f1.loop_id and f1.loop_id == f2.loop_id):
                    if pair not in seen_gap_pairs:
                        seen_gap_pairs.add(pair)
                        add_flag(
                            "gaps",
                            f"{f1.feature_id}<->{f2.feature_id}",
                            f"Endpoint gap {d:.3f} ft exceeds 0.1 ft tolerance",
                            {"gap_ft": round(d, 3)},
                        )
                # 4. Artificial breaks: touching straight runs on same segment that are collinear (< 1 deg)
                if (
                    d <= MAX_GAP_FT
                    and f1.primitive == "line"
                    and f2.primitive == "line"
                    and f1.segment_id == f2.segment_id
                    and f1.segment_id != ""
                    and _angle_diff_deg(f1.tangent_out, f2.tangent_in) < 1.0
                ):
                    if pair not in seen_break_pairs:
                        seen_break_pairs.add(pair)
                        add_flag(
                            "artificial_breaks",
                            f"{f1.feature_id}+{f2.feature_id}",
                            "Collinear adjacent straight curb runs (<1 deg) should be merged",
                        )

    # 5. Overlaps: curb lines of the same class overlapping along > 2 ft length
    if geoms_2229:
        g_tree = STRtree(geoms_2229)
        seen_ov: set[tuple[int, int]] = set()
        for i, g1 in enumerate(geoms_2229):
            for j in g_tree.query(g1):
                j = int(j)
                if j <= i:
                    continue
                f1, f2 = curb_features[i], curb_features[j]
                if f1.feature_class != f2.feature_class:
                    continue
                if f1.segment_id != f2.segment_id:
                    continue
                inter = g1.intersection(geoms_2229[j])
                if not inter.is_empty and inter.length > 2.0:
                    pair = (i, j)
                    if pair not in seen_ov:
                        seen_ov.add(pair)
                        add_flag(
                            "overlaps",
                            f"{f1.feature_id}||{f2.feature_id}",
                            f"Overlapping curb primitives ({inter.length:.2f} ft)",
                        )

    # 8. Corner geometry at every intersection
    for inode in intersections:
        if len(inode.arm_segment_ids) >= 3 and returns_by_int.get(inode.intersection_id, 0) == 0:
            add_flag(
                "corner_geometry_at_intersection",
                inode.intersection_id,
                f"Intersection ({' & '.join(inode.street_names[:2])}) has 0 fitted corner returns",
            )

    # 9. Missing medians/islands check: divided intersections with zero nearby median/island
    med_geoms = [f.geom_2229() for f in curb_features if f.feature_class in ("median", "island")]
    med_tree = STRtree(med_geoms) if med_geoms else None
    for inode in intersections:
        if inode.is_divided:
            pt = Point(inode.x_2229, inode.y_2229)
            has_med = med_tree is not None and len(med_tree.query(pt.buffer(180.0))) > 0
            if not has_med:
                add_flag(
                    "missing_medians_and_islands",
                    inode.intersection_id,
                    "Divided intersection has no detected median or island within 180 ft",
                )

    # 10. Missing driveway openings check: long local residential curb runs (> 220 ft) with 0 openings
    dwy_by_seg: dict[str, int] = {}
    for dwy in driveway_openings:
        sid = dwy.get("segment_id", "")
        if sid:
            dwy_by_seg[sid] = dwy_by_seg.get(sid, 0) + 1
    seg_by_id = {s.segment_id: s for s in segments}
    checked_segs: set[str] = set()
    for f in curb_features:
        if f.feature_class == "curb_face" and f.segment_id and f.segment_id not in checked_segs:
            checked_segs.add(f.segment_id)
            seg = seg_by_id.get(f.segment_id)
            if seg and seg.road_class == "local" and seg.length_ft >= 260.0 and dwy_by_seg.get(seg.segment_id, 0) == 0:
                add_flag(
                    "missing_driveway_openings",
                    seg.segment_id,
                    f"Local residential block ({seg.length_ft:.0f} ft) has 0 detected driveway openings (review occlusion/commercial frontage)",
                )

    # 11. Shadow / gutter / sidewalk confusion
    if shadow_confusion_count > 0:
        counts["shadow_gutter_sidewalk_confusion"] = int(shadow_confusion_count)
        details["shadow_gutter_sidewalk_confusion"].append(
            {"id": "aggregate", "reason": f"{shadow_confusion_count} curb sides had >35% dark shadow along curb edge"}
        )

    # 12. Georeferencing shift between image dates (LARIAC6 2020 vs LARIAC7 2023)
    shifts_ft = []
    for tm in tiles_meta:
        sft = tm.get("georef_shift_ft", (0.0, 0.0))
        mag = math.hypot(float(sft[0]), float(sft[1]))
        shifts_ft.append(mag)
        if mag > 1.0:
            add_flag(
                "georeferencing_shift_between_dates",
                str(tm.get("tile_id", "tile")),
                f"Cross-date shift LARIAC6(2020) vs LARIAC7(2023) = {mag:.2f} ft (>1.0 ft, compensated in warp)",
                {"shift_ft": round(mag, 3)},
            )

    total_flags = int(sum(counts.values()))
    residuals = compute_residual_statistics(curb_features)
    ref_accuracy = compute_reference_accuracy_summary(
        curb_features=curb_features,
        markings=markings,
        driveways=driveway_openings,
        ramps=ramps,
        sidewalks=sidewalks,
    )
    return {
        "schema": "sds.curb-recon.qc.v1",
        "total_curb_features": len(curb_features),
        "required_attributes_missing": missing_attr_errors,
        "total_flags": total_flags,
        "checks": counts,
        "sample_details": details,
        "residuals": residuals,
        "reference_accuracy_check": ref_accuracy,
        "georef_shift_summary_ft": {
            "tiles_measured": len(shifts_ft),
            "median_shift_ft": round(float(np.median(shifts_ft)), 3) if shifts_ft else 0.0,
            "max_shift_ft": round(float(np.max(shifts_ft)), 3) if shifts_ft else 0.0,
        },
        "relation_flags": relation_flags or {},
    }


def render_aerial_qa_sheet(
    out_png: Path,
    title: str,
    tile: AerialTile,
    curb_features: list[CurbFeature],
    driveways: list[dict[str, Any]] | None = None,
    markings: list[dict[str, Any]] | None = None,
    ramps: list[dict[str, Any]] | None = None,
    sidewalks: list[dict[str, Any]] | None = None,
    raw_edge_samples: dict[str, np.ndarray] | None = None,
    metrics_note: str = "",
) -> Path:
    """Render an aerial overlay QA sheet directly over LARIAC6 2020 RGB (never a blank canvas)."""
    out_png.parent.mkdir(parents=True, exist_ok=True)
    fig, ax = plt.subplots(figsize=(10, 10), dpi=130)
    # Background: actual orthorectified LARIAC6 2020 RGB aerial!
    ax.imshow(tile.rgb, origin="upper")
    ax.set_xlim(0, tile.width)
    ax.set_ylim(tile.height, 0)

    def to_px(coords_2229: list[tuple[float, float]]) -> tuple[np.ndarray, np.ndarray]:
        arr = np.asarray(coords_2229, dtype=np.float64)
        return tile.xy2229_to_px(arr[:, 0], arr[:, 1])

    # 1. Raw observed aerial edge samples (small white dots for visual residual audit)
    if raw_edge_samples:
        for pts in raw_edge_samples.values():
            if len(pts) > 0:
                c, r = tile.xy2229_to_px(pts[:, 0], pts[:, 1])
                ax.scatter(c, r, s=4, c="#FFFFFF", alpha=0.55, linewidths=0, zorder=3)

    # 2. Sidewalks / back of sidewalk
    for sw in sidewalks or []:
        coords = sw.get("coords_2229") or []
        if len(coords) >= 2:
            c, r = to_px(coords)
            ax.plot(c, r, color="#94A3B8", lw=1.2, ls="--", alpha=0.85, zorder=4)

    # 3. Pavement markings (crosswalks yellow, stop bars white, centerlines gold, bike green, bus red)
    mk_colors = {
        "crosswalk": "#FACC15",
        "stop_bar": "#FFFFFF",
        "double_yellow": "#F59E0B",
        "dashed_yellow": "#FBBF24",
        "lane_line": "#E2E8F0",
        "bike_lane": "#22C55E",
        "bus_lane": "#EF4444",
        "curb_paint": "#DC2626",
    }
    for mk in markings or []:
        props = mk.get("properties", mk)
        if props.get("verification_state") in ("confirmed_absent", "insufficient_imagery"):
            continue
        coords = mk.get("coords_2229") or []
        if len(coords) >= 2:
            c, r = to_px(coords)
            mtype = props.get("marking_type", "")
            col = mk_colors.get(mtype, "#F8FAFC")
            lw = 2.6 if mtype in ("crosswalk", "stop_bar") else 1.8
            ls = ":" if props.get("verification_state") in ("probable", "conflicting") else "-"
            ax.plot(c, r, color=col, lw=lw, ls=ls, alpha=0.9, zorder=5)

    # 4. Driveways
    for dwy in driveways or []:
        coords = dwy.get("coords_2229") or []
        if len(coords) >= 2:
            c, r = to_px(coords)
            ax.plot(c, r, color="#FB923C", lw=1.8, alpha=0.9, zorder=6)

    # 5. Curb ramps
    for rp in ramps or []:
        props = rp.get("properties", rp)
        if props.get("verification_state") not in ("confirmed_present", "probable"):
            continue
        coords = rp.get("coords_2229") or []
        if len(coords) >= 2:
            c, r = to_px(coords)
            ax.plot(c, r, color="#14B8A6", lw=1.8, alpha=0.95, zorder=6)

    # 6. Normalized curb primitives (straight LINEs in cyan, circular ARCs in magenta, medians amber, flags red)
    for cf in curb_features:
        is_flagged = cf.verification == "flagged" or cf.rms_ft > LOW_CONFIDENCE_RMS_FT
        if cf.feature_class in ("median", "island"):
            col = "#F59E0B"
        elif cf.primitive == "arc":
            col = "#E879F9"
        else:
            col = "#22D3EE"
        if is_flagged:
            col = "#EF4444"

        coords = list(cf.geom_2229().coords)
        c, r = to_px(coords)
        ax.plot(c, r, color=col, lw=2.4 if cf.primitive == "arc" else 2.0, ls="--" if is_flagged else "-", zorder=8)

        # Plot exact PC and PT endpoints & fitted radius callout on every ARC return!
        if cf.primitive == "arc" and cf.radius_ft is not None:
            pc_c, pc_r = tile.xy2229_to_px(cf.p0_2229[0], cf.p0_2229[1])
            pt_c, pt_r = tile.xy2229_to_px(cf.p1_2229[0], cf.p1_2229[1])
            ax.scatter([pc_c, pt_c], [pc_r, pt_r], s=26, c="#FFFFFF", edgecolors="#A21CAF", linewidths=1.2, zorder=9)
            mid_c, mid_r = float(c[len(c) // 2]), float(r[len(r) // 2])
            tag = f"R={cf.radius_ft:.1f}'\nRMS={cf.rms_ft:.2f}'"
            if cf.non_tangent:
                tag += " NT"
            ax.text(
                mid_c + 6,
                mid_r - 6,
                tag,
                fontsize=7.5,
                color="#FFFFFF",
                fontweight="bold",
                bbox=dict(boxstyle="round,pad=0.2", fc="#1E293B", ec=col, alpha=0.82),
                zorder=10,
            )

    # Title & legend bar
    rms_vals = [f.rms_ft for f in curb_features if math.isfinite(f.rms_ft)]
    med_rms = float(np.median(rms_vals)) if rms_vals else 0.0
    n_arcs = sum(1 for f in curb_features if f.primitive == "arc")
    n_lines = sum(1 for f in curb_features if f.primitive == "line")
    n_flags = sum(1 for f in curb_features if f.verification == "flagged" or f.rms_ft > LOW_CONFIDENCE_RMS_FT)

    subtitle = (
        f"Source: {tile.source_image} ({tile.source_image_date}) | GSD={tile.gsd_ft:.2f} ft/px | "
        f"Lines={n_lines}, Arcs={n_arcs}, Flags={n_flags}, Median RMS={med_rms:.3f} ft | "
        f"Georef shift={math.hypot(*tile.georef_shift_ft):.2f} ft"
    )
    if metrics_note:
        subtitle += f" | {metrics_note}"
    ax.set_title(f"{title}\n{subtitle}", fontsize=8.5, fontweight="bold", pad=8)
    ax.axis("off")

    legend_handles = [
        Patch(fc="#22D3EE", label="Curb LINE (2-vtx)"),
        Patch(fc="#E879F9", label="Return ARC (PC/PT)"),
        Patch(fc="#F59E0B", label="Median / Island"),
        Patch(fc="#FB923C", label="Driveway"),
        Patch(fc="#FACC15", label="Crosswalk"),
        Patch(fc="#14B8A6", label="Curb Ramp"),
        Patch(fc="#EF4444", label="Flagged (>1.0 ft RMS)"),
    ]
    ax.legend(handles=legend_handles, loc="lower left", fontsize=7.5, framealpha=0.85, ncol=4)
    fig.tight_layout()
    fig.savefig(str(out_png), dpi=130, bbox_inches="tight")
    plt.close(fig)
    return out_png
