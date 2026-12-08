"""Wire countywide 2026-12-08 aerial-reconstructed PMTiles into SDS basemap-layers manifest.

Creates data/reference/map/basemap-layers-20261208.json preserving every existing LA/regional
layer from basemap-layers-20261206.json while adding the 6 countywide aerial-reconstructed
layers (curb_recon, markings_recon, driveways_recon, curb_ramps_recon, sidewalks_recon,
coverage_recon) with a `jurisdiction` attribute (Burbank, Pasadena, expandable countywide).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


def build_site_basemap_manifest(
    prev_manifest_path: Path,
    release_dir: Path,
    out_manifest_path: Path,
) -> dict[str, Any]:
    prev = json.loads(prev_manifest_path.read_text(encoding="utf-8"))
    rel = json.loads((release_dir / "manifest.json").read_text(encoding="utf-8"))
    cov = json.loads((release_dir / "coverage_report.json").read_text(encoding="utf-8"))
    qc = json.loads((release_dir / "qc_report.json").read_text(encoding="utf-8"))

    base_url = rel["baseUrl"].rstrip("/")
    edition = rel["edition"]
    archives = rel["archives"]
    jurs = ", ".join(j.title() for j in rel.get("jurisdictions_included", ["burbank", "pasadena"]))
    res = qc.get("residuals", {})
    med_rms = res.get("median_rms_ft", 0.0)

    def tile_entry(key: str, **extra: Any) -> dict[str, Any]:
        a = archives[key]
        out = {
            "url": f"{base_url}/{a['file']}",
            "sourceLayer": a["layer"],
            "minzoom": a["minzoom"],
            "maxzoom": a["maxzoom"],
            "sha256": a["sha256"],
            "bytes": a["bytes"],
            "bounds": a["bounds"],
        }
        out.update(extra)
        return out

    new_layers: list[dict[str, Any]] = []

    if "curb_recon" in archives:
        a = archives["curb_recon"]
        new_layers.append(
            {
                "id": "curb_recon",
                "name": "Aerial curbs, corner returns & medians (LINE + ARC)",
                "category": "Engineering references",
                "geom": "line",
                "status": "ready",
                "sourceLayers": ["curb_recon"],
                "color": "#00574A",
                "tiles": [
                    tile_entry(
                        "curb_recon",
                        filter=["all", ["==", ["get", "feature_class"], "curb_face"], ["!=", ["get", "verification"], "flagged"]],
                        color="#00574A",
                        width=2.0,
                        zoomWidth=True,
                    ),
                    tile_entry(
                        "curb_recon",
                        filter=["all", ["==", ["get", "feature_class"], "curb_return"], ["!=", ["get", "verification"], "flagged"]],
                        color="#9333EA",
                        width=2.4,
                        zoomWidth=True,
                    ),
                    tile_entry(
                        "curb_recon",
                        filter=["all", ["in", ["get", "feature_class"], ["literal", ["median", "island"]]], ["!=", ["get", "verification"], "flagged"]],
                        color="#B45309",
                        width=2.0,
                        zoomWidth=True,
                    ),
                    tile_entry(
                        "curb_recon",
                        filter=["==", ["get", "verification"], "flagged"],
                        color="#DC2626",
                        width=2.0,
                        dasharray=[3, 2],
                        zoomWidth=True,
                    ),
                ],
                "source": {
                    "name": "LA County LARIAC6 2020 Winter RGB + LARIAC7 2023 4-in Land Cover (derived vectors)",
                    "url": "https://image.gis.lacounty.gov/image/rest/services/LARIAC6/LARIAC6_2020_Winter_WebMercator_RGB/ImageServer",
                },
                "sourceDate": f"LARIAC6 2020-02 · LARIAC7 2023-02 prior · Median RMS {med_rms} ft",
                "extractedAt": edition,
                "coverage": f"Countywide aerial schema ({jurs}; expandable via jurisdiction attribute)",
                "count": a["features"],
                "countUnit": "LINE/ARC curb primitives",
                "description": (
                    f"Jurisdiction-neutral aerial curb reconstruction ({jurs}). Straight runs are 2-vertex LINEs; "
                    f"corner returns are true circular ARCs with PC/PT and fitted radii (no chord chains, no forced symmetry). "
                    f"Grade: imagery_derived (not survey grade). Median RMS: {med_rms} ft; features >1.0 ft RMS flagged red dashed."
                ),
            }
        )

    if "markings_recon" in archives:
        a = archives["markings_recon"]
        new_layers.append(
            {
                "id": "markings_recon",
                "name": "Aerial pavement markings, crosswalks, bike & bus lanes",
                "category": "Engineering references",
                "geom": "line",
                "status": "ready",
                "sourceLayers": ["markings_recon"],
                "color": "#D97706",
                "colorBy": "marking_type",
                "colors": {
                    "crosswalk": "#FACC15",
                    "stop_bar": "#1E293B",
                    "double_yellow": "#EAB308",
                    "dashed_yellow": "#F59E0B",
                    "lane_line": "#64748B",
                    "edge_line": "#94A3B8",
                    "bike_lane": "#16A34A",
                    "bus_lane": "#DC2626",
                    "curb_paint": "#EF4444",
                },
                "tiles": [tile_entry("markings_recon", width=2.2, zoomWidth=True)],
                "source": {
                    "name": "LARIAC6 2020 RGB + Mapillary v4 (CC BY-SA) + Municipal GIS references",
                    "url": "https://image.gis.lacounty.gov/image/rest/services/LARIAC6/LARIAC6_2020_Winter_WebMercator_RGB/ImageServer",
                },
                "sourceDate": "LARIAC6 2020-02 + Mapillary v4",
                "extractedAt": edition,
                "coverage": f"Countywide aerial schema ({jurs})",
                "count": a["features"],
                "countUnit": "verified markings",
                "description": (
                    f"Observed pavement markings ({jurs}) read directly from LARIAC6 2020 RGB inside reconstructed curbs, "
                    "with explicit verification states (confirmed_present, probable, conflicting). Bike lanes (CA MUTCD green) "
                    "and bus lanes (CA MUTCD red) are drawn at observed lane offsets, never on centerlines."
                ),
            }
        )

    if "driveways_recon" in archives:
        a = archives["driveways_recon"]
        new_layers.append(
            {
                "id": "driveways_recon",
                "name": "Aerial driveway openings & aprons",
                "category": "Engineering references",
                "geom": "line",
                "status": "ready",
                "sourceLayers": ["driveways_recon"],
                "color": "#C2410C",
                "tiles": [tile_entry("driveways_recon", width=1.8, zoomWidth=True)],
                "source": {
                    "name": "LARIAC6 2020 RGB + LARIAC7 2023 Land Cover",
                    "url": "https://image.gis.lacounty.gov/image/rest/services/LARIAC6/LARIAC6_2020_Winter_WebMercator_RGB/ImageServer",
                },
                "sourceDate": "LARIAC6 2020-02 · LARIAC7 2023-02",
                "extractedAt": edition,
                "coverage": f"Countywide aerial schema ({jurs})",
                "count": a["features"],
                "countUnit": "driveway openings",
                "description": f"Driveway openings and aprons ({jurs}) anchored to continuous tangent aerial curb faces.",
            }
        )

    if "curb_ramps_recon" in archives:
        a = archives["curb_ramps_recon"]
        new_layers.append(
            {
                "id": "curb_ramps_recon",
                "name": "Aerial ADA curb ramps (receiving validated)",
                "category": "Engineering references",
                "geom": "line",
                "status": "ready",
                "sourceLayers": ["curb_ramps_recon"],
                "color": "#0F766E",
                "tiles": [tile_entry("curb_ramps_recon", width=2.0, zoomWidth=True)],
                "source": {
                    "name": "LARIAC6 2020 RGB detectable warning domes + Mapillary v4 curb cuts",
                    "url": "https://image.gis.lacounty.gov/image/rest/services/LARIAC6/LARIAC6_2020_Winter_WebMercator_RGB/ImageServer",
                },
                "sourceDate": "LARIAC6 2020-02 + Mapillary v4",
                "extractedAt": edition,
                "coverage": f"Countywide aerial schema ({jurs})",
                "count": a["features"],
                "countUnit": "corner ramp audits",
                "description": f"ADA curb ramp presence and crosswalk-receiving validation ({jurs}). Ramps never imply a marked crosswalk.",
            }
        )

    if "sidewalks_recon" in archives:
        a = archives["sidewalks_recon"]
        new_layers.append(
            {
                "id": "sidewalks_recon",
                "name": "Aerial back of sidewalk & sidewalk widths",
                "category": "Engineering references",
                "geom": "line",
                "status": "ready",
                "sourceLayers": ["sidewalks_recon"],
                "color": "#64748B",
                "tiles": [tile_entry("sidewalks_recon", width=1.4, zoomWidth=True)],
                "source": {
                    "name": "LARIAC6 2020 RGB + LARIAC7 2023 Land Cover + Municipal Parcels",
                    "url": "https://image.gis.lacounty.gov/image/rest/services/LARIAC7/LANDCOVER_2023/MapServer",
                },
                "sourceDate": "LARIAC6 2020-02 · LARIAC7 2023-02",
                "extractedAt": edition,
                "coverage": f"Countywide aerial schema ({jurs})",
                "count": a["features"],
                "countUnit": "back-of-sidewalk segments",
                "description": f"Back-of-sidewalk edges and measured sidewalk widths ({jurs}) validated against parcel ROW boundaries.",
            }
        )

    if "coverage_recon" in archives:
        a = archives["coverage_recon"]
        new_layers.append(
            {
                "id": "coverage_recon",
                "name": "Aerial verification coverage & occlusion mask",
                "category": "Engineering references",
                "geom": "line",
                "status": "ready",
                "sourceLayers": ["coverage_recon"],
                "color": "#16A34A",
                "colorBy": "markings_state",
                "colors": {
                    "confirmed_present": "#16A34A",
                    "confirmed_absent": "#94A3B8",
                    "probable": "#F59E0B",
                    "obstructed": "#DC2626",
                    "conflicting": "#7C3AED",
                    "insufficient_imagery": "#CBD5E1",
                },
                "tiles": [tile_entry("coverage_recon", width=1.6, opacity=0.75)],
                "source": {
                    "name": "SDS Aerial Coverage Accounting (LARIAC6 2020 + LARIAC7 2023 + Mapillary)",
                    "url": f"{base_url}/coverage_report.json",
                },
                "sourceDate": f"Edition {edition}",
                "extractedAt": edition,
                "coverage": f"100% reviewed street segments ({jurs})",
                "count": a["features"],
                "countUnit": "road segments with verification states",
                "description": (
                    f"Segment-by-segment verification state and visibility/tree-canopy occlusion mask ({jurs}), "
                    "including segments with confirmed_absent markings and obstructed corridors."
                ),
            }
        )

    # Remove any prior versions of these IDs if re-running, then prepend right after curbs
    new_ids = {l["id"] for l in new_layers}
    existing = [l for l in prev.get("layers", []) if l.get("id") not in new_ids]
    out_layers = new_layers + existing

    defaults = list(prev.get("defaultLayers", []))
    for lid in ("curb_recon", "markings_recon", "driveways_recon", "curb_ramps_recon", "sidewalks_recon"):
        if lid in new_ids and lid not in defaults:
            defaults.append(lid)

    out = dict(prev)
    out["layers"] = out_layers
    out["defaultLayers"] = defaults
    out["aerialReconRelease"] = {
        "edition": edition,
        "baseUrl": base_url,
        "jurisdictions": rel.get("jurisdictions_included", []),
        "archives": archives,
        "coverageReportUrl": f"{base_url}/coverage_report.json",
        "qcReportUrl": f"{base_url}/qc_report.json",
        "benchmarkReportUrl": f"{base_url}/benchmark_report.json",
        "googleImageryUsed": False,
        "residuals": res,
    }

    out_manifest_path.parent.mkdir(parents=True, exist_ok=True)
    out_manifest_path.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev", required=True)
    ap.add_argument("--release-dir", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    build_site_basemap_manifest(Path(args.prev), Path(args.release_dir), Path(args.out))
    print(f"Wrote {args.out}")
