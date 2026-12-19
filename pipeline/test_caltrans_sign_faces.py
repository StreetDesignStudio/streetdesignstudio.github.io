#!/usr/bin/env python3
"""Checks the bounded Caltrans vector-face source and template chain."""
from pathlib import Path
import hashlib
import json
import re

from lxml import etree


ROOT = Path(__file__).resolve().parents[1]
FACES = ROOT / "data/reference/caltrans-sign-faces"
EXPECTED = {"R26K(CA)", "R26L(CA)", "R30C(CA)", "R30D(CA)", "R30E(CA)", "R30F(CA)"}
EXCLUDED = {"R30B(CA)", "R26M(CA)", "R26M-1(CA)"}
EXPECTED_SOURCE_OBJECTS = {
    "R26K(CA)": {
        "face": [170, 171, 172, 219, 220, 221, 239, 240, 241, 242, 243, 244, 245, 246, 247, 251, 252, 253],
        "annotation": [207, 222, 223, 229, 255, 256, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 285, 289, 290, 291, 292, 293, 297],
    },
    "R26L(CA)": {
        "face": [170, 171, 172, 173, 174, 251, 252, 253, 254, 255, 256, 257, 311, 314, 318, 322, 325, 328, 331, 334, 337, 340, 344, 347, 350, 356, 359, 362, 365],
        "annotation": [193, 194, 195, 199, 200, 201, 228, 249, 250, 258, 259, 265],
    },
    "R30C(CA)": {
        "face": [170, 171, 172, 224, 225, 226, 331, 335, 338, 342, 345, 349, 353, 356, 360, 363, 367, 370, 373, 376, 381, 385, 390, 393, 396, 399, 402, 405],
        "annotation": [187, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 242, 246, 247, 248, 249, 250, 254, 318, 319, 320, 321, 322, 326],
    },
    "R30D(CA)": {
        "face": [188, 189, 190, 284, 285, 286, 520, 524, 528, 531, 535, 538, 542, 545, 549, 552, 556, 559, 562, 565, 570, 574, 579, 582, 585, 588, 591, 594, 598, 601, 604, 608, 611, 614, 617, 620],
        "annotation": [220, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 302, 305, 308, 311, 315, 318, 319, 320, 321, 322, 326, 329, 332, 335, 515, 516],
    },
    "R30E(CA)": {
        "face": [197, 198, 249, 291, 310, 311, 312],
        "annotation": [204, 292, 293, 294, 295, 296, 297, 298, 302, 306, 307, 308, 309, 991, 995],
    },
    "R30F(CA)": {
        "face": [188, 189, 190, 191, 195, 198, 202, 206, 209, 212, 215, 218, 221, 224, 311, 314, 318, 322, 325, 329, 333, 336, 340, 344, 347, 351, 355, 358, 362, 365, 369, 372, 377, 381, 385, 389],
        "annotation": [232, 233, 258, 390, 391],
    },
}


manifest = json.loads((FACES / "sources.json").read_text())
sources = manifest["sources"]
assert {source["code"] for source in sources} == EXPECTED
assert not ({source["code"] for source in sources} & EXCLUDED)
excluded = {code for entry in manifest["excluded"] for code in entry["codes"]}
assert EXCLUDED <= excluded
for source in sources:
    reviewed = EXPECTED_SOURCE_OBJECTS[source["code"]]
    assert source["faceSourcePathIndexes"] == reviewed["face"]
    assert source["annotationSourcePathIndexes"] == reviewed["annotation"]
    assert set(reviewed["face"]).isdisjoint(reviewed["annotation"])
    pdf = FACES / source["pdf"]
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == source["sha256"]
    face = FACES / (source["file"] + ".svg")
    root = etree.parse(str(face)).getroot()
    assert root.get("data-source-url") == source["url"]
    assert root.get("data-source-sha256") == source["sha256"]
    assert root.get("data-source-date") == source["date"]
    assert root.get("data-extraction") == "Explicit Caltrans PDF source-object allowlist; 72 units per inch"
    assert [float(value) for value in root.get("viewBox").split()] == [0, 0, source["width"] * 72, source["height"] * 72]
    assert not root.xpath("//*[local-name()='image' or local-name()='text']")
    paths = root.xpath("//*[local-name()='path']")
    exported_indexes = [int(path.get("data-source-object-index")) for path in paths]
    assert exported_indexes == reviewed["face"]
    assert root.get("data-source-object-count") == str(len(reviewed["face"]))
    assert set(exported_indexes).isdisjoint(reviewed["annotation"])
    assert all(path.get("fill-rule") in (None, "nonzero", "evenodd") for path in paths)
    # The generated paths are already reified into the normalized panel frame.
    # Check every coordinate is finite and stays near that bounded frame; the
    # extractor's reproducibility check performs the exact PDF-to-SVG comparison.
    coordinates = [float(value) for path in paths
                   for value in re.findall(r"-?(?:\d+(?:\.\d*)?|\.\d+)", path.get("d"))]
    assert coordinates and all(-0.1 <= value <= max(source["width"], source["height"]) * 72 + 0.1
                               for value in coordinates)

official = json.loads((ROOT / "public/js/sign-official.json").read_text())
templates = {template["code"]: template for template in official["templates"]}
assert EXPECTED <= templates.keys()
assert not (EXCLUDED & templates.keys())
for source in sources:
    template = templates[source["code"]]
    assert (template["w"], template["h"]) == (source["width"], source["height"])
    assert template["authority"] == "Caltrans" and template["jurisdiction"] == "California"
    assert template["kindLabel"].startswith("CA MUTCD ")
    assert template["layoutLabel"] == "Caltrans sign specification"
    assert template["sourceUrl"] == source["url"] and template["sourceSha256"] == source["sha256"]
    assert template["drawingPrefix"] == "CA"
    assert template["slots"] == [] and template["arrows"] == []
    assert template["fixed"] and template["art"]
    for source_index in source["faceSourcePathIndexes"]:
        assert f'data-source-object-index="{source_index}"' in template["fixed"]
    for source_index in source["annotationSourcePathIndexes"]:
        assert f'data-source-object-index="{source_index}"' not in template["fixed"]

editor = (ROOT / "public/js/sign-editor.js").read_text()
for field in ("kindLabel", "sourceLinkLabel", "layoutLabel", "drawingPrefix", "faceLabel", "letteringLabel"):
    assert "t." + field in editor or "design." + field in editor
assert "design.official?'SHS '" not in editor
print("PASS six exact Caltrans vector faces, explicit source-object partitions, zero annotation objects, pinned PDF hashes, bounded exclusions, source-aware templates and export labels")
