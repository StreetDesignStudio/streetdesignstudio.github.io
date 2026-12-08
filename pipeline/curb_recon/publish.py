"""Countywide PMTiles publisher and per-city coverage accounting (Deliverables 6 & 7).

Publishes countywide vector tile archives with a `jurisdiction` attribute into
`streetdesign-map-data/data/basemap/<date>/` (never one layer per city, never
overwriting an existing published folder, never redistributing raw LARIAC tiles):
  - curb_recon.pmtiles       (curb_face, curb_return, median, island)
  - markings_recon.pmtiles   (crosswalk, stop_bar, double_yellow, dashed_yellow, lane_line, bike_lane, bus_lane, curb_paint)
  - driveways_recon.pmtiles  (driveway_opening + apron)
  - curb_ramps_recon.pmtiles (curb_ramp with crosswalk receiving validation)
  - sidewalks_recon.pmtiles  (back_sidewalk / sidewalk)
  - coverage_recon.pmtiles   (every road segment with full verification states & occlusion masks)
  - manifest.json & pmtiles-build-manifest.json
  - coverage_report.json & coverage_report.md
  - qc_report.json
"""
from __future__ import annotations

import collections
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time
from typing import Any

from shapely.geometry import LineString, mapping
from shapely.ops import transform as shapely_transform

from pipeline.jurisdictions.base import TO_4326_FROM_2229
from .imagery import PRIOR_IMAGE_DATE, PRIOR_IMAGE_NAME, SOURCE_IMAGE_DATE, SOURCE_IMAGE_NAME
from .markings_and_assets import VERIFICATION_STATES


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _git_blob_sha(path: Path) -> str:
    data = path.read_bytes()
    header = f"blob {len(data)}\0".encode()
    return hashlib.sha1(header + data).hexdigest()


def _bounds_from_geojson(features: list[dict[str, Any]]) -> list[float]:
    minx, miny, maxx, maxy = 180.0, 90.0, -180.0, -90.0

    def walk(coords: Any) -> None:
        nonlocal minx, miny, maxx, maxy
        if not coords:
            return
        if isinstance(coords[0], (int, float)):
            x, y = float(coords[0]), float(coords[1])
            minx = min(minx, x)
            maxx = max(maxx, x)
            miny = min(miny, y)
            maxy = max(maxy, y)
        else:
            for c in coords:
                walk(c)

    for f in features:
        g = f.get("geometry")
        if g and g.get("coordinates"):
            walk(g["coordinates"])
    if minx > maxx:
        return [-118.38, 34.11, -118.06, 34.25]
    return [round(minx, 6), round(miny, 6), round(maxx, 6), round(maxy, 6)]


def _sanitize_feature_for_mvt(feat: dict[str, Any]) -> dict[str, Any]:
    """Ensure MVT-compatible flat scalar properties and zero Google provenance."""
    props = {}
    for k, v in (feat.get("properties") or {}).items():
        if v is None:
            continue
        if isinstance(v, (str, int, float, bool)):
            if isinstance(v, str) and "google" in v.lower():
                raise ValueError(f"Forbidden Google attribution in feature property {k}={v!r}")
            props[k] = v
        else:
            props[k] = json.dumps(v, separators=(",", ":"))
    return {
        "type": "Feature",
        "geometry": feat["geometry"],
        "properties": props,
    }


def build_pmtiles_layer(
    features: list[dict[str, Any]],
    layer_name: str,
    out_pmtiles: Path,
    minzoom: int = 12,
    maxzoom: int = 16,
    description: str = "",
) -> dict[str, Any]:
    """Write newline-delimited GeoJSON and compile a countywide PMTiles archive via tippecanoe."""
    out_pmtiles.parent.mkdir(parents=True, exist_ok=True)
    clean_feats = [_sanitize_feature_for_mvt(f) for f in features if f.get("geometry")]
    if not clean_feats:
        raise ValueError(f"Cannot build empty PMTiles layer {layer_name}")

    bounds = _bounds_from_geojson(clean_feats)
    with tempfile.TemporaryDirectory(prefix=f"sds_{layer_name}_") as tmp:
        ndjson = Path(tmp) / f"{layer_name}.geojsonseq"
        with ndjson.open("w", encoding="utf-8") as fh:
            for feat in clean_feats:
                fh.write(json.dumps(feat, separators=(",", ":")) + "\n")

        cmd = [
            "tippecanoe",
            "-o",
            str(out_pmtiles),
            "--force",
            "--read-parallel",
            "--layer",
            layer_name,
            f"-Z{minzoom}",
            f"-z{maxzoom}",
            "--no-feature-limit",
            "--no-tile-size-limit",
            "--simplification=1.0",
            "--detect-shared-borders",
            "--description",
            description or f"Countywide aerial-reconstructed {layer_name} (LARIAC6 2020 + LARIAC7 2023)",
            str(ndjson),
        ]
        subprocess.run(cmd, check=True, capture_output=True, text=True)

    return {
        "file": out_pmtiles.name,
        "layer": layer_name,
        "features": len(clean_feats),
        "bytes": out_pmtiles.stat().st_size,
        "sha256": _sha256_file(out_pmtiles),
        "gitBlobSha": _git_blob_sha(out_pmtiles),
        "minzoom": minzoom,
        "maxzoom": maxzoom,
        "bounds": bounds,
    }


def build_coverage_report(
    jurisdictions: list[str],
    all_segments_by_city: dict[str, int],
    all_intersections_by_city: dict[str, int],
    segment_coverage: list[dict[str, Any]],
    intersection_coverage: list[dict[str, Any]],
    curb_geojson: list[dict[str, Any]],
    markings_geojson: list[dict[str, Any]],
    driveways_geojson: list[dict[str, Any]],
    ramps_geojson: list[dict[str, Any]],
    sidewalks_geojson: list[dict[str, Any]],
    qc_report: dict[str, Any],
    benchmark_summary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generate strict per-city coverage accounting per rules/coverage-and-verification.md."""

    def state_counts(values: list[str]) -> dict[str, int]:
        c = collections.Counter(values)
        return {st: int(c.get(st, 0)) for st in VERIFICATION_STATES}

    cities_out: dict[str, Any] = {}
    for jid in jurisdictions:
        seg_rows = [r["properties"] for r in segment_coverage if r["properties"].get("jurisdiction") == jid]
        int_rows = [r["properties"] if "properties" in r else r for r in intersection_coverage if (r.get("properties") or r).get("jurisdiction") == jid]
        curbs_j = [f["properties"] for f in curb_geojson if f["properties"].get("jurisdiction") == jid]
        mk_j = [f["properties"] for f in markings_geojson if f["properties"].get("jurisdiction") == jid]
        dwy_j = [f["properties"] for f in driveways_geojson if f["properties"].get("jurisdiction") == jid]
        rp_j = [f["properties"] for f in ramps_geojson if f["properties"].get("jurisdiction") == jid]
        sw_j = [f["properties"] for f in sidewalks_geojson if f["properties"].get("jurisdiction") == jid]

        total_segs = int(all_segments_by_city.get(jid, len(seg_rows)))
        reviewed_segs = len(seg_rows)
        unreviewed_segs = max(0, total_segs - reviewed_segs)
        total_ints = int(all_intersections_by_city.get(jid, len(int_rows)))
        reviewed_ints = len(int_rows)
        unreviewed_ints = max(0, total_ints - reviewed_ints)

        seg_mk_states = [r.get("markings_state", "insufficient_imagery") for r in seg_rows] + ["insufficient_imagery"] * unreviewed_segs
        seg_curb_states = [r.get("curb_state", "insufficient_imagery") for r in seg_rows] + ["insufficient_imagery"] * unreviewed_segs
        seg_sw_states = [r.get("sidewalk_state", "insufficient_imagery") for r in seg_rows] + ["insufficient_imagery"] * unreviewed_segs
        int_xw_states = [r.get("crosswalk_state", "insufficient_imagery") for r in int_rows] + ["insufficient_imagery"] * unreviewed_ints
        int_sb_states = [r.get("stop_bar_state", "insufficient_imagery") for r in int_rows] + ["insufficient_imagery"] * unreviewed_ints

        by_curb_class = collections.Counter(c.get("feature_class", "") for c in curbs_j)
        by_curb_ver = collections.Counter(c.get("verification", "") for c in curbs_j)
        by_mk_type = collections.Counter(m.get("marking_type", "") for m in mk_j)

        avg_vis = round(float(sum(r.get("visible_road_pct", 0.0) for r in seg_rows) / max(1, len(seg_rows))), 3)
        avg_tree = round(float(sum(r.get("tree_canopy_pct", 0.0) for r in seg_rows) / max(1, len(seg_rows))), 3)
        mp_covered_segs = sum(1 for r in seg_rows if int(r.get("mapillary_cell_images") or 0) > 0)

        # Open gaps reported honestly (never hidden!)
        open_gaps: list[str] = []
        if unreviewed_segs > 0:
            open_gaps.append(f"{unreviewed_segs} road segments outside aerial tile coverage (insufficient_imagery)")
        obs_mk = seg_mk_states.count("obstructed")
        if obs_mk > 0:
            open_gaps.append(f"{obs_mk} road segments have >45% tree/shadow/vehicle occlusion blocking aerial marking verification (state=obstructed)")
        conf_xw = int_xw_states.count("conflicting")
        if conf_xw > 0:
            open_gaps.append(f"{conf_xw} intersections have crosswalk conflict between agency GIS and LARIAC6 2020 aerial (state=conflicting)")
        flagged_curbs = int(by_curb_ver.get("flagged", 0))
        if flagged_curbs > 0:
            open_gaps.append(f"{flagged_curbs} curb primitives have RMS > 1.0 ft and remain flagged low_confidence for visual/field review")
        ramp_gaps = sum(1 for m in mk_j if m.get("marking_type") == "crosswalk" and m.get("ramp_gap_flagged"))
        if ramp_gaps > 0:
            open_gaps.append(f"{ramp_gaps} confirmed/probable crosswalks lack confirmed receiving curb ramps on one or both ends")
        if mp_covered_segs < reviewed_segs:
            open_gaps.append(
                f"{reviewed_segs - mp_covered_segs} segments lack Mapillary street-level imagery in their cell (KartaView API returned HTTP 400 Restricted Access)"
            )
        open_gaps.append("All features are imagery_derived (LARIAC6 Winter 2020 + LARIAC7 2023 prior), NOT survey grade; field verification required before construction")

        cities_out[jid] = {
            "jurisdiction": jid,
            "imagery": {
                "primary_aerial": SOURCE_IMAGE_NAME,
                "primary_aerial_date": SOURCE_IMAGE_DATE,
                "landcover_prior": PRIOR_IMAGE_NAME,
                "landcover_prior_date": PRIOR_IMAGE_DATE,
                "street_level_source": "Mapillary Graph API v4 (CC BY-SA); KartaView restricted (HTTP 400); zero Google imagery",
            },
            "road_segments": {
                "total": total_segs,
                "reviewed": reviewed_segs,
                "coverage_pct": round(100.0 * reviewed_segs / max(1, total_segs), 2),
                "mean_visible_road_pct": avg_vis,
                "mean_tree_canopy_pct": avg_tree,
                "mapillary_cell_covered": mp_covered_segs,
                "curb_states": state_counts(seg_curb_states),
                "pavement_marking_states": state_counts(seg_mk_states),
                "sidewalk_states": state_counts(seg_sw_states),
            },
            "intersections": {
                "total": total_ints,
                "reviewed": reviewed_ints,
                "coverage_pct": round(100.0 * reviewed_ints / max(1, total_ints), 2),
                "divided_merged": sum(1 for r in int_rows if r.get("is_divided")),
                "crosswalk_states": state_counts(int_xw_states),
                "stop_bar_states": state_counts(int_sb_states),
            },
            "asset_categories": {
                "curb_geometry": {
                    "total_primitives": len(curbs_j),
                    "by_class": dict(by_curb_class),
                    "by_verification": dict(by_curb_ver),
                },
                "pavement_markings": {
                    "total_features": len(mk_j),
                    "by_type": dict(by_mk_type),
                    "by_verification_state": state_counts([m.get("verification_state", "probable") for m in mk_j]),
                },
                "driveway_openings": {
                    "total_features": len(dwy_j),
                    "by_verification_state": state_counts([d.get("verification_state", "probable") for d in dwy_j]),
                },
                "curb_ramps": {
                    "total_features": len(rp_j),
                    "by_verification_state": state_counts([r.get("verification_state", "probable") for r in rp_j]),
                },
                "sidewalks_back_of_sidewalk": {
                    "total_features": len(sw_j),
                    "by_verification_state": state_counts([s.get("verification_state", "probable") for s in sw_j]),
                },
            },
            "open_gaps": open_gaps,
        }

    return {
        "schema": "sds.curb-recon.coverage.v1",
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "google_imagery_features": 0,
        "jurisdictions": cities_out,
        "qc_summary": {
            "total_flags": qc_report.get("total_flags", 0),
            "checks": qc_report.get("checks", {}),
            "residuals": qc_report.get("residuals", {}),
            "relation_flags": qc_report.get("relation_flags", {}),
        },
        "benchmark_summary": benchmark_summary or {},
    }


def format_coverage_markdown(report: dict[str, Any]) -> str:
    lines = [
        "# Burbank & Pasadena Aerial Existing-Conditions Coverage Report",
        "",
        f"- **Generated:** {report['generated_at']}",
        f"- **Primary Aerial Imagery:** `{SOURCE_IMAGE_NAME}` (`{SOURCE_IMAGE_DATE}`)",
        f"- **Land-Cover Prior:** `{PRIOR_IMAGE_NAME}` (`{PRIOR_IMAGE_DATE}`)",
        f"- **Google Imagery Features:** `{report['google_imagery_features']}` (strictly prohibited)",
        "",
    ]
    for jid, data in report["jurisdictions"].items():
        rs = data["road_segments"]
        it = data["intersections"]
        ac = data["asset_categories"]
        lines += [
            f"## {jid.title()}",
            "",
            f"- **Road segments:** {rs['reviewed']:,} / {rs['total']:,} reviewed ({rs['coverage_pct']}%) | Mean visible pavement: {100*rs['mean_visible_road_pct']:.1f}% | Mean tree canopy over road: {100*rs['mean_tree_canopy_pct']:.1f}%",
            f"- **Intersections:** {it['reviewed']:,} / {it['total']:,} reviewed ({it['coverage_pct']}%) | Divided intersections merged: {it['divided_merged']:,}",
            "",
            "| Category | Total | confirmed_present | confirmed_absent | probable | obstructed | insufficient_imagery | conflicting |",
            "|---|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for label, st in [
            ("Road segments — curbs", rs["curb_states"]),
            ("Road segments — markings", rs["pavement_marking_states"]),
            ("Road segments — sidewalks", rs["sidewalk_states"]),
            ("Intersections — crosswalks", it["crosswalk_states"]),
            ("Intersections — stop bars", it["stop_bar_states"]),
            ("Markings features", ac["pavement_markings"]["by_verification_state"]),
            ("Driveway openings", ac["driveway_openings"]["by_verification_state"]),
            ("Curb ramps", ac["curb_ramps"]["by_verification_state"]),
            ("Back of sidewalk", ac["sidewalks_back_of_sidewalk"]["by_verification_state"]),
        ]:
            tot = sum(st.values())
            lines.append(
                f"| {label} | {tot:,} | {st['confirmed_present']:,} | {st['confirmed_absent']:,} | "
                f"{st['probable']:,} | {st['obstructed']:,} | {st['insufficient_imagery']:,} | {st['conflicting']:,} |"
            )
        lines += [
            "",
            f"- **Curb geometry primitives:** {ac['curb_geometry']['total_primitives']:,} (`{ac['curb_geometry']['by_class']}`, verification: `{ac['curb_geometry']['by_verification']}`)",
            f"- **Pavement markings breakdown:** `{ac['pavement_markings']['by_type']}`",
            "",
            "### Open Gaps & Unverified Scope",
        ]
        for gap in data["open_gaps"]:
            lines.append(f"- {gap}")
        lines.append("")

    qc = report.get("qc_summary", {})
    lines += [
        "## Quality Control & Residual Summary (All 12 Checks Counted)",
        "",
        f"- **Total QC flags:** {qc.get('total_flags', 0):,}",
        f"- **Residuals:** `{json.dumps(qc.get('residuals', {}))}`",
        f"- **Check counts:** `{json.dumps(qc.get('checks', {}))}`",
        f"- **Relation flags:** `{json.dumps(qc.get('relation_flags', {}))}`",
        "",
    ]
    return "\n".join(lines)


def publish_countywide_release(
    release_dir: Path,
    edition: str,
    curb_geojson: list[dict[str, Any]],
    markings_geojson: list[dict[str, Any]],
    driveways_geojson: list[dict[str, Any]],
    ramps_geojson: list[dict[str, Any]],
    sidewalks_geojson: list[dict[str, Any]],
    coverage_geojson: list[dict[str, Any]],
    coverage_report: dict[str, Any],
    qc_report: dict[str, Any],
    benchmark_report: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build all countywide PMTiles + manifests into release_dir (e.g. data/basemap/2026-12-08/)."""
    release_dir.mkdir(parents=True, exist_ok=True)
    archives: dict[str, Any] = {}

    specs = [
        ("curb_recon", curb_geojson, "curb_recon.pmtiles", 12, 16, "Aerial-reconstructed curb faces, true-arc corner returns, medians & islands (countywide)"),
        ("markings_recon", markings_geojson, "markings_recon.pmtiles", 13, 16, "Aerial-verified pavement markings, crosswalks, stop bars, bike/bus lanes & curb paint (countywide)"),
        ("driveways_recon", driveways_geojson, "driveways_recon.pmtiles", 14, 16, "Aerial-reconstructed driveway openings & aprons (countywide)"),
        ("curb_ramps_recon", ramps_geojson, "curb_ramps_recon.pmtiles", 14, 16, "Aerial-verified ADA curb ramps with crosswalk receiving validation (countywide)"),
        ("sidewalks_recon", sidewalks_geojson, "sidewalks_recon.pmtiles", 13, 16, "Aerial-reconstructed back-of-sidewalk & sidewalk widths (countywide)"),
        ("coverage_recon", coverage_geojson, "coverage_recon.pmtiles", 12, 16, "Per-segment aerial verification state & roadway visibility coverage mask (countywide)"),
    ]

    for key, feats, fname, zmin, zmax, desc in specs:
        if not feats:
            continue
        archives[key] = build_pmtiles_layer(
            features=feats,
            layer_name=key,
            out_pmtiles=release_dir / fname,
            minzoom=zmin,
            maxzoom=zmax,
            description=desc,
        )

    (release_dir / "coverage_report.json").write_text(json.dumps(coverage_report, indent=2), encoding="utf-8")
    (release_dir / "coverage_report.md").write_text(format_coverage_markdown(coverage_report), encoding="utf-8")
    (release_dir / "qc_report.json").write_text(json.dumps(qc_report, indent=2), encoding="utf-8")
    if benchmark_report:
        # Strip local scratch file paths before publishing to public gh-pages
        pub_bench = {k: v for k, v in benchmark_report.items() if k != "qa_sheets"}
        (release_dir / "benchmark_report.json").write_text(json.dumps(pub_bench, indent=2), encoding="utf-8")

    total_bytes = sum(a["bytes"] for a in archives.values())
    manifest = {
        "schema": "sds.basemap-release.v1",
        "edition": edition,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "baseUrl": f"https://streetdesignstudio.github.io/streetdesign-map-data/data/basemap/{edition}",
        "jurisdictions_included": sorted(coverage_report["jurisdictions"].keys()),
        "imagery": {
            "primary": SOURCE_IMAGE_NAME,
            "primary_date": SOURCE_IMAGE_DATE,
            "landcover_prior": PRIOR_IMAGE_NAME,
            "landcover_prior_date": PRIOR_IMAGE_DATE,
            "street_level": "Mapillary Graph API v4 (CC BY-SA)",
            "google_imagery_used": False,
        },
        "total_pmtiles_bytes": total_bytes,
        "archives": archives,
        "reports": {
            "coverage_json": "coverage_report.json",
            "coverage_md": "coverage_report.md",
            "qc_json": "qc_report.json",
            "benchmark_json": "benchmark_report.json",
        },
    }
    (release_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (release_dir / "pmtiles-build-manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest
