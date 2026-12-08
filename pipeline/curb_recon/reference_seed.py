"""Reference-geometry indexing, aerial search seeding, and independent accuracy cross-checks.

Implements the orchestrator's curated-source integration contract:
- Uses authoritative agency vector geometry (City of Burbank Pavement Condition 2025
  measured `sectionwid`/`surfacetyp`, City of Pasadena `CurbMarking` (280) and 2024
  `Marked Crosswalks` (759), and City of Los Angeles BOE `Sidewalks_Mapped_Areas`
  along the shared LA-Burbank / LA-Pasadena border corridors) to SEED the aerial
  search window and as an INDEPENDENT ACCURACY CHECK with `ref_source` and
  `ref_offset_ft` recorded on every matched feature.
- THE AERIAL STILL GOVERNS: reconstructed geometry is always fitted to LARIAC6 2020
  RGB + LARIAC7 2023 imagery, never substituted by reference geometry.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any

import numpy as np
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

from pipeline.jurisdictions.base import RoadSegment
from .geometry_norm import CurbFeature

REF_LA_BOE_CURBS = "City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Curbs"
REF_LA_BOE_SIDEWALKS = "City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Sidewalks"
REF_LA_BOE_DRIVEWAYS = "City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Driveways"
REF_LA_BOE_RAMPS = "City of Los Angeles BOE Sidewalks (Mapped Areas, 2014 LARIAC) — Access Ramps"
REF_BUR_PCI_2025 = "City of Burbank Pavement Condition 2025 (sectionwid)"
REF_PAS_CURB_MARKING = "City of Pasadena Existing Curb Markings (CurbMarking/0)"
REF_PAS_XWALK_2024 = "City of Pasadena Marked Crosswalks (Suggested_School_Routes/4, 2024)"


@dataclass(frozen=True)
class SegmentReferenceSeed:
    seed_half_width_ft: float
    ref_source: str
    is_concrete_pcc: bool = False
    ref_total_width_ft: float | None = None
    ref_lanes: int | None = None


def _line_unit_dir(geom: Any) -> tuple[float, float] | None:
    if geom is None or geom.is_empty:
        return None
    if geom.geom_type == "MultiLineString":
        parts = [g for g in geom.geoms if len(g.coords) >= 2]
        if not parts:
            return None
        geom = max(parts, key=lambda g: g.length)
    if geom.geom_type != "LineString" or len(geom.coords) < 2:
        return None
    c0, c1 = geom.coords[0], geom.coords[-1]
    dx, dy = float(c1[0] - c0[0]), float(c1[1] - c0[1])
    L = math.hypot(dx, dy)
    if L < 1e-4:
        return None
    return (dx / L, dy / L)


class ReferenceGeometryIndex:
    """Spatial index over agency reference geometry for one jurisdiction."""

    def __init__(self, overlays: dict[str, list[dict[str, Any]]] | None = None) -> None:
        ov = overlays or {}

        # 1. LA City BOE Sidewalks (Mapped Areas) — shared boundary corridors
        self.la_curbs = [o["geom_2229"] for o in ov.get("la_boe_curbs", []) if o.get("geom_2229") is not None and not o["geom_2229"].is_empty]
        self.la_curbs_tree = STRtree(self.la_curbs) if self.la_curbs else None

        self.la_sidewalks = [o["geom_2229"] for o in ov.get("la_boe_sidewalks", []) if o.get("geom_2229") is not None and not o["geom_2229"].is_empty]
        self.la_sidewalks_tree = STRtree(self.la_sidewalks) if self.la_sidewalks else None

        self.la_driveways = [o["geom_2229"] for o in ov.get("la_boe_driveways", []) if o.get("geom_2229") is not None and not o["geom_2229"].is_empty]
        self.la_driveways_tree = STRtree(self.la_driveways) if self.la_driveways else None

        self.la_ramps = [
            (o["geom_2229"], o.get("props") or {})
            for o in ov.get("la_boe_ramps", [])
            if o.get("geom_2229") is not None and not o["geom_2229"].is_empty
        ]
        self.la_ramps_tree = STRtree([r[0] for r in self.la_ramps]) if self.la_ramps else None

        # 2. Burbank Pavement Condition 2025 (official measured curb-to-curb sectionwid, surfacetyp, lanes)
        self.bur_pci: list[tuple[Any, tuple[float, float] | None, float, bool, int | None]] = []
        for o in ov.get("pavement_widths_2025", []):
            g = o.get("geom_2229")
            props = o.get("props") or {}
            w = props.get("sectionwid")
            if g is None or g.is_empty or w is None:
                continue
            try:
                wf = float(w)
            except (TypeError, ValueError):
                continue
            if not (10.0 <= wf <= 120.0):
                continue
            u = _line_unit_dir(g)
            surf = str(props.get("surfacetyp") or "").upper()
            is_pcc = "PCC" in surf
            lanes_raw = props.get("lanes")
            try:
                lanes = int(lanes_raw) if lanes_raw is not None and int(lanes_raw) > 0 else None
            except (TypeError, ValueError):
                lanes = None
            self.bur_pci.append((g, u, wf, is_pcc, lanes))
        self.bur_pci_tree = STRtree([x[0] for x in self.bur_pci]) if self.bur_pci else None

        # 3. Pasadena Existing Curb Markings (280 polylines: Green/Yellow/White/Blue)
        self.pas_curb_markings: list[tuple[Any, tuple[float, float] | None, dict[str, Any]]] = []
        for o in ov.get("curb_markings", []):
            g = o.get("geom_2229")
            if g is None or g.is_empty:
                continue
            self.pas_curb_markings.append((g, _line_unit_dir(g), o.get("props") or {}))
        self.pas_cm_tree = STRtree([x[0] for x in self.pas_curb_markings]) if self.pas_curb_markings else None

        # 4. Pasadena Marked Crosswalks 2024 (759 polylines in Pasadena)
        self.pas_xwalks: list[tuple[Any, dict[str, Any]]] = []
        for o in ov.get("marked_crosswalks", []):
            g = o.get("geom_2229")
            if g is None or g.is_empty:
                continue
            self.pas_xwalks.append((g, o.get("props") or {}))
        self.pas_xw_tree = STRtree([x[0] for x in self.pas_xwalks]) if self.pas_xwalks else None

    def summary_counts(self) -> dict[str, int]:
        return {
            "la_boe_curbs_border": len(self.la_curbs),
            "la_boe_sidewalks_border": len(self.la_sidewalks),
            "la_boe_driveways_border": len(self.la_driveways),
            "la_boe_ramps_border": len(self.la_ramps),
            "burbank_pci_2025_widths": len(self.bur_pci),
            "pasadena_curb_markings": len(self.pas_curb_markings),
            "pasadena_marked_crosswalks_2024": len(self.pas_xwalks),
        }

    def seed_segment_side(self, seg: RoadSegment, side: int) -> SegmentReferenceSeed | None:
        """Compute reference curb half-width seed for one segment side (bearing-aligned)."""
        line = seg.geom_2229
        L = line.length
        if L < 8.0:
            return None
        u_seg = _line_unit_dir(line)

        # Priority 1: City of LA BOE Sidewalks (Mapped Areas) Curbs on shared border corridors
        if self.la_curbs_tree is not None:
            near_ids = self.la_curbs_tree.query(line.buffer(58.0))
            if len(near_ids) > 0:
                near_polys = [self.la_curbs[int(i)] for i in near_ids]
                obs_ds: list[float] = []
                for frac in (0.25, 0.50, 0.75):
                    p = line.interpolate(L * frac)
                    p0 = line.interpolate(max(0.0, L * frac - 3.0))
                    p1 = line.interpolate(min(L, L * frac + 3.0))
                    tx, ty = p1.x - p0.x, p1.y - p0.y
                    tn = math.hypot(tx, ty) + 1e-6
                    nx, ny = (-ty / tn * side, tx / tn * side)
                    ray = LineString([(p.x, p.y), (p.x + 56.0 * nx, p.y + 56.0 * ny)])
                    best_d = 999.0
                    for poly in near_polys:
                        if ray.intersects(poly):
                            inter = ray.intersection(poly)
                            if not inter.is_empty:
                                d = Point(p.x, p.y).distance(inter)
                                if 7.0 <= d <= 54.0 and d < best_d:
                                    best_d = d
                    if best_d < 900.0:
                        obs_ds.append(best_d)
                if obs_ds:
                    return SegmentReferenceSeed(
                        seed_half_width_ft=round(float(np.median(obs_ds)), 2),
                        ref_source=REF_LA_BOE_CURBS,
                    )

        # Priority 2: Burbank Pavement Condition 2025 (official measured sectionwid, bearing-aligned!)
        if self.bur_pci_tree is not None and u_seg is not None:
            mid = line.interpolate(L * 0.5)
            hits = self.bur_pci_tree.query(mid.buffer(22.0))
            best_score = 999.0
            best_rec = None
            for hi in hits:
                g, u_pci, wf, is_pcc, lanes = self.bur_pci[int(hi)]
                if u_pci is not None:
                    cos_a = abs(u_seg[0] * u_pci[0] + u_seg[1] * u_pci[1])
                    if cos_a < 0.85:
                        continue  # Reject perpendicular cross-streets!
                d = mid.distance(g)
                if d < best_score:
                    best_score = d
                    best_rec = (wf, is_pcc, lanes)
            if best_rec is not None:
                wf, is_pcc, lanes = best_rec
                return SegmentReferenceSeed(
                    seed_half_width_ft=round(wf * 0.5, 2),
                    ref_source=REF_BUR_PCI_2025,
                    is_concrete_pcc=is_pcc,
                    ref_total_width_ft=wf,
                    ref_lanes=lanes,
                )

        # Priority 3: Pasadena Existing Curb Markings (280 polylines along physical curb face)
        if self.pas_cm_tree is not None and u_seg is not None:
            hits = self.pas_cm_tree.query(line.buffer(48.0))
            ds: list[float] = []
            for hi in hits:
                g, u_cm, _ = self.pas_curb_markings[int(hi)]
                if u_cm is not None and abs(u_seg[0] * u_cm[0] + u_seg[1] * u_cm[1]) < 0.82:
                    continue
                cm_mid = g.representative_point()
                s_proj = line.project(cm_mid)
                if s_proj < 4.0 or s_proj > L - 4.0:
                    continue
                p = line.interpolate(s_proj)
                p0 = line.interpolate(max(0.0, s_proj - 3.0))
                p1 = line.interpolate(min(L, s_proj + 3.0))
                tx, ty = p1.x - p0.x, p1.y - p0.y
                tn = math.hypot(tx, ty) + 1e-6
                nx, ny = (-ty / tn * side, tx / tn * side)
                lat = (cm_mid.x - p.x) * nx + (cm_mid.y - p.y) * ny
                if 9.0 <= lat <= 48.0:
                    ds.append(lat)
            if ds:
                return SegmentReferenceSeed(
                    seed_half_width_ft=round(float(np.median(ds)), 2),
                    ref_source=REF_PAS_CURB_MARKING,
                )

        return None

    def measure_curb_reference_offset(
        self,
        cf: CurbFeature,
        seg: RoadSegment | None = None,
        seg_seed: SegmentReferenceSeed | None = None,
    ) -> tuple[str, float] | None:
        """Independent accuracy check of one aerial-reconstructed curb primitive against reference geometry."""
        g = cf.geom_2229()
        if g.is_empty:
            return None
        L = g.length
        sample_pts = [g.interpolate(L * f) for f in (0.15, 0.35, 0.50, 0.65, 0.85)] if L > 2.0 else [g.representative_point()]
        u_cf = _line_unit_dir(g)

        # Priority 1: City of LA BOE Curbs polygon (shared LA border corridor)
        if self.la_curbs_tree is not None:
            hits = self.la_curbs_tree.query(g.buffer(22.0))
            if len(hits) > 0:
                polys = [self.la_curbs[int(i)] for i in hits]
                ds = [min(pt.distance(poly) for poly in polys) for pt in sample_pts]
                med_d = float(np.median(ds))
                if med_d <= 20.0:
                    return (REF_LA_BOE_CURBS, round(med_d, 3))

        # Priority 2: Pasadena Existing Curb Markings (280 polylines along curb face)
        if self.pas_cm_tree is not None and cf.feature_class == "curb_face":
            hits = self.pas_cm_tree.query(g.buffer(18.0))
            best_d = 999.0
            for hi in hits:
                cm_g, u_cm, _ = self.pas_curb_markings[int(hi)]
                if u_cf is not None and u_cm is not None:
                    if abs(u_cf[0] * u_cm[0] + u_cf[1] * u_cm[1]) < 0.78:
                        continue
                # Measure perpendicular distance from agency curb marking to our aerial curb!
                cm_mid = cm_g.representative_point()
                d = cm_mid.distance(g)
                if d < best_d:
                    best_d = d
            if best_d <= 16.0:
                return (REF_PAS_CURB_MARKING, round(best_d, 3))

        # Priority 3: Burbank Pavement Condition 2025 (sectionwid / 2)
        if seg_seed is not None and seg_seed.ref_source == REF_BUR_PCI_2025 and seg is not None and cf.feature_class == "curb_face":
            mid = g.interpolate(0.5, normalized=True)
            obs_half = float(mid.distance(seg.geom_2229))
            diff = abs(obs_half - seg_seed.seed_half_width_ft)
            return (REF_BUR_PCI_2025, round(diff, 3))

        return None

    def check_sidewalk_ref(self, geom_2229: LineString) -> tuple[str, float] | None:
        if self.la_sidewalks_tree is None or geom_2229.is_empty:
            return None
        hits = self.la_sidewalks_tree.query(geom_2229.buffer(20.0))
        if len(hits) == 0:
            return None
        polys = [self.la_sidewalks[int(i)] for i in hits]
        pts = [geom_2229.interpolate(f, normalized=True) for f in (0.2, 0.5, 0.8)]
        # Back-of-sidewalk matches outer boundary of sidewalk polygon
        med_d = float(np.median([min(pt.distance(poly.exterior) if poly.geom_type == "Polygon" else pt.distance(poly) for poly in polys) for pt in pts]))
        if med_d <= 18.0:
            return (REF_LA_BOE_SIDEWALKS, round(med_d, 3))
        return None

    def check_driveway_ref(self, geom_2229: LineString) -> tuple[str, float] | None:
        if self.la_driveways_tree is None or geom_2229.is_empty:
            return None
        mid = geom_2229.representative_point()
        hits = self.la_driveways_tree.query(mid.buffer(20.0))
        if len(hits) == 0:
            return None
        best_d = min(mid.distance(self.la_driveways[int(i)]) for i in hits)
        if best_d <= 18.0:
            return (REF_LA_BOE_DRIVEWAYS, round(best_d, 3))
        return None

    def check_ramp_ref(self, pt_2229: Point) -> tuple[str, float, str] | None:
        if self.la_ramps_tree is None:
            return None
        hits = self.la_ramps_tree.query(pt_2229.buffer(24.0))
        if len(hits) == 0:
            return None
        best_i = min(hits, key=lambda i: pt_2229.distance(self.la_ramps[int(i)][0]))
        g, props = self.la_ramps[int(best_i)]
        d = pt_2229.distance(g)
        if d <= 22.0:
            return (REF_LA_BOE_RAMPS, round(d, 3), str(props.get("HASRAMP") or ""))
        return None

    def check_crosswalk_ref(self, geom_or_pt: Any) -> tuple[str, float, str] | None:
        if self.pas_xw_tree is None or geom_or_pt is None or geom_or_pt.is_empty:
            return None
        hits = self.pas_xw_tree.query(geom_or_pt.buffer(28.0))
        if len(hits) == 0:
            return None
        best_i = min(hits, key=lambda i: geom_or_pt.distance(self.pas_xwalks[int(i)][0]))
        g, props = self.pas_xwalks[int(best_i)]
        d = float(geom_or_pt.distance(g))
        if d <= 26.0:
            return (REF_PAS_XWALK_2024, round(d, 3), str(props.get("Type") or "Unknown"))
        return None

    def match_curb_marking_ref(self, cf_geom_2229: LineString) -> list[dict[str, Any]]:
        """Find bearing-aligned Pasadena CurbMarking records along a reconstructed curb face."""
        if self.pas_cm_tree is None or cf_geom_2229.is_empty:
            return []
        u_cf = _line_unit_dir(cf_geom_2229)
        hits = self.pas_cm_tree.query(cf_geom_2229.buffer(16.0))
        matches = []
        for hi in hits:
            cm_g, u_cm, props = self.pas_curb_markings[int(hi)]
            if u_cf is not None and u_cm is not None:
                if abs(u_cf[0] * u_cm[0] + u_cf[1] * u_cm[1]) < 0.78:
                    continue
            d = float(cm_g.representative_point().distance(cf_geom_2229))
            if d <= 15.0:
                matches.append(
                    {
                        "geom_2229": cm_g,
                        "ref_offset_ft": round(d, 3),
                        "curb_color": str(props.get("CURB_COLOR") or "unknown").strip().lower(),
                        "curb_length_ft": props.get("CURB_LENGTH"),
                        "parking_time_limit": props.get("PARKING_TIME_LIMIT"),
                        "curb_address": str(props.get("CURB_ADDRESS") or "").strip(),
                        "oid": props.get("OBJECTID"),
                    }
                )
        return matches
