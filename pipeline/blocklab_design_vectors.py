"""Generate the checked BlockLab plot paths from the downloadable design DWGs.

    python pipeline/blocklab_design_vectors.py --site-root public --fonts /path/to/fonts

Mount the registry's media shard under --site-root and use the repository's
LibreDWG WASM. The checked artifact was generated with Python 3.12.16, Node
24.22.3, ezdxf 1.4.5, fontTools 4.61.1, NumPy 2.3.5 and zlib 1.3.2. Supply
the three fingerprinted fonts from a licensed CAD installation. The site ships
only the geometry of the annotations used in these drawings. Ordinary builds
can run --check with only Python's standard library and a built catalog.

The gzip contains {version:1, records:{id:{sha256, paths:[...]}}}. Each path has
paint (stroke/fill), color (null for ACI 7, an RGB string, or "background" for
WIPEOUT), and M/L/C/Z commands in local feet. Stroke weight is a plotted pen
width in millimeters (default 0.25). Fill paths use even-odd winding, retaining
all islands. CAD polylines with physical widths produce filled geometry. An
optional anchors array preserves visible analytic CIRCLE/ARC centers, radii
in feet, and counterclockwise world start_angle/end_angle in degrees.
"""

import argparse
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import unquote


ROOT = Path(__file__).resolve().parents[1]
FONT_DIGESTS = {
    "romans.shx": "b22f4abadf72c9184c6c33dbf159b504cc09185a4c24102223afbe58b400f9bd",
    "simplex.shx": "30dc50fa379935e4d7eb6e60041fa070a11fba6deac337a2fa9e34dcb5bfbcc1",
    "calibri.ttf": "436cb479a8f9eff517016868323bdfbca1a053bba4cc55c8753859b64d041c5c",
}
# Reserved plotting colors distinguish adaptive ACI 7 and WIPEOUT from actual
# black/white CAD entities. Both codes are checked for collisions at draw time.
FOREGROUND = "#1234ef"
BACKGROUND = "#fdfaf9"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check_catalog(bundle, rows):
    expected = {row["id"]: row["sha256"] for row in rows}
    records = bundle["records"]
    if bundle["version"] != 1 or len(expected) != len(rows) or set(records) != set(expected):
        raise ValueError("design vector IDs or format differ from the catalog")
    for key, fingerprint in expected.items():
        record = records[key]
        if record["sha256"] != fingerprint or not record["paths"]:
            raise ValueError(f"{key}: missing plot geometry or changed drawing fingerprint")
        for path in record["paths"]:
            commands = path["commands"]
            color = path["color"]
            if color not in (None, "background") and not (
                isinstance(color, str) and len(color) == 7 and color.startswith("#")
                and all(c in "0123456789abcdefABCDEF" for c in color[1:])
            ):
                raise ValueError(f"{key}: invalid native color")
            if path["paint"] not in ("stroke", "fill") or not commands or commands[0][0] != "M":
                raise ValueError(f"{key}: invalid plot path")
            for cmd in commands:
                if len(cmd) != {"M": 3, "L": 3, "C": 7, "Z": 1}.get(cmd[0]):
                    raise ValueError(f"{key}: invalid plot command {cmd[0]}")
                if not all(math.isfinite(v) for v in cmd[1:]):
                    raise ValueError(f"{key}: invalid plot coordinates")


def load_fonts(folder):
    from ezdxf.fonts import fonts

    for name, signature in FONT_DIGESTS.items():
        if digest((folder / name).read_bytes()) != signature:
            raise ValueError(f"{name}: expected SHA-256 {signature}")
    fonts.font_manager.scan_all([str(folder.resolve())])
    faces = {}
    for name in FONT_DIGESTS:
        face = fonts.get_font_face(name, map_shx=False)
        font = fonts.make_font(face.filename, 1)
        expected = fonts.ShapeFileFont if name.endswith(".shx") else fonts.TrueTypeFont
        if face.filename.lower() != name or type(font) is not expected:
            raise ValueError(f"{name}: native font could not be loaded")
        faces[name] = face
    return faces


def native_plot(doc, row, faces):
    from ezdxf.addons.drawing import Frontend, RenderContext, recorder
    from ezdxf.addons.drawing.config import Configuration
    from ezdxf.addons.drawing.properties import LayoutProperties
    from ezdxf import reorder
    from ezdxf.render import hatching

    model = doc.modelspace()
    inserts = model.query("INSERT")
    if len(inserts) != 1 or inserts[0].dxf.name != row["blockName"]:
        raise ValueError("expected one named design insert")
    insert = inserts[0]
    # The publisher adds a separate model-space MTEXT legend with the ID.
    for entity in model:
        if entity is not insert and (entity.dxftype() != "MTEXT" or entity.text != row["id"]):
            raise ValueError(f"unexpected model-space content outside the design: {entity}")
    unit_code, to_feet = {"in": (1, 1 / 12), "ft": (2, 1)}[row["units"]]
    if doc.units != unit_code:
        raise ValueError("native and catalog units differ")
    for block in doc.blocks:
        # INSERT.virtual_entities defaults to storage order, which can put a
        # mask above its outlines. Apply each native SORTENTSTABLE first.
        order = list(block.get_redraw_order())
        if order:
            ordered = list(reorder.ascending(block, order))
            block.entity_space.clear()
            for entity in ordered:
                block.entity_space.add(entity)

    backend = recorder.Recorder()
    anchors = []

    class NativeFrontend(Frontend):
        def skip_entity(self, entity, msg):
            if msg != "invisible":
                raise ValueError(f"cannot plot {entity}: {msg}")

        def draw_text_entity(self, entity, properties):
            style = doc.styles.get(entity.dxf.get("style", "Standard"))
            name = style.dxf.font.lower()
            if "." not in name:
                name += ".shx"
            properties.font = faces[name]
            before = len(backend.records)
            super().draw_text_entity(entity, properties)
            if entity.dxf.text.strip() and len(backend.records) == before:
                raise ValueError(f"no native glyphs for {entity.dxf.text!r} in {name}")

        def draw_hatch_pattern(self, polygon, paths, properties):
            # Frontend normally adds an unseeded random offset to the entire
            # pattern to avoid intersections at corners. Use native baselines
            # and their stored dash phase, including zero-length DOTS dashes.
            ocs = polygon.ocs()
            elevation = polygon.dxf.elevation.z
            properties.linetype_pattern = ()
            lines = []
            for baseline in hatching.pattern_baselines(polygon, jiggle_origin=False):
                for line in hatching.hatch_paths(baseline, paths):
                    renderer = baseline.pattern_renderer(line.distance)
                    for start, end in renderer.render(line.start, line.end):
                        if ocs.transform:
                            start = ocs.to_wcs((start.x, start.y, elevation))
                            end = ocs.to_wcs((end.x, end.y, elevation))
                        lines.append((start, end))
            if not lines:
                raise ValueError(f"empty hatch pattern {polygon.dxf.pattern_name}")
            self.pipeline.draw_solid_lines(lines, properties)

        def draw_entity(self, entity, properties):
            # Capturing these two reserved colors has to be unambiguous.
            if entity.rgb is not None and entity.rgb.to_hex().lower() in (BACKGROUND, FOREGROUND):
                raise ValueError("entity explicitly uses a reserved plot color")
            if entity.dxftype() in ("CIRCLE", "ARC"):
                center = entity.ocs().to_wcs(entity.dxf.center)
                normal = entity.dxf.extrusion.normalize()
                # A tilted circle projects as an ellipse in this plan view.
                if math.isclose(abs(normal.z), 1.0, abs_tol=1e-12):
                    anchor = {"type": entity.dxftype(),
                              "center": [round(center.x * to_feet, 9) or 0,
                                         round(center.y * to_feet, 9) or 0],
                              "radius": round(entity.dxf.radius * to_feet, 9)}
                    if entity.dxftype() == "ARC":
                        start = (entity.start_point - center).angle_deg
                        end = (entity.end_point - center).angle_deg
                        if normal.z < 0:
                            start, end = end, start
                        anchor.update(start_angle=round(start % 360, 9) % 360,
                                      end_angle=round(end % 360, 9) % 360)
                    anchors.append(anchor)
            super().draw_entity(entity, properties)

    context = RenderContext(doc, export_mode=True)
    for name in ("noplot", "defpoints"):
        if name in context.layers:
            context.layers[name].is_visible = False
    layout = LayoutProperties.from_layout(model)
    layout.set_colors(BACKGROUND, fg=FOREGROUND)
    # The default native policies retain foreground/drawing colors, dash
    # patterns, hatch lines/dots, real text, and physical pen widths.
    NativeFrontend(context, backend, config=Configuration()).draw_layout(
        model, filter_func=lambda entity: entity is insert, layout_properties=layout
    )
    record = {"sha256": row["sha256"], "paths": [
        plot_record(primitive, properties, to_feet) for primitive, properties in backend.player().recordings()
    ]}
    if anchors:
        record["anchors"] = anchors
    return record


def plot_record(record, properties, factor):
    from ezdxf.addons.drawing import recorder
    from ezdxf.path.commands import Command

    def xy(point):
        x, y = point[0] * factor, point[1] * factor
        return [round(x, 9) or 0, round(y, 9) or 0]

    def contours(paths, close):
        result = []
        for numpy_path in paths:
            for path in numpy_path.to_path().sub_paths():
                if not len(path):
                    continue
                previous = path.start
                result.append(["M", *xy(previous)])
                for cmd in path:
                    if cmd.type == Command.LINE_TO:
                        result.append(["L", *xy(cmd.end)])
                    elif cmd.type == Command.CURVE3_TO:
                        p1 = previous.lerp(cmd.ctrl, 2 / 3)
                        p2 = cmd.end.lerp(cmd.ctrl, 2 / 3)
                        result.append(["C", *xy(p1), *xy(p2), *xy(cmd.end)])
                    elif cmd.type == Command.CURVE4_TO:
                        result.append(["C", *xy(cmd.ctrl1), *xy(cmd.ctrl2), *xy(cmd.end)])
                    else:
                        raise ValueError(f"unsupported path command {cmd.type}")
                    previous = cmd.end
                if close or path.is_closed:
                    result.append(["Z"])
        return result

    fill = False
    if isinstance(record, recorder.FilledPathsRecord):
        fill = True
        commands = contours(record.paths, close=True)
    elif isinstance(record, recorder.PathRecord):
        commands = contours([record.path], close=False)
    elif isinstance(record, recorder.SolidLinesRecord):
        points = record.lines.vertices()
        if len(points) % 2:
            raise ValueError("incomplete pair of stroke endpoints")
        commands = [[("M" if i % 2 == 0 else "L"), *xy(v)] for i, v in enumerate(points)]
    elif isinstance(record, recorder.PointsRecord):
        points = list(record.points.vertices())
        fill = len(points) > 2
        if len(points) == 1:
            points *= 2
        commands = [[("L" if i else "M"), *xy(v)] for i, v in enumerate(points)]
        if fill:
            commands.append(["Z"])
    else:
        raise ValueError(f"unexpected native plot primitive: {type(record).__name__}")
    if not commands:
        raise ValueError("empty native plot primitive")
    color = properties.color.lower()
    if len(color) == 9 and color[7:] != "ff":
        raise ValueError(f"unsupported transparent entity {color}")
    color = color[:7]
    path = {"paint": "fill" if fill else "stroke",
            "color": {FOREGROUND: None, BACKGROUND: "background"}.get(color, color),
            "commands": commands}
    if not fill and properties.lineweight != 0.25:
        path["weight"] = properties.lineweight
    return path


def build(rows, site, codec, fonts):
    import ezdxf

    if ezdxf.__version__ != "1.4.5":
        raise ValueError("reproducible plotting requires ezdxf 1.4.5")
    faces = load_fonts(fonts)
    result = {}
    with tempfile.TemporaryDirectory() as temp:
        drawings = []
        for row in rows:
            source = site / unquote(row["dwg"].lstrip("/"))
            target = Path(temp) / (row["id"] + ".dxf")
            drawings.append([str(source.resolve()), str(target), row["sha256"]])
        # A single WASM compilation handles the batch. Node's fetch adapter
        # reads the exact same local module used by the site's DWG converter.
        bridge = """
            import {readFile, writeFile} from 'node:fs/promises';
            import {pathToFileURL} from 'node:url';
            import {text} from 'node:stream/consumers';
            import {createHash} from 'node:crypto';
            globalThis.fetch = async url => new Response(await readFile(url));
            const {convertDrawing} = await import(pathToFileURL(process.argv[1]));
            for (const [source, target, expected] of JSON.parse(await text(process.stdin))) {
                const dwg = await readFile(source);
                if (createHash('sha256').update(dwg).digest('hex') !== expected) {
                    throw new Error(source + ': original DWG fingerprint differs from the catalog');
                }
                await writeFile(target, await convertDrawing(dwg, false));
            }
        """
        subprocess.run(["node", "--input-type=module", "-e", bridge, str(codec.resolve())],
                       input=json.dumps(drawings), text=True, check=True, stdout=subprocess.DEVNULL)
        for row, (_, decoded, _) in zip(rows, drawings):
            try:
                with open(decoded, encoding="utf-8") as stream:
                    result[row["id"]] = native_plot(ezdxf.read(stream), row, faces)
            except Exception as exc:
                raise RuntimeError(f"{row['id']}: {exc}") from exc
    return {"version": 1, "records": result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site-root", type=Path, default=ROOT / "public")
    parser.add_argument("--fonts", type=Path)
    parser.add_argument("--codec", type=Path, default=ROOT / "public/cad-codec/engine.js")
    parser.add_argument("--output", type=Path, default=ROOT / "public/blocklab/design-vectors.json.gz")
    parser.add_argument("--check", action="store_true", help="validate cached paths against catalog fingerprints")
    parser.add_argument("--expected-sha256", help="verify the complete compressed asset against its release pin")
    args = parser.parse_args()
    registry = json.loads((args.site_root / "data/blocklab-catalog.json").read_bytes())
    rows = sorted((r for r in registry["blocks"] if r["kind"] != "sign"), key=lambda r: r["id"])
    if args.check:
        check_catalog(json.loads(gzip.decompress(args.output.read_bytes())), rows)
    else:
        if args.fonts is None:
            parser.error("rebuilding requires --fonts")
        bundle = build(rows, args.site_root, args.codec, args.fonts)
        check_catalog(bundle, rows)
        data = json.dumps(bundle, separators=(",", ":"), allow_nan=False).encode()
        compressed = io.BytesIO()
        with gzip.GzipFile(filename="", fileobj=compressed, mode="wb", compresslevel=9, mtime=0) as stream:
            stream.write(data)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(compressed.getvalue())
    signature = digest(args.output.read_bytes())
    if args.expected_sha256 and signature != args.expected_sha256.lower():
        raise ValueError(f"{args.output}: SHA-256 differs from release pin")
    print(f"{len(rows)} native design blocks; SHA-256 {signature}")


if __name__ == "__main__":
    main()
