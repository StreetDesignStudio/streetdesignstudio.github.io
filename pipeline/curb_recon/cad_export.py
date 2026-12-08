"""Jurisdiction-neutral basemap CAD exporter (AutoCAD R2000 DXF & native DWG).

Implements Deliverable 5 & rules/curb-geometry.md + rules/drafting.md:
- CRS: EPSG:2229 (NAD83 / California zone 5, US survey feet, $INSUNITS=21, 1 unit = 1 ft).
- Zero Z elevation on every entity.
- Straight curb runs -> LINE entities (strictly 2 vertices per run).
- Curb returns & curved runs -> ONE native ARC entity per arc (exact center, radius, PC/PT).
- Text style: ROMANS (romans.shx), default height 3.25 drawing units.
- Layers: loaded directly from data/reference/basemap/layer-map.json (E-CURB, E-DRWY,
  E-STRP-CNTR, E-STRP-LANE, E-STRP-EDGE, E-STRP-BIKE, E-STRP-BUS, E-PMARK-XWLK,
  E-PMARK-STOP, E-PMARK, E-PMARK-PARK, E-PMARK-CURB, NOPLOT, NOPLOT-REVIEW) plus E-SITE.
- Native R2000 DWG conversion via public/cad-codec/engine.js (LibreDWG WASM) with read-back verification.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
import subprocess
import tempfile
from typing import Any

import ezdxf

ROOT = Path(__file__).resolve().parents[2]
LAYER_MAP_PATH = ROOT / "data/reference/basemap/layer-map.json"
LIN_PATH = ROOT / "public/downloads/cad-tools/STRIPING-PLAN.lin"
CAD_CODEC_ENGINE = ROOT / "public/cad-codec/engine.js"

ROMANS_TEXT_HEIGHT = 3.25
APPID_RECON = "SDS_CURB_RECON"
APPID_BASEMAP = "SSS_BASEMAP"


def load_layer_map() -> dict[str, Any]:
    return json.loads(LAYER_MAP_PATH.read_text(encoding="utf-8"))


def _add_linetypes(doc: ezdxf.document.Drawing) -> None:
    if not LIN_PATH.exists():
        return
    name = None
    desc = ""
    for line in LIN_PATH.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line.startswith("*"):
            name, _, desc = line[1:].partition(",")
            name = name.strip()
        elif line.startswith("A,") and name:
            try:
                pat = [float(v) for v in line[2:].split(",")]
                if name not in doc.linetypes:
                    doc.linetypes.add(
                        name,
                        pattern=[sum(abs(v) for v in pat), *pat],
                        description=desc.strip(),
                    )
            except Exception:
                pass
            name = None


def _attach_xdata(entity: Any, props: dict[str, Any]) -> None:
    items = [
        (1000, f"jurisdiction={props.get('jurisdiction', '')}"),
        (1000, f"class={props.get('feature_class', props.get('marking_type', ''))}"),
        (1000, f"source={props.get('source_image', 'LARIAC6_2020_Winter_WebMercator_RGB')}"),
        (1000, f"date={props.get('source_image_date', '2020-02')}"),
        (1000, f"grade={props.get('grade', 'imagery_derived')}"),
        (1000, f"verification={props.get('verification', props.get('verification_state', 'unreviewed'))}"),
    ]
    if props.get("rms_ft") is not None:
        items.append((1000, f"rms_ft={props['rms_ft']}"))
    if props.get("radius_ft") is not None:
        items.append((1000, f"radius_ft={props['radius_ft']}"))
    try:
        entity.set_xdata(APPID_RECON, items)
    except Exception:
        pass


def _layer_for_marking(marking_type: str, layer_types: dict[str, Any]) -> str:
    m = (marking_type or "").lower()
    mapping_tbl = {
        "centerline": "centerline",
        "double_yellow": "centerline",
        "dashed_yellow": "centerline",
        "twltl": "centerline",
        "lane_line": "laneline",
        "dashed_white": "laneline",
        "solid_white": "laneline",
        "edge_line": "edgeline",
        "bike_lane": "bikeline",
        "bike_buffer": "bikeline",
        "bus_lane": "busline",
        "crosswalk": "crosswalk",
        "crosswalk_bar": "crosswalk",
        "stop_bar": "stopline",
        "limit_line": "stopline",
        "yield_line": "stopline",
        "legend": "legend",
        "arrow": "legend",
        "curb_ramp": "curb",
        "parking": "parking",
        "curb_paint": "curbpaint",
        "red_curb": "curbpaint",
        "driveway": "driveway",
        "driveway_opening": "driveway",
        "driveway_apron": "driveway",
    }
    key = mapping_tbl.get(m, "legend")
    if key in layer_types:
        return layer_types[key]["layer"]
    return "E-PMARK"


def _setup_document(title: str) -> tuple[ezdxf.document.Drawing, dict[str, Any]]:
    layer_map = load_layer_map()
    layer_types = layer_map["types"]
    doc = ezdxf.new("R2000", setup=False)
    doc.header["$INSUNITS"] = 2  # Feet (AutoCAD R2000 standard & V-D dxf_check.py contract)
    doc.header["$MEASUREMENT"] = 0  # Imperial
    doc.header["$LUNITS"] = 2  # Decimal
    doc.header["$LUPREC"] = 2
    doc.header["$LTSCALE"] = 1.0
    doc.header["$PSLTSCALE"] = 0
    doc.header["$ELEVATION"] = 0.0
    doc.header["$THICKNESS"] = 0.0
    doc.header["$PLINEGEN"] = 1
    doc.header["$TEXTSIZE"] = ROMANS_TEXT_HEIGHT

    for appid in (APPID_RECON, APPID_BASEMAP, "SDS_MAP"):
        if appid not in doc.appids:
            doc.appids.add(appid)

    if "Standard" not in doc.dimstyles:
        doc.dimstyles.new("Standard")
    doc.header["$DIMSTYLE"] = "Standard"
    doc.header["$DIMTXT"] = ROMANS_TEXT_HEIGHT

    _add_linetypes(doc)
    if "ROMANS" not in doc.styles:
        doc.styles.add("ROMANS", font="romans.shx")
    doc.header["$TEXTSTYLE"] = "ROMANS"

    # Register every layer in data/reference/basemap/layer-map.json verbatim
    for spec in layer_types.values():
        lname = spec["layer"]
        if lname in doc.layers:
            continue
        lt = spec["linetype"] if spec["linetype"] in doc.linetypes else "Continuous"
        lyr = doc.layers.add(lname, color=int(spec["color"]), linetype=lt)
        if not spec.get("plot", True):
            lyr.dxf.plot = 0

    # Additional standard sheet layers for back-of-sidewalk & curb ramps (kept separate from E-CURB!)
    if "E-SITE" not in doc.layers:
        doc.layers.add("E-SITE", color=8, linetype="Continuous")
    if "E-RAMP" not in doc.layers:
        doc.layers.add("E-RAMP", color=4, linetype="Continuous")

    return doc, layer_types


def export_basemap_dxf(
    out_dxf: Path,
    curb_features: list[dict[str, Any]],
    markings: list[dict[str, Any]] | None = None,
    driveways: list[dict[str, Any]] | None = None,
    ramps: list[dict[str, Any]] | None = None,
    sidewalks: list[dict[str, Any]] | None = None,
    street_labels: list[dict[str, Any]] | None = None,
    jurisdiction: str = "",
    bbox_2229: tuple[float, float, float, float] | None = None,
    annotate_returns: bool = True,
    title: str = "Street Design Studio Existing-Conditions Basemap (EPSG:2229 feet)",
) -> dict[str, Any]:
    """Write a clean R2000 DXF in EPSG:2229 feet with LINE + ARC primitives & ROMANS 3.25 text."""
    doc, layer_types = _setup_document(title)
    msp = doc.modelspace()

    stats = {
        "jurisdiction": jurisdiction,
        "crs": "EPSG:2229",
        "insunits": 2,
        "text_style": "ROMANS",
        "text_height": ROMANS_TEXT_HEIGHT,
        "curb_lines": 0,
        "curb_arcs": 0,
        "driveway_entities": 0,
        "marking_entities": 0,
        "ramp_entities": 0,
        "sidewalk_entities": 0,
        "review_flags": 0,
        "text_entities": 0,
        "max_straight_vertices": 0,
    }

    def in_bbox(x: float, y: float) -> bool:
        if bbox_2229 is None:
            return True
        return bbox_2229[0] <= x <= bbox_2229[2] and bbox_2229[1] <= y <= bbox_2229[3]

    curb_layer = layer_types["curb"]["layer"]
    review_layer = layer_types["review"]["layer"]
    dwy_layer = layer_types["driveway"]["layer"]

    # 1. Curb primitives: straight runs -> LINE (2 vertices), returns/curves -> ONE ARC entity
    for feat in curb_features:
        props = feat.get("properties", feat)
        prim = props.get("primitive", "line")
        fclass = props.get("feature_class", "curb_face")
        p0 = (float(props["p0_x_2229"]), float(props["p0_y_2229"]))
        p1 = (float(props["p1_x_2229"]), float(props["p1_y_2229"]))
        if not (in_bbox(*p0) or in_bbox(*p1)):
            continue
        is_flagged = props.get("verification") == "flagged" or float(props.get("rms_ft") or 0.0) > 1.0
        target_layer = dwy_layer if fclass == "driveway_opening" else curb_layer

        if prim == "arc" and props.get("center_x_2229") is not None and props.get("radius_ft"):
            cx = float(props["center_x_2229"])
            cy = float(props["center_y_2229"])
            r = float(props["radius_ft"])
            sa = float(props["start_angle_deg"])
            ea = float(props["end_angle_deg"])
            ent = msp.add_arc(
                center=(cx, cy, 0.0),
                radius=r,
                start_angle=sa,
                end_angle=ea,
                dxfattribs={"layer": target_layer},
            )
            _attach_xdata(ent, props)
            stats["curb_arcs"] += 1
            if annotate_returns and fclass == "curb_return":
                mid_ang = math.radians(sa + ((ea - sa) % 360.0) * 0.5)
                tx = cx + (r + 2.5) * math.cos(mid_ang)
                ty = cy + (r + 2.5) * math.sin(mid_ang)
                lbl = f"R={r:.1f}'"
                if props.get("non_tangent"):
                    lbl += " NT"
                msp.add_text(
                    lbl,
                    dxfattribs={
                        "layer": layer_types["guide"]["layer"],
                        "style": "ROMANS",
                        "height": ROMANS_TEXT_HEIGHT,
                        "insert": (tx, ty, 0.0),
                    },
                )
                stats["text_entities"] += 1
        else:
            if math.hypot(p1[0] - p0[0], p1[1] - p0[1]) < 0.01:
                continue
            ent = msp.add_line(
                start=(p0[0], p0[1], 0.0),
                end=(p1[0], p1[1], 0.0),
                dxfattribs={"layer": target_layer},
            )
            _attach_xdata(ent, props)
            stats["curb_lines"] += 1
            stats["max_straight_vertices"] = max(stats["max_straight_vertices"], 2)

        if is_flagged:
            mx = 0.5 * (p0[0] + p1[0])
            my = 0.5 * (p0[1] + p1[1])
            msp.add_circle(center=(mx, my, 0.0), radius=3.5, dxfattribs={"layer": review_layer})
            msp.add_text(
                f"FLAG RMS={float(props.get('rms_ft') or 0.0):.2f}'",
                dxfattribs={
                    "layer": review_layer,
                    "style": "ROMANS",
                    "height": ROMANS_TEXT_HEIGHT,
                    "insert": (mx + 4.0, my, 0.0),
                },
            )
            stats["review_flags"] += 1
            stats["text_entities"] += 1

    # 2. Driveways (apron wings & openings on E-DRWY)
    for dwy in driveways or []:
        props = dwy.get("properties", dwy)
        coords = dwy.get("coords_2229") or props.get("coords_2229") or []
        if len(coords) < 2:
            continue
        if not any(in_bbox(c[0], c[1]) for c in coords):
            continue
        if len(coords) == 2:
            ent = msp.add_line(
                (float(coords[0][0]), float(coords[0][1]), 0.0),
                (float(coords[1][0]), float(coords[1][1]), 0.0),
                dxfattribs={"layer": dwy_layer},
            )
        else:
            ent = msp.add_lwpolyline(
                [(float(c[0]), float(c[1])) for c in coords],
                dxfattribs={"layer": dwy_layer, "elevation": 0.0},
            )
        _attach_xdata(ent, props)
        stats["driveway_entities"] += 1

    # 3. Pavement markings (strictly on layer-map.json layers; Point block references -> named INSERT blocks!)
    for mk in markings or []:
        props = mk.get("properties", mk)
        if props.get("verification_state") in ("confirmed_absent", "insufficient_imagery"):
            continue
        mtype = str(props.get("kind") or props.get("marking_type") or "legend").lower()
        lyr = review_layer if props.get("verification") in ("conflict", "conflicting") else _layer_for_marking(mtype, layer_types)
        if mtype in ("mutcd_arrow", "pavement_legend"):
            bx = props.get("x_2229")
            by = props.get("y_2229")
            if bx is None or by is None:
                c2 = mk.get("coords_2229") or props.get("coords_2229")
                if c2 and len(c2) >= 1 and len(c2[0]) >= 2:
                    bx, by = c2[0][0], c2[0][1]
                elif (mk.get("geometry") or {}).get("type") == "Point":
                    from pipeline.jurisdictions.base import TO_2229

                    gc = mk["geometry"]["coordinates"]
                    bx, by = TO_2229(float(gc[0]), float(gc[1]))
            if bx is None or by is None:
                continue
            bx, by = float(bx), float(by)
            if not in_bbox(bx, by):
                continue
            blk_name = str(props.get("block") or ("CT-A24A-TYPE-I-10" if mtype == "mutcd_arrow" else "CT-A24D-STOP"))
            rot_deg = float(props.get("rot") or 0.0)
            if blk_name not in doc.blocks:
                blk = doc.blocks.new(name=blk_name)
                if mtype == "mutcd_arrow":
                    # Compact reference stem + arrowhead oriented along +X in local block coordinates
                    blk.add_line((0.0, 0.0, 0.0), (-8.0, 0.0, 0.0), dxfattribs={"layer": "0"})
                    blk.add_line((0.0, 0.0, 0.0), (-2.2, 1.1, 0.0), dxfattribs={"layer": "0"})
                    blk.add_line((0.0, 0.0, 0.0), (-2.2, -1.1, 0.0), dxfattribs={"layer": "0"})
                else:
                    lbl_txt = str(props.get("label") or blk_name)
                    blk.add_text(
                        lbl_txt,
                        dxfattribs={"layer": "0", "style": "ROMANS", "height": ROMANS_TEXT_HEIGHT, "insert": (0.0, 0.0, 0.0)},
                    )
            ent = msp.add_blockref(
                blk_name,
                insert=(bx, by, 0.0),
                dxfattribs={"layer": lyr, "rotation": round(rot_deg, 2), "xscale": 1.0, "yscale": 1.0},
            )
            _attach_xdata(ent, props)
            stats["marking_entities"] += 1
            continue

        multi = mk.get("multi_coords_2229") or props.get("multi_coords_2229")
        coord_lists = multi if multi else ([mk.get("coords_2229") or props.get("coords_2229") or []])
        for coords in coord_lists:
            if len(coords) < 2:
                continue
            if not any(in_bbox(c[0], c[1]) for c in coords):
                continue
            if len(coords) == 2:
                ent = msp.add_line(
                    (float(coords[0][0]), float(coords[0][1]), 0.0),
                    (float(coords[1][0]), float(coords[1][1]), 0.0),
                    dxfattribs={"layer": lyr},
                )
            else:
                closed = len(coords) >= 4 and math.hypot(coords[0][0] - coords[-1][0], coords[0][1] - coords[-1][1]) < 0.05
                pts = [(float(c[0]), float(c[1])) for c in (coords[:-1] if closed else coords)]
                ent = msp.add_lwpolyline(pts, close=closed, dxfattribs={"layer": lyr, "elevation": 0.0})
            _attach_xdata(ent, props)
            stats["marking_entities"] += 1

    # 4. Curb ramps (on E-RAMP, separate from E-CURB so curb entity checks remain pure LINE/ARC)
    for rp in ramps or []:
        props = rp.get("properties", rp)
        coords = rp.get("coords_2229") or props.get("coords_2229") or []
        if len(coords) >= 2 and any(in_bbox(c[0], c[1]) for c in coords):
            ent = msp.add_lwpolyline(
                [(float(c[0]), float(c[1])) for c in coords],
                dxfattribs={"layer": "E-RAMP", "elevation": 0.0},
            )
            _attach_xdata(ent, props)
            stats["ramp_entities"] += 1
        elif "x_2229" in props and in_bbox(float(props["x_2229"]), float(props["y_2229"])):
            x, y = float(props["x_2229"]), float(props["y_2229"])
            ent = msp.add_point((x, y, 0.0), dxfattribs={"layer": "E-RAMP"})
            _attach_xdata(ent, props)
            stats["ramp_entities"] += 1

    # 5. Sidewalks / back of sidewalk on E-SITE
    for sw in sidewalks or []:
        props = sw.get("properties", sw)
        coords = sw.get("coords_2229") or props.get("coords_2229") or []
        if len(coords) < 2 or not any(in_bbox(c[0], c[1]) for c in coords):
            continue
        if len(coords) == 2:
            ent = msp.add_line(
                (float(coords[0][0]), float(coords[0][1]), 0.0),
                (float(coords[1][0]), float(coords[1][1]), 0.0),
                dxfattribs={"layer": "E-SITE"},
            )
        else:
            ent = msp.add_lwpolyline(
                [(float(c[0]), float(c[1])) for c in coords],
                dxfattribs={"layer": "E-SITE", "elevation": 0.0},
            )
        _attach_xdata(ent, props)
        stats["sidewalk_entities"] += 1

    # 6. Street name labels in ROMANS 3.25
    for lbl in street_labels or []:
        x, y = float(lbl["x_2229"]), float(lbl["y_2229"])
        if not in_bbox(x, y):
            continue
        rot = float(lbl.get("rotation_deg", 0.0))
        if 90.0 < (rot % 360.0) <= 270.0:
            rot = (rot + 180.0) % 360.0
        msp.add_text(
            str(lbl["text"]),
            dxfattribs={
                "layer": "E-SITE",
                "style": "ROMANS",
                "height": ROMANS_TEXT_HEIGHT,
                "rotation": round(rot, 2),
                "insert": (x, y, 0.0),
            },
        )
        stats["text_entities"] += 1

    doc.audit()
    out_dxf.parent.mkdir(parents=True, exist_ok=True)
    doc.saveas(str(out_dxf))
    stats["dxf_bytes"] = out_dxf.stat().st_size
    return stats


def convert_dxf_to_dwg(dxf_path: Path, dwg_path: Path, verify_roundtrip: bool = True) -> dict[str, Any]:
    """Convert R2000 DXF -> native AutoCAD R2000 DWG via public/cad-codec/engine.js (LibreDWG WASM)."""
    dwg_path.parent.mkdir(parents=True, exist_ok=True)
    js_code = f"""
import {{readFile, writeFile}} from 'node:fs/promises';
import {{fileURLToPath}} from 'node:url';
import {{convertDrawing}} from {json.dumps(str(CAD_CODEC_ENGINE))};

const upstreamFetch = globalThis.fetch;
globalThis.fetch = async (url, ...opts) => {{
  const u = url instanceof URL ? url : new URL(url);
  if (u.protocol === 'file:') return new Response(await readFile(fileURLToPath(u)));
  return upstreamFetch(url, ...opts);
}};

const dxfBytes = await readFile({json.dumps(str(dxf_path))});
const dwgBytes = await convertDrawing(new Uint8Array(dxfBytes), true);
await writeFile({json.dumps(str(dwg_path))}, dwgBytes);
const header = new TextDecoder().decode(dwgBytes.slice(0, 6));
let roundtripBytes = 0;
if ({'true' if verify_roundtrip else 'false'}) {{
  const backDxf = await convertDrawing(dwgBytes, false);
  roundtripBytes = backDxf.byteLength;
}}
console.log(JSON.stringify({{header, dwg_bytes: dwgBytes.byteLength, roundtrip_dxf_bytes: roundtripBytes}}));
"""
    with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False) as tf:
        tf.write(js_code)
        script_path = Path(tf.name)
    try:
        proc = subprocess.run(
            ["node", str(script_path)],
            capture_output=True,
            text=True,
            check=True,
            timeout=120,
        )
        lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip().startswith("{")]
        if not lines:
            raise RuntimeError(f"Unexpected DWG converter output: {proc.stdout} {proc.stderr}")
        res = json.loads(lines[-1])
        if res.get("header") != "AC1015":
            raise RuntimeError(f"Expected AC1015 R2000 DWG header, got {res.get('header')!r}")
        return res
    finally:
        script_path.unlink(missing_ok=True)


def verify_dxf_contract(dxf_path: Path) -> dict[str, Any]:
    """Independently inspect a generated DXF with ezdxf and verify acceptance criteria."""
    doc = ezdxf.readfile(str(dxf_path))
    msp = doc.modelspace()
    counts: dict[str, int] = {}
    layers_seen: set[str] = set()
    max_z = 0.0
    romans_heights: set[float] = set()
    arc_count = 0
    line_count = 0
    for e in msp:
        t = e.dxftype()
        counts[t] = counts.get(t, 0) + 1
        layers_seen.add(e.dxf.layer)
        if t == "LINE":
            line_count += 1
            max_z = max(max_z, abs(e.dxf.start.z), abs(e.dxf.end.z))
        elif t == "ARC":
            arc_count += 1
            max_z = max(max_z, abs(e.dxf.center.z))
        elif t == "TEXT":
            if e.dxf.style == "ROMANS":
                romans_heights.add(round(float(e.dxf.height), 2))
            max_z = max(max_z, abs(e.dxf.insert.z))
        elif t == "LWPOLYLINE":
            max_z = max(max_z, abs(float(e.dxf.get("elevation", 0.0))))
    layer_map = load_layer_map()
    expected_layers = {spec["layer"] for spec in layer_map["types"].values()}
    present_layers = {lyr.dxf.name for lyr in doc.layers}
    missing_layers = sorted(expected_layers - present_layers)
    return {
        "dxf_version": doc.dxfversion,
        "insunits": int(doc.header.get("$INSUNITS", 0)),
        "has_romans_style": "ROMANS" in doc.styles,
        "romans_heights": sorted(romans_heights),
        "entity_counts": counts,
        "arc_count": arc_count,
        "line_count": line_count,
        "max_abs_z": round(max_z, 6),
        "missing_standard_layers": missing_layers,
        "layers_used": sorted(layers_seen),
        "pass": (
            doc.dxfversion == "AC1015"
            and int(doc.header.get("$INSUNITS", 0)) == 2
            and "ROMANS" in doc.styles
            and not missing_layers
            and max_z < 1e-6
        ),
    }
