"""Extract exact sign-face vectors from pinned Caltrans specification PDFs.

The source PDFs, hashes, nominal dimensions and reviewed vector-object indexes
are recorded in data/reference/caltrans-sign-faces/sources.json.  Inclusion is
an explicit allowlist of original source objects, not a geometric crop or a
text filter.  The panel window is only a coordinate origin and a completeness
check: every vector object wholly inside it must be classified as face geometry
or specification annotation.  No sign geometry is drawn or substituted here.

Requires Poppler's pdftocairo and the repository's svgelements dependency.
"""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

from svgelements import Matrix, Path as SvgPath, Shape, SVG


ROOT = Path(__file__).resolve().parents[1]
FACES = ROOT / "data/reference/caltrans-sign-faces"
MANIFEST = FACES / "sources.json"
UNITS = 72
PDF_POINTS_PER_INCH = 72
CAIRO_POINTS_PER_INCH = 14.4
SCALE = PDF_POINTS_PER_INCH / CAIRO_POINTS_PER_INCH


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def color(value):
    value = str(value)
    return "none" if value == "None" else value


def number(value):
    rounded = round(float(value), 9)
    return str(int(rounded)) if rounded.is_integer() else ("%.9f" % rounded).rstrip("0")


def build_one(source, destination):
    pdf = FACES / source["pdf"]
    if not pdf.is_file() or sha256(pdf) != source["sha256"]:
        raise SystemExit(source["code"] + ": pinned PDF missing or hash mismatch")
    executable = shutil.which("pdftocairo")
    if not executable:
        raise SystemExit("pdftocairo is required to extract the pinned Caltrans PDFs")
    with tempfile.TemporaryDirectory() as temp:
        page = Path(temp) / "page.svg"
        subprocess.run([executable, "-svg", str(pdf), str(page)], check=True)
        shapes = []
        x0, y0, x1, y1 = source["cropPoints"]
        face_indexes = source["faceSourcePathIndexes"]
        annotation_indexes = source["annotationSourcePathIndexes"]
        if (not face_indexes or len(face_indexes) != len(set(face_indexes))
                or len(annotation_indexes) != len(set(annotation_indexes))
                or set(face_indexes) & set(annotation_indexes)):
            raise SystemExit(source["code"] + ": invalid source-object partition")
        face_indexes = set(face_indexes)
        annotation_indexes = set(annotation_indexes)
        found_face = set()
        found_annotation = set()
        review_window = set()
        tolerance = 0.02
        for source_index, element in enumerate(SVG.parse(str(page), reify=True).elements()):
            if not isinstance(element, Shape) or isinstance(element, SVG):
                continue
            box = element.bbox()
            inside = (box[0] >= x0 - tolerance and box[1] >= y0 - tolerance
                      and box[2] <= x1 + tolerance and box[3] <= y1 + tolerance)
            if inside:
                review_window.add(source_index)
            if source_index in annotation_indexes:
                if not inside:
                    raise SystemExit(source["code"] + ": annotation object left the review window")
                found_annotation.add(source_index)
                continue
            if source_index not in face_indexes:
                continue
            if not inside:
                raise SystemExit(source["code"] + ": face object left the panel window")
            found_face.add(source_index)
            path = SvgPath(element)
            path.transform = Matrix(SCALE, 0, 0, SCALE, -x0 * SCALE, -y0 * SCALE)
            path.reify()
            attributes = {"d": path.d(relative=False), "fill": color(element.fill),
                          "data-source-object-index": str(source_index)}
            for key in ("fill-rule", "fill-opacity", "opacity"):
                if element.values.get(key) is not None:
                    attributes[key] = str(element.values[key])
            if color(element.stroke) != "none":
                attributes["stroke"] = color(element.stroke)
                attributes["stroke-width"] = number(float(element.stroke_width) * SCALE)
                for key in ("stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-opacity"):
                    if element.values.get(key) is not None:
                        attributes[key] = str(element.values[key])
            shapes.append(attributes)
        if found_face != face_indexes or found_annotation != annotation_indexes:
            raise SystemExit(source["code"] + ": reviewed source objects are missing")
        if review_window != face_indexes | annotation_indexes:
            unknown = sorted(review_window - face_indexes - annotation_indexes)
            raise SystemExit(source["code"] + ": unclassified in-panel source objects " + str(unknown))
    width, height = source["width"] * UNITS, source["height"] * UNITS
    root = ET.Element("svg", {
        "xmlns": "http://www.w3.org/2000/svg",
        "width": number(width),
        "height": number(height),
        "viewBox": "0 0 %s %s" % (number(width), number(height)),
        "data-source-url": source["url"],
        "data-source-sha256": source["sha256"],
        "data-source-date": source["date"],
        "data-extraction": "Explicit Caltrans PDF source-object allowlist; 72 units per inch",
        "data-source-object-count": str(len(shapes)),
    })
    for attributes in shapes:
        ET.SubElement(root, "path", attributes)
    ET.indent(root)
    ET.ElementTree(root).write(destination, encoding="unicode", xml_declaration=True)
    return len(shapes)


def build(check=False):
    manifest = json.loads(MANIFEST.read_text())
    for source in manifest["sources"]:
        target = FACES / (source["file"] + ".svg")
        if check:
            with tempfile.TemporaryDirectory() as temp:
                candidate = Path(temp) / target.name
                count = build_one(source, candidate)
                if candidate.read_bytes() != target.read_bytes():
                    raise SystemExit(source["code"] + ": committed SVG is not reproducible from the pinned PDF")
        else:
            count = build_one(source, target)
        print(source["code"], count, "vector paths")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    build(parser.parse_args().check)
