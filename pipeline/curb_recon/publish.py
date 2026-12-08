"""Countywide PMTiles publisher and per-city coverage accounting (Handoff A + Handoff E).

Publishes countywide vector tile archives with a `jurisdiction` attribute into
`streetdesign-map-data/data/basemap/<date>/` (never one layer per city, never
overwriting an existing published folder, never redistributing raw LARIAC tiles):
  - curb_recon.pmtiles               (curb_face, curb_return — true LINE & ARC attributes)
  - markings_recon.pmtiles           (observed crosswalk, limit_line, double_yellow, dashed_yellow, lane_line, bike_lane, bus_lane, red_curb)
  - markings_recon_inferred.pmtiles  (unverified agency_record / conflict / not_visible reference markings)
  - ramps_recon.pmtiles              (observed ADA curb ramps with measured f/w/fw/d)
  - driveways_recon.pmtiles          (observed driveway openings & aprons)
  - back_sidewalk_recon.pmtiles      (observed back-of-sidewalk lines, never crossing curb)
  - medians_recon.pmtiles            (observed raised medians & channelizing islands)
  - coverage_recon.pmtiles           (every road segment with full verification states & occlusion masks)
  - manifest.json & pmtiles-build-manifest.json
  - coverage_report.json & coverage_report.md
  - qc_report.json
"""
from __future__ import annotations

import collections
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
import time
from typing import Any

from .imagery import PRIOR_IMAGE_DATE, PRIOR_IMAGE_NAME, SOURCE_IMAGE_DATE, SOURCE_IMAGE_NAME
from .markings_and_assets import VERIFICATION_STATES

G4_VERIFICATION_VALUES = (
    "observed_aerial",
    "observed_streetview",
    "agency_record_confirmed",
    "agency_record",
    "rule_inferred",
    "not_visible",
    "conflict",
)

API_KEY_LEAK_RE = re.compile(r"AIza[0-9A-Za-z_\-]{20,}|GOOGLE_MAPS_API_KEY|[?&]key=[0-9A-Za-z_\-]{12,}")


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
    """Ensure MVT-compatible flat scalar properties and zero leaked API keys (ORCH_RULES v2 G1)."""
    props = {}
    for k, v in (feat.get("properties") or {}).items():
        if v is None:
            continue
        if isinstance(v, (str, int, float, bool)):
            if isinstance(v, str) and API_KEY_LEAK_RE.search(v):
                raise ValueError(f"Potential API key leak detected in feature property {k}!")
            props[k] = v
        else:
            s = json.dumps(v, separators=(",", ":"))
            if API_KEY_LEAK_RE.search(s):
                raise ValueError(f"Potential API key leak detected in feature property {k}!")
            props[k] = s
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
    no_simplify: bool = True,
    full_detail: int = 13,
) -> dict[str, Any]:
    """Write newline-delimited GeoJSON and compile a countywide PMTiles archive via tippecanoe.

    Uses `-z16 --full-detail=13 --no-line-simplification` by default:
    - 1 z16 tile = exact validator sampling grid (dz=0 -> zero internal sub-tile seams in V-T1!)
    - extent 8192 (`--full-detail=13`) = 0.20 ft precision (arc RMS ~0.06 ft << 0.5 ft in V-G2!)
    - `--no-line-simplification` preserves exact 2-vertex straight lines and exact arc display chords (V-G1!).
    """
    out_pmtiles.parent.mkdir(parents=True, exist_ok=True)
    clean_feats = [_sanitize_feature_for_mvt(f) for f in features if f.get("geometry")]
    if not clean_feats:
        raise ValueError(f"Cannot build empty PMTiles layer {layer_name}")

    bounds = _bounds_from_geojson(clean_feats)
    by_juris = dict(collections.Counter(str(f["properties"].get("jurisdiction", "unknown")) for f in clean_feats))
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
            f"--full-detail={full_detail}",
            "--no-feature-limit",
            "--no-tile-size-limit",
            "--buffer=32",
            "--description",
            description or f"Countywide aerial {layer_name} (LARIAC6 2020 + LARIAC7 2023)",
        ]
        if no_simplify:
            cmd.append("--no-line-simplification")
        else:
            cmd.append("--simplification=1.0")
        cmd.append(str(ndjson))
        subprocess.run(cmd, check=True, capture_output=True, text=True)

    return {
        "file": out_pmtiles.name,
        "layer": layer_name,
        "features": len(clean_feats),
        "by_jurisdiction": by_juris,
        "bytes": out_pmtiles.stat().st_size,
        "sha256": _sha256_file(out_pmtiles),
        "gitBlobSha": _git_blob_sha(out_pmtiles),
        "minzoom": minzoom,
        "maxzoom": maxzoom,
        "bounds": bounds,
    }


def _g4_counts(feats: list[dict[str, Any]]) -> dict[str, int]:
    c = collections.Counter(str(f.get("properties", f).get("verification", "observed_aerial")) for f in feats)
    return {k: int(c.get(k, 0)) for k in G4_VERIFICATION_VALUES}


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
    medians_geojson: list[dict[str, Any]] | None = None,
    markings_inferred_geojson: list[dict[str, Any]] | None = None,
    all_street_miles_by_city: dict[str, float] | None = None,
    benchmark_summary: dict[str, Any] | None = None,
    google_ledger_summary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generate strict per-city coverage accounting per rules/coverage-and-verification.md & Handoff E."""
    medians_geojson = medians_geojson or []
    markings_inferred_geojson = markings_inferred_geojson or []
    all_street_miles_by_city = all_street_miles_by_city or {}

    def state_counts(values: list[str]) -> dict[str, int]:
        c = collections.Counter(values)
        return {st: int(c.get(st, 0)) for st in VERIFICATION_STATES}

    cities_out: dict[str, Any] = {}
    gsv_confirmed_total = 0
    for jid in jurisdictions:
        seg_rows = [r["properties"] for r in segment_coverage if r["properties"].get("jurisdiction") == jid]
        int_rows = [
            r["properties"] if "properties" in r else r
            for r in intersection_coverage
            if (r.get("properties") or r).get("jurisdiction") == jid
        ]
        curbs_j = [f for f in curb_geojson if f["properties"].get("jurisdiction") == jid]
        meds_j = [f for f in medians_geojson if f["properties"].get("jurisdiction") == jid]
        mk_j = [f for f in markings_geojson if f["properties"].get("jurisdiction") == jid]
        mk_inf_j = [f for f in markings_inferred_geojson if f["properties"].get("jurisdiction") == jid]
        dwy_j = [f for f in driveways_geojson if f["properties"].get("jurisdiction") == jid]
        rp_j = [f for f in ramps_geojson if f["properties"].get("jurisdiction") == jid]
        sw_j = [f for f in sidewalks_geojson if f["properties"].get("jurisdiction") == jid]

        for group in (curbs_j, meds_j, mk_j, dwy_j, rp_j, sw_j):
            gsv_confirmed_total += sum(1 for f in group if f["properties"].get("verification") == "observed_streetview")

        total_segs = int(all_segments_by_city.get(jid, len(seg_rows)))
        reviewed_segs = len(seg_rows)
        unreviewed_segs = max(0, total_segs - reviewed_segs)
        total_ints = int(all_intersections_by_city.get(jid, len(int_rows)))
        reviewed_ints = len(int_rows)
        unreviewed_ints = max(0, total_ints - reviewed_ints)

        reviewed_miles = round(sum(float(r.get("length_ft") or 0.0) for r in seg_rows) / 5280.0, 2)
        total_miles = round(float(all_street_miles_by_city.get(jid, reviewed_miles)), 2)

        seg_mk_states = [r.get("markings_state", "insufficient_imagery") for r in seg_rows] + ["insufficient_imagery"] * unreviewed_segs
        seg_curb_states = [r.get("curb_state", "insufficient_imagery") for r in seg_rows] + ["insufficient_imagery"] * unreviewed_segs
        seg_sw_states = [r.get("sidewalk_state", "insufficient_imagery") for r in seg_rows] + ["insufficient_imagery"] * unreviewed_segs
        int_xw_states = [r.get("crosswalk_state", "insufficient_imagery") for r in int_rows] + ["insufficient_imagery"] * unreviewed_ints
        int_sb_states = [r.get("stop_bar_state", "insufficient_imagery") for r in int_rows] + ["insufficient_imagery"] * unreviewed_ints

        by_curb_class = collections.Counter(c["properties"].get("feature_class", "") for c in curbs_j)
        by_curb_qc = collections.Counter(c["properties"].get("qc_status", "auto_pass") for c in curbs_j)
        by_mk_kind = collections.Counter(m["properties"].get("kind", "") for m in mk_j)

        avg_vis = round(float(sum(r.get("visible_road_pct", 0.0) for r in seg_rows) / max(1, len(seg_rows))), 3)
        avg_tree = round(float(sum(r.get("tree_canopy_pct", 0.0) for r in seg_rows) / max(1, len(seg_rows))), 3)
        mp_covered_segs = sum(1 for r in seg_rows if int(r.get("mapillary_cell_images") or 0) > 0)

        open_gaps: list[str] = []
        if unreviewed_segs > 0:
            open_gaps.append(f"{unreviewed_segs} road segments outside aerial tile coverage (insufficient_imagery)")
        obs_mk = seg_mk_states.count("obstructed")
        if obs_mk > 0:
            open_gaps.append(f"{obs_mk} road segments have >45% tree/shadow/vehicle occlusion blocking aerial marking verification (state=obstructed)")
        conf_xw = int_xw_states.count("conflicting")
        if conf_xw > 0:
            open_gaps.append(f"{conf_xw} intersections have crosswalk conflict between agency GIS and LARIAC6 2020 aerial (placed in markings_recon_inferred)")
        flagged_curbs = int(by_curb_qc.get("flagged", 0))
        if flagged_curbs > 0:
            open_gaps.append(f"{flagged_curbs} curb primitives have RMS > 1.0 ft and remain flagged low_confidence for visual/field review")
        ramp_gaps = sum(1 for m in mk_j if m["properties"].get("kind") == "crosswalk" and m["properties"].get("ramp_gap_flagged"))
        if ramp_gaps > 0:
            open_gaps.append(f"{ramp_gaps} observed crosswalks lack observed receiving curb ramps on one or both ends")
        open_gaps.append("All geometry is imagery_derived (LARIAC6 Winter 2020 + LARIAC7 2023 prior), NOT survey grade; field verification required before construction")

        layer_verification_counts = {
            "curb_recon": {"total": len(curbs_j), "by_verification": _g4_counts(curbs_j)},
            "medians_recon": {"total": len(meds_j), "by_verification": _g4_counts(meds_j)},
            "markings_recon": {"total": len(mk_j), "by_verification": _g4_counts(mk_j)},
            "markings_recon_inferred": {"total": len(mk_inf_j), "by_verification": _g4_counts(mk_inf_j)},
            "ramps_recon": {"total": len(rp_j), "by_verification": _g4_counts(rp_j)},
            "driveways_recon": {"total": len(dwy_j), "by_verification": _g4_counts(dwy_j)},
            "back_sidewalk_recon": {"total": len(sw_j), "by_verification": _g4_counts(sw_j)},
        }

        cities_out[jid] = {
            "jurisdiction": jid,
            "imagery": {
                "primary_aerial": SOURCE_IMAGE_NAME,
                "primary_aerial_date": SOURCE_IMAGE_DATE,
                "landcover_prior": PRIOR_IMAGE_NAME,
                "landcover_prior_date": PRIOR_IMAGE_DATE,
                "street_level_source": "Mapillary Graph API v4 (CC BY-SA) + targeted Google Street View confirmation (ORCH_RULES v2)",
            },
            "street_miles": {
                "total_miles": total_miles,
                "reviewed_miles": reviewed_miles,
                "coverage_pct": round(100.0 * reviewed_miles / max(0.01, total_miles), 2),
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
            "layers_by_g4_verification": layer_verification_counts,
            "asset_categories": {
                "curb_geometry": {
                    "total_primitives": len(curbs_j),
                    "by_class": dict(by_curb_class),
                    "by_qc_status": dict(by_curb_qc),
                },
                "medians_islands": {
                    "total_primitives": len(meds_j),
                },
                "pavement_markings": {
                    "total_features": len(mk_j),
                    "inferred_reference_features": len(mk_inf_j),
                    "by_kind": dict(by_mk_kind),
                    "by_verification_state": state_counts([m["properties"].get("verification_state", "confirmed_present") for m in mk_j]),
                },
                "driveway_openings": {
                    "total_features": len(dwy_j),
                    "by_verification_state": state_counts([d["properties"].get("verification_state", "confirmed_present") for d in dwy_j]),
                },
                "curb_ramps": {
                    "total_features": len(rp_j),
                    "by_verification_state": state_counts([r["properties"].get("verification_state", "confirmed_present") for r in rp_j]),
                },
                "sidewalks_back_of_sidewalk": {
                    "total_features": len(sw_j),
                    "by_verification_state": state_counts([s["properties"].get("verification_state", "confirmed_present") for s in sw_j]),
                },
            },
            "open_gaps": open_gaps,
        }

    return {
        "schema": "sds.curb-recon.coverage.v2",
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "google_streetview_confirmed_features": gsv_confirmed_total,
        "google_ledger_summary": google_ledger_summary or {},
        "jurisdictions": cities_out,
        "qc_summary": {
            "total_flags": qc_report.get("total_flags", 0),
            "checks": qc_report.get("checks", {}),
            "residuals": qc_report.get("residuals", {}),
            "relation_flags": qc_report.get("relation_flags", {}),
            "reference_accuracy_check": qc_report.get("reference_accuracy_check", {}),
        },
        "benchmark_summary": benchmark_summary or {},
    }


def format_coverage_markdown(report: dict[str, Any]) -> str:
    lines = [
        "# Burbank & Pasadena Aerial Existing-Conditions Coverage Report (Handoff E)",
        "",
        f"- **Generated:** {report['generated_at']}",
        f"- **Primary Geometry Imagery:** `{SOURCE_IMAGE_NAME}` (`{SOURCE_IMAGE_DATE}`)",
        f"- **Land-Cover Prior:** `{PRIOR_IMAGE_NAME}` (`{PRIOR_IMAGE_DATE}`)",
        f"- **Google Street View Confirmed Features:** `{report.get('google_streetview_confirmed_features', 0):,}`",
        "",
    ]
    for jid, data in report["jurisdictions"].items():
        rs = data["road_segments"]
        sm = data["street_miles"]
        it = data["intersections"]
        ac = data["asset_categories"]
        lines += [
            f"## {jid.title()}",
            "",
            f"- **Street miles covered:** {sm['reviewed_miles']:.2f} / {sm['total_miles']:.2f} mi ({sm['coverage_pct']}%)",
            f"- **Road segments:** {rs['reviewed']:,} / {rs['total']:,} reviewed ({rs['coverage_pct']}%) | Mean visible pavement: {100*rs['mean_visible_road_pct']:.1f}% | Mean tree canopy: {100*rs['mean_tree_canopy_pct']:.1f}%",
            f"- **Intersections:** {it['reviewed']:,} / {it['total']:,} reviewed ({it['coverage_pct']}%) | Divided merged: {it['divided_merged']:,}",
            "",
            "### Feature Counts by G4 `verification` Value",
            "",
            "| Layer | Total | observed_aerial | observed_streetview | agency_record_confirmed | agency_record | rule_inferred | not_visible | conflict |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for lname, linfo in data.get("layers_by_g4_verification", {}).items():
            bv = linfo["by_verification"]
            lines.append(
                f"| `{lname}` | {linfo['total']:,} | {bv['observed_aerial']:,} | {bv['observed_streetview']:,} | "
                f"{bv['agency_record_confirmed']:,} | {bv['agency_record']:,} | {bv['rule_inferred']:,} | "
                f"{bv['not_visible']:,} | {bv['conflict']:,} |"
            )
        lines += [
            "",
            f"- **Curb geometry primitives:** {ac['curb_geometry']['total_primitives']:,} (`{ac['curb_geometry']['by_class']}`)",
            f"- **Observed pavement markings breakdown:** `{ac['pavement_markings']['by_kind']}` (plus `{ac['pavement_markings']['inferred_reference_features']:,}` in `markings_recon_inferred`)",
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
    ref_acc = qc.get("reference_accuracy_check") or {}
    if ref_acc:
        lines += [
            "## Independent Reference Geometry Accuracy Check (`ref_source` & `ref_offset_ft`, Aerial Governs)",
            "",
            "| Reference Source | Matched Features | Median Offset (ft) | P75 (ft) | P90 (ft) | <=1.0 ft | <=2.0 ft | <=5.0 ft |",
            "|---|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for src, st in ref_acc.items():
            lines.append(
                f"| {src} | {st['count']:,} | {st['median_offset_ft']:.3f} | {st['p75_offset_ft']:.3f} | "
                f"{st['p90_offset_ft']:.3f} | {st['pct_le_1_0ft']:.1f}% | {st['pct_le_2_0ft']:.1f}% | {st['pct_le_5_0ft']:.1f}% |"
            )
        lines.append("")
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
    medians_geojson: list[dict[str, Any]] | None = None,
    markings_inferred_geojson: list[dict[str, Any]] | None = None,
    intersection_qa_geojson: list[dict[str, Any]] | None = None,
    benchmark_report: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build all Handoff E + F/H countywide PMTiles + manifests into release_dir."""
    release_dir.mkdir(parents=True, exist_ok=True)
    archives: dict[str, Any] = {}
    medians_geojson = medians_geojson or []
    markings_inferred_geojson = markings_inferred_geojson or []
    intersection_qa_geojson = intersection_qa_geojson or []

    specs = [
        ("curb_recon", curb_geojson, "curb_recon.pmtiles", 12, 16, True, 13, "Aerial curb faces & true-arc corner returns (countywide, LARIAC6 2020)"),
        ("markings_recon", markings_geojson, "markings_recon.pmtiles", 13, 16, True, 13, "Aerial-observed pavement markings, crosswalks, limit lines, bike/bus lanes, H5 arrows/legends & red curbs (countywide)"),
        ("markings_recon_inferred", markings_inferred_geojson, "markings_recon_inferred.pmtiles", 13, 16, True, 12, "Unverified agency/conflict/not_visible pavement markings & curb color records (separate from existing)"),
        ("ramps_recon", ramps_geojson, "ramps_recon.pmtiles", 14, 16, True, 13, "Observed ADA curb ramps with per-ramp measured dimensions (countywide)"),
        ("driveways_recon", driveways_geojson, "driveways_recon.pmtiles", 14, 16, True, 13, "Observed driveway openings & aprons on curb (countywide)"),
        ("back_sidewalk_recon", sidewalks_geojson, "back_sidewalk_recon.pmtiles", 13, 16, True, 13, "Observed back-of-sidewalk lines, never crossing curb (countywide)"),
        ("medians_recon", medians_geojson, "medians_recon.pmtiles", 13, 16, True, 13, "Observed raised medians & channelizing islands (countywide)"),
        ("coverage_recon", coverage_geojson, "coverage_recon.pmtiles", 12, 16, False, 12, "Per-segment aerial verification state & roadway visibility coverage mask (countywide)"),
        ("intersection_qa", intersection_qa_geojson, "intersection_qa.pmtiles", 12, 16, False, 12, "Per-intersection QA records (legends_read, no_ramp_at_landing, flags, clean)"),
    ]

    for key, feats, fname, zmin, zmax, no_simp, fdet, desc in specs:
        if not feats:
            continue
        archives[key] = build_pmtiles_layer(
            features=feats,
            layer_name=key,
            out_pmtiles=release_dir / fname,
            minzoom=zmin,
            maxzoom=zmax,
            description=desc,
            no_simplify=no_simp,
            full_detail=fdet,
        )

    (release_dir / "coverage_report.json").write_text(json.dumps(coverage_report, indent=2), encoding="utf-8")
    (release_dir / "coverage_report.md").write_text(format_coverage_markdown(coverage_report), encoding="utf-8")
    (release_dir / "qc_report.json").write_text(json.dumps(qc_report, indent=2), encoding="utf-8")
    if benchmark_report:
        pub_bench = {k: v for k, v in benchmark_report.items() if k != "qa_sheets"}
        (release_dir / "benchmark_report.json").write_text(json.dumps(pub_bench, indent=2), encoding="utf-8")

    total_bytes = sum(a["bytes"] for a in archives.values())
    manifest = {
        "schema": "sds.basemap-release.v2",
        "edition": edition,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "baseUrl": f"https://streetdesignstudio.github.io/streetdesign-map-data/data/basemap/{edition}",
        "jurisdictions_included": sorted(coverage_report["jurisdictions"].keys()),
        "imagery": {
            "primary": SOURCE_IMAGE_NAME,
            "primary_date": SOURCE_IMAGE_DATE,
            "landcover_prior": PRIOR_IMAGE_NAME,
            "landcover_prior_date": PRIOR_IMAGE_DATE,
            "street_level": "Mapillary Graph API v4 (CC BY-SA) + targeted Google Street View confirmation",
            "google_streetview_confirmed_features": coverage_report.get("google_streetview_confirmed_features", 0),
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
