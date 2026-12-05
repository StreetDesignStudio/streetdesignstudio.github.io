"""Reusable citywide / corridor basemap overhaul script.

Applies the exact Street Design Studio LADOT CAD Standards overhaul to any exported
LA BOE / municipal GeoJSON basemap layers (curb_face, back_sidewalk, driveway_sides,
and optional ramp_inventory):
  1. Overhauls back-of-sidewalk lines (E-PL, Yellow ACI 2) so corners meet behind curb
     returns with zero gaps and small midblock gaps close cleanly.
  2. Rebuilds driveways (E-CURB, White ACI 7) as straight 90-degree perpendicular wings
     connecting curb face to back of sidewalk, with LADOT Plate 13 bowtie diagonals.
  3. Snaps present curb ramps (E-CURB, White ACI 7) directly onto the curb line (0.0 ft gap)
     in standard LADOT radiating ramp geometry.
  4. Rounds all engineering dimensions globally to 0.5 or 0.0 ft.

Usage:
  python3 -m pipeline.asset_inventory.rebuild_basemap_overhaul \\
      --curbs path/to/curb_face.geojson \\
      --sidewalks path/to/back_sidewalk.geojson \\
      --driveways path/to/driveway_sides.geojson \\
      [--ramps path/to/ramp_inventory.geojson] \\
      --out-dir path/to/output
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any

from .cli import run_pipeline
from .la_corridors_poc import _compact_geojson, _driveways_as_center_features


def overhaul_basemap_files(
    curbs_path: Path,
    sidewalks_path: Path,
    driveways_path: Path,
    out_dir: Path,
    ramps_path: Path | None = None,
    title: str = "LA Basemap Overhaul (LADOT CAD Standards)",
) -> dict[str, Any]:
    curbs_geo = json.loads(curbs_path.read_text(encoding="utf-8"))
    sw_geo = json.loads(sidewalks_path.read_text(encoding="utf-8"))
    dwy_geo = json.loads(driveways_path.read_text(encoding="utf-8"))

    curb_feats = list(curbs_geo.get("features") or [])
    dwy_seed = _driveways_as_center_features(list(dwy_geo.get("features") or []))
    sw_feats = []
    for f in (sw_geo.get("features") or []):
        nf = dict(f)
        pr = dict(nf.get("properties") or {})
        pr.setdefault("presence_state", "present")
        nf["properties"] = pr
        sw_feats.append(nf)

    sources = [
        {"asset_type": "curb", "source_name": curbs_path.name, "geojson": {"type": "FeatureCollection", "features": curb_feats + dwy_seed}},
        {"asset_type": "sidewalk", "source_name": sidewalks_path.name, "geojson": {"type": "FeatureCollection", "features": sw_feats}},
    ]
    if ramps_path and ramps_path.is_file():
        ramps_geo = json.loads(ramps_path.read_text(encoding="utf-8"))
        present = [
            f for f in (ramps_geo.get("features") or [])
            if str((f.get("properties") or {}).get("has_ramp", "Yes")).lower() != "no"
        ]
        sources.append({"asset_type": "curb_ramp", "source_name": ramps_path.name, "geojson": {"type": "FeatureCollection", "features": present}})

    result = run_pipeline({"municipal_gis": sources}, title=title)
    out_dir.mkdir(parents=True, exist_ok=True)

    compact = _compact_geojson(result["geojson"])
    (out_dir / "overhauled-basemap.geojson").write_text(json.dumps(compact, separators=(",", ":")), encoding="utf-8")
    (out_dir / "overhauled-basemap.dxf").write_text(result["dxf"], encoding="utf-8")

    # Also write split per-layer GeoJSONs for direct Tippecanoe / PMTiles rebuild
    by_layer: dict[str, list[dict[str, Any]]] = {"curb_face": [], "back_sidewalk": [], "driveways_90deg": [], "curb_ramps": []}
    actions = Counter()
    for f in compact["features"]:
        p = f["properties"]
        for act in (p.get("normalized") or {}).get("actions", []):
            actions[act] += 1
        atype = p.get("asset_type")
        if atype == "sidewalk":
            by_layer["back_sidewalk"].append(f)
        elif atype == "curb_ramp":
            by_layer["curb_ramps"].append(f)
        elif atype == "curb":
            if (p.get("attributes") or {}).get("subtype") == "driveway":
                by_layer["driveways_90deg"].append(f)
            else:
                by_layer["curb_face"].append(f)

    for layer_name, feats in by_layer.items():
        if feats:
            (out_dir / f"{layer_name}.geojson").write_text(
                json.dumps({"type": "FeatureCollection", "feature_count": len(feats), "features": feats}, separators=(",", ":")),
                encoding="utf-8",
            )

    summary = {
        "title": title,
        "output_features": len(compact["features"]),
        "layers": {k: len(v) for k, v in by_layer.items()},
        "actions": dict(sorted(actions.items())),
    }
    (out_dir / "overhaul-summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Rebuild LA basemap layers with LADOT CAD standards.")
    parser.add_argument("--curbs", type=Path, required=True)
    parser.add_argument("--sidewalks", type=Path, required=True)
    parser.add_argument("--driveways", type=Path, required=True)
    parser.add_argument("--ramps", type=Path, default=None)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--title", type=str, default="LA Basemap Overhaul (LADOT CAD Standards)")
    args = parser.parse_args()
    summary = overhaul_basemap_files(args.curbs, args.sidewalks, args.driveways, args.out_dir, args.ramps, args.title)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
