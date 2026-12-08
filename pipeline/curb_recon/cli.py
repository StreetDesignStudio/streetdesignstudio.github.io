"""Command-line interface for jurisdiction-neutral aerial curb reconstruction & CAD export.

Examples:
  python3 -m pipeline.curb_recon.cli benchmark --cache-dir ... --out-dir ...
  python3 -m pipeline.curb_recon.cli run --jurisdictions burbank pasadena --cache-dir ... --work-dir ... --release-dir ...
  python3 -m pipeline.curb_recon.cli export --jurisdiction burbank --curbs-geojson ... --out-dxf burbank.dxf --out-dwg burbank.dwg
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from pipeline.jurisdictions import list_jurisdictions
from .benchmark import METHODS, run_benchmark
from .cad_export import convert_dxf_to_dwg, export_basemap_dxf, verify_dxf_contract
from .runner import run_full_cities


def _load_geojson_features(path: str | None) -> list[dict]:
    if not path:
        return []
    p = Path(path)
    if not p.exists():
        return []
    text = p.read_text(encoding="utf-8").strip()
    if not text:
        return []
    if text.startswith("{"):
        data = json.loads(text)
        if data.get("type") == "FeatureCollection":
            return data.get("features") or []
        return [data]
    return [json.loads(line) for line in text.splitlines() if line.strip()]


def main() -> None:
    ap = argparse.ArgumentParser(prog="curb_recon", description="SDS Aerial Curb Reconstruction & Basemap CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_b = sub.add_parser("benchmark", help="Run 20-intersection + 20-midblock 3-method benchmark")
    p_b.add_argument("--cache-dir", required=True)
    p_b.add_argument("--out-dir", required=True)
    p_b.add_argument("--methods", nargs="+", default=list(METHODS))

    p_r = sub.add_parser("run", help="Run full-city aerial reconstruction & PMTiles publish")
    p_r.add_argument("--jurisdictions", nargs="+", default=list_jurisdictions())
    p_r.add_argument("--cache-dir", required=True)
    p_r.add_argument("--work-dir", required=True)
    p_r.add_argument("--release-dir", required=True)
    p_r.add_argument("--edition", default="2026-12-08")
    p_r.add_argument("--method", default="lariac7_prior_rgb_snap")
    p_r.add_argument("--workers", type=int, default=2)
    p_r.add_argument("--benchmark-report", default="")

    p_e = sub.add_parser("export", help="Export jurisdiction basemap to EPSG:2229 R2000 DXF & DWG")
    p_e.add_argument("--jurisdiction", required=True, choices=list_jurisdictions())
    p_e.add_argument("--curbs-geojson", required=True)
    p_e.add_argument("--markings-geojson", default="")
    p_e.add_argument("--driveways-geojson", default="")
    p_e.add_argument("--ramps-geojson", default="")
    p_e.add_argument("--sidewalks-geojson", default="")
    p_e.add_argument("--out-dxf", required=True)
    p_e.add_argument("--out-dwg", default="")

    args = ap.parse_args()
    if args.cmd == "benchmark":
        rep = run_benchmark(Path(args.cache_dir), Path(args.out_dir), methods=tuple(args.methods))
        print(json.dumps({"selected_method": rep["selected_method"], "qa_sheets": rep["qa_sheets_rendered"]}, indent=2))
    elif args.cmd == "run":
        res = run_full_cities(
            jurisdictions=args.jurisdictions,
            cache_dir=Path(args.cache_dir),
            work_dir=Path(args.work_dir),
            release_dir=Path(args.release_dir),
            edition=args.edition,
            method=args.method,
            workers=args.workers,
            benchmark_report_path=Path(args.benchmark_report) if args.benchmark_report else None,
        )
        print(json.dumps({"elapsed_sec": res["elapsed_sec"], "archives": list(res["manifest"]["archives"].keys())}, indent=2))
    elif args.cmd == "export":
        curbs = [f for f in _load_geojson_features(args.curbs_geojson) if (f.get("properties") or {}).get("jurisdiction") == args.jurisdiction]
        mks = [f for f in _load_geojson_features(args.markings_geojson) if (f.get("properties") or {}).get("jurisdiction") == args.jurisdiction]
        dwys = [f for f in _load_geojson_features(args.driveways_geojson) if (f.get("properties") or {}).get("jurisdiction") == args.jurisdiction]
        rps = [f for f in _load_geojson_features(args.ramps_geojson) if (f.get("properties") or {}).get("jurisdiction") == args.jurisdiction]
        sws = [f for f in _load_geojson_features(args.sidewalks_geojson) if (f.get("properties") or {}).get("jurisdiction") == args.jurisdiction]
        out_dxf = Path(args.out_dxf)
        stats = export_basemap_dxf(out_dxf, curbs, mks, dwys, rps, sws, jurisdiction=args.jurisdiction)
        ver = verify_dxf_contract(out_dxf)
        out = {"export": stats, "dxf_verify": ver}
        if args.out_dwg:
            out["dwg"] = convert_dxf_to_dwg(out_dxf, Path(args.out_dwg), verify_roundtrip=True)
        print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
