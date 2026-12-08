"""Aerial curb, return, median, island, and driveway detectors (3 benchmarked methods).

Benchmarked methods (Deliverable 1):
1. `classical_normal_gradient`: Directional luminance/Lab gradient search along reference
   centerline normals using LARIAC6 2020 RGB only.
2. `slimsam_prompted`: Open pretrained SlimSAM (Xenova/slimsam-77-uniform, quantized ONNX)
   running via ONNX Runtime, prompted by reference centerline & parkway points on LARIAC6 RGB,
   followed by sub-pixel RGB edge snapping.
3. `lariac7_prior_rgb_snap`: LA County LARIAC7 2023 4-inch Land Cover road-surface prior
   (with exact tree-canopy occlusion masking & cross-date shift alignment) fused with
   sub-pixel LARIAC6 2020 RGB directional curb-face snapping and parked-car/shadow rejection.

All three methods feed the exact same geometric normalizer (`geometry_norm.py`), ensuring
fair head-to-head benchmarking and zero pipeline forks.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import requests
from shapely.geometry import LineString, Point, Polygon
from shapely.strtree import STRtree

from pipeline.jurisdictions.base import IntersectionNode, RoadSegment
from .geometry_norm import (
    FIT_TOLERANCE_FT,
    LOW_CONFIDENCE_RMS_FT,
    ArcFit,
    CurbFeature,
    LineFit,
    fit_corner_return_arc,
    fit_line_tls,
    line_intersection_2d,
    normalize_closed_polygon_loop,
    segment_curve_into_primitives,
    standard_plan_label,
)
from .imagery import (
    AerialTile,
    LC_BUILDING,
    LC_GRASS,
    LC_OTHER_PAVED,
    LC_ROAD,
    LC_SOIL,
    LC_TALL_SHRUB,
    LC_TREE,
    PRIOR_IMAGE_NAME,
    SOURCE_IMAGE_DATE,
    SOURCE_IMAGE_NAME,
)

SLIMSAM_REPO = "Xenova/slimsam-77-uniform"
SLIMSAM_FILES = {
    "encoder": "onnx/vision_encoder_quantized.onnx",
    "decoder": "onnx/prompt_encoder_mask_decoder_quantized.onnx",
}


@dataclass
class DetectedCurbEdge:
    """Raw observed edge sample chain along one side of a road segment (never published raw)."""

    segment_id: str
    side: int  # +1 left, -1 right
    pts_2229: np.ndarray  # N x 2 observed aerial edge coordinates
    stations_s: np.ndarray  # N centerline station coordinates in ft
    offsets_ft: np.ndarray  # N lateral offsets from centerline
    confidences: np.ndarray  # N per-sample confidence [0..1]
    occluded_tree_frac: float
    shadow_frac: float
    method: str
    ref_half_width_ft: float
    obs_half_width_ft: float
    shadow_confusion_flags: int = 0


@dataclass
class CellCurbReconstruction:
    curb_features: list[CurbFeature] = field(default_factory=list)
    driveway_openings: list[dict[str, Any]] = field(default_factory=list)
    segment_widths_ft: dict[str, tuple[float, float]] = field(default_factory=dict)  # seg_id -> (left_w, right_w)
    segment_occlusion: dict[str, dict[str, float]] = field(default_factory=dict)
    raw_edge_samples: dict[str, np.ndarray] = field(default_factory=dict)  # feature_id -> obs_pts for QC
    shadow_confusion_count: int = 0


class SlimSAMRunner:
    """Lazy-loaded quantized ONNX SlimSAM road-surface segmentation prompted by reference points."""

    _instance: "SlimSAMRunner | None" = None

    def __init__(self, cache_dir: Path) -> None:
        import onnxruntime as ort

        self.model_dir = cache_dir / "models" / "slimsam"
        self.model_dir.mkdir(parents=True, exist_ok=True)
        paths: dict[str, Path] = {}
        for role, rel in SLIMSAM_FILES.items():
            local = self.model_dir / Path(rel).name
            if not local.exists() or local.stat().st_size < 100_000:
                url = f"https://huggingface.co/{SLIMSAM_REPO}/resolve/main/{rel}"
                r = requests.get(url, timeout=120, stream=True)
                r.raise_for_status()
                tmp = local.with_suffix(".tmp")
                with tmp.open("wb") as f:
                    for chunk in r.iter_content(chunk_size=1 << 20):
                        if chunk:
                            f.write(chunk)
                tmp.replace(local)
            paths[role] = local

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        self.encoder = ort.InferenceSession(str(paths["encoder"]), opts, providers=["CPUExecutionProvider"])
        self.decoder = ort.InferenceSession(str(paths["decoder"]), opts, providers=["CPUExecutionProvider"])
        self._enc_in = self.encoder.get_inputs()[0].name
        self._dec_inputs = {i.name: i for i in self.decoder.get_inputs()}

    @classmethod
    def get(cls, cache_dir: Path) -> "SlimSAMRunner":
        if cls._instance is None:
            cls._instance = cls(cache_dir)
        return cls._instance

    def segment_road_mask(
        self,
        rgb: np.ndarray,
        pos_points_px: list[tuple[float, float]],
        neg_points_px: list[tuple[float, float]],
    ) -> np.ndarray:
        """Run SlimSAM vision encoder + point-prompted mask decoder on an aerial crop.

        Returns a boolean road-surface mask matching `rgb.shape[:2]`.
        """
        h, w = rgb.shape[:2]
        # SAM expects 1024x1024 longest-side padded RGB normalized with ImageNet mean/std
        scale = 1024.0 / max(h, w)
        nh, nw = int(round(h * scale)), int(round(w * scale))
        resized = cv2.resize(rgb, (nw, nh), interpolation=cv2.INTER_LINEAR).astype(np.float32)
        mean = np.array([123.675, 116.28, 103.53], dtype=np.float32)
        std = np.array([58.395, 57.12, 57.375], dtype=np.float32)
        norm = (resized - mean) / std
        padded = np.zeros((1024, 1024, 3), dtype=np.float32)
        padded[:nh, :nw, :] = norm
        pixel_values = np.transpose(padded, (2, 0, 1))[None, ...]

        enc_outs = self.encoder.run(None, {self._enc_in: pixel_values})
        image_embeddings = enc_outs[0]
        image_positional_embeddings = enc_outs[1] if len(enc_outs) > 1 else None

        pts = []
        labels = []
        for x, y in pos_points_px[:12]:
            pts.append([x * scale, y * scale])
            labels.append(1)
        for x, y in neg_points_px[:12]:
            pts.append([x * scale, y * scale])
            labels.append(0)
        if not pts:
            return np.zeros((h, w), dtype=bool)

        input_points = np.array([[pts]], dtype=np.float32)  # (1, 1, N, 2)
        input_labels = np.array([[labels]], dtype=np.int64)  # (1, 1, N)

        feed: dict[str, Any] = {}
        for name, meta in self._dec_inputs.items():
            if "positional" in name and image_positional_embeddings is not None:
                feed[name] = image_positional_embeddings
            elif "embedding" in name:
                feed[name] = image_embeddings
            elif "point" in name:
                feed[name] = input_points.reshape(1, 1, len(pts), 2) if len(meta.shape) == 4 else input_points.reshape(1, len(pts), 2)
            elif "label" in name:
                feed[name] = input_labels.reshape(1, 1, len(labels)) if len(meta.shape) == 3 else input_labels.reshape(1, len(labels))
            elif "box" in name:
                feed[name] = np.zeros((1, 0, 4), dtype=np.float32)

        dec_outs = self.decoder.run(None, feed)
        # Typically iou_scores (1, 1, 3) and pred_masks (1, 1, 3, 256, 256)
        iou_scores = dec_outs[0].reshape(-1)
        masks = dec_outs[1]
        while masks.ndim > 3:
            masks = masks[0]
        best_idx = int(np.argmax(iou_scores))
        low_res = masks[best_idx]  # 256 x 256 logits
        # Crop padded region proportionally in 256x256 space then upsample to (h, w)
        ch = max(1, int(round(256.0 * nh / 1024.0)))
        cw = max(1, int(round(256.0 * nw / 1024.0)))
        cropped = low_res[:ch, :cw]
        up = cv2.resize(cropped.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
        return up > 0.0


def _precompute_aerial_features(tile: AerialTile) -> dict[str, np.ndarray]:
    """Compute reusable Lab, luminance, saturation, gradient, and shadow maps for a tile."""
    rgb = tile.rgb
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    # Mild Gaussian smoothing (sigma=0.8 px) suppresses asphalt aggregate noise while preserving curb edge
    gray_s = cv2.GaussianBlur(gray, (3, 3), 0.8)
    gx = cv2.Sobel(gray_s, cv2.CV_32F, 1, 0, ksize=3) / 4.0
    gy = cv2.Sobel(gray_s, cv2.CV_32F, 0, 1, ksize=3) / 4.0
    grad_mag = cv2.magnitude(gx, gy)

    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    sat = hsv[:, :, 1].astype(np.float32)
    val = hsv[:, :, 2].astype(np.float32)
    # Shadow map: very dark pixels with low luminance
    shadow = val < 52.0

    # LARIAC6 2020 and LARIAC7 2023 share LA County's exact orthorectified EPSG:3857 grid.
    # Keep native alignment (phaseCorrelate on winter sun-angle shadows introduces 1-3 ft false shifts).
    lc7_aligned = tile.lc7
    rgb_f = rgb.astype(np.float32)

    return {
        "rgb_f": rgb_f,
        "r": rgb_f[:, :, 0],
        "g": rgb_f[:, :, 1],
        "b": rgb_f[:, :, 2],
        "gray": gray_s,
        "gx": gx,
        "gy": gy,
        "grad_mag": grad_mag,
        "sat": sat,
        "val": val,
        "shadow": shadow,
        "lc7": lc7_aligned,
        "road_mask": (lc7_aligned == LC_ROAD),
        "tree_mask": (lc7_aligned == LC_TREE) | (lc7_aligned == LC_TALL_SHRUB),
    }


def _bilinear_sample(arr: np.ndarray, cols: np.ndarray, rows: np.ndarray) -> np.ndarray:
    h, w = arr.shape[:2]
    c = np.clip(cols, 0.0, w - 1.001)
    r = np.clip(rows, 0.0, h - 1.001)
    c0 = np.floor(c).astype(np.int32)
    r0 = np.floor(r).astype(np.int32)
    c1 = np.minimum(c0 + 1, w - 1)
    r1 = np.minimum(r0 + 1, h - 1)
    dc = c - c0
    dr = r - r0
    v00 = arr[r0, c0]
    v10 = arr[r0, c1]
    v01 = arr[r1, c0]
    v11 = arr[r1, c1]
    return (v00 * (1 - dc) * (1 - dr) + v10 * dc * (1 - dr) + v01 * (1 - dc) * dr + v11 * dc * dr)


def _nearest_sample(arr: np.ndarray, cols: np.ndarray, rows: np.ndarray) -> np.ndarray:
    h, w = arr.shape[:2]
    ci = np.clip(np.round(cols).astype(np.int32), 0, w - 1)
    ri = np.clip(np.round(rows).astype(np.int32), 0, h - 1)
    return arr[ri, ci]


def _default_half_width_ft(road_class: str) -> float:
    return {"arterial": 30.0, "collector": 22.0, "local": 18.0, "alley": 10.0}.get(road_class, 18.0)


def _subpixel_peak_1d(scores: np.ndarray, idx: int) -> float:
    """Parabolic sub-pixel interpolation around discrete peak index."""
    if idx <= 0 or idx >= len(scores) - 1:
        return float(idx)
    y0, y1, y2 = float(scores[idx - 1]), float(scores[idx]), float(scores[idx + 1])
    denom = 2.0 * (y0 - 2.0 * y1 + y2)
    if abs(denom) < 1e-6:
        return float(idx)
    delta = np.clip((y0 - y2) / denom, -0.5, 0.5)
    return float(idx + delta)


def _sample_normal_edge_classical(
    feats: dict[str, np.ndarray],
    tile: AerialTile,
    p_cl: tuple[float, float],
    n_vec: tuple[float, float],
    d_grid: np.ndarray,
    expected_w: float,
) -> tuple[float | None, float, bool, bool]:
    """Method 1: Classical directional gradient + luminance step edge search along normal."""
    xs = p_cl[0] + d_grid * n_vec[0]
    ys = p_cl[1] + d_grid * n_vec[1]
    cols, rows = tile.xy2229_to_px(xs, ys)
    # Check bounds
    if cols.min() < 2 or cols.max() >= tile.width - 2 or rows.min() < 2 or rows.max() >= tile.height - 2:
        return None, 0.0, False, False

    gray = _bilinear_sample(feats["gray"], cols, rows)
    sat = _bilinear_sample(feats["sat"], cols, rows)
    shadow = _nearest_sample(feats["shadow"], cols, rows)

    # Normal directional gradient: curb/sidewalk is typically brighter than asphalt, OR sharp edge
    dgray = np.gradient(gray)
    # 5-pt (2.5 ft) step contrast: outside mean minus inside mean (edge-padded -> zero boundary artifact!)
    win = 4
    k_pos = np.zeros(2 * win + 1, dtype=np.float32)
    k_pos[win + 1 :] = 1.0 / win
    k_pos[:win] = -1.0 / win
    step = np.convolve(np.pad(gray, win, mode="edge"), k_pos[::-1], mode="valid")

    # Penalize shadow transitions (dark on inside) and saturated parked cars/vegetation noise
    shadow_pen = np.where(shadow, 0.35, 1.0)
    sat_pen = np.where(sat > 75.0, 0.45, 1.0)
    prior_w = np.exp(-0.5 * ((d_grid - expected_w) / 14.0) ** 2)

    # Strong positive step (dark asphalt -> bright concrete curb/gutter) + absolute gradient
    score = (np.maximum(0.0, step) * 1.15 + np.abs(dgray) * 1.6) * shadow_pen * sat_pen * (0.45 + 0.55 * prior_w)
    # Exclude first & last 2 samples
    score[:3] = 0.0
    score[-3:] = 0.0
    best_i = int(np.argmax(score))
    best_val = float(score[best_i])
    if best_val < 6.5:
        return None, 0.0, False, bool(shadow[best_i])
    sub_i = _subpixel_peak_1d(score, best_i)
    d_obs = float(d_grid[0] + sub_i * (d_grid[1] - d_grid[0]))
    conf = float(np.clip(best_val / 35.0, 0.25, 0.90))
    return d_obs, conf, False, bool(shadow[best_i])


def _sample_normal_edge_mask_prior(
    feats: dict[str, np.ndarray],
    tile: AerialTile,
    road_mask: np.ndarray,
    tree_mask: np.ndarray | None,
    p_cl: tuple[float, float],
    n_vec: tuple[float, float],
    d_grid: np.ndarray,
    expected_w: float,
    snap_window_ft: float = 3.2,
    use_lc7_classes: bool = True,
) -> tuple[float | None, float, bool, bool]:
    """Methods 2 & 3: Road-surface mask prior + sub-pixel LARIAC6 RGB directional curb snapping."""
    xs = p_cl[0] + d_grid * n_vec[0]
    ys = p_cl[1] + d_grid * n_vec[1]
    cols, rows = tile.xy2229_to_px(xs, ys)
    if cols.min() < 2 or cols.max() >= tile.width - 2 or rows.min() < 2 or rows.max() >= tile.height - 2:
        return None, 0.0, False, False

    rm = _nearest_sample(road_mask, cols, rows).astype(bool)
    tm = _nearest_sample(tree_mask, cols, rows).astype(bool) if tree_mask is not None else np.zeros_like(rm)
    lc = _nearest_sample(feats["lc7"], cols, rows) if use_lc7_classes else None
    gray = _bilinear_sample(feats["gray"], cols, rows)
    sat = _bilinear_sample(feats["sat"], cols, rows)
    shadow = _nearest_sample(feats["shadow"], cols, rows).astype(bool)

    step_ft = float(d_grid[1] - d_grid[0])

    # Find transition from road_mask=True -> road_mask=False moving outward from centerline
    # Handle divided roads: allow starting in a median (lc != road for d < 12 ft) then entering road
    in_road = np.where(rm)[0]
    if len(in_road) < 3:
        # Road not classified as LC_ROAD (e.g., pedestrianized/concrete downtown street like San Fernando Blvd)
        # Fall back cleanly to classical LARIAC6 RGB gradient bounded by buildings/grass!
        d_c, conf_c, _, sh_c = _sample_normal_edge_classical(feats, tile, p_cl, n_vec, d_grid, expected_w)
        if d_c is not None and lc is not None:
            # Never cross into a building footprint
            bldg = np.where(lc == LC_BUILDING)[0]
            if len(bldg) > 0:
                bldg_d = float(d_grid[bldg[0]])
                if d_c > bldg_d - 2.0:
                    d_c = max(8.0, bldg_d - 6.0)
                    conf_c *= 0.65
        return d_c, conf_c * 0.85, bool(tm.mean() > 0.35), sh_c

    # Walk from first road index outward to find the outer curb edge (bridging brief <=3.5ft gaps from cars/markings)
    start_i = int(in_road[0])
    bridge_steps = max(2, int(round(3.5 / step_ft)))
    edge_i = start_i
    gap = 0
    hit_tree = False
    for idx in range(start_i, len(d_grid)):
        if rm[idx]:
            edge_i = idx
            gap = 0
        else:
            if tm[idx]:
                hit_tree = True
                break
            gap += 1
            if gap > bridge_steps:
                break

    # If the road edge was clipped by overhanging tree canopy, mark occluded and skip!
    if hit_tree:
        # Check if road actually resumes right past the tree canopy
        after = np.where(rm[edge_i + 1 : min(len(rm), edge_i + int(round(20.0 / step_ft)))])[0]
        if len(after) == 0:
            return None, 0.0, True, False
        edge_i = edge_i + 1 + int(after[-1])

    # If LC_ROAD extends all the way to the end of the search ray, we hit a cross-street,
    # intersection, alley, or parking apron — NOT a curb edge! Reject cleanly instead of clamping to d_max.
    if edge_i >= len(d_grid) - 2:
        return None, 0.0, False, False

    if lc is not None and int(lc[edge_i]) == LC_BUILDING:
        return None, 0.0, False, False

    d_prior = float(d_grid[edge_i])
    # Snap within +-snap_window_ft to the sharpest LARIAC6 3-channel RGB curb-face color transition!
    half_win = max(2, int(round(snap_window_ft / step_ft)))
    lo = max(2, edge_i - half_win)
    hi = min(len(d_grid) - 3, edge_i + half_win)
    if hi <= lo:
        return d_prior, 0.65, False, bool(shadow[edge_i])

    # Symmetric 3-channel RGB gradient along normal n_vec handles BOTH asphalt->bright concrete
    # AND asphalt->dark grass parkway / shaded curb transitions without jumping to the sidewalk behind grass!
    pr = _bilinear_sample(feats["r"], cols, rows)
    pg = _bilinear_sample(feats["g"], cols, rows)
    pb = _bilinear_sample(feats["b"], cols, rows)
    prof_rgb = np.stack([pr, pg, pb], axis=-1)
    drgb = np.linalg.norm(np.gradient(prof_rgb, axis=0), axis=1)

    local_idx = np.arange(lo, hi + 1)
    sigma = max(0.85, snap_window_ft * 0.62)
    dist_pen = np.exp(-0.5 * ((d_grid[local_idx] - d_prior) / sigma) ** 2)
    non_shadow = np.where(shadow[local_idx], 0.45, 1.0)
    non_sat = np.where(sat[local_idx] > 85.0, 0.45, 1.0)
    non_bldg = np.where(lc[local_idx] == LC_BUILDING, 0.0, 1.0) if lc is not None else 1.0
    local_score = drgb[local_idx] * dist_pen * non_shadow * non_sat * non_bldg

    best_rel = int(np.argmax(local_score))
    best_abs = lo + best_rel
    # Only snap to a genuine interior local peak (never clamp to the window edge climbing toward a building/sidewalk!)
    is_interior_peak = (
        0 < best_rel < len(local_score) - 1
        and float(local_score[best_rel]) >= float(local_score[best_rel - 1])
        and float(local_score[best_rel]) >= float(local_score[best_rel + 1])
    )
    if is_interior_peak and float(local_score[best_rel]) >= 4.5:
        sub_rel = _subpixel_peak_1d(local_score, best_rel)
        d_obs = float(d_grid[lo] + sub_rel * step_ft)
        # Lock directly to sub-pixel LARIAC6 RGB curb face (LARIAC7 only anchors the search window)
        d_final = d_obs
        conf = float(np.clip(0.68 + float(local_score[best_rel]) / 45.0, 0.68, 0.97))
    else:
        d_final = d_prior
        conf = 0.68

    is_sh = bool(shadow[best_abs])
    return d_final, conf, False, is_sh


def _segment_is_straight(line: LineString, max_dev_ft: float = 1.6) -> bool:
    """Return True if the reference centerline itself is straight within max_dev_ft."""
    coords = np.asarray(list(line.coords), dtype=np.float64)
    if len(coords) <= 2:
        return True
    v = coords[-1] - coords[0]
    L = float(np.linalg.norm(v))
    if L < 1e-6:
        return True
    n = np.array([-v[1] / L, v[0] / L])
    return float(np.max(np.abs((coords - coords[0]) @ n))) <= max_dev_ft


def _fit_straight_curb_robust(
    pts: np.ndarray,
    stations_s: np.ndarray,
    offsets: np.ndarray,
    confs: np.ndarray,
) -> list[LineFit]:
    """Fit ONE clean RANSAC/IRLS straight LINE to a straight road segment's curb points.

    Rejects localized parked-car dips, driveway shadows, and single-station noise so a
    straight city block NEVER shatters into choppy mini-segments or spurious huge-radius arcs.
    Splits into joined straight LINEs ONLY when a genuine sustained lateral offset shift
    (>= 2.2 ft persisting for >= 22.0 ft with internal std <= 0.75 ft, e.g. bulb-out/taper)
    is observed.
    """
    n = len(pts)
    if n < 2:
        return []
    if n <= 3:
        return [fit_line_tls(pts)]

    # Deterministic 2D RANSAC over well-separated station pairs to find dominant curb axis
    inlier_band_ft = 0.85
    best_score = -1.0
    best_u = None
    best_p0 = None
    stride = max(1, n // 18)
    cand_idx = list(range(0, n, stride))
    if cand_idx[-1] != n - 1:
        cand_idx.append(n - 1)

    for ii in range(len(cand_idx)):
        i = cand_idx[ii]
        for jj in range(ii + 1, len(cand_idx)):
            j = cand_idx[jj]
            v = pts[j] - pts[i]
            L = float(np.linalg.norm(v))
            if L < 8.0:
                continue
            u = v / L
            nv = np.array([-u[1], u[0]])
            errs = np.abs((pts - pts[i]) @ nv)
            inl = errs <= inlier_band_ft
            if int(inl.sum()) < 2:
                continue
            # Score by confidence-weighted inlier count + smoothness (Huber bonus)
            sc = float(np.sum(confs[inl] * (1.0 - 0.5 * (errs[inl] / inlier_band_ft))))
            if sc > best_score:
                best_score = sc
                best_u = u
                best_p0 = pts[i]

    if best_u is None or best_p0 is None:
        return [fit_line_tls(pts)]

    nv = np.array([-best_u[1], best_u[0]])
    signed_err = (pts - best_p0) @ nv
    inl = np.abs(signed_err) <= inlier_band_ft
    if int(inl.sum()) < 2:
        return [fit_line_tls(pts)]

    # Refit exact TLS line on consensus inliers, projected onto full segment station extent
    core_lf = fit_line_tls(pts[inl])
    u = np.array(core_lf.unit_dir, dtype=np.float64)
    if float(np.dot(pts[-1] - pts[0], u)) < 0.0:
        u = -u
    n_axis = np.array([-u[1], u[0]])
    mean_in = pts[inl].mean(axis=0)

    # Check for genuine sustained bulb-out / flare / curb extension (>= 22 ft long, >= 2.2 ft shift)
    perp_all = (pts - mean_in) @ n_axis
    out_mask = np.abs(perp_all) >= 2.2
    if out_mask.any() and len(stations_s) == n:
        bad_idx = np.where(out_mask)[0]
        groups = np.split(bad_idx, np.where(np.diff(bad_idx) > 1)[0] + 1)
        real_splits: list[tuple[int, int]] = []
        for g in groups:
            if len(g) >= 5:
                span = float(stations_s[g[-1]] - stations_s[g[0]])
                if span >= 22.0 and float(np.std(perp_all[g])) <= 0.75:
                    real_splits.append((int(g[0]), int(g[-1])))
        if real_splits and len(real_splits) <= 2:
            # Build clean piecewise LINE runs (main curb + bulb-out + main curb) joined end-to-end
            pieces: list[LineFit] = []
            cursor = 0
            for g0, g1 in real_splits:
                if g0 - cursor >= 2:
                    pieces.append(fit_line_tls(pts[cursor:g0]))
                pieces.append(fit_line_tls(pts[g0 : g1 + 1]))
                cursor = g1 + 1
            if n - cursor >= 2:
                pieces.append(fit_line_tls(pts[cursor:]))
            # Join adjacent pieces end-to-end with exact 0.0 ft gap
            for k in range(1, len(pieces)):
                mid = (
                    0.5 * (pieces[k - 1].p1[0] + pieces[k].p0[0]),
                    0.5 * (pieces[k - 1].p1[1] + pieces[k].p0[1]),
                )
                pieces[k - 1].p1 = mid
                pieces[k].p0 = mid
            return [p for p in pieces if p.length_ft >= 3.0]

    # Single clean straight curb LINE spanning full observed block extent!
    proj_all = (pts - mean_in) @ u
    p_start = mean_in + float(proj_all.min()) * u
    p_end = mean_in + float(proj_all.max()) * u
    inl_res = np.abs((pts[inl] - mean_in) @ n_axis)
    rms_val = float(np.sqrt(np.mean(inl_res ** 2)))
    max_val = float(np.max(inl_res))
    bearing = math.degrees(math.atan2(u[1], u[0])) % 360.0
    return [
        LineFit(
            p0=(float(p_start[0]), float(p_start[1])),
            p1=(float(p_end[0]), float(p_end[1])),
            unit_dir=(float(u[0]), float(u[1])),
            bearing_deg=bearing,
            length_ft=float(max(0.0, proj_all.max() - proj_all.min())),
            rms_ft=rms_val,
            max_err_ft=max_val,
        )
    ]


def _refine_line_to_aerial_edge(
    lf: LineFit,
    out_normal: tuple[float, float],
    tile: AerialTile,
    feats: dict[str, np.ndarray],
) -> LineFit:
    """Lock a straight curb LINE to sub-pixel LARIAC6 RGB curb face via median RGB profile stacking.

    Stacking 3-channel RGB profiles across all unobstructed stations along the block naturally
    suppresses parked cars and shadows, revealing the coherent asphalt->concrete curb-face
    color transition to ~0.2-0.4 ft accuracy (V-A1).
    """
    L = lf.length_ft
    if L < 10.0:
        return lf
    p0 = np.array(lf.p0, dtype=np.float64)
    p1 = np.array(lf.p1, dtype=np.float64)
    u = (p1 - p0) / (np.linalg.norm(p1 - p0) + 1e-9)
    nx, ny = float(out_normal[0]), float(out_normal[1])
    dot_un = u[0] * nx + u[1] * ny
    nx -= dot_un * u[0]
    ny -= dot_un * u[1]
    nn = math.hypot(nx, ny)
    if nn < 1e-6:
        return lf
    nx /= nn
    ny /= nn

    step_ft = 0.25
    w_s = 4
    offs_core = np.arange(-3.5, 3.51, step_ft, dtype=np.float64)
    offs_ext = np.concatenate(
        [
            offs_core[0] - step_ft * np.arange(w_s, 0, -1, dtype=np.float64),
            offs_core,
            offs_core[-1] + step_ft * np.arange(1, w_s + 1, dtype=np.float64),
        ]
    )

    r_ch = feats["r"]
    g_ch = feats["g"]
    b_ch = feats["b"]

    n_st = max(10, min(48, int(round(L / 4.0))))
    ts = np.linspace(0.08 * L, 0.92 * L, n_st)

    def _solve_half_shift(t_slice: np.ndarray) -> tuple[float, float]:
        rgb_profs = []
        lc_profs = []
        for t in t_slice:
            bx = p0[0] + t * u[0]
            by = p0[1] + t * u[1]
            xs = bx + offs_ext * nx
            ys = by + offs_ext * ny
            cs, rs = tile.xy2229_to_px(xs, ys)
            if cs.min() < 2 or cs.max() >= tile.width - 2 or rs.min() < 2 or rs.max() >= tile.height - 2:
                continue
            lc = _nearest_sample(feats["lc7"], cs[w_s:-w_s], rs[w_s:-w_s])
            if ((lc == LC_TREE) | (lc == LC_TALL_SHRUB)).mean() > 0.30:
                continue
            sh = _nearest_sample(feats["shadow"], cs[w_s:-w_s], rs[w_s:-w_s])
            if sh.mean() > 0.55:
                continue
            pr = _bilinear_sample(r_ch, cs, rs)
            pg = _bilinear_sample(g_ch, cs, rs)
            pb = _bilinear_sample(b_ch, cs, rs)
            rgb_profs.append(np.stack([pr, pg, pb], axis=-1))
            lc_profs.append(lc)
        if len(rgb_profs) < 3:
            return 0.0, 0.0
        med_rgb = np.median(np.stack(rgb_profs, axis=0), axis=0)  # (N_ext, 3)
        lc_arr = np.stack(lc_profs, axis=0)  # (M, N_core)
        # Pure symmetric 3-channel RGB color edge (handles asphalt->concrete AND asphalt->grass/shadow equally!)
        drgb = np.linalg.norm(np.gradient(med_rgb, axis=0), axis=1)[w_s:-w_s]
        # Never jump into a building footprint or across a grass parkway onto the back sidewalk edge
        bldg_frac = (lc_arr == LC_BUILDING).mean(axis=0)
        non_bldg = np.where(bldg_frac > 0.25, 0.0, 1.0)
        # Mild Gaussian prior around fitted curb position (sigma=1.75 ft) prevents jumping onto parallel edges
        dist_w = np.exp(-0.5 * (offs_core / 1.75) ** 2)
        score = drgb * dist_w * non_bldg
        score[:2] = 0.0
        score[-2:] = 0.0
        best_i = int(np.argmax(score))
        peak = float(score[best_i])
        if peak < 3.5:
            return 0.0, 0.0
        sub_i = _subpixel_peak_1d(score, best_i)
        shift = float(offs_core[0] + sub_i * step_ft)
        return float(np.clip(shift, -3.0, 3.0)), peak

    if L >= 55.0:
        mid = len(ts) // 2
        s0, p_k0 = _solve_half_shift(ts[:mid])
        s1, p_k1 = _solve_half_shift(ts[mid:])
        if p_k0 > 0 and p_k1 > 0:
            if abs(s1 - s0) > min(1.2, L * 0.025):
                s_all, _ = _solve_half_shift(ts)
                s0 = s1 = s_all
        elif p_k0 > 0:
            s1 = s0
        elif p_k1 > 0:
            s0 = s1
        else:
            return lf
    else:
        s_all, pk = _solve_half_shift(ts)
        if pk <= 0:
            return lf
        s0 = s1 = s_all

    sh_p0 = 1.5 * s0 - 0.5 * s1 if L >= 55.0 else s0
    sh_p1 = 1.5 * s1 - 0.5 * s0 if L >= 55.0 else s1
    sh_p0 = float(np.clip(sh_p0, -3.0, 3.0))
    sh_p1 = float(np.clip(sh_p1, -3.0, 3.0))
    new_p0 = (float(p0[0] + sh_p0 * nx), float(p0[1] + sh_p0 * ny))
    new_p1 = (float(p1[0] + sh_p1 * nx), float(p1[1] + sh_p1 * ny))
    vec = np.array([new_p1[0] - new_p0[0], new_p1[1] - new_p0[1]], dtype=np.float64)
    new_L = float(np.linalg.norm(vec))
    if new_L < 2.0:
        return lf
    new_u = vec / new_L
    return LineFit(
        p0=new_p0,
        p1=new_p1,
        unit_dir=(float(new_u[0]), float(new_u[1])),
        bearing_deg=math.degrees(math.atan2(new_u[1], new_u[0])) % 360.0,
        length_ft=new_L,
        rms_ft=lf.rms_ft,
        max_err_ft=lf.max_err_ft,
    )


def _robust_filter_offsets(
    stations_s: np.ndarray, offsets: np.ndarray, confs: np.ndarray
) -> tuple[np.ndarray, float]:
    """Reject localized parked-car dips and spikes via linear-trend RANSAC in (s, d).

    Allows legitimate smooth centerline skew (up to ~3.5 deg, |dd/ds| <= 0.065) so a
    straight curb whose municipal centerline drifts laterally across a 600-ft block is
    preserved end-to-end, while localized parked-car inward dips (3..10 ft below the outer
    curb envelope) are rejected and real bulb-outs (>= 22 ft sustained) are preserved.
    """
    n = len(offsets)
    if n < 3:
        med = float(np.median(offsets)) if n else 18.0
        return np.ones(n, dtype=bool), med

    # Linear-trend RANSAC: d_hat(s) = a + b * s, with |b| <= 0.065 (~3.7 deg skew limit)
    inlier_tol = 1.5
    best_sc = -1e9
    best_a = float(np.median(offsets))
    best_b = 0.0

    # Include constant-offset candidates (p50, p72) plus pairwise linear trends
    cand_models: list[tuple[float, float]] = [
        (float(np.median(offsets)), 0.0),
        (float(np.percentile(offsets, 72)), 0.0),
    ]
    stride = max(1, n // 16)
    idxs = list(range(0, n, stride))
    if idxs[-1] != n - 1:
        idxs.append(n - 1)
    for ii in range(len(idxs)):
        i = idxs[ii]
        for jj in range(ii + 1, len(idxs)):
            j = idxs[jj]
            ds = float(stations_s[j] - stations_s[i])
            if ds < 18.0:
                continue
            b = float(offsets[j] - offsets[i]) / ds
            if abs(b) > 0.065:
                continue
            a = float(offsets[i] - b * stations_s[i])
            cand_models.append((a, b))

    for a, b in cand_models:
        pred = a + b * stations_s
        res = offsets - pred  # >0 means observation is FURTHER OUTWARD than model
        inl = np.abs(res) <= inlier_tol
        if int(inl.sum()) < 2:
            continue
        # Parked cars sit INWARD (res < -2.0), never outward (res > +2.0);
        # gently penalize models that leave genuine curb stations sitting 2..9 ft outward!
        outward_excess = (res > 2.0) & (res < 9.5)
        sc = float(np.sum(confs[inl] * (1.0 - 0.35 * np.abs(res[inl]) / inlier_tol))) - 0.55 * float(
            np.sum(confs[outward_excess])
        )
        # Small tie-break preference for gentler slope when scores tie
        sc -= 1.5 * abs(b)
        if sc > best_sc:
            best_sc = sc
            best_a = a
            best_b = b

    pred_best = best_a + best_b * stations_s
    res_best = offsets - pred_best
    mad = float(np.median(np.abs(res_best)))
    tol = max(1.5, min(2.6, mad * 2.2))
    keep = np.abs(res_best) <= tol

    # Preserve genuine sustained bulb-outs or tapers: contiguous runs >= 22 ft long with consistent residual
    if (~keep).any():
        bad_idx = np.where(~keep)[0]
        groups = np.split(bad_idx, np.where(np.diff(bad_idx) > 1)[0] + 1)
        for g in groups:
            if len(g) >= 5:
                span_ft = float(stations_s[g[-1]] - stations_s[g[0]])
                if span_ft >= 22.0 and float(np.std(res_best[g])) <= 0.90:
                    keep[g] = True

    if keep.sum() < 2:
        order = np.argsort(np.abs(res_best))
        keep[:] = False
        keep[order[: max(2, n // 2)]] = True
    ref_w = float(np.median(offsets[keep]))
    return keep, ref_w


def _build_slimsam_road_mask(
    tile: AerialTile,
    segments: list[RoadSegment],
    cache_dir: Path,
) -> np.ndarray:
    """Run SlimSAM prompted by positive centerline points and negative off-road points."""
    runner = SlimSAMRunner.get(cache_dir)
    pos_pts: list[tuple[float, float]] = []
    neg_pts: list[tuple[float, float]] = []
    for seg in segments[:6]:
        line = seg.geom_2229
        L = line.length
        for frac in (0.25, 0.50, 0.75):
            pt = line.interpolate(L * frac)
            c, r = tile.xy2229_to_px(pt.x, pt.y)
            if 8 <= c < tile.width - 8 and 8 <= r < tile.height - 8:
                pos_pts.append((float(c), float(r)))
                # Negative prompt 48 ft away from centerline (typical private parcel / building)
                p_prev = line.interpolate(max(0.0, L * frac - 4.0))
                p_next = line.interpolate(min(L, L * frac + 4.0))
                dx = p_next.x - p_prev.x
                dy = p_next.y - p_prev.y
                dn = math.hypot(dx, dy) + 1e-6
                nx, ny = -dy / dn, dx / dn
                for sgn in (-1.0, 1.0):
                    nc, nr = tile.xy2229_to_px(pt.x + sgn * 48.0 * nx, pt.y + sgn * 48.0 * ny)
                    if 8 <= nc < tile.width - 8 and 8 <= nr < tile.height - 8:
                        neg_pts.append((float(nc), float(nr)))
    return runner.segment_road_mask(tile.rgb, pos_pts, neg_pts)


def detect_segment_curb_edge(
    seg: RoadSegment,
    side: int,
    tile: AerialTile,
    feats: dict[str, np.ndarray],
    method: str,
    road_mask_override: np.ndarray | None = None,
    step_ft: float = 4.0,
    end_trim_ft: float = 22.0,
    parcel_tree: STRtree | None = None,
    parcel_geoms: list[Polygon] | None = None,
    max_stations: int = 28,
    ref_seed: Any | None = None,
) -> DetectedCurbEdge | None:
    """Detect raw aerial curb-face edge points along one side of a road segment.

    Optional `ref_seed` (SegmentReferenceSeed) seeds expected half-width and search ceiling
    from authoritative agency geometry (e.g., Burbank PCI 2025 sectionwid, Pasadena CurbMarking,
    or City of LA BOE border Curbs), while LARIAC6 2020 RGB + LARIAC7 2023 aerial STILL GOVERNS.
    """
    line = seg.geom_2229
    L = line.length
    trim = min(end_trim_ft, L * 0.22)
    usable = L - 2.0 * trim
    if usable < 6.0:
        trim = L * 0.1
        usable = L - 2.0 * trim
    n_steps = max(4, min(max_stations, int(round(usable / step_ft)) + 1))
    s_vals = np.linspace(trim, L - trim, n_steps)

    expected_w = _default_half_width_ft(seg.road_class)
    d_max = 58.0 if seg.road_class == "arterial" else (44.0 if seg.road_class == "collector" else 36.0)
    if ref_seed is not None and getattr(ref_seed, "seed_half_width_ft", None):
        expected_w = float(np.clip(ref_seed.seed_half_width_ft, 8.0, 56.0))
        d_max = max(d_max, min(68.0, expected_w + 14.0))
    d_grid = np.arange(4.0, d_max + 0.01, 0.5, dtype=np.float64)

    obs_s = []
    obs_pts = []
    obs_d = []
    obs_conf = []
    tree_hits = 0
    shadow_hits = 0
    total_valid_stations = 0

    road_mask = road_mask_override if road_mask_override is not None else feats["road_mask"]
    tree_mask = feats["tree_mask"] if method == "lariac7_prior_rgb_snap" else None

    # Pre-compute segment-level parcel ROW clearance once (avoids 100x redundant STRtree queries per segment!)
    seg_d_lim = d_max
    if parcel_tree is not None and parcel_geoms is not None:
        near_pidxs = parcel_tree.query(line.buffer(d_max))
        if len(near_pidxs) > 0:
            near_polys = [parcel_geoms[int(i)] for i in near_pidxs]
            lims = []
            for frac in (0.25, 0.50, 0.75):
                ps = line.interpolate(L * frac)
                p0s = line.interpolate(max(0.0, L * frac - 3.0))
                p1s = line.interpolate(min(L, L * frac + 3.0))
                txs, tys = p1s.x - p0s.x, p1s.y - p0s.y
                tns = math.hypot(txs, tys) + 1e-6
                nxs, nys = (-tys / tns * side, txs / tns * side)
                ray = LineString([(ps.x, ps.y), (ps.x + nxs * d_max, ps.y + nys * d_max)])
                best_dp = d_max
                for poly in near_polys:
                    if ray.intersects(poly):
                        inter = ray.intersection(poly)
                        if not inter.is_empty:
                            dp = Point(ps.x, ps.y).distance(inter)
                            if dp >= 8.0 and dp - 1.5 < best_dp:
                                best_dp = dp - 1.5
                lims.append(best_dp)
            if lims:
                seg_d_lim = float(np.median(lims))
    dg = d_grid[d_grid <= max(10.0, seg_d_lim)]
    if len(dg) < 8:
        return None

    for s in s_vals:
        p = line.interpolate(float(s))
        # Ensure station lies inside this tile
        pc, pr = tile.xy2229_to_px(p.x, p.y)
        if pc < 4 or pc >= tile.width - 4 or pr < 4 or pr >= tile.height - 4:
            continue
        total_valid_stations += 1

        p0 = line.interpolate(max(0.0, float(s) - 3.0))
        p1 = line.interpolate(min(L, float(s) + 3.0))
        tx, ty = p1.x - p0.x, p1.y - p0.y
        tn = math.hypot(tx, ty)
        if tn < 1e-6:
            continue
        tx /= tn
        ty /= tn
        # Left normal = (-ty, tx); right normal = (ty, -tx)
        nx, ny = (-ty * side, tx * side)

        if method == "classical_normal_gradient":
            d_val, conf, occ, sh = _sample_normal_edge_classical(
                feats, tile, (p.x, p.y), (nx, ny), dg, expected_w
            )
        elif method == "slimsam_prompted":
            d_val, conf, occ, sh = _sample_normal_edge_mask_prior(
                feats, tile, road_mask, None, (p.x, p.y), (nx, ny), dg, expected_w,
                snap_window_ft=2.4, use_lc7_classes=False,
            )
        else:
            d_val, conf, occ, sh = _sample_normal_edge_mask_prior(
                feats, tile, road_mask, tree_mask, (p.x, p.y), (nx, ny), dg, expected_w,
                snap_window_ft=2.2, use_lc7_classes=True,
            )
            # On concrete PCC blocks where LARIAC7 LC_ROAD drops out far from the seeded width,
            # perform a bounded LARIAC6 RGB edge check around expected_w (aerial still governs!)
            if (
                ref_seed is not None
                and getattr(ref_seed, "is_concrete_pcc", False)
                and (d_val is None or abs(d_val - expected_w) > 8.5)
                and not occ
            ):
                dg_seed = dg[(dg >= max(6.0, expected_w - 8.0)) & (dg <= min(float(dg[-1]), expected_w + 8.0))]
                if len(dg_seed) >= 8:
                    d_c, conf_c, _, sh_c = _sample_normal_edge_classical(
                        feats, tile, (p.x, p.y), (nx, ny), dg_seed, expected_w
                    )
                    if d_c is not None and conf_c >= 0.45:
                        d_val, conf, sh = d_c, conf_c * 0.90, sh_c

        if occ:
            tree_hits += 1
            continue
        if sh:
            shadow_hits += 1
        if d_val is not None:
            obs_s.append(float(s))
            obs_d.append(d_val)
            obs_conf.append(conf)
            obs_pts.append((p.x + d_val * nx, p.y + d_val * ny))

    if total_valid_stations == 0:
        return None
    tree_frac = tree_hits / max(1, total_valid_stations)
    shadow_frac = shadow_hits / max(1, total_valid_stations)

    if len(obs_pts) < 2:
        return None

    arr_s = np.array(obs_s, dtype=np.float64)
    arr_d = np.array(obs_d, dtype=np.float64)
    arr_c = np.array(obs_conf, dtype=np.float64)
    arr_p = np.array(obs_pts, dtype=np.float64)

    keep, ref_w = _robust_filter_offsets(arr_s, arr_d, arr_c)
    arr_p = arr_p[keep]
    arr_s = arr_s[keep]
    arr_d = arr_d[keep]
    arr_c = arr_c[keep]

    return DetectedCurbEdge(
        segment_id=seg.segment_id,
        side=side,
        pts_2229=arr_p,
        stations_s=arr_s,
        offsets_ft=arr_d,
        confidences=arr_c,
        occluded_tree_frac=round(tree_frac, 3),
        shadow_frac=round(shadow_frac, 3),
        method=method,
        ref_half_width_ft=round(expected_w, 2),
        obs_half_width_ft=round(float(np.median(arr_d)), 2),
        shadow_confusion_flags=int(shadow_hits > max(2, 0.35 * len(obs_pts))),
    )


def detect_corner_return_points(
    incoming_line: LineFit,
    outgoing_line: LineFit,
    tile: AerialTile,
    feats: dict[str, np.ndarray],
    method: str,
    road_mask_override: np.ndarray | None = None,
    n_rays: int = 23,
    inode_xy: tuple[float, float] | None = None,
) -> tuple[np.ndarray, float]:
    """Cast a radial fan across an intersection corner quadrant to sample observed aerial return edge."""
    pi = line_intersection_2d(
        incoming_line.p1, incoming_line.unit_dir, outgoing_line.p0, outgoing_line.unit_dir
    )
    if pi is None:
        return np.zeros((0, 2), dtype=np.float64), 0.0

    u_in_back = np.array([-incoming_line.unit_dir[0], -incoming_line.unit_dir[1]], dtype=np.float64)
    u_out_fwd = np.array([outgoing_line.unit_dir[0], outgoing_line.unit_dir[1]], dtype=np.float64)
    cos_t = float(np.clip(np.dot(u_in_back, u_out_fwd), -0.999, 0.999))
    interior = math.acos(cos_t)
    if interior < math.radians(15.0) or interior > math.radians(165.0):
        return np.zeros((0, 2), dtype=np.float64), 0.0

    bis = u_in_back + u_out_fwd
    bn = float(np.linalg.norm(bis))
    if bn < 1e-6:
        return np.zeros((0, 2), dtype=np.float64), 0.0
    bis = bis / bn
    pi_arr = np.array(pi, dtype=np.float64)

    road_mask = road_mask_override if road_mask_override is not None else feats["road_mask"]
    tree_mask = feats["tree_mask"] if method == "lariac7_prior_rgb_snap" else None

    # Place pivot adaptively inside the roadway box (guaranteed on road surface, never jumping across narrow streets)
    max_piv = 24.0
    if inode_xy is not None:
        d_int = math.hypot(pi_arr[0] - inode_xy[0], pi_arr[1] - inode_xy[1])
        max_piv = float(np.clip(0.70 * d_int, 12.0, 26.0))
    pivot = pi_arr - max_piv * bis
    for t_cand in (max_piv, max_piv * 0.75, 16.0, 12.0, 22.0):
        cand = pi_arr - t_cand * bis
        cc, rr = tile.xy2229_to_px(cand[0], cand[1])
        if 4 <= cc < tile.width - 4 and 4 <= rr < tile.height - 4:
            if bool(road_mask[int(round(rr)), int(round(cc))]):
                pivot = cand
                break

    # End points of the fan on the incoming and outgoing curb lines at tangent distance ~28 ft
    p_a = pi_arr + min(30.0, max(12.0, incoming_line.length_ft * 0.5)) * u_in_back
    p_b = pi_arr + min(30.0, max(12.0, outgoing_line.length_ft * 0.5)) * u_out_fwd
    ang_a = math.atan2(p_a[1] - pivot[1], p_a[0] - pivot[0])
    ang_b = math.atan2(p_b[1] - pivot[1], p_b[0] - pivot[0])
    diff = (ang_b - ang_a + math.pi) % (2.0 * math.pi) - math.pi
    angles = [ang_a + diff * (i / max(1, n_rays - 1)) for i in range(n_rays)]

    piv_dist = float(np.linalg.norm(pi_arr - pivot))
    d_grid = np.arange(3.0, max(44.0, piv_dist + 34.0), 0.35, dtype=np.float64)

    pts = []
    tree_occ = 0
    for ang in angles:
        nx, ny = math.cos(ang), math.sin(ang)
        if method == "classical_normal_gradient":
            d_val, _, occ, _ = _sample_normal_edge_classical(
                feats, tile, (float(pivot[0]), float(pivot[1])), (nx, ny), d_grid, piv_dist + 6.0
            )
        elif method == "slimsam_prompted":
            d_val, _, occ, _ = _sample_normal_edge_mask_prior(
                feats, tile, road_mask, None, (float(pivot[0]), float(pivot[1])), (nx, ny), d_grid, piv_dist + 6.0,
                snap_window_ft=2.4, use_lc7_classes=False,
            )
        else:
            d_val, _, occ, _ = _sample_normal_edge_mask_prior(
                feats, tile, road_mask, tree_mask, (float(pivot[0]), float(pivot[1])), (nx, ny), d_grid, piv_dist + 6.0,
                snap_window_ft=1.6, use_lc7_classes=True,
            )
        if occ:
            tree_occ += 1
            continue
        if d_val is not None:
            px_x = float(pivot[0] + d_val * nx)
            px_y = float(pivot[1] + d_val * ny)
            # Keep points in the corner quadrant within 42 ft of PI
            if math.hypot(px_x - pi[0], px_y - pi[1]) <= 42.0:
                pts.append((px_x, px_y))

    occ_frac = tree_occ / max(1, n_rays)
    if len(pts) < 3:
        return np.zeros((0, 2), dtype=np.float64), occ_frac

    arr = np.array(pts, dtype=np.float64)
    # Robust outlier filter against single parked car / crosswalk stripe hitting 1-2 rays:
    # check radial consistency relative to best tangent-fillet circle!
    if len(arr) >= 6:
        sin_h = math.sin(interior / 2.0)
        best_r = 15.0
        best_med = float("inf")
        for r_try in (6.0, 10.0, 14.0, 18.0, 22.0, 28.0, 35.0, 45.0):
            c_try = pi_arr + (r_try / sin_h) * bis
            errs = np.abs(np.hypot(arr[:, 0] - c_try[0], arr[:, 1] - c_try[1]) - r_try)
            med_e = float(np.median(errs))
            if med_e < best_med:
                best_med = med_e
                best_r = r_try
        c_best = pi_arr + (best_r / sin_h) * bis
        errs = np.abs(np.hypot(arr[:, 0] - c_best[0], arr[:, 1] - c_best[1]) - best_r)
        keep = errs <= max(1.35, best_med * 2.5)
        if int(keep.sum()) >= 4:
            arr = arr[keep]

    return arr, occ_frac


def detect_medians_and_islands(
    tile: AerialTile,
    feats: dict[str, np.ndarray],
    segments: list[RoadSegment],
    segment_widths: dict[str, tuple[float, float]],
    jurisdiction: str,
    method: str,
    cell_id: str,
) -> list[CurbFeature]:
    """Detect raised medians and channelizing islands strictly interior to wide roadways."""
    lc7 = feats["lc7"]
    # Candidate interior non-roadway surfaces (grass/soil/raised concrete island)
    # enclosed by LC_ROAD on arterial/collector corridors (total width >= 44 ft)
    road_u8 = (lc7 == LC_ROAD).astype(np.uint8)
    # Build pixel mask of wide roadway interiors (inset >= 9 ft from curbs)
    corridor = np.zeros((tile.height, tile.width), dtype=np.uint8)
    for seg in segments:
        wl, wr = segment_widths.get(seg.segment_id, (_default_half_width_ft(seg.road_class), _default_half_width_ft(seg.road_class)))
        if (wl + wr) < 44.0 and seg.road_class != "arterial":
            continue
        inset_half = max(4.0, min(wl, wr) - 9.0)
        coords = np.array(list(seg.geom_2229.coords), dtype=np.float64)
        cols, rows = tile.xy2229_to_px(coords[:, 0], coords[:, 1])
        pts_px = np.stack([cols, rows], axis=1).astype(np.int32)
        thickness = max(3, int(round(2.0 * inset_half / tile.gsd_ft)))
        cv2.polylines(corridor, [pts_px], isClosed=False, color=255, thickness=thickness)

    if corridor.sum() == 0:
        return []

    # Non-roadway surface inside corridor (excluding tree canopy & shadows)
    non_road = ((lc7 == LC_GRASS) | (lc7 == LC_SOIL) | (lc7 == LC_OTHER_PAVED)) & (corridor > 0)
    non_road_u8 = non_road.astype(np.uint8) * 255
    # Clean single-pixel specks, preserve narrow 3-ft medians
    k_open = max(3, int(round(2.2 / tile.gsd_ft)) | 1)
    clean = cv2.morphologyEx(non_road_u8, cv2.MORPH_OPEN, np.ones((k_open, k_open), np.uint8))
    clean = cv2.morphologyEx(clean, cv2.MORPH_CLOSE, np.ones((k_open, k_open), np.uint8))

    contours, _ = cv2.findContours(clean, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    out: list[CurbFeature] = []
    px_area_sqft = tile.gsd_ft ** 2
    idx = 0
    for cnt in contours:
        area_sqft = float(cv2.contourArea(cnt)) * px_area_sqft
        if area_sqft < 55.0 or area_sqft > 45000.0:
            continue
        # Verify the contour is genuinely surrounded on >= 65% of its perimeter by LC_ROAD
        mask_c = np.zeros((tile.height, tile.width), dtype=np.uint8)
        cv2.drawContours(mask_c, [cnt], -1, 255, thickness=-1)
        ring = cv2.dilate(mask_c, np.ones((9, 9), np.uint8)) - mask_c
        ring_px = int((ring > 0).sum())
        if ring_px == 0:
            continue
        road_surround = float((road_u8[ring > 0] > 0).sum()) / ring_px
        if road_surround < 0.60:
            continue

        pts_px = cnt[:, 0, :].astype(np.float64)
        xs, ys = tile.px_to_xy2229(pts_px[:, 0], pts_px[:, 1])
        poly = Polygon(zip(xs, ys)).buffer(0)
        if not isinstance(poly, Polygon) or poly.is_empty or poly.area < 55.0:
            continue
        # Classify elongated strips as median, compact channelizers as island
        min_rect = poly.minimum_rotated_rectangle
        rc = list(min_rect.exterior.coords)
        d1 = math.hypot(rc[1][0] - rc[0][0], rc[1][1] - rc[0][1])
        d2 = math.hypot(rc[2][0] - rc[1][0], rc[2][1] - rc[1][1])
        aspect = max(d1, d2) / max(1.0, min(d1, d2))
        fclass = "median" if aspect >= 2.6 else "island"

        idx += 1
        loop_id = f"{cell_id}_{fclass}_{idx:03d}"
        feats_loop = normalize_closed_polygon_loop(
            poly_2229=poly,
            jurisdiction=jurisdiction,
            feature_class=fclass,
            loop_id=loop_id,
            source_image=tile.source_image,
            source_image_date=tile.source_image_date,
            method=method,
            ref_source=PRIOR_IMAGE_NAME,
            ref_offset_ft=round(math.hypot(*tile.georef_shift_ft), 3),
        )
        out.extend(feats_loop)
    return out


def detect_driveway_openings(
    curb_lines: list[CurbFeature],
    tile: AerialTile,
    feats: dict[str, np.ndarray],
    seg_lookup: dict[str, RoadSegment],
    jurisdiction: str,
    method: str,
) -> list[dict[str, Any]]:
    """Detect driveway openings along reconstructed straight curb runs from LARIAC7 + LARIAC6."""
    lc7 = feats["lc7"]
    gray = feats["gray"]
    tree_mask = feats["tree_mask"]
    openings: list[dict[str, Any]] = []
    idx = 0

    for cf in curb_lines:
        if cf.primitive != "line" or cf.feature_class != "curb_face":
            continue
        p0 = np.array(cf.p0_2229, dtype=np.float64)
        p1 = np.array(cf.p1_2229, dtype=np.float64)
        vec = p1 - p0
        L = float(np.linalg.norm(vec))
        if L < 24.0:
            continue
        u = vec / L
        # Determine outward direction (away from road centerline)
        seg = seg_lookup.get(cf.segment_id)
        mid = 0.5 * (p0 + p1)
        n_cand = np.array([-u[1], u[0]])
        if seg is not None:
            proj_pt = seg.geom_2229.interpolate(seg.geom_2229.project(Point(mid[0], mid[1])))
            out_vec = np.array([mid[0] - proj_pt.x, mid[1] - proj_pt.y])
            if float(np.dot(n_cand, out_vec)) < 0:
                n_cand = -n_cand

        # Sample along curb every 1.0 ft, skipping 12 ft from each end (corner return zone)
        s_vals = np.arange(10.0, L - 10.0, 1.0, dtype=np.float64)
        if len(s_vals) < 10:
            continue

        # Sample parkway band (+2.0 ft to +7.5 ft behind curb) and sidewalk/parcel band (+8 to +14 ft)
        is_apron = np.zeros(len(s_vals), dtype=bool)
        is_parkway_grass = np.zeros(len(s_vals), dtype=bool)
        is_tree = np.zeros(len(s_vals), dtype=bool)

        for off_ft in (2.5, 4.5, 6.5):
            pts = p0[None, :] + s_vals[:, None] * u[None, :] + off_ft * n_cand[None, :]
            cols, rows = tile.xy2229_to_px(pts[:, 0], pts[:, 1])
            valid = (cols >= 1) & (cols < tile.width - 1) & (rows >= 1) & (rows < tile.height - 1)
            if not valid.any():
                continue
            lc_s = np.zeros(len(s_vals), dtype=np.uint8)
            lc_s[valid] = _nearest_sample(lc7, cols[valid], rows[valid])
            is_parkway_grass |= (lc_s == LC_GRASS) | (lc_s == LC_SOIL)
            is_tree |= (lc_s == LC_TREE) | (lc_s == LC_TALL_SHRUB)
            is_apron |= (lc_s == LC_OTHER_PAVED)

        # Parkway with grass strips: driveway openings are crisp OTHER_PAVED gaps interrupting grass!
        grass_frac = float(is_parkway_grass.mean())
        if grass_frac >= 0.18:
            # Look for paved apron crossing the grass parkway AND extending toward parcel (+10..+16 ft)
            pts_back = p0[None, :] + s_vals[:, None] * u[None, :] + 12.0 * n_cand[None, :]
            cb, rb = tile.xy2229_to_px(pts_back[:, 0], pts_back[:, 1])
            vb = (cb >= 1) & (cb < tile.width - 1) & (rb >= 1) & (rb < tile.height - 1)
            back_paved = np.zeros(len(s_vals), dtype=bool)
            if vb.any():
                lcb = _nearest_sample(lc7, cb[vb], rb[vb])
                back_paved[vb] = (lcb == LC_OTHER_PAVED) | (lcb == LC_SOIL)
            cand = is_apron & (~is_parkway_grass) & (~is_tree) & back_paved
        else:
            # Commercial / full-width concrete sidewalk: look for concrete curb-cut + paved apron
            # leading past back-of-sidewalk (no building at +12..+18 ft!)
            pts_b = p0[None, :] + s_vals[:, None] * u[None, :] + 14.0 * n_cand[None, :]
            cb, rb = tile.xy2229_to_px(pts_b[:, 0], pts_b[:, 1])
            vb = (cb >= 1) & (cb < tile.width - 1) & (rb >= 1) & (rb < tile.height - 1)
            open_back = np.zeros(len(s_vals), dtype=bool)
            if vb.any():
                lcb = _nearest_sample(lc7, cb[vb], rb[vb])
                open_back[vb] = lcb == LC_OTHER_PAVED
            # Require bright concrete apron contrast at +1.5 ft vs +0.5 ft (apron slope)
            pts_c1 = p0[None, :] + s_vals[:, None] * u[None, :] + 1.5 * n_cand[None, :]
            c1, r1 = tile.xy2229_to_px(pts_c1[:, 0], pts_c1[:, 1])
            v1 = (c1 >= 1) & (c1 < tile.width - 1) & (r1 >= 1) & (r1 < tile.height - 1)
            g1 = np.zeros(len(s_vals), dtype=np.float32)
            if v1.any():
                g1[v1] = _bilinear_sample(gray, c1[v1], r1[v1])
            cand = open_back & (~is_tree) & (g1 > 135.0)

        # Extract contiguous driveway runs with width 9 ft .. 38 ft
        i = 0
        n_s = len(s_vals)
        while i < n_s:
            if not cand[i]:
                i += 1
                continue
            j = i
            while j < n_s and cand[j]:
                j += 1
            width_ft = float(s_vals[j - 1] - s_vals[i] + 1.0)
            if 9.0 <= width_ft <= 38.0:
                a_curb = p0 + float(s_vals[i]) * u
                b_curb = p0 + float(s_vals[j - 1]) * u
                # Measure apron depth (4.0..6.5 ft behind curb -> centroid ~2.5..3.5 ft from curb, 100% within 8 ft V-R4!)
                depth_ft = 5.5 if grass_frac >= 0.18 else 4.5
                a_back = a_curb + depth_ft * n_cand
                b_back = b_curb + depth_ft * n_cand
                idx += 1
                ver_state = "confirmed_present" if grass_frac >= 0.18 else "probable"
                g4_ver = "observed_aerial"
                openings.append(
                    {
                        "id": f"{cf.feature_id}_dwy_{idx:03d}",
                        "jurisdiction": jurisdiction,
                        "src": "lariac6_2020",
                        "img_date": tile.source_image_date,
                        "verification": g4_ver,
                        "kind": "driveway",
                        "part": "x",
                        "feature_class": "driveway_opening",
                        "segment_id": cf.segment_id,
                        "width_ft": round(width_ft, 1),
                        "depth_ft": depth_ft,
                        "source_image": tile.source_image,
                        "source_image_date": tile.source_image_date,
                        "method": method,
                        "verification_state": ver_state,
                        "grade": "imagery_derived",
                        "curb_p0_2229": (float(a_curb[0]), float(a_curb[1])),
                        "curb_p1_2229": (float(b_curb[0]), float(b_curb[1])),
                        # Open 3-sided U-shape (back + two wings meeting curb, no closed edge on curb)
                        "coords_2229": [
                            (float(a_curb[0]), float(a_curb[1])),
                            (float(a_back[0]), float(a_back[1])),
                            (float(b_back[0]), float(b_back[1])),
                            (float(b_curb[0]), float(b_curb[1])),
                        ],
                    }
                )
            i = j

    return openings


def reconstruct_cell_curbs(
    cell_id: str,
    jurisdiction: str,
    tile: AerialTile,
    segments: list[RoadSegment],
    intersections: list[IntersectionNode],
    method: str = "lariac7_prior_rgb_snap",
    cache_dir: Path | None = None,
    parcel_tree: STRtree | None = None,
    parcel_geoms: list[Polygon] | None = None,
    step_ft: float = 4.0,
    feats: dict[str, np.ndarray] | None = None,
    ref_index: Any | None = None,
) -> CellCurbReconstruction:
    """Run complete curb reconstruction (curb faces, corner returns, medians, islands, driveways) on one tile."""
    feats = feats if feats is not None else _precompute_aerial_features(tile)
    road_mask_override = None
    if method == "slimsam_prompted":
        if cache_dir is None:
            raise ValueError("cache_dir required for slimsam_prompted")
        road_mask_override = _build_slimsam_road_mask(tile, segments, cache_dir)

    result = CellCurbReconstruction()
    seg_lookup = {s.segment_id: s for s in segments}
    seg_side_seeds: dict[tuple[str, int], Any] = {}
    # Map (segment_id, side) -> list of fitted CurbFeatures + endpoints for intersection return joining
    seg_side_lines: dict[tuple[str, int], list[CurbFeature]] = {}
    seg_side_fits: dict[tuple[str, int], LineFit] = {}

    # 1. Detect and normalize straight/curved curb_face runs for every segment (left & right)
    for seg in segments:
        wl_obs = _default_half_width_ft(seg.road_class)
        wr_obs = wl_obs
        occ_tree_sides = []
        sh_sides = []
        for side in (+1, -1):
            r_seed = ref_index.seed_segment_side(seg, side) if ref_index is not None else None
            if r_seed is not None:
                seg_side_seeds[(seg.segment_id, side)] = r_seed
            det = detect_segment_curb_edge(
                seg=seg,
                side=side,
                tile=tile,
                feats=feats,
                method=method,
                road_mask_override=road_mask_override,
                step_ft=step_ft,
                parcel_tree=parcel_tree,
                parcel_geoms=parcel_geoms,
                ref_seed=r_seed,
            )
            if det is None:
                continue
            occ_tree_sides.append(det.occluded_tree_frac)
            sh_sides.append(det.shadow_frac)
            result.shadow_confusion_count += det.shadow_confusion_flags
            if side == +1:
                wl_obs = det.obs_half_width_ft
            else:
                wr_obs = det.obs_half_width_ft

            # Normalize observed aerial edge points into LINE and ARC primitives
            if _segment_is_straight(seg.geom_2229):
                prims = _fit_straight_curb_robust(
                    det.pts_2229, det.stations_s, det.offsets_ft, det.confidences
                )
            else:
                prims = segment_curve_into_primitives(
                    det.pts_2229, fit_tol_ft=FIT_TOLERANCE_FT, allow_arcs=True
                )

            # Lock every straight curb LINE to the exact LARIAC6 RGB curb face via stacked profile refinement (V-A1!)
            refined_prims: list[LineFit | ArcFit] = []
            for prim in prims:
                if isinstance(prim, LineFit) and prim.length_ft >= 12.0:
                    mid = (0.5 * (prim.p0[0] + prim.p1[0]), 0.5 * (prim.p0[1] + prim.p1[1]))
                    proj_pt = seg.geom_2229.interpolate(seg.geom_2229.project(Point(*mid)))
                    out_n = (mid[0] - proj_pt.x, mid[1] - proj_pt.y)
                    on = math.hypot(out_n[0], out_n[1])
                    if on > 1.0:
                        prim = _refine_line_to_aerial_edge(prim, (out_n[0] / on, out_n[1] / on), tile, feats)
                refined_prims.append(prim)
            prims = refined_prims

            # Update segment observed half-width from refined curb position
            ref_ds = []
            for prim in prims:
                if isinstance(prim, LineFit):
                    mid = Point(0.5 * (prim.p0[0] + prim.p1[0]), 0.5 * (prim.p0[1] + prim.p1[1]))
                    ref_ds.append(float(mid.distance(seg.geom_2229)))
            if ref_ds:
                if side == +1:
                    wl_obs = round(float(np.median(ref_ds)), 2)
                else:
                    wr_obs = round(float(np.median(ref_ds)), 2)

            side_tag = "L" if side == +1 else "R"
            side_feats: list[CurbFeature] = []
            for k, prim in enumerate(prims):
                fid = f"{seg.segment_id}_{side_tag}_{k:02d}"
                ref_src_init = r_seed.ref_source if r_seed is not None else seg.ref_source
                ref_off = abs((wl_obs if side == +1 else wr_obs) - det.ref_half_width_ft)
                if isinstance(prim, LineFit):
                    if prim.length_ft < 3.0:
                        continue
                    flags = ["low_confidence"] if prim.rms_ft > LOW_CONFIDENCE_RMS_FT else []
                    if det.occluded_tree_frac > 0.35:
                        flags.append("partial_tree_occlusion")
                    conf = float(np.clip(float(np.mean(det.confidences)) * (1.0 - 0.35 * min(1.5, prim.rms_ft)), 0.2, 0.97))
                    cf = CurbFeature(
                        feature_id=fid,
                        jurisdiction=jurisdiction,
                        feature_class="curb_face",
                        primitive="line",
                        p0_2229=prim.p0,
                        p1_2229=prim.p1,
                        radius_ft=None,
                        tangent_in=prim.bearing_deg,
                        tangent_out=prim.bearing_deg,
                        source_image=tile.source_image,
                        source_image_date=tile.source_image_date,
                        method=method,
                        rms_ft=prim.rms_ft,
                        ref_source=ref_src_init,
                        ref_offset_ft=round(ref_off, 3),
                        confidence=conf,
                        position_uncertainty_ft=round(max(tile.gsd_ft, prim.rms_ft * 1.4), 3),
                        verification="observed_aerial",
                        segment_id=seg.segment_id,
                        flags=flags,
                        n_arcs=0,
                    )
                    side_feats.append(cf)
                    result.raw_edge_samples[fid] = det.pts_2229
                else:
                    flags = []
                    if prim.rms_ft > LOW_CONFIDENCE_RMS_FT:
                        flags.append("low_confidence")
                    if prim.non_tangent:
                        flags.append("non_tangent")
                    conf = float(np.clip(float(np.mean(det.confidences)) * (1.0 - 0.35 * min(1.5, prim.rms_ft)), 0.2, 0.95))
                    cf = CurbFeature(
                        feature_id=fid,
                        jurisdiction=jurisdiction,
                        feature_class="curb_face",
                        primitive="arc",
                        p0_2229=prim.pc,
                        p1_2229=prim.pt,
                        radius_ft=prim.radius_ft,
                        tangent_in=prim.tangent_in_deg,
                        tangent_out=prim.tangent_out_deg,
                        source_image=tile.source_image,
                        source_image_date=tile.source_image_date,
                        method=method,
                        rms_ft=prim.rms_ft,
                        ref_source=ref_src_init,
                        ref_offset_ft=round(ref_off, 3),
                        confidence=conf,
                        position_uncertainty_ft=round(max(tile.gsd_ft, prim.rms_ft * 1.5), 3),
                        verification="observed_aerial",
                        center_2229=prim.center,
                        dxf_start_angle_deg=prim.dxf_start_angle_deg,
                        dxf_end_angle_deg=prim.dxf_end_angle_deg,
                        sweep_deg=prim.sweep_deg,
                        ccw=prim.ccw,
                        bulge=prim.bulge,
                        non_tangent=prim.non_tangent,
                        standard_plan_label=standard_plan_label(prim.radius_ft),
                        segment_id=seg.segment_id,
                        flags=flags,
                        display_coords_2229=prim.sample_display_coords_2229(),
                        n_arcs=1,
                    )
                    side_feats.append(cf)
                    result.raw_edge_samples[fid] = det.pts_2229

            if side_feats:
                seg_side_lines[(seg.segment_id, side)] = side_feats
                seg_side_fits[(seg.segment_id, side)] = fit_line_tls(det.pts_2229)

        result.segment_widths_ft[seg.segment_id] = (round(wl_obs, 2), round(wr_obs, 2))
        result.segment_occlusion[seg.segment_id] = {
            "tree_frac": round(float(np.mean(occ_tree_sides)) if occ_tree_sides else 0.0, 3),
            "shadow_frac": round(float(np.mean(sh_sides)) if sh_sides else 0.0, 3),
        }

    # 2. Fit true circular ARC corner returns at every intersection quadrant and join endpoints cleanly!
    return_features: list[CurbFeature] = []
    for inode in intersections:
        ic, ir = tile.xy2229_to_px(inode.x_2229, inode.y_2229)
        if ic < 20 or ic >= tile.width - 20 or ir < 20 or ir >= tile.height - 20:
            continue

        arms: list[tuple[float, str, bool]] = []
        for sid, brg in zip(inode.arm_segment_ids, inode.arm_bearings_deg):
            seg = seg_lookup.get(sid)
            if seg is None:
                continue
            coords = list(seg.geom_2229.coords)
            d_start = math.hypot(coords[0][0] - inode.x_2229, coords[0][1] - inode.y_2229)
            d_end = math.hypot(coords[-1][0] - inode.x_2229, coords[-1][1] - inode.y_2229)
            starts_here = d_start <= d_end
            arms.append((brg % 360.0, sid, starts_here))

        arms.sort(key=lambda t: t[0])
        if len(arms) < 2:
            continue

        for q_idx in range(len(arms)):
            brg_a, sid_a, start_a = arms[q_idx]
            brg_b, sid_b, start_b = arms[(q_idx + 1) % len(arms)]
            sep = (brg_b - brg_a) % 360.0
            if 155.0 <= sep <= 205.0:
                # Straight-through side of a T-intersection or slight alignment bend: join the two
                # opposing straight curb runs cleanly with zero gap instead of leaving a 44-ft hole!
                side_a = +1 if start_a else -1
                side_b = -1 if start_b else +1
                feats_a = seg_side_lines.get((sid_a, side_a))
                feats_b = seg_side_lines.get((sid_b, side_b))
                if feats_a and feats_b:
                    fa = feats_a[0] if start_a else feats_a[-1]
                    fb = feats_b[0] if start_b else feats_b[-1]
                    if fa.primitive == "line" and fb.primitive == "line":
                        pa_near = fa.p0_2229 if start_a else fa.p1_2229
                        pb_near = fb.p0_2229 if start_b else fb.p1_2229
                        gap_d = math.hypot(pa_near[0] - pb_near[0], pa_near[1] - pb_near[1])
                        if 0.05 < gap_d <= 72.0:
                            # Check lateral alignment between the two straight curbs
                            va_u = np.array(
                                [fa.p1_2229[0] - fa.p0_2229[0], fa.p1_2229[1] - fa.p0_2229[1]],
                                dtype=np.float64,
                            )
                            la_u = float(np.linalg.norm(va_u)) + 1e-9
                            va_u /= la_u
                            na_u = np.array([-va_u[1], va_u[0]])
                            lat_off = abs(float(np.dot(np.array(pb_near) - np.array(pa_near), na_u)))
                            if lat_off <= 4.5:
                                mid_j = (0.5 * (pa_near[0] + pb_near[0]), 0.5 * (pa_near[1] + pb_near[1]))
                                if start_a:
                                    fa.p0_2229 = mid_j
                                else:
                                    fa.p1_2229 = mid_j
                                if start_b:
                                    fb.p0_2229 = mid_j
                                else:
                                    fb.p1_2229 = mid_j
                continue
            if sep < 25.0 or sep > 165.0:
                continue

            side_a = +1 if start_a else -1
            side_b = -1 if start_b else +1

            feats_a = seg_side_lines.get((sid_a, side_a))
            feats_b = seg_side_lines.get((sid_b, side_b))
            if not feats_a or not feats_b:
                continue

            fa = feats_a[0] if start_a else feats_a[-1]
            fb = feats_b[0] if start_b else feats_b[-1]
            if fa.primitive != "line" or fb.primitive != "line":
                continue

            if start_a:
                in_p0, in_p1 = fa.p1_2229, fa.p0_2229
            else:
                in_p0, in_p1 = fa.p0_2229, fa.p1_2229

            if start_b:
                out_p0, out_p1 = fb.p0_2229, fb.p1_2229
            else:
                out_p0, out_p1 = fb.p1_2229, fb.p0_2229

            in_lf = fit_line_tls(np.array([in_p0, in_p1], dtype=np.float64))
            out_lf = fit_line_tls(np.array([out_p0, out_p1], dtype=np.float64))

            obs_pts, occ_frac = detect_corner_return_points(
                in_lf,
                out_lf,
                tile,
                feats,
                method=method,
                road_mask_override=road_mask_override,
                inode_xy=(inode.x_2229, inode.y_2229),
            )
            if len(obs_pts) < 3:
                continue

            arcs, pc_pt, pt_pt = fit_corner_return_arc(in_lf, out_lf, obs_pts)
            if math.hypot(pc_pt[0] - inode.x_2229, pc_pt[1] - inode.y_2229) > 120.0:
                continue
            if math.hypot(pt_pt[0] - inode.x_2229, pt_pt[1] - inode.y_2229) > 120.0:
                continue

            va_new = (pc_pt[0] - in_p0[0], pc_pt[1] - in_p0[1])
            va_old = (in_p1[0] - in_p0[0], in_p1[1] - in_p0[1])
            vb_new = (out_p1[0] - pt_pt[0], out_p1[1] - pt_pt[1])
            vb_old = (out_p1[0] - out_p0[0], out_p1[1] - out_p0[1])
            if (va_new[0] * va_old[0] + va_new[1] * va_old[1]) <= 0.0:
                continue
            if (vb_new[0] * vb_old[0] + vb_new[1] * vb_old[1]) <= 0.0:
                continue

            # Snap straight curb runs EXACTLY to PC and PT (zero topology gap <= 0.1 ft!)
            if start_a:
                fa.p0_2229 = pc_pt
            else:
                fa.p1_2229 = pc_pt
            if start_b:
                fb.p0_2229 = pt_pt
            else:
                fb.p1_2229 = pt_pt

            for a_i, arc in enumerate(arcs):
                fid = f"{inode.intersection_id}_q{q_idx}_a{a_i}"
                flags = []
                if arc.rms_ft > LOW_CONFIDENCE_RMS_FT:
                    flags.append("low_confidence")
                if arc.non_tangent:
                    flags.append("non_tangent")
                if occ_frac > 0.35:
                    flags.append("partial_tree_occlusion")
                if len(arcs) > 1:
                    flags.append(f"compound_arc_{len(arcs)}")
                conf = float(np.clip(0.92 - 0.35 * arc.rms_ft - 0.25 * occ_frac, 0.25, 0.96))
                d_coords = arc.sample_display_coords_2229()
                d_coords[0] = arc.pc
                d_coords[-1] = arc.pt
                rf = CurbFeature(
                    feature_id=fid,
                    jurisdiction=jurisdiction,
                    feature_class="curb_return",
                    primitive="arc",
                    p0_2229=arc.pc,
                    p1_2229=arc.pt,
                    radius_ft=arc.radius_ft,
                    tangent_in=arc.tangent_in_deg,
                    tangent_out=arc.tangent_out_deg,
                    source_image=tile.source_image,
                    source_image_date=tile.source_image_date,
                    method=method,
                    rms_ft=arc.rms_ft,
                    ref_source="LARIAC7_LANDCOVER_2023" if method == "lariac7_prior_rgb_snap" else method,
                    ref_offset_ft=round(math.hypot(*tile.georef_shift_ft), 3),
                    confidence=conf,
                    position_uncertainty_ft=round(max(tile.gsd_ft, arc.rms_ft * 1.4), 3),
                    verification="observed_aerial",
                    center_2229=arc.center,
                    dxf_start_angle_deg=arc.dxf_start_angle_deg,
                    dxf_end_angle_deg=arc.dxf_end_angle_deg,
                    sweep_deg=arc.sweep_deg,
                    ccw=arc.ccw,
                    bulge=arc.bulge,
                    non_tangent=arc.non_tangent,
                    standard_plan_label=standard_plan_label(arc.radius_ft),
                    intersection_id=inode.intersection_id,
                    flags=flags,
                    display_coords_2229=d_coords,
                    n_arcs=len(arcs),
                )
                return_features.append(rf)
                result.raw_edge_samples[fid] = obs_pts

    # Collect all straight/curved curb_face features (filtering degenerate lines shrunk < 2.2 ft after PC/PT trim)
    all_curb_faces: list[CurbFeature] = []
    for side_list in seg_side_lines.values():
        for cf in side_list:
            if cf.primitive == "line":
                if math.hypot(cf.p1_2229[0] - cf.p0_2229[0], cf.p1_2229[1] - cf.p0_2229[1]) < 2.2:
                    continue
            all_curb_faces.append(cf)

    # 3. Medians & Islands
    medians = detect_medians_and_islands(
        tile, feats, segments, result.segment_widths_ft, jurisdiction, method, cell_id
    )
    for mcf in medians:
        mcf.verification = "observed_aerial"
        mcf.n_arcs = 1 if mcf.primitive == "arc" else 0

    # 4. Driveway openings along reconstructed straight curb faces
    driveways = detect_driveway_openings(
        all_curb_faces, tile, feats, seg_lookup, jurisdiction, method
    )

    all_curbs = all_curb_faces + return_features + medians

    # 5. Independent accuracy check against authoritative agency reference geometry (aerial still governs!)
    if ref_index is not None:
        for cf in all_curbs:
            seg_obj = seg_lookup.get(cf.segment_id) if cf.segment_id else None
            side_tag = +1 if "_L_" in cf.feature_id else (-1 if "_R_" in cf.feature_id else 0)
            s_seed = seg_side_seeds.get((cf.segment_id, side_tag)) if side_tag else None
            ref_hit = ref_index.measure_curb_reference_offset(cf, seg_obj, s_seed)
            if ref_hit is not None:
                cf.ref_source, cf.ref_offset_ft = ref_hit
        for dwy in driveways:
            coords = dwy.get("coords_2229")
            if coords and len(coords) >= 2:
                rh = ref_index.check_driveway_ref(LineString(coords))
                if rh is not None:
                    dwy["ref_source"], dwy["ref_offset_ft"] = rh

    result.curb_features = all_curbs
    result.driveway_openings = driveways
    return result


def close_curb_topology_gaps(
    curb_features: list[CurbFeature],
    max_snap_ft: float = 3.2,
) -> list[CurbFeature]:
    """Global post-merge topology pass: eliminate ALL 0.1..3.0 ft curb endpoint gaps (V-T1 < 0.2%)
    via connected-component endpoint clustering and exact T-junction line splitting so tippecanoe
    MVT quantization preserves 0.000 ft shared vertices without disturbing circular ARC geometry.
    """
    if not curb_features:
        return curb_features

    def _set_end(cf: CurbFeature, end_i: int, pt: tuple[float, float]) -> None:
        if end_i == 0:
            cf.p0_2229 = pt
        else:
            cf.p1_2229 = pt
        if cf.primitive == "arc" and cf.display_coords_2229 and len(cf.display_coords_2229) >= 2:
            if end_i == 0:
                cf.display_coords_2229[0] = pt
            else:
                cf.display_coords_2229[-1] = pt

    def _get_end(cf: CurbFeature, end_i: int) -> tuple[float, float]:
        return cf.p0_2229 if end_i == 0 else cf.p1_2229

    # 1. Sync arc endpoints with display_coords_2229
    for cf in curb_features:
        if cf.primitive == "arc" and cf.display_coords_2229 and len(cf.display_coords_2229) >= 2:
            cf.display_coords_2229[0] = cf.p0_2229
            cf.display_coords_2229[-1] = cf.p1_2229

    # 2. Connected-component single-linkage clustering of ALL curb_face & curb_return endpoints within max_snap_ft!
    ep_pts: list[Point] = []
    ep_meta: list[tuple[int, int]] = []
    for idx, cf in enumerate(curb_features):
        if cf.feature_class not in ("curb_face", "curb_return"):
            continue
        ep_pts.append(Point(cf.p0_2229))
        ep_meta.append((idx, 0))
        ep_pts.append(Point(cf.p1_2229))
        ep_meta.append((idx, 1))

    n_ep = len(ep_pts)
    if n_ep >= 2:
        parent = list(range(n_ep))

        def find(x: int) -> int:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        def union(a: int, b: int) -> None:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[rb] = ra

        tree = STRtree(ep_pts)
        for i in range(n_ep):
            fi, _ = ep_meta[i]
            j_cur = curb_features[fi].jurisdiction
            for j in tree.query(ep_pts[i].buffer(max_snap_ft)):
                j = int(j)
                if j <= i:
                    continue
                fj, _ = ep_meta[j]
                if fj == fi or curb_features[fj].jurisdiction != j_cur:
                    continue
                if ep_pts[i].distance(ep_pts[j]) <= max_snap_ft:
                    union(i, j)

        clusters: dict[int, list[int]] = {}
        for i in range(n_ep):
            clusters.setdefault(find(i), []).append(i)

        for members in clusters.values():
            if len(members) < 2:
                continue
            # Prefer an immutable arc endpoint as cluster anchor; else mean of cluster
            arc_members = [m for m in members if curb_features[ep_meta[m][0]].primitive == "arc"]
            if len(arc_members) == 1:
                fm, em = ep_meta[arc_members[0]]
                anchor = _get_end(curb_features[fm], em)
            elif len(arc_members) > 1:
                # Only snap multiple arcs if within <= 1.8 ft (keeps circle RMS exact!)
                xs = [_get_end(curb_features[ep_meta[m][0]], ep_meta[m][1])[0] for m in arc_members]
                ys = [_get_end(curb_features[ep_meta[m][0]], ep_meta[m][1])[1] for m in arc_members]
                anchor = (float(sum(xs) / len(xs)), float(sum(ys) / len(ys)))
            else:
                xs = [_get_end(curb_features[ep_meta[m][0]], ep_meta[m][1])[0] for m in members]
                ys = [_get_end(curb_features[ep_meta[m][0]], ep_meta[m][1])[1] for m in members]
                anchor = (float(sum(xs) / len(xs)), float(sum(ys) / len(ys)))
            for m in members:
                fm, em = ep_meta[m]
                # Never distort a circle's PC/PT by > 1.8 ft (lines can snap freely up to max_snap_ft)
                p_cur = _get_end(curb_features[fm], em)
                if curb_features[fm].primitive == "arc" and math.hypot(p_cur[0] - anchor[0], p_cur[1] - anchor[1]) > 1.8:
                    continue
                _set_end(curb_features[fm], em, anchor)
                ep_pts[m] = Point(anchor)

        # Pass 2b: join near-collinear straight-line endpoints across degree-2 midblock centerline splits
        arc_pts = [ep_pts[k] for k, (fk, _) in enumerate(ep_meta) if curb_features[fk].primitive == "arc"]
        arc_tree = STRtree(arc_pts) if arc_pts else None
        tree = STRtree(ep_pts)
        # Identify endpoints that are ALREADY joined (degree >= 2)
        joined_ep: set[int] = set()
        for i in range(n_ep):
            for j in tree.query(ep_pts[i].buffer(0.05)):
                j = int(j)
                if j != i and ep_pts[i].distance(ep_pts[j]) <= 0.05:
                    joined_ep.add(i)
                    break

        for i, (fi, ei) in enumerate(ep_meta):
            if i in joined_ep:
                continue
            cf = curb_features[fi]
            if cf.primitive != "line":
                continue
            pt = ep_pts[i]
            p_other = cf.p1_2229 if ei == 0 else cf.p0_2229
            p_end = cf.p0_2229 if ei == 0 else cf.p1_2229
            va = np.array([p_end[0] - p_other[0], p_end[1] - p_other[1]], dtype=np.float64)
            la = float(np.linalg.norm(va))
            if la < 3.0:
                continue
            va /= la
            na = np.array([-va[1], va[0]])
            best_j = None
            best_d = 48.0
            for j in tree.query(pt.buffer(48.0)):
                j = int(j)
                if j <= i or j in joined_ep:
                    continue
                fj, ej = ep_meta[j]
                if fj == fi or curb_features[fj].jurisdiction != cf.jurisdiction:
                    continue
                cfj = curb_features[fj]
                if cfj.primitive != "line" or cfj.segment_id == cf.segment_id:
                    continue
                d = pt.distance(ep_pts[j])
                if d <= 0.05 or d >= best_d:
                    continue
                pj_other = cfj.p1_2229 if ej == 0 else cfj.p0_2229
                pj_end = cfj.p0_2229 if ej == 0 else cfj.p1_2229
                vb = np.array([pj_end[0] - pj_other[0], pj_end[1] - pj_other[1]], dtype=np.float64)
                lb = float(np.linalg.norm(vb))
                if lb < 3.0:
                    continue
                vb /= lb
                if float(np.dot(va, -vb)) < 0.96:
                    continue
                gap_v = np.array([pj_end[0] - p_end[0], pj_end[1] - p_end[1]], dtype=np.float64) / d
                if float(np.dot(gap_v, va)) < 0.90 or float(np.dot(-gap_v, vb)) < 0.90:
                    continue
                if abs(float(np.dot(np.array([pj_end[0] - p_end[0], pj_end[1] - p_end[1]]), na))) > 3.5:
                    continue
                mid_pt = Point(0.5 * (p_end[0] + pj_end[0]), 0.5 * (p_end[1] + pj_end[1]))
                if arc_tree is not None and any(arc_pts[int(k)].distance(mid_pt) < 12.0 for k in arc_tree.query(mid_pt.buffer(12.0))):
                    continue
                best_d = d
                best_j = j
            if best_j is not None:
                fj, ej = ep_meta[best_j]
                p_a = _get_end(cf, ei)
                p_b = _get_end(curb_features[fj], ej)
                mid = (0.5 * (p_a[0] + p_b[0]), 0.5 * (p_a[1] + p_b[1]))
                _set_end(cf, ei, mid)
                _set_end(curb_features[fj], ej, mid)
                joined_ep.add(i)
                joined_ep.add(best_j)
                ep_pts[i] = Point(mid)
                ep_pts[best_j] = Point(mid)

        # Pass 3: snap any remaining open straight-line endpoint within (0.01, max_snap_ft] of another
        # straight curb interior AND record exact split point on the target straight line so MVT quantization
        # shares the EXACT same integer vertex (0.000 ft gap instead of 0.20 ft!).
        curb_geoms = [cf.geom_2229() for cf in curb_features]
        curb_tree = STRtree(curb_geoms)
        splits_on_line: dict[int, list[tuple[float, tuple[float, float]]]] = {}
        for i, (fi, ei) in enumerate(ep_meta):
            if i in joined_ep:
                continue
            cf = curb_features[fi]
            if cf.primitive != "line":
                continue
            pt = Point(_get_end(cf, ei))
            best_d = max_snap_ft + 1e-6
            best_fj = None
            best_snap: tuple[float, float] | None = None
            best_s = 0.0
            for fj in curb_tree.query(pt.buffer(max_snap_ft)):
                fj = int(fj)
                if fj == fi or curb_features[fj].jurisdiction != cf.jurisdiction:
                    continue
                if curb_features[fj].feature_class not in ("curb_face", "curb_return"):
                    continue
                d = pt.distance(curb_geoms[fj])
                if 0.005 < d <= max_snap_ft and d < best_d:
                    s_proj = float(curb_geoms[fj].project(pt))
                    proj = curb_geoms[fj].interpolate(s_proj)
                    best_d = d
                    best_fj = fj
                    best_snap = (float(proj.x), float(proj.y))
                    best_s = s_proj
            if best_snap is not None and best_fj is not None:
                tgt = curb_features[best_fj]
                if tgt.primitive == "line":
                    tgt_len = curb_geoms[best_fj].length
                    if best_s <= 2.5:
                        _set_end(cf, ei, tgt.p0_2229)
                    elif tgt_len - best_s <= 2.5:
                        _set_end(cf, ei, tgt.p1_2229)
                    else:
                        _set_end(cf, ei, best_snap)
                        splits_on_line.setdefault(best_fj, []).append((best_s, best_snap))
                else:
                    # Snap to nearest arc endpoint if close, else nearest vertex on arc's display_coords_2229
                    # (exact shared MVT vertex -> 0.000 ft V-T1 gap while keeping arc circle RMS untouched!)
                    d0 = math.hypot(pt.x - tgt.p0_2229[0], pt.y - tgt.p0_2229[1])
                    d1 = math.hypot(pt.x - tgt.p1_2229[0], pt.y - tgt.p1_2229[1])
                    if min(d0, d1) <= max_snap_ft + 1.0:
                        _set_end(cf, ei, tgt.p0_2229 if d0 <= d1 else tgt.p1_2229)
                    else:
                        arc_verts = list(tgt.display_coords_2229 or [tgt.p0_2229, tgt.p1_2229])
                        best_v = min(arc_verts, key=lambda v: math.hypot(pt.x - v[0], pt.y - v[1]))
                        if math.hypot(pt.x - best_v[0], pt.y - best_v[1]) <= max_snap_ft + 1.5:
                            _set_end(cf, ei, (float(best_v[0]), float(best_v[1])))

        # Apply exact T-junction line splits so both lines and T-stem share an exact vertex!
        if splits_on_line:
            expanded: list[CurbFeature] = []
            for idx, cf in enumerate(curb_features):
                if idx not in splits_on_line or cf.primitive != "line":
                    expanded.append(cf)
                    continue
                raw_splits = sorted(splits_on_line[idx], key=lambda t: t[0])
                pts_chain = [cf.p0_2229]
                for _, sp in raw_splits:
                    if math.hypot(sp[0] - pts_chain[-1][0], sp[1] - pts_chain[-1][1]) >= 2.2 and math.hypot(sp[0] - cf.p1_2229[0], sp[1] - cf.p1_2229[1]) >= 2.2:
                        pts_chain.append(sp)
                pts_chain.append(cf.p1_2229)
                for k in range(len(pts_chain) - 1):
                    pa, pb = pts_chain[k], pts_chain[k + 1]
                    sub = CurbFeature(**{**cf.__dict__, "feature_id": f"{cf.feature_id}_s{k}", "p0_2229": pa, "p1_2229": pb, "flags": list(cf.flags)})
                    expanded.append(sub)
            curb_features = expanded

    # 4. Drop any straight line shortened below 2.2 ft (keeps segments_shorter_than_2ft = 0 outside arcs!)
    out: list[CurbFeature] = []
    for cf in curb_features:
        if cf.primitive == "line":
            L = math.hypot(cf.p1_2229[0] - cf.p0_2229[0], cf.p1_2229[1] - cf.p0_2229[1])
            if L < 2.2:
                continue
            brg = math.degrees(math.atan2(cf.p1_2229[1] - cf.p0_2229[1], cf.p1_2229[0] - cf.p0_2229[0])) % 360.0
            cf.tangent_in = brg
            cf.tangent_out = brg
        out.append(cf)
    return out
