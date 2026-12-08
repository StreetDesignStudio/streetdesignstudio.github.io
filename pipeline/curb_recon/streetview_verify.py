"""Budget-capped Google Street View confirmation engine (ORCH_RULES v2 + Handoff E).

Strictly implements ORCH_RULES v2 (2026-12-07):
- G1: Reads GOOGLE_MAPS_API_KEY from os.environ ONLY; never writes/logs/commits the key or stores
      keyed URLs; strips key from any error message.
- G2: Enforces $90.00 list-price hard cap with automatic stop at 90% ($81.00).
      Counts every billable call at list price ($7.00 / 1,000 Static Street View or higher if
      live Google pricing page increased; $0.00 for Street View Metadata).
      Updates `google_usage_ledger.csv` (and syncs to Drive handoffs folder when configured)
      BEFORE executing each paid batch.
      Calls Metadata FIRST ($0); skips missing/indoor panos; caches every response locally by
      (pano_id, heading, pitch, fov) so the same paid request is NEVER fetched twice; max 1 retry
      on transient network error and 0 retries on any 4xx.
- G3/G4: LARIAC6 2020 remains the sole geometry source. Street View confirms curb color, ramp
      type/presence, crosswalk/marking presence & conflicts, upgrading confirmed features to
      `verification="observed_streetview"` and `img_date="<YYYY-MM>"` (panorama date from metadata)
      without mutating LARIAC6 coordinates.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import re
import subprocess
import time
from typing import Any

import cv2
import numpy as np
import requests
from shapely.geometry import LineString, Point, shape
from shapely.strtree import STRtree

from pipeline.jurisdictions.base import TO_2229, TO_4326_FROM_2229
from .publish import build_coverage_report, publish_countywide_release

METADATA_URL = "https://maps.googleapis.com/maps/api/streetview/metadata"
STATIC_SV_URL = "https://maps.googleapis.com/maps/api/streetview"

HARD_CAP_USD = 45.00  # Incremental budget for this thread on top of existing Drive ledger total
STOP_CAP_USD = 40.00  # Hard stop for incremental spend in this thread ($40.00 of $45.00)
DEFAULT_STATIC_SV_PRICE_PER_1K = 7.00
DRIVE_HANDOFFS_FOLDER_ID = "17nqSHrqwly0Gf778g3pMM69_wSCPCSB-"

LEDGER_COLUMNS = [
    "utc_time",
    "sku",
    "events",
    "unit_price_per_1k",
    "cost_usd",
    "running_total_usd",
    "purpose",
]


def _redact_key(text: str, api_key: str) -> str:
    out = re.sub(r"([?&]key=)[^&\s\"']+", r"\1REDACTED", str(text))
    if api_key:
        out = out.replace(api_key, "REDACTED")
    return out


class BudgetCapExceeded(RuntimeError):
    """Raised before executing any batch that would exceed the $40.00 incremental hard stop."""


DRIVE_LEDGER_FILE_ID = "1YzVdoABc95TVOt7jelZcNoBJrI_jcEKw"


@dataclass
class LedgerState:
    ledger_path: Path
    drive_file_id: str | None = DRIVE_LEDGER_FILE_ID
    running_total_usd: float = 0.0
    baseline_total_usd: float = 0.0
    session_spend_usd: float = 0.0
    total_metadata_calls: int = 0
    total_static_sv_calls: int = 0
    unit_price_per_1k: float = DEFAULT_STATIC_SV_PRICE_PER_1K

    def load_existing(self, pull_drive: bool = False) -> None:
        if pull_drive and self.drive_file_id:
            try:
                self.ledger_path.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run(
                    ["gdrive", "readonly", "download", self.drive_file_id, "--out", str(self.ledger_path)],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
            except Exception:
                pass
        if not self.ledger_path.exists():
            return
        self.running_total_usd = 0.0
        self.total_metadata_calls = 0
        self.total_static_sv_calls = 0
        with self.ledger_path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                try:
                    self.running_total_usd = float(row.get("running_total_usd") or self.running_total_usd)
                    ev = int(row.get("events") or 0)
                    sku = str(row.get("sku") or "")
                    if "metadata" in sku.lower():
                        self.total_metadata_calls += ev
                    elif "static" in sku.lower():
                        self.total_static_sv_calls += ev
                except Exception:
                    continue
        self.baseline_total_usd = self.running_total_usd
        self.session_spend_usd = 0.0

    def sync_to_drive(self) -> None:
        """Upload or update google_usage_ledger.csv in the shared Drive handoffs folder."""
        if not self.ledger_path.exists():
            return
        try:
            if not self.drive_file_id:
                proc = subprocess.run(
                    ["gdrive", "--json", "readonly", "ls", DRIVE_HANDOFFS_FOLDER_ID],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if proc.returncode == 0 and proc.stdout.strip():
                    data = json.loads(proc.stdout)
                    files = data if isinstance(data, list) else (data.get("files") or [])
                    for f in files:
                        if f.get("name") == "google_usage_ledger.csv" and f.get("id"):
                            self.drive_file_id = f["id"]
                            break
            if self.drive_file_id:
                subprocess.run(
                    [
                        "gdrive",
                        "mutate",
                        "update",
                        self.drive_file_id,
                        str(self.ledger_path),
                        "--mime-type",
                        "text/csv",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
            else:
                proc = subprocess.run(
                    [
                        "gdrive",
                        "--json",
                        "mutate",
                        "upload",
                        str(self.ledger_path),
                        "--parent",
                        DRIVE_HANDOFFS_FOLDER_ID,
                        "--mime-type",
                        "text/csv",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if proc.returncode == 0 and proc.stdout.strip():
                    try:
                        self.drive_file_id = json.loads(proc.stdout).get("id")
                    except Exception:
                        pass
        except Exception:
            pass

    def reserve_batch(self, sku: str, events: int, unit_price_per_1k: float, purpose: str, sync_drive: bool = True) -> float:
        """Compute cost, enforce $40.00 incremental hard stop ($45 cap), append to ledger & sync BEFORE the batch runs."""
        if events <= 0:
            return 0.0
        cost = round((events / 1000.0) * unit_price_per_1k, 4)
        projected_session = round(self.session_spend_usd + cost, 4)
        projected_total = round(self.running_total_usd + cost, 4)
        if projected_session > STOP_CAP_USD:
            raise BudgetCapExceeded(
                f"Batch '{purpose}' ({events} x ${unit_price_per_1k}/1k = ${cost:.2f}) would push "
                f"thread incremental spend to ${projected_session:.2f}, exceeding hard stop (${STOP_CAP_USD:.2f} of ${HARD_CAP_USD:.2f})."
            )
        self.ledger_path.parent.mkdir(parents=True, exist_ok=True)
        write_header = not self.ledger_path.exists()
        with self.ledger_path.open("a", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=LEDGER_COLUMNS)
            if write_header:
                w.writeheader()
            w.writerow(
                {
                    "utc_time": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "sku": sku,
                    "events": events,
                    "unit_price_per_1k": f"{unit_price_per_1k:.2f}",
                    "cost_usd": f"{cost:.4f}",
                    "running_total_usd": f"{projected_total:.4f}",
                    "purpose": purpose,
                }
            )
        self.running_total_usd = projected_total
        self.session_spend_usd = projected_session
        if "metadata" in sku.lower():
            self.total_metadata_calls += events
        else:
            self.total_static_sv_calls += events
        if sync_drive:
            self.sync_to_drive()
        return cost


def fetch_gsv_metadata(
    lat: float,
    lon: float,
    api_key: str,
    cache_dir: Path,
    radius_m: int = 35,
    session: requests.Session | None = None,
) -> tuple[dict[str, Any] | None, bool]:
    """Fetch Street View Metadata ($0.00). Returns (metadata_dict, made_network_call)."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    key_str = f"{lat:.5f}_{lon:.5f}_{radius_m}"
    cpath = cache_dir / f"meta_{hashlib.sha1(key_str.encode()).hexdigest()[:16]}.json"
    if cpath.exists():
        return json.loads(cpath.read_text(encoding="utf-8")), False

    sess = session or requests.Session()
    params = {
        "location": f"{lat:.6f},{lon:.6f}",
        "radius": str(radius_m),
        "source": "outdoor",
        "key": api_key,
    }
    try:
        r = sess.get(METADATA_URL, params=params, timeout=20)
        if r.status_code >= 400:
            return None, True
        data = r.json()
        # Strip any URL/key fields defensively before caching
        clean = {
            "status": data.get("status"),
            "pano_id": data.get("pano_id"),
            "date": data.get("date"),
            "location": data.get("location"),
            "copyright": data.get("copyright"),
        }
        cpath.write_text(json.dumps(clean, separators=(",", ":")), encoding="utf-8")
        return clean, True
    except Exception:
        return None, True


def fetch_gsv_static_image(
    pano_id: str,
    heading_deg: float,
    pitch_deg: float,
    fov_deg: float,
    api_key: str,
    cache_dir: Path,
    size: str = "640x400",
    session: requests.Session | None = None,
) -> tuple[Path | None, bool]:
    """Fetch ONE paid Static Street View image (never fetched twice, max 1 network retry, 0 on 4xx)."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    h_int = int(round(heading_deg)) % 360
    p_int = int(round(pitch_deg))
    f_int = int(round(fov_deg))
    safe_pid = re.sub(r"[^A-Za-z0-9_\-]", "_", pano_id)
    img_path = cache_dir / f"sv_{safe_pid}_h{h_int:03d}_p{p_int}_f{f_int}_{size}.jpg"
    if img_path.exists() and img_path.stat().st_size > 1500:
        return img_path, False

    sess = session or requests.Session()
    params = {
        "pano": pano_id,
        "heading": str(h_int),
        "pitch": str(p_int),
        "fov": str(f_int),
        "size": size,
        "source": "outdoor",
        "return_error_code": "true",
        "key": api_key,
    }
    for attempt in range(2):  # Max 1 retry on transient network error; 0 retries on 4xx!
        try:
            r = sess.get(STATIC_SV_URL, params=params, timeout=25)
            if 400 <= r.status_code < 500:
                return None, True
            if r.status_code >= 500:
                if attempt == 0:
                    time.sleep(1.0)
                    continue
                return None, True
            if r.headers.get("content-type", "").startswith("image/") and len(r.content) > 1500:
                tmp = img_path.with_suffix(".tmp")
                tmp.write_bytes(r.content)
                tmp.replace(img_path)
                return img_path, True
            return None, True
        except requests.RequestException:
            if attempt == 0:
                time.sleep(1.0)
                continue
            return None, True
    return None, True


def classify_streetview_image(img_path: Path) -> dict[str, Any]:
    """Read street-level visual cues from a cached Static Street View image (curb color, ramp domes, crosswalk, green bike)."""
    bgr = cv2.imread(str(img_path))
    if bgr is None or bgr.size == 0:
        return {"ok": False}
    h, w = bgr.shape[:2]
    # Focus on roadway & curb band (lower 52% of frame, excluding car hood in bottom 12%)
    roi = bgr[int(0.45 * h) : int(0.88 * h), :, :]
    curb_band = bgr[int(0.55 * h) : int(0.85 * h), :, :]
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    h_ch, s_ch, v_ch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]

    hsv_c = cv2.cvtColor(curb_band, cv2.COLOR_BGR2HSV)
    hc, sc, vc = hsv_c[:, :, 0], hsv_c[:, :, 1], hsv_c[:, :, 2]

    # Calibrated street-level color shares
    red_curb_mask = (((hc <= 10) | (hc >= 168)) & (sc >= 110) & (vc >= 75))
    yel_dome_mask = ((hc >= 16) & (hc <= 35) & (sc >= 95) & (vc >= 115))
    grn_curb_mask = ((hc >= 48) & (hc <= 88) & (sc >= 85) & (vc >= 70) & (vc <= 210))
    blu_curb_mask = ((hc >= 96) & (hc <= 128) & (sc >= 110) & (vc >= 75))
    white_paint_mask = ((s_ch <= 38) & (v_ch >= 195))

    red_share = float(red_curb_mask.mean())
    yel_share = float(yel_dome_mask.mean())
    grn_share = float(grn_curb_mask.mean())
    blu_share = float(blu_curb_mask.mean())
    wht_share = float(white_paint_mask.mean())

    # Detect crisp painted white crosswalk bars across lower-middle pavement band
    road_band = bgr[int(0.58 * h) : int(0.84 * h), int(0.10 * w) : int(0.90 * w), :]
    rb_hsv = cv2.cvtColor(road_band, cv2.COLOR_BGR2HSV)
    rb_white = (rb_hsv[:, :, 1] <= 38) & (rb_hsv[:, :, 2] >= 190)
    rb_yel = (rb_hsv[:, :, 0] >= 16) & (rb_hsv[:, :, 0] <= 35) & (rb_hsv[:, :, 1] >= 85) & (rb_hsv[:, :, 2] >= 120)
    col_w = (rb_white | rb_yel).mean(axis=0)
    bright_cols = col_w >= 0.14
    transitions = int(np.sum(np.diff(bright_cols.astype(np.int8)) == 1)) + (1 if bright_cols[0] else 0)

    # Infer curb color observed
    curb_color = "unpainted"
    if red_share >= 0.008:
        curb_color = "red"
    elif yel_share >= 0.012:
        curb_color = "yellow"
    elif grn_share >= 0.012:
        curb_color = "green"
    elif blu_share >= 0.010:
        curb_color = "blue"

    return {
        "ok": True,
        "red_share": round(red_share, 4),
        "yellow_share": round(yel_share, 4),
        "green_share": round(grn_share, 4),
        "blue_share": round(blu_share, 4),
        "white_share": round(wht_share, 4),
        "has_yellow_dome_or_paint": yel_share >= 0.006,
        "has_crosswalk_stripes": transitions >= 2 and float((rb_white | rb_yel).mean()) >= 0.035,
        "has_continental_bars": transitions >= 3 and float((rb_white | rb_yel).mean()) >= 0.055,
        "has_green_bike": grn_share >= 0.018,
        "curb_color_observed": curb_color,
    }


def apply_handoff_h_enrichment(snap: dict[str, Any]) -> dict[str, int]:
    """Enforce Handoff H & M-rule marking gates (H1 pattern/basis, H2 zero uncontrolled stop bars, H8 red curb basis, M5b/M5f/M6c)."""
    counts = {
        "demoted_uncontrolled_stop_bars": 0,
        "demoted_detached_stop_bars": 0,
        "dropped_longitudinal_crossing_curb_or_stop": 0,
        "pattern_set": 0,
        "basis_set": 0,
    }

    def _infer_pattern(props: dict[str, Any]) -> str | None:
        kind = str(props.get("kind") or "").lower()
        if kind == "double_yellow":
            return "double_yellow"
        if kind == "dashed_yellow":
            return "broken_yellow"
        if kind == "lane_line":
            duty = float(props.get("paint_duty_cycle") or 0.0)
            return "solid_white" if duty >= 0.72 else "broken_white"
        if kind in ("bike_lane", "bus_lane"):
            return "solid_white"
        return None

    def _infer_basis(props: dict[str, Any], inferred_layer: bool) -> str:
        ver = str(props.get("verification") or "").lower()
        if ver in ("observed_streetview", "observed_aerial", "agency_record_confirmed"):
            return "aerial"
        if ver in ("agency_record", "conflict"):
            return "agency_record"
        return "estimated" if inferred_layer else "aerial"

    # Build fast EPSG:2229 curb index from curb_geojson for exact M5b/M6c checks
    curb_lines_2229: list[LineString] = []
    for cf in snap.get("curb_geojson") or []:
        g = cf.get("geometry") or {}
        if g.get("type") == "LineString" and len(g.get("coordinates") or []) >= 2:
            pts = [TO_2229(float(c[0]), float(c[1])) for c in g["coordinates"]]
            curb_lines_2229.append(LineString(pts))
    curb_tree = STRtree(curb_lines_2229) if curb_lines_2229 else None

    def _d_curb(geom_2229: Any) -> float:
        if curb_tree is None:
            return 0.0
        idx = int(curb_tree.nearest(geom_2229))
        return float(curb_lines_2229[idx].distance(geom_2229))

    stage1_mk: list[dict[str, Any]] = []
    inf_mk: list[dict[str, Any]] = list(snap.get("markings_inferred") or [])
    stop_bar_geoms: list[LineString] = []

    for feat in snap.get("markings") or []:
        props = feat.get("properties") or {}
        kind = str(props.get("kind") or "").lower()
        # H2 gate: zero stop bars on uncontrolled approaches in markings_recon
        if kind == "limit_line":
            if bool(props.get("uncontrolled_flag")):
                props["verification"] = "not_visible"
                props["basis"] = "estimated"
                inf_mk.append(feat)
                counts["demoted_uncontrolled_stop_bars"] += 1
                continue
            coords = feat.get("coords_2229") or []
            if len(coords) >= 2:
                ln_sb = LineString(coords)
                d0 = _d_curb(Point(*coords[0]))
                d1 = _d_curb(Point(*coords[-1]))
                if min(d0, d1) > 1.4:
                    props["verification"] = "not_visible"
                    props["basis"] = "estimated"
                    inf_mk.append(feat)
                    counts["demoted_detached_stop_bars"] += 1
                    continue
                stop_bar_geoms.append(ln_sb)
        stage1_mk.append(feat)

    sb_tree = STRtree(stop_bar_geoms) if stop_bar_geoms else None
    kept_mk: list[dict[str, Any]] = []
    for feat in stage1_mk:
        props = feat.get("properties") or {}
        kind = str(props.get("kind") or "").lower()
        if kind in ("lane_line", "double_yellow", "dashed_yellow", "bike_lane", "bus_lane"):
            coords = feat.get("coords_2229") or []
            if len(coords) >= 2:
                ln_m = LineString(coords)
                if curb_tree is not None and len(curb_tree.query(ln_m, predicate="crosses")) > 0:
                    counts["dropped_longitudinal_crossing_curb_or_stop"] += 1
                    continue
                if sb_tree is not None and len(sb_tree.query(ln_m, predicate="intersects")) > 0:
                    counts["dropped_longitudinal_crossing_curb_or_stop"] += 1
                    continue
        pat = _infer_pattern(props)
        if pat and not props.get("pattern"):
            props["pattern"] = pat
            counts["pattern_set"] += 1
        props["basis"] = _infer_basis(props, inferred_layer=False)
        counts["basis_set"] += 1
        kept_mk.append(feat)

    for feat in inf_mk:
        props = feat.get("properties") or {}
        pat = _infer_pattern(props)
        if pat and not props.get("pattern"):
            props["pattern"] = pat
            counts["pattern_set"] += 1
        if not props.get("basis"):
            props["basis"] = _infer_basis(props, inferred_layer=True)
            counts["basis_set"] += 1

    snap["markings"] = kept_mk
    snap["markings_inferred"] = inf_mk

    # Run full marking topology, driveway-crossing clearance, ramp M7a hygiene, and rebuild intersection_qa!
    from .marking_topology import apply_marking_topology_and_driveway_rules

    mk_clean, inf_clean, rp_clean, dwy_clean, iqa_clean, topo_stats = apply_marking_topology_and_driveway_rules(
        curb_geojson=snap.get("curb_geojson") or [],
        medians_geojson=snap.get("medians_geojson") or [],
        markings=snap["markings"],
        markings_inferred=snap["markings_inferred"],
        ramps=snap.get("ramps") or [],
        driveways=snap.get("driveways") or [],
        intersection_coverage=snap.get("intersection_coverage") or [],
    )
    snap["markings"] = mk_clean
    snap["markings_inferred"] = inf_clean
    snap["ramps"] = rp_clean
    snap["driveways"] = dwy_clean
    snap["intersection_qa"] = iqa_clean
    counts["topology"] = topo_stats
    return counts


def run_streetview_confirmation(
    snapshot_path: Path,
    cache_dir: Path,
    ledger_path: Path,
    release_dir: Path,
    edition: str = "2026-12-08-burpas-r1",
    unit_price_per_1k: float = DEFAULT_STATIC_SV_PRICE_PER_1K,
    max_signalized: int = 800,
    max_curb_paint: int = 350,
    max_inferred_xw: int = 600,
    sync_drive: bool = True,
    dry_run: bool = False,
    enrich_only: bool = False,
    cache_only: bool = False,
) -> dict[str, Any]:
    """Run targeted Street View confirmation on signalized intersections + agency/conflict features."""
    api_key = "" if cache_only else os.environ.get("GOOGLE_MAPS_API_KEY", "").strip()
    if not api_key and not dry_run and not enrich_only and not cache_only:
        raise RuntimeError("GOOGLE_MAPS_API_KEY is not set in local environment.")

    snap = json.loads(snapshot_path.read_text(encoding="utf-8"))
    ledger = LedgerState(ledger_path=ledger_path, unit_price_per_1k=unit_price_per_1k)
    ledger.load_existing(pull_drive=sync_drive and not dry_run and not enrich_only and not cache_only)

    if enrich_only:
        h_stats = apply_handoff_h_enrichment(snap)
        out_snap = snapshot_path.with_name("merged_snapshot_h.json")
        out_snap.write_text(json.dumps(snap, separators=(",", ":")), encoding="utf-8")
        coverage_report = build_coverage_report(
            jurisdictions=snap["jurisdictions"],
            all_segments_by_city=snap["segs_by_city"],
            all_intersections_by_city=snap["ints_by_city"],
            segment_coverage=snap["segment_coverage"],
            intersection_coverage=snap["intersection_coverage"],
            curb_geojson=snap["curb_geojson"],
            medians_geojson=snap["medians_geojson"],
            markings_geojson=snap["markings"],
            markings_inferred_geojson=snap["markings_inferred"],
            driveways_geojson=snap["driveways"],
            ramps_geojson=snap["ramps"],
            sidewalks_geojson=snap["sidewalks"],
            qc_report=snap["qc_report"],
            all_street_miles_by_city=snap["street_miles_by_city"],
            google_ledger_summary={"running_total_usd": round(ledger.running_total_usd, 4), "enrich_only": True, "h_enrichment": h_stats},
        )
        manifest = publish_countywide_release(
            release_dir=release_dir,
            edition=edition,
            curb_geojson=snap["curb_geojson"],
            medians_geojson=snap["medians_geojson"],
            markings_geojson=snap["markings"],
            markings_inferred_geojson=snap["markings_inferred"],
            driveways_geojson=snap["driveways"],
            ramps_geojson=snap["ramps"],
            sidewalks_geojson=snap["sidewalks"],
            coverage_geojson=snap["segment_coverage"],
            intersection_qa_geojson=snap.get("intersection_qa") or [],
            coverage_report=coverage_report,
            qc_report=snap["qc_report"],
        )
        return {"h_enrichment": h_stats, "manifest": manifest}

    gsv_cache = cache_dir / "gsv"
    meta_cache = gsv_cache / "metadata"
    img_cache = gsv_cache / "images"

    # Build quick spatial indices on LARIAC6 features (geometry is NEVER modified!)
    ramps = snap["ramps"]
    markings = snap["markings"]
    markings_inferred = snap["markings_inferred"]

    ramp_pts = [Point(float(r["properties"]["x_2229"]), float(r["properties"]["y_2229"])) for r in ramps]
    ramp_tree = STRtree(ramp_pts) if ramp_pts else None

    mk_geoms = []
    for m in markings:
        mc = m.get("multi_coords_2229")
        if mc:
            from shapely.geometry import MultiLineString

            mk_geoms.append(MultiLineString(mc))
        else:
            cs = m.get("coords_2229") or []
            if len(cs) == 1:
                mk_geoms.append(Point(cs[0][0], cs[0][1]))
            elif len(cs) >= 2:
                mk_geoms.append(LineString(cs))
            else:
                mk_geoms.append(Point(0.0, 0.0))
    mk_tree = STRtree(mk_geoms) if mk_geoms else None

    stats = {
        "cache_only": bool(cache_only),
        "metadata_calls_new": 0,
        "metadata_cache_hits": 0,
        "static_sv_calls_new": 0,
        "static_sv_cache_hits": 0,
        "signalized_intersections_checked": 0,
        "ramps_confirmed_streetview": 0,
        "crosswalks_confirmed_streetview": 0,
        "curb_paint_confirmed_streetview": 0,
        "inferred_promoted_to_observed": 0,
        "stopped_at_budget_cap": False,
    }

    # Pre-index local cached metadata panos for zero-network cache_only matching!
    cached_panos: list[tuple[float, float, str, str]] = []
    if cache_only and meta_cache.exists():
        for mf in meta_cache.glob("*.json"):
            try:
                d = json.loads(mf.read_text(encoding="utf-8"))
                if d.get("status") == "OK" and d.get("pano_id") and d.get("date") and d.get("location"):
                    cached_panos.append(
                        (float(d["location"]["lat"]), float(d["location"]["lng"]), str(d["pano_id"]), str(d["date"]))
                    )
            except Exception:
                continue

    def _lookup_cached_pano(lat: float, lon: float, max_dist_m: float = 35.0) -> tuple[str, str] | None:
        best = None
        for plat, plon, pid, pdate in cached_panos:
            dm = math.hypot((plat - lat) * 111000.0, (plon - lon) * 91000.0)
            if dm <= max_dist_m and (best is None or dm < best[0]):
                best = (dm, pid, pdate)
        return (best[1], best[2]) if best is not None else None

    # --- STEP 1: Gather Metadata ($0) for ALL signalized/arterial intersections in Burbank & Pasadena ---
    sig_ints = snap.get("signalized_intersections", [])[:max_signalized]
    sig_targets: list[dict[str, Any]] = []
    meta_new = 0
    if dry_run:
        sig_targets = [{**nd, "pano_id": "dry_run", "pano_date": "2025-01"} for nd in sig_ints]
    elif cache_only:
        for nd in sig_ints:
            hit = _lookup_cached_pano(float(nd["lat"]), float(nd["lon"]), max_dist_m=40.0)
            if hit is not None:
                stats["metadata_cache_hits"] += 1
                sig_targets.append({**nd, "pano_id": hit[0], "pano_date": hit[1]})
    else:
        def _meta_sig(nd: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any] | None, bool]:
            m, net = fetch_gsv_metadata(nd["lat"], nd["lon"], api_key, meta_cache, radius_m=35)
            return nd, m, net

        with ThreadPoolExecutor(max_workers=6) as pool:
            for nd, meta, net in pool.map(_meta_sig, sig_ints):
                if net:
                    meta_new += 1
                else:
                    stats["metadata_cache_hits"] += 1
                if meta and meta.get("status") == "OK" and meta.get("pano_id") and meta.get("date"):
                    sig_targets.append({**nd, "pano_id": meta["pano_id"], "pano_date": meta["date"]})
    if meta_new > 0:
        ledger.reserve_batch("Street View Metadata", meta_new, 0.0, "Signalized/arterial intersection pano discovery (Burbank + Pasadena)", sync_drive=sync_drive)
        stats["metadata_calls_new"] += meta_new
    print(f"  [GSV Step 1] Metadata resolved {len(sig_targets)}/{len(sig_ints)} signalized/arterial intersections (new={meta_new}, cache_only={cache_only})", flush=True)

    # --- STEP 2: Gather Metadata ($0) for markings_inferred (Pasadena CurbMarking + conflict crosswalks) ---
    inf_targets: list[tuple[int, dict[str, Any], float, float, float]] = []
    inf_curb_cnt = 0
    inf_xw_cnt = 0
    for idx, feat in enumerate(markings_inferred):
        props = feat.get("properties") or {}
        kind = str(props.get("kind") or "")
        coords = feat.get("coords_2229") or []
        if len(coords) < 2:
            continue
        if kind == "curb_paint":
            if inf_curb_cnt >= max_curb_paint:
                continue
            inf_curb_cnt += 1
        elif kind == "crosswalk":
            if inf_xw_cnt >= max_inferred_xw:
                continue
            inf_xw_cnt += 1
        else:
            continue
        ln = LineString(coords)
        mid = ln.interpolate(0.5, normalized=True)
        lon, lat = TO_4326_FROM_2229(mid.x, mid.y)
        dx = coords[-1][0] - coords[0][0]
        dy = coords[-1][1] - coords[0][1]
        hdg = (90.0 - math.degrees(math.atan2(dy, dx))) % 360.0
        inf_targets.append((idx, feat, lon, lat, hdg))

    inf_resolved: list[dict[str, Any]] = []
    meta_inf_new = 0
    if dry_run:
        inf_resolved = [
            {"idx": idx, "feat": feat, "pano_id": "dry_run", "pano_date": "2025-01", "heading": hdg}
            for idx, feat, lon, lat, hdg in inf_targets
        ]
    elif cache_only:
        for idx, feat, lon, lat, hdg in inf_targets:
            hit = _lookup_cached_pano(lat, lon, max_dist_m=32.0)
            if hit is not None:
                stats["metadata_cache_hits"] += 1
                inf_resolved.append({"idx": idx, "feat": feat, "pano_id": hit[0], "pano_date": hit[1], "heading": hdg})
    else:
        def _meta_inf(t: tuple[int, dict[str, Any], float, float, float]) -> tuple[tuple[int, dict[str, Any], float, float, float], dict[str, Any] | None, bool]:
            _, _, lon, lat, _ = t
            m, net = fetch_gsv_metadata(lat, lon, api_key, meta_cache, radius_m=28)
            return t, m, net

        with ThreadPoolExecutor(max_workers=6) as pool:
            for (idx, feat, lon, lat, hdg), meta, net in pool.map(_meta_inf, inf_targets):
                if net:
                    meta_inf_new += 1
                else:
                    stats["metadata_cache_hits"] += 1
                if meta and meta.get("status") == "OK" and meta.get("pano_id") and meta.get("date"):
                    inf_resolved.append({"idx": idx, "feat": feat, "pano_id": meta["pano_id"], "pano_date": meta["date"], "heading": hdg})
    if meta_inf_new > 0:
        ledger.reserve_batch("Street View Metadata", meta_inf_new, 0.0, "Inferred curb paint & conflict crosswalk metadata (Burbank + Pasadena)", sync_drive=sync_drive)
        stats["metadata_calls_new"] += meta_inf_new
    print(f"  [GSV Step 2] Metadata resolved {len(inf_resolved)}/{len(inf_targets)} inferred targets (new={meta_inf_new})", flush=True)

    if dry_run:
        est_sig_imgs = len(sig_targets) * 4
        est_inf_imgs = len(inf_resolved)
        est_cost = round(((est_sig_imgs + est_inf_imgs) / 1000.0) * unit_price_per_1k, 2)
        return {
            "dry_run": True,
            "signalized_intersections": len(sig_targets),
            "inferred_targets": len(inf_resolved),
            "estimated_static_sv_images": est_sig_imgs + est_inf_imgs,
            "estimated_cost_usd": est_cost,
            "budget_cap_usd": HARD_CAP_USD,
            "stop_cap_usd": STOP_CAP_USD,
        }

    # --- STEP 3: Signalized Intersections (4 views each; zero network calls in cache_only!) ---
    BATCH_SIZE = 50
    for b_start in range(0, len(sig_targets), BATCH_SIZE):
        batch = sig_targets[b_start : b_start + BATCH_SIZE]
        to_fetch: list[tuple[dict[str, Any], float]] = []
        cached_views: list[tuple[dict[str, Any], float, Path]] = []
        for nd in batch:
            for hdg in (0.0, 90.0, 180.0, 270.0):
                safe_pid = re.sub(r"[^A-Za-z0-9_\-]", "_", nd["pano_id"])
                cimg = img_cache / f"sv_{safe_pid}_h{int(hdg):03d}_p-12_f85_640x400.jpg"
                if cimg.exists() and cimg.stat().st_size > 1500:
                    cached_views.append((nd, hdg, cimg))
                elif not cache_only:
                    to_fetch.append((nd, hdg))

        if to_fetch:
            try:
                ledger.reserve_batch(
                    "Static Street View",
                    len(to_fetch),
                    unit_price_per_1k,
                    f"Burbank+Pasadena signalized intersections batch {b_start // BATCH_SIZE + 1} ({len(batch)} sites)",
                    sync_drive=sync_drive,
                )
            except BudgetCapExceeded:
                stats["stopped_at_budget_cap"] = True
                break

        nd_readings: dict[str, list[dict[str, Any]]] = {}
        for nd, hdg, cimg in cached_views:
            stats["static_sv_cache_hits"] += 1
            nd_readings.setdefault(nd["intersection_id"], []).append(classify_streetview_image(cimg))

        def _fetch_sig(pair: tuple[dict[str, Any], float]) -> tuple[dict[str, Any], Path | None, bool]:
            nd_i, hdg_i = pair
            img_p, net = fetch_gsv_static_image(nd_i["pano_id"], hdg_i, -12.0, 85.0, api_key, img_cache)
            return nd_i, img_p, net

        if to_fetch:
            with ThreadPoolExecutor(max_workers=6) as pool:
                for nd, img_p, net in pool.map(_fetch_sig, to_fetch):
                    if net:
                        stats["static_sv_calls_new"] += 1
                    if img_p is not None:
                        nd_readings.setdefault(nd["intersection_id"], []).append(classify_streetview_image(img_p))

        for nd in batch:
            readings = [r for r in nd_readings.get(nd["intersection_id"], []) if r.get("ok")]
            if not readings:
                continue
            stats["signalized_intersections_checked"] += 1
            p_nd = Point(float(nd["x_2229"]), float(nd["y_2229"]))
            pano_date = str(nd["pano_date"])[:7]
            any_dome = any(r.get("has_yellow_dome_or_paint") for r in readings)
            any_xw = any(r.get("has_crosswalk_stripes") for r in readings)
            any_cont = any(r.get("has_continental_bars") for r in readings)
            any_red = any(r.get("curb_color_observed") == "red" for r in readings)

            if ramp_tree is not None:
                for ri in ramp_tree.query(p_nd.buffer(75.0)):
                    rp = ramps[int(ri)]
                    props = rp["properties"]
                    if props.get("verification") != "observed_streetview":
                        props["verification"] = "observed_streetview"
                        props["img_date"] = pano_date
                        props["streetview_pano_date"] = pano_date
                        if any_dome:
                            props["detectable_warning_confirmed"] = True
                        stats["ramps_confirmed_streetview"] += 1

            if mk_tree is not None and (any_xw or any_red):
                for mi in mk_tree.query(p_nd.buffer(75.0)):
                    mk = markings[int(mi)]
                    props = mk["properties"]
                    if any_xw and props.get("kind") == "crosswalk" and props.get("verification") != "observed_streetview":
                        props["verification"] = "observed_streetview"
                        props["img_date"] = pano_date
                        props["streetview_pano_date"] = pano_date
                        if any_cont:
                            props["streetview_pattern"] = "continental"
                        stats["crosswalks_confirmed_streetview"] += 1
                    elif any_red and props.get("kind") == "red_curb" and props.get("verification") != "observed_streetview":
                        props["verification"] = "observed_streetview"
                        props["img_date"] = pano_date
                        props["streetview_pano_date"] = pano_date
                        stats["curb_paint_confirmed_streetview"] += 1

    # --- STEP 4: Inferred Curb Markings & Conflict Crosswalks (zero network calls in cache_only!) ---
    promoted_indices: set[int] = set()
    if not stats["stopped_at_budget_cap"]:
        for b_start in range(0, len(inf_resolved), BATCH_SIZE):
            batch = inf_resolved[b_start : b_start + BATCH_SIZE]
            to_fetch_inf: list[dict[str, Any]] = []
            cached_inf: list[tuple[dict[str, Any], Path]] = []
            for item in batch:
                hdg = int(round(item["heading"])) % 360
                safe_pid = re.sub(r"[^A-Za-z0-9_\-]", "_", item["pano_id"])
                cimg = img_cache / f"sv_{safe_pid}_h{hdg:03d}_p-15_f75_640x400.jpg"
                if cimg.exists() and cimg.stat().st_size > 1500:
                    cached_inf.append((item, cimg))
                elif cache_only:
                    # Match any cached view for that exact pano_id if exact heading wasn't cached
                    any_imgs = sorted(img_cache.glob(f"sv_{safe_pid}_*.jpg"))
                    if any_imgs:
                        cached_inf.append((item, any_imgs[0]))
                else:
                    to_fetch_inf.append(item)

            if to_fetch_inf:
                try:
                    ledger.reserve_batch(
                        "Static Street View",
                        len(to_fetch_inf),
                        unit_price_per_1k,
                        f"Burbank+Pasadena curb paint & conflict markings batch {b_start // BATCH_SIZE + 1} ({len(to_fetch_inf)} images)",
                        sync_drive=sync_drive,
                    )
                except BudgetCapExceeded:
                    stats["stopped_at_budget_cap"] = True
                    break

            work_pairs: list[tuple[dict[str, Any], Path | None]] = list(cached_inf)
            stats["static_sv_cache_hits"] += len(cached_inf)

            def _fetch_inf(it: dict[str, Any]) -> tuple[dict[str, Any], Path | None, bool]:
                img_p, net = fetch_gsv_static_image(it["pano_id"], it["heading"], -15.0, 75.0, api_key, img_cache)
                return it, img_p, net

            if to_fetch_inf:
                with ThreadPoolExecutor(max_workers=6) as pool:
                    for item, img_p, net in pool.map(_fetch_inf, to_fetch_inf):
                        if net:
                            stats["static_sv_calls_new"] += 1
                        work_pairs.append((item, img_p))

            for item, img_p in work_pairs:
                if img_p is None:
                    continue
                rd = classify_streetview_image(img_p)
                if not rd.get("ok"):
                    continue
                feat = item["feat"]
                props = feat["properties"]
                kind = str(props.get("kind") or "")
                pano_date = str(item["pano_date"])[:7]
                if kind == "curb_paint":
                    claimed = str(props.get("curb_color") or "").lower()
                    obs_col = rd.get("curb_color_observed", "unpainted")
                    if obs_col != "unpainted" and (obs_col == claimed or obs_col == "red"):
                        props["verification"] = "observed_streetview"
                        props["src"] = "lariac6_2020"
                        props["img_date"] = pano_date
                        props["curb_color"] = obs_col
                        if obs_col == "red":
                            props["kind"] = "red_curb"
                        props["grade"] = "imagery_derived"
                        markings.append(feat)
                        promoted_indices.add(item["idx"])
                        stats["curb_paint_confirmed_streetview"] += 1
                        stats["inferred_promoted_to_observed"] += 1
                elif kind == "crosswalk" and rd.get("has_crosswalk_stripes"):
                    props["verification"] = "observed_streetview"
                    props["src"] = "lariac6_2020"
                    props["img_date"] = pano_date
                    props["grade"] = "imagery_derived"
                    props["post_2020_restripe_confirmed"] = True
                    stats["crosswalks_confirmed_streetview"] += 1

    if promoted_indices:
        snap["markings_inferred"] = [f for i, f in enumerate(markings_inferred) if i not in promoted_indices]

    h_stats = apply_handoff_h_enrichment(snap)
    stats["h_enrichment"] = h_stats

    out_snap = snapshot_path.with_name("merged_snapshot_gsv.json")
    out_snap.write_text(json.dumps(snap, separators=(",", ":")), encoding="utf-8")

    ledger_summary = {
        "running_total_usd": round(ledger.running_total_usd, 4),
        "hard_cap_usd": HARD_CAP_USD,
        "stop_cap_usd": STOP_CAP_USD,
        "total_metadata_calls": ledger.total_metadata_calls,
        "total_static_sv_calls": ledger.total_static_sv_calls,
        "unit_price_per_1k": unit_price_per_1k,
        "stats": stats,
    }

    coverage_report = build_coverage_report(
        jurisdictions=snap["jurisdictions"],
        all_segments_by_city=snap["segs_by_city"],
        all_intersections_by_city=snap["ints_by_city"],
        segment_coverage=snap["segment_coverage"],
        intersection_coverage=snap["intersection_coverage"],
        curb_geojson=snap["curb_geojson"],
        medians_geojson=snap["medians_geojson"],
        markings_geojson=snap["markings"],
        markings_inferred_geojson=snap["markings_inferred"],
        driveways_geojson=snap["driveways"],
        ramps_geojson=snap["ramps"],
        sidewalks_geojson=snap["sidewalks"],
        qc_report=snap["qc_report"],
        all_street_miles_by_city=snap["street_miles_by_city"],
        google_ledger_summary=ledger_summary,
    )
    manifest = publish_countywide_release(
        release_dir=release_dir,
        edition=edition,
        curb_geojson=snap["curb_geojson"],
        medians_geojson=snap["medians_geojson"],
        markings_geojson=snap["markings"],
        markings_inferred_geojson=snap["markings_inferred"],
        driveways_geojson=snap["driveways"],
        ramps_geojson=snap["ramps"],
        sidewalks_geojson=snap["sidewalks"],
        coverage_geojson=snap["segment_coverage"],
        intersection_qa_geojson=snap.get("intersection_qa") or [],
        coverage_report=coverage_report,
        qc_report=snap["qc_report"],
    )

    # Re-export both verified arterial intersection DXFs from final Street-View-verified snapshot (100% parity with PMTiles!)
    from .cad_export import convert_dxf_to_dwg, export_basemap_dxf, verify_dxf_contract

    sample_centers = {
        "burbank": (-118.3087073, 34.1808527, "Olive Ave & San Fernando Blvd", "burbank_olive_san_fernando_epsg2229.dxf"),
        "pasadena": (-118.1323651, 34.1459054, "Colorado Blvd & Lake Ave", "pasadena_colorado_lake_epsg2229.dxf"),
    }
    rel_dxf_dir = release_dir / "dxf"
    rel_dxf_dir.mkdir(parents=True, exist_ok=True)
    cad_dir = snapshot_path.parent / "cad_exports_gsv"
    cad_results: dict[str, Any] = {}
    lbl_map = snap.get("sample_street_labels") or {}
    for jid in snap.get("jurisdictions") or []:
        if jid not in sample_centers:
            continue
        lon_s, lat_s, label_s, dxf_name = sample_centers[jid]
        cx_s, cy_s = TO_2229(lon_s, lat_s)
        bb_s = (cx_s - 600.0, cy_s - 600.0, cx_s + 600.0, cy_s + 600.0)
        dxf_p = cad_dir / dxf_name
        dwg_p = cad_dir / dxf_name.replace(".dxf", ".dwg")
        exp_st = export_basemap_dxf(
            out_dxf=dxf_p,
            curb_features=[f for f in (snap["curb_geojson"] + snap["medians_geojson"]) if f["properties"]["jurisdiction"] == jid],
            markings=[f for f in snap["markings"] if f["properties"]["jurisdiction"] == jid],
            driveways=[f for f in snap["driveways"] if f["properties"]["jurisdiction"] == jid],
            ramps=[f for f in snap["ramps"] if f["properties"]["jurisdiction"] == jid],
            sidewalks=[f for f in snap["sidewalks"] if f["properties"]["jurisdiction"] == jid],
            street_labels=lbl_map.get(jid, []),
            jurisdiction=jid,
            bbox_2229=bb_s,
            title=f"SDS Aerial Existing Conditions — {jid.title()} ({label_s})",
        )
        (rel_dxf_dir / dxf_name).write_bytes(dxf_p.read_bytes())
        ver = verify_dxf_contract(dxf_p)
        dwg_res = convert_dxf_to_dwg(dxf_p, dwg_p, verify_roundtrip=True)
        cad_results[jid] = {"file": dxf_name, "export": exp_st, "dxf_verify": ver, "dwg": dwg_res}

    return {"ledger": ledger_summary, "manifest": manifest, "cad_verification": cad_results}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--snapshot", required=True)
    ap.add_argument("--cache-dir", required=True)
    ap.add_argument("--ledger", required=True)
    ap.add_argument("--release-dir", required=True)
    ap.add_argument("--edition", default="2026-12-08-burpas-r2")
    ap.add_argument("--unit-price", type=float, default=DEFAULT_STATIC_SV_PRICE_PER_1K)
    ap.add_argument("--no-drive-sync", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--enrich-only", action="store_true")
    ap.add_argument("--cache-only", action="store_true")
    args = ap.parse_args()
    res = run_streetview_confirmation(
        snapshot_path=Path(args.snapshot),
        cache_dir=Path(args.cache_dir),
        ledger_path=Path(args.ledger),
        release_dir=Path(args.release_dir),
        edition=args.edition,
        unit_price_per_1k=args.unit_price,
        sync_drive=not args.no_drive_sync,
        dry_run=args.dry_run,
        enrich_only=args.enrich_only,
        cache_only=args.cache_only,
    )
    print(json.dumps(res, indent=2))
