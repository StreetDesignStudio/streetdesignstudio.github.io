"""Canonical Main Map Database for verified Street Design Studio extracted intersections & CAD areas.

Every corridor overhaul (la_corridors_poc.py) and every ad-hoc map bounding-box extraction
(area_extractor.py) feeds its 28-invariant verified results directly back into this database at
`public/data/map-extracted-db/`, which `/map/` loads directly as a live overlay and lookup cache.
"""
from __future__ import annotations

import json
import math
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .corridor_priors import CONTROL_SOURCE_WEIGHTS, LANE_SOURCE_WEIGHTS
from .geo import dist_ft, wgs84_to_epsg2229

ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_ROOT = ROOT / "public/data/map-extracted-db"


def _compact_leg(leg: dict[str, Any]) -> dict[str, Any]:
    """Keep compact, high-signal per-leg lane config fields for fast browser map loading."""
    fused_lanes = leg.get("fused_lanes")
    if fused_lanes is None:
        fused_lanes = leg.get("fused_lane_count")
    bike_sides = int(leg.get("bike_lane_sides") or 0)
    park_sides = int(leg.get("parking_lane_sides") or 0)
    tpl = str(leg.get("expected_template") or "")
    has_lt = bool(leg.get("left_turn_pocket") or leg.get("left_turn_pocket_prior") or ("+LT+" in tpl))
    return {
        "leg_dir": leg.get("leg_dir", ""),
        "leg_hdg_deg": leg.get("leg_hdg_deg"),
        "street_name": leg.get("street_name", ""),
        "curb_to_curb_ft": leg.get("curb_to_curb_ft"),
        "approach_control": leg.get("approach_control", ""),
        "fused_lane_count": int(fused_lanes) if fused_lanes is not None else None,
        "expected_template": tpl,
        "prior_vs_image_agreement": leg.get("prior_vs_image_agreement"),
        "one_way": bool(leg.get("one_way", False)),
        "divided_carriageway": bool(leg.get("divided_carriageway", False)),
        "bike_lane_sides": bike_sides,
        "parking_lane_sides": park_sides,
        "bike_lane": bool(bike_sides > 0 or leg.get("bike_lane_prior") or leg.get("bike_lane")),
        "left_turn_pocket": has_lt,
        "occlusion_fraction": float(leg.get("occlusion_fraction") or 0.0),
        "shadow_canopy_discounted": bool(leg.get("shadow_canopy_discounted", False)),
    }


def _intersection_to_feature(
    it: dict[str, Any],
    *,
    region_slug: str,
    region_name: str,
    inspector_passed: bool,
    updated_at: str,
    source_mode: str,
) -> dict[str, Any]:
    lon = round(float(it["lon"]), 6)
    lat = round(float(it["lat"]), 6)
    legs = [_compact_leg(l) for l in (it.get("lane_configurations") or [])]
    return {
        "type": "Feature",
        "id": f"{region_slug}:{it.get('id', '')}",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": {
            "id": str(it.get("id") or ""),
            "name": str(it.get("name") or ""),
            "region_slug": region_slug,
            "region_name": region_name,
            "control_type": str(it.get("control_type") or "uncontrolled"),
            "control_label": str(it.get("control_label") or ""),
            "standard_ref": str(it.get("standard_ref") or ""),
            "fused_confidence": float(it.get("fused_confidence") or 0.0),
            "source_scores": it.get("source_scores") or {},
            "discrepancies": list(it.get("discrepancies") or []),
            "lane_configurations": legs,
            "inspector_passed": bool(inspector_passed),
            "source_mode": source_mode,
            "updated_at": updated_at,
        },
    }


def load_map_db(db_root: Path | None = None) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    root = db_root or DEFAULT_DB_ROOT
    m_path = root / "manifest.json"
    i_path = root / "intersections.geojson"
    manifest = json.loads(m_path.read_text(encoding="utf-8")) if m_path.is_file() else {"regions": []}
    features = (
        json.loads(i_path.read_text(encoding="utf-8")).get("features", [])
        if i_path.is_file()
        else []
    )
    return manifest, features


def upsert_extraction_into_db(
    *,
    region_slug: str,
    region_name: str,
    bbox: list[float],
    intersections: list[dict[str, Any]],
    cad_asset_count: int,
    inspector_passed: bool,
    inspector_invariants: int = 28,
    source_mode: str = "python_z20_gis_fusion",
    poc_url: str | None = None,
    db_root: Path | None = None,
) -> dict[str, Any]:
    """Idempotently merge a verified extraction into the canonical Main Map Database.

    - Replaces stale entries belonging to the exact same `region_slug`.
    - Spatially deduplicates against other regions within 65 ft (preferring inspector-passed &
      higher-confidence records).
    - Preserves all previously verified regions and writes compact `manifest.json` +
      `intersections.geojson` ready for `/map/`.
    """
    root = db_root or DEFAULT_DB_ROOT
    root.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    manifest, existing_feats = load_map_db(root)

    # Retain all existing features from OTHER regions
    kept_feats: list[dict[str, Any]] = [
        f for f in existing_feats if (f.get("properties") or {}).get("region_slug") != region_slug
    ]
    kept_xy: list[tuple[float, float]] = [
        wgs84_to_epsg2229(f["geometry"]["coordinates"][0], f["geometry"]["coordinates"][1])
        for f in kept_feats
    ]

    # Merge incoming intersections with 65-ft spatial deduplication against other regions
    for it in intersections:
        feat = _intersection_to_feature(
            it,
            region_slug=region_slug,
            region_name=region_name,
            inspector_passed=inspector_passed,
            updated_at=now,
            source_mode=source_mode,
        )
        xy = wgs84_to_epsg2229(feat["geometry"]["coordinates"][0], feat["geometry"]["coordinates"][1])
        dup_idx = None
        for idx, exy in enumerate(kept_xy):
            if abs(xy[0] - exy[0]) <= 65.0 and abs(xy[1] - exy[1]) <= 65.0 and dist_ft(xy, exy) <= 65.0:
                dup_idx = idx
                break
        if dup_idx is not None:
            old_p = kept_feats[dup_idx].get("properties") or {}
            new_p = feat["properties"]
            old_rank = (1 if old_p.get("inspector_passed") else 0, float(old_p.get("fused_confidence") or 0.0))
            new_rank = (1 if new_p.get("inspector_passed") else 0, float(new_p.get("fused_confidence") or 0.0))
            if new_rank >= old_rank:
                kept_feats[dup_idx] = feat
                kept_xy[dup_idx] = xy
        else:
            kept_feats.append(feat)
            kept_xy.append(xy)

    # Sort deterministically by lon then lat
    kept_feats.sort(key=lambda f: (f["geometry"]["coordinates"][0], f["geometry"]["coordinates"][1]))

    # Compute region summary
    ctrl_counts = Counter(str(it.get("control_type") or "uncontrolled") for it in intersections)
    agreements = [
        float(l["prior_vs_image_agreement"])
        for it in intersections
        for l in (it.get("lane_configurations") or [])
        if l.get("prior_vs_image_agreement") is not None
    ]
    region_agree = round(sum(agreements) / len(agreements), 3) if agreements else 0.0

    region_entry: dict[str, Any] = {
        "slug": region_slug,
        "name": region_name,
        "bbox": [round(float(v), 6) for v in bbox],
        "intersection_count": len(intersections),
        "cad_asset_count": int(cad_asset_count),
        "control_breakdown": dict(sorted(ctrl_counts.items())),
        "inspector_passed": bool(inspector_passed),
        "inspector_invariants": int(inspector_invariants),
        "prior_vs_image_agreement_pct": round(region_agree * 100.0, 1),
        "source_mode": source_mode,
        "updated_at": now,
    }
    if poc_url:
        region_entry["poc_url"] = poc_url

    regions = [r for r in (manifest.get("regions") or []) if r.get("slug") != region_slug]
    regions.append(region_entry)
    regions.sort(key=lambda r: r["slug"])

    # Compute global DB totals
    global_ctrl = Counter(str((f.get("properties") or {}).get("control_type") or "uncontrolled") for f in kept_feats)
    global_agrees = [
        float(l["prior_vs_image_agreement"])
        for f in kept_feats
        for l in ((f.get("properties") or {}).get("lane_configurations") or [])
        if l.get("prior_vs_image_agreement") is not None
    ]
    global_agree_pct = round(100.0 * sum(global_agrees) / len(global_agrees), 1) if global_agrees else 0.0

    new_manifest = {
        "schema_version": "1.0.0",
        "updated_at": now,
        "database_role": "Canonical Street Design Studio Verified Control, Lane & CAD Map Database",
        "source_weights": {
            "control": dict(CONTROL_SOURCE_WEIGHTS),
            "lanes": dict(LANE_SOURCE_WEIGHTS),
        },
        "totals": {
            "regions": len(regions),
            "intersections": len(kept_feats),
            "cad_assets": sum(int(r.get("cad_asset_count") or 0) for r in regions),
            "control_breakdown": dict(sorted(global_ctrl.items())),
            "prior_vs_image_agreement_pct": global_agree_pct,
            "all_regions_inspector_passed": all(bool(r.get("inspector_passed")) for r in regions),
        },
        "regions": regions,
    }

    fc = {
        "type": "FeatureCollection",
        "schema_version": "1.0.0",
        "updated_at": now,
        "feature_count": len(kept_feats),
        "features": kept_feats,
    }

    (root / "manifest.json").write_text(json.dumps(new_manifest, indent=2) + "\n", encoding="utf-8")
    (root / "intersections.geojson").write_text(json.dumps(fc, separators=(",", ":")), encoding="utf-8")
    return new_manifest


def seed_db_from_poc(poc_root: Path | None = None, db_root: Path | None = None) -> dict[str, Any]:
    """Seed the canonical Main Map Database from all verified corridor QA reports in `public/poc/`."""
    poc = poc_root or (ROOT / "public/poc")
    root = db_root or DEFAULT_DB_ROOT
    manifest: dict[str, Any] = {}
    for slug in ("sunset-blvd", "westwood-blvd", "cesar-chavez-ave"):
        qa_path = poc / slug / "qa-report.json"
        if not qa_path.is_file():
            continue
        qa = json.loads(qa_path.read_text(encoding="utf-8"))
        its = qa.get("intersections") or []
        lons = [float(i["lon"]) for i in its if "lon" in i]
        lats = [float(i["lat"]) for i in its if "lat" in i]
        bbox = [min(lons), min(lats), max(lons), max(lats)] if lons else [-118.55, 34.03, -118.18, 34.11]
        insp = qa.get("inspector_audit") or {}
        review = qa.get("imagery_cv_summary") or {}
        if (not insp.get("passed") or review.get("mapillary_status") == "failed"
                or review.get("mapillary_review_pending") or review.get("mapillary_3d_cv_features")):
            continue
        manifest = upsert_extraction_into_db(
            region_slug=slug,
            region_name=str(qa.get("corridor") or slug),
            bbox=bbox,
            intersections=its,
            cad_asset_count=int((qa.get("full_corridor_overhaul_qa") or {}).get("normalized_asset_count") or 0),
            inspector_passed=bool(insp.get("passed", False)),
            inspector_invariants=int(insp.get("invariants_total", 28)),
            source_mode="python_z20_gis_fusion",
            poc_url=f"/poc/?corridor={slug}",
            db_root=root,
        )
    return manifest


if __name__ == "__main__":
    m = seed_db_from_poc()
    t = m.get("totals", {})
    print(
        f"Main Map DB seeded: {t.get('regions')} regions | {t.get('intersections')} verified intersections "
        f"| {t.get('cad_assets'):,} CAD assets | Prior/Img agree={t.get('prior_vs_image_agreement_pct')}% "
        f"| Controls={t.get('control_breakdown')}"
    )
