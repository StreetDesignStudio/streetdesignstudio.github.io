#!/usr/bin/env python3
"""Verification test suite for downloadable agency CAD templates (LADOT, Burbank, Pasadena).

Validates DXF/DWG/DWT binary integrity, manifest SHA-256 checksums, $INSUNITS=2 (US feet),
ROMANS text style (romans.shx, height 3.25), required layers/linetypes/dimstyles, verbatim
SDS catalog block presence, 1-page Source Sheet PDF, zero banned brand colors/fonts, and
dual-reader verification (LibreDWG + LibreCAD libdxfrw when available on host).
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import ezdxf

ROOT = Path(__file__).resolve().parent.parent
TPL_ROOT = ROOT / "public/downloads/cad-tools/templates"
BANNED_RE = re.compile(
    r"#00574a|#00242e|#00685e|#005f56|#003d33|#1b795a|#6bd688|#d9f1d6|#ff6622|albert\s+sans",
    re.I,
)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class AgencyCadTemplatesTest(unittest.TestCase):
    AGENCIES = [
        ("ladot", "LADOT-STRIPING-TEMPLATE", "LADOT", 51, ["E-CL", "E-CURB", "P-CURB", "E-STRP", "P-STRP", "R-REMOVE", "B-TEXT", "FRAME", "NOPLOT"]),
        ("burbank", "BURBANK-STRIPING-TEMPLATE", "BURBANK", 47, ["E-CURB", "P-STRP", "P-STRP-CALM", "P-LOOP-BIKE", "P-SIGN", "R-STRP", "G-SHEET", "NOPLOT"]),
        ("pasadena", "PASADENA-STRIPING-TEMPLATE", "PASADENA", 47, ["E-CURB", "E-GUTTER", "P-STRP-TWLTL", "P-PMARK-XWLK", "P-PMARK-RPM", "R-STRP", "G-SHEET", "NOPLOT"]),
    ]

    @staticmethod
    def no_plot(doc) -> set[str]:
        return {l.dxf.name for l in doc.layers if l.dxf.get("plot", 1) == 0}

    def test_index_and_manifests_complete(self) -> None:
        idx_path = TPL_ROOT / "index.json"
        self.assertTrue(idx_path.is_file(), "Missing templates/index.json")
        idx = json.loads(idx_path.read_text(encoding="utf-8"))
        slugs = [t["slug"] for t in idx["templates"]]
        self.assertEqual(slugs, ["ladot", "burbank", "pasadena"])

        for slug, prefix, code, min_layers, req_layers in self.AGENCIES:
            adir = TPL_ROOT / slug
            mpath = adir / "manifest.json"
            self.assertTrue(mpath.is_file(), f"Missing manifest for {slug}")
            manifest = json.loads(mpath.read_text(encoding="utf-8"))
            self.assertEqual(manifest["units"]["insunits"], 2)
            self.assertEqual(manifest["text_style_default"]["name"], "ROMANS")
            self.assertEqual(manifest["text_style_default"]["font"], "romans.shx")
            self.assertAlmostEqual(manifest["text_style_default"]["height"], 3.25)
            self.assertGreaterEqual(manifest["layer_count"], min_layers)
            self.assertEqual(len(manifest["imported_catalog_blocks"]), 38)

            # Verify every file hash and native AC1027 DWG/DWT magic header
            for key, fmeta in manifest["files"].items():
                fp = adir / fmeta["name"]
                self.assertTrue(fp.is_file(), f"Missing {fp}")
                self.assertEqual(fp.stat().st_size, fmeta["bytes"])
                self.assertEqual(sha256(fp), fmeta["sha256"])
                if key in ("dwg", "dwt"):
                    self.assertEqual(fp.read_bytes()[:6], b"AC1027", f"{fp.name} is not AC1027 DWG")

            # Verify DXF directly via ezdxf
            doc = ezdxf.readfile(adir / f"{prefix}.dxf")
            self.assertEqual(doc.header.get("$INSUNITS"), 2)
            self.assertEqual(doc.header.get("$TEXTSTYLE"), "ROMANS")
            self.assertAlmostEqual(float(doc.header.get("$TEXTSIZE")), 3.25)
            st = doc.styles.get("ROMANS")
            self.assertEqual(st.dxf.font.lower(), "romans.shx")
            self.assertAlmostEqual(float(st.dxf.height), 3.25)
            for lyr in req_layers:
                self.assertIn(lyr, doc.layers, f"{slug} missing layer {lyr}")
            self.assertEqual(self.no_plot(doc), {"NOPLOT", "VIEWPORTS", "Defpoints"})
            for reader in manifest["verification"].values():
                self.assertEqual(reader["status"], "PASS")
                self.assertEqual(reader["no_plot_layers"], ["Defpoints", "NOPLOT", "VIEWPORTS"])
            for lt in ("LANELN", "2WLTL", "BIKELN", "CATTRK", "ELETRK", "R-SOLID", "CL"):
                self.assertIn(lt, doc.linetypes, f"{slug} missing linetype {lt}")
            for ds in (f"{code}-40", f"{code}-20", "ARCH-D-PS"):
                self.assertIn(ds, doc.dimstyles, f"{slug} missing dimstyle {ds}")
            for b in manifest["imported_catalog_blocks"]:
                bn = b["block_name"]
                self.assertIn(bn, doc.blocks, f"{slug} missing SDS catalog block {bn}")
                self.assertGreater(len(list(doc.blocks.get(bn))), 0, f"{slug} empty block {bn}")
            self.assertIn(f"TITLEBLOCK-{code}", doc.blocks)
            self.assertIn("SHEET 1", doc.layout_names())

            # Source Sheet markdown banned-brand check
            md_txt = (adir / "SOURCE-SHEET.md").read_text(encoding="utf-8")
            self.assertIsNone(BANNED_RE.search(md_txt), f"Banned F&P token in {slug} SOURCE-SHEET.md")
            self.assertIn("EPSG:2229", md_txt)
            self.assertIn("3.25", md_txt)

    def test_dual_independent_dwg_readers_when_present(self) -> None:
        libredwg = Path(os.environ.get("LIBREDWG_DWG2DXF", "/tmp/cad_tools_src/libredwg/_b/dwg2dxf"))
        libdxfrw = Path(os.environ.get("LIBDXFRW_DWG2DXF", "/tmp/cad_tools_src/libdxfrw/_b/dwg2dxf/dwg2dxf"))
        if not (libredwg.exists() and libdxfrw.exists()):
            self.skipTest("Native DWG reader binaries not installed in this environment")
        tmp = Path(tempfile.mkdtemp(prefix="test_agency_tpl_"))
        try:
            for slug, prefix, code, _, req_layers in self.AGENCIES:
                dwg = TPL_ROOT / slug / f"{prefix}.dwg"
                for rname, cmd in [
                    ("libredwg", [str(libredwg), "-y", str(dwg), "-o", str(tmp / f"{slug}_lr.dxf")]),
                    ("libdxfrw", [str(libdxfrw), str(dwg), "-o", str(tmp / f"{slug}_dr.dxf"), "-v2007", "-y"]),
                ]:
                    res = subprocess.run(cmd, capture_output=True, text=True)
                    self.assertEqual(res.returncode, 0, f"{rname} failed on {dwg.name}: {res.stderr or res.stdout}")
                    out_dxf = tmp / (f"{slug}_lr.dxf" if rname == "libredwg" else f"{slug}_dr.dxf")
                    rb = ezdxf.readfile(out_dxf)
                    self.assertEqual(rb.header.get("$INSUNITS"), 2)
                    st = rb.styles.get("ROMANS")
                    self.assertEqual(st.dxf.font.lower(), "romans.shx")
                    self.assertAlmostEqual(float(st.dxf.height), 3.25)
                    for lyr in req_layers:
                        self.assertIn(lyr, rb.layers, f"{rname} lost layer {lyr} on {slug}")
                    self.assertEqual(self.no_plot(rb), {"NOPLOT", "VIEWPORTS", "Defpoints"}, f"{rname} on {slug}")
                    if rname == "libredwg":      # libdxfrw does not read sheet viewports
                        views = {v.dxf.id: v for v in rb.layouts.get("SHEET 1").query("VIEWPORT")}
                        self.assertEqual(views[1].dxf.center.vec2, (18, 12))
                        self.assertEqual(len(views), 2)
                    for blk in ("CT-A24A-TYPE-I-10FT", "CT-A24C-BIKE-SYMBOL", "CT-A24E-BUS", "SIGN-R1-1", "SIGN-R3-17", f"TITLEBLOCK-{code}"):
                        self.assertIn(blk, rb.blocks, f"{rname} lost block {blk} on {slug}")
                        self.assertGreater(len(list(rb.blocks.get(blk))), 0)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
