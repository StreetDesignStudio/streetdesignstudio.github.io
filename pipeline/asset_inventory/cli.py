"""CLI runner for incremental SDS existing-conditions collection, reconciliation, normalization & export.

Usage:
  python3 -m pipeline.asset_inventory.cli --sources bundle.json --out-dir out/ --title "Colorado & Lake"
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from .connectors import (
    ingest_cv_observations,
    ingest_mapillary_geojson,
    ingest_municipal_geojson,
    ingest_overpass_json,
)
from .export import export_blocklab_transfer, export_dxf, export_existing_conditions_geojson
from .normalize import normalize_assets
from .reconcile import reconcile_observations


def run_pipeline(source_bundle: dict[str, Any], *, title: str = "SDS Existing Conditions") -> dict[str, Any]:
    """Execute end-to-end collection -> reconciliation -> normalization -> export from a source bundle."""
    observations: list[dict[str, Any]] = []
    for entry in source_bundle.get("municipal_gis", []):
        observations.extend(ingest_municipal_geojson(
            entry["geojson"],
            entry["asset_type"],
            source_name=entry.get("source_name", "Municipal GIS"),
            capture_date=entry.get("capture_date"),
        ))
    if source_bundle.get("overpass"):
        observations.extend(ingest_overpass_json(
            source_bundle["overpass"],
            capture_date=source_bundle.get("overpass_date"),
        ))
    if source_bundle.get("mapillary"):
        observations.extend(ingest_mapillary_geojson(source_bundle["mapillary"]))
    for cv in source_bundle.get("cv_detections", []):
        observations.extend(ingest_cv_observations(
            cv["geojson"],
            source_system=cv.get("source_system", "aerial_cv"),
            model_name=cv.get("model_name", "rt-detr+sam2"),
            capture_date=cv.get("capture_date"),
        ))

    reconciled = reconcile_observations(observations)
    normalized = normalize_assets(reconciled)
    return {
        "observation_count": len(observations),
        "asset_count": len(normalized),
        "assets": normalized,
        "geojson": export_existing_conditions_geojson(normalized, corridor_title=title),
        "blocklab": export_blocklab_transfer(normalized, title=title),
        "dxf": export_dxf(normalized),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run SDS geographic asset reconciliation & normalization.")
    parser.add_argument("--sources", required=True, help="Path to JSON source bundle")
    parser.add_argument("--out-dir", required=True, help="Output directory for GeoJSON, BlockLab JSON, and DXF")
    parser.add_argument("--title", default="SDS Existing Conditions", help="Corridor / intersection title")
    args = parser.parse_args(argv)

    bundle = json.loads(Path(args.sources).read_text(encoding="utf-8"))
    result = run_pipeline(bundle, title=args.title)

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "existing-conditions.geojson").write_text(json.dumps(result["geojson"], indent=2) + "\n", encoding="utf-8")
    (out_dir / "blocklab-transfer.json").write_text(json.dumps(result["blocklab"], indent=2) + "\n", encoding="utf-8")
    (out_dir / "existing-conditions.dxf").write_text(result["dxf"], encoding="utf-8")
    print(f"Normalized {result['observation_count']} observations -> {result['asset_count']} assets in {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
