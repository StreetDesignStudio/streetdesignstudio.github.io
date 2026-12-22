#!/usr/bin/env python3
"""Build downloadable, production-ready agency CAD templates (DWT, DWG, DXF) + 1-page Source Sheets
for LADOT, City of Burbank, and City of Pasadena.

All pavement marking blocks and traffic sign blocks are imported directly from the canonical
Street Design Studio (SDS) catalog DWGs — never redrawn. Every generated DWT and DWG is
decoded and verified through two independent real DWG readers (LibreDWG dwg2dxf and LibreCAD
libdxfrw dwg2dxf) and parsed back with ezdxf before writing.

Conventions (Adrian's 2026-12-07 drafting standard):
  - Drawing units: US Survey Feet ($INSUNITS = 2, $MEASUREMENT = 0, EPSG:2229 California Zone 5).
  - Default plan text style: ROMANS (romans.shx), fixed height 3.25 drawing units
    (0.08125 in plotted at 1" = 40'), plus agency-specific style tables and plot-scale exceptions
    documented on each agency's one-page Source Sheet.
  - Sheet format: Arch-D 36" x 24" landscape (primary plan scale 1" = 40', detail scale 1" = 20').
  - Existing vs. Proposed vs. Removed layers separated cleanly by agency convention and SDS
    linetype standards (LTSCALE = 1.0, PSLTSCALE = 0).
  - Source Sheets rendered in Archivo + Personal Esquina Palette (zero F&P colors, zero Albert Sans).
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import ezdxf
from ezdxf.addons import Importer

ROOT = Path(__file__).resolve().parent.parent
OUT_ROOT = ROOT / "public/downloads/cad-tools/templates"
MARKING_DIR = ROOT / "public/downloads/markings/cad"
SIGN_ZIP_DIR = ROOT / "data/reference/cad-block-downloads"
STRIPING_LIN = ROOT / "public/downloads/cad-tools/STRIPING-PLAN.lin"
SIGNAL_LIN = ROOT / "public/downloads/cad-tools/SIGNAL-PLAN.lin"
ARCHIVO_DIR = Path(os.environ.get("ARCHIVO_DIR", "/home/antigravity/.local/share/fonts/archivo"))
# LibreDWG cd50d4c needs this patch to write AutoCAD 2013 drawings that keep every layer and sheet setting
LIBREDWG_PATCH = "pipeline/libredwg-dwg-writer.patch"

BANNED_RE = re.compile(
    r"#00574a|#00242e|#00685e|#005f56|#003d33|#1b795a|#6bd688|#d9f1d6|#ff6622|albert\s+sans",
    re.I,
)

# Authoritative SDS catalog pavement marking blocks (feet units, public/downloads/markings/cad/)
CATALOG_MARKING_BLOCKS = [
    "CT-A24A-TYPE-I-10FT",
    "CT-A24A-TYPE-I-18FT",
    "CT-A24A-TYPE-IV-L",
    "CT-A24A-TYPE-IV-R",
    "CT-A24A-TYPE-VII-L",
    "CT-A24A-TYPE-VII-R",
    "CT-A24A-BIKE-LANE-ARROW",
    "CT-A24C-BIKE-SYMBOL",
    "CT-A24C-SHARROW",
    "CT-A24C-ISA",
    "CT-A24D-STOP",
    "CT-A24D-YIELD",
    "CT-A24D-SLOW",
    "CT-A24D-SCHOOL",
    "CT-A24D-XING",
    "CT-A24D-PED",
    "CT-A24D-AHEAD",
    "CT-A24E-BUS",
    "CT-A24E-ONLY",
    "CT-A24E-LANE",
    "CT-A24E-BIKE",
    "CT-A24F-CONTINENTAL",
    "PM-BUS-ONLY",
    "PM-KEEP-CLEAR",
]

# Authoritative SDS catalog traffic sign blocks (inch units in native sign DWGs; imported intact
# into named blocks SIGN-<CODE> — never redrawn — scaled 1/12 when placed at true feet or 1x in callouts)
CATALOG_SIGN_BLOCKS: list[tuple[str, str, str]] = [
    ("SIGN-R1-1", "regulatory.zip", "individual/Regulatory/R1-1.dwg"),
    ("SIGN-R1-2", "regulatory.zip", "individual/Regulatory/R1-2.dwg"),
    ("SIGN-R1-5", "regulatory.zip", "individual/Regulatory/R1-5.dwg"),
    ("SIGN-R2-1-25", "regulatory.zip", "individual/Regulatory/R2-1(25).dwg"),
    ("SIGN-R2-1-30", "regulatory.zip", "individual/Regulatory/R2-1(30).dwg"),
    ("SIGN-R3-7RT", "regulatory.zip", "individual/Regulatory/R3-7(RT).dwg"),
    ("SIGN-R3-17", "regulatory.zip", "individual/Regulatory/R3-17.dwg"),
    ("SIGN-R10-11", "regulatory.zip", "individual/Regulatory/R10-11.dwg"),
    ("SIGN-R10-15", "regulatory.zip", "individual/Regulatory/R10-15.dwg"),
    ("SIGN-R81-CA", "regulatory.zip", "individual/Regulatory/R81(CA).dwg"),
    ("SIGN-W11-2", "warning.zip", "individual/Warning/W11-2.dwg"),
    ("SIGN-W16-7P-L", "warning.zip", "individual/Warning/W16-7P(L).dwg"),
    ("SIGN-S1-1", "school.zip", "individual/School/S1-1.dwg"),
    ("SIGN-OM1-3", "object-markers.zip", "individual/Object markers/OM1-3.dwg"),
]

# Simple dash-dot linetypes (feet, LTSCALE=1, PSLTSCALE=0) compatible with AutoCAD, LibreDWG & libdxfrw
EXTRA_CIVIL_LINETYPES: list[tuple[str, list[float], str]] = [
    ("CL", [66.0, 60.0, -2.0, 2.0, -2.0], "Street centerline (LADOT CAD Std p. 6 / SURVEY-UTILITY.lin)"),
    ("EOP", [9.0, 6.0, -3.0], "Edge of pavement (LADOT CAD Std p. 6)"),
    ("BERM", [6.0, 4.0, -2.0], "A.C. street curb / berm (LADOT CAD Std p. 6)"),
    ("PHANTOM", [32.0, 20.0, -2.0, 4.0, -2.0, 4.0, -2.0], "Property line / removal phantom (LADOT CAD Std p. 8)"),
    ("LIMITS", [24.0, 15.0, -3.0, 3.0, -3.0], "Limit of construction (LADOT CAD Std p. 6)"),
    ("MDASH", [5.0, 2.0, -3.0], "Remove solid striping line alias (LADOT CAD Std p. 6)"),
]


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def parse_simple_lin(path: Path) -> list[tuple[str, list[float], str]]:
    """Parse numeric dash/space linetypes from an SDS .lin file (skipping complex shape/text patterns)."""
    out: list[tuple[str, list[float], str]] = []
    name = None
    desc = ""
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith(";;"):
            continue
        if line.startswith("*"):
            name, _, desc = line[1:].partition(",")
            name = name.strip()
            desc = desc.strip()
        elif line.startswith("A,") and name:
            if "[" in line:
                name = None
                continue
            vals = [float(v.strip()) for v in line[2:].split(",") if v.strip()]
            total = sum(abs(v) for v in vals)
            out.append((name, [total, *vals], desc))
            name = None
    return out


AGENCY_SPECS: dict[str, dict[str, Any]] = {
    "ladot": {
        "slug": "ladot",
        "code": "LADOT",
        "agency_full": "City of Los Angeles Department of Transportation (LADOT)",
        "division": "Geometric Design & Signing / Striping Plans (A-Series)",
        "file_prefix": "LADOT-STRIPING-TEMPLATE",
        "dim_prefix": "LADOT",
        "primary_scale": '1" = 40\'',
        "detail_scale": '1" = 20\'',
        "sheet_size": 'Arch-D (36" x 24")',
        "drawing_no_example": "A-XXXX",
        "official_sources": [
            ("LADOT CAD Standards (Pages 1–17)", "Drafting Standard 11/04; as provided in SDS", "Official plotting pen sizes (p. 5), geometric/signal linetypes (pp. 6–7), civil/striping/signal layers & colors (pp. 8–10), and ROMANS text style hierarchy (p. 11)."),
            ("LADOT Geometric (Striping) Plan Sample Sheet", "Revised 04/2019 (Drafting Std. 11/04)", "Official 36\"×24\" 1\"=40' sheet composition, Construction Notes 1–8, Legend, Dual Civil PE + Traffic TE stamp zone, and bottom-right title block."),
            ("LADOT MPP Section 531", "02/2023 Edition (supersedes 06/2022)", "Official signing, striping, channelization, crosswalk (S-481.0/S-481.1), lane reduction (S-485.0), and exclusive bus lane (S-487.0, 11/15/2001) standards."),
            ("Signed Public Plan A-8560 (Venice Blvd)", "Approved 12/22/2022 (Sheet 1 of 8)", "Signed public LADOT/Culver City benchmark confirming A-series title block fields, right-side sign detail strip, Legend items 1–9, and striping callouts."),
            ("SDS Official Striping & Signal .LIN + Catalog DWGs", "2026 Caltrans A24A–F & CA MUTCD 2026", "Authoritative SDS catalog marking & sign DWG blocks imported verbatim; STRIPING-PLAN.lin & SIGNAL-PLAN.lin true-foot patterns."),
        ],
        "official_vs_compatible": {
            "official": [
                "Exact LADOT layer names, ACI colors, and linetypes from LADOT CAD Standards pp. 8–10 (E-CL, E-CURB, P-CURB, E-PL, P-PL, E-STRP, P-STRP, E-SIGN, P-SIGN, R-REMOVE, R-REMOVAL, B-TEXT, FRAME, E-SIGEQ, P-SIGEQ, R-SIGEQ, E-SIGCOND, P-SIGCOND, R-SIGCOND, SUBSTR).",
                "Exact LADOT geometric linetypes (LANELN, 2WLTL, BIKELN, CATTRK, ELETRK, CL, EOP, BERM, PHANTOM, LIMITS, R-SOLID, R-LANELN, R-2WLTL, R-BIKELN, R-CATTRK, R-ELETRK) and plotting pen-size table (p. 5).",
                "All official LADOT CAD Standards p. 11 ROMANS numbered text styles (15, 20, 25, 25s, 30, 30s, 35, 40, 45, 80, STAR).",
                "Standard 1\"=40' Arch-D layout, Construction Notes 1–8 references (LADOT Specs 51-005-10, 76-012-15, 76-016-10; Citywide Investigations (213) 928-9625; Parking Meters (213) 473-8270), and Dual Civil PE + Traffic TE signature convention.",
            ],
            "compatible": [
                "Default text style ROMANS set to fixed height 3.25 drawing units (Adrian's 2026-12-07 drafting standard) — sits midway between LADOT styles 30 (3.0') and 35 (3.5') and plots at 0.08125\" at 1\"=40'.",
                "SDS Basemap & BlockLab compatibility sub-layers (E-STRP-CNTR/LANE/EDGE/BIKE/BUS, P-PMARK-GREEN/RED, NOPLOT, VIEWPORTS) so SDS Map-to-CAD exports and BlockLab assets drop directly into LADOT sheets.",
                "Independently drafted Arch-D title block geometry (TITLEBLOCK-LADOT) compatible with LADOT Geometric Plan Sample / A-8560 fields, without copying any agency raster logo or proprietary consultant border.",
                "Dimension styles LADOT-40 (1\"=40'), LADOT-20 (1\"=20'), and ARCH-D-PS (paperspace), plus staging strip of 38 SDS catalog marking & sign blocks.",
            ],
        },
        "romans_notes": (
            "Default plan text style is ROMANS (romans.shx) at height 3.25 drawing units (plots 0.08125 in at 1\"=40'). "
            "LADOT CAD Standards p. 11 lists discrete ROMANS styles 15 (1.5'), 20 (2.0'), 25/25s (2.5'), 30/30s (3.0'), "
            "35 (3.5'), 40 (4.0'), 45 (4.5'), and 80 (8.0', W=0.20); all are included alongside ROMANS (3.25) so designers "
            "can match either the 3.25 studio default or legacy LADOT numeric styles (36/40/66/76 on p. 11). For 1\"=20' "
            "detail viewports, switch to style ROMANS-20 (height 1.625 units = 0.08125 in plotted) or ROMANS-VAR (height 0.0)."
        ),
        # (name, color, linetype, plot_flag, category, source_tag)
        "layers": [
            ("E-CL", 7, "CL", 1, "Existing", "LADOT CAD Std p. 8"),
            ("E-CURB", 4, "Continuous", 1, "Existing", "LADOT CAD Std p. 8 (Cyan 4)"),
            ("E-DRWY", 7, "Continuous", 1, "Existing", "LADOT CAD Std p. 8 (White 7)"),
            ("E-PL", 2, "Continuous", 1, "Existing", "LADOT CAD Std p. 8 (Yellow 2)"),
            ("E-STRP", 6, "Continuous", 1, "Existing", "LADOT CAD Std p. 9 (Magenta 6)"),
            ("E-STRP-CNTR", 6, "Continuous", 1, "Existing", "SDS/LADOT compat"),
            ("E-STRP-LANE", 6, "LANELN", 1, "Existing", "LADOT CAD Std p. 9"),
            ("E-STRP-EDGE", 6, "Continuous", 1, "Existing", "SDS/LADOT compat"),
            ("E-STRP-BIKE", 6, "BIKELN", 1, "Existing", "LADOT CAD Std p. 9"),
            ("E-STRP-BUS", 6, "Continuous", 1, "Existing", "SDS/LADOT compat"),
            ("E-PMARK", 6, "Continuous", 1, "Existing", "LADOT CAD Std p. 9"),
            ("E-PMARK-XWLK", 6, "Continuous", 1, "Existing", "SDS/LADOT compat"),
            ("E-PMARK-STOP", 6, "Continuous", 1, "Existing", "SDS/LADOT compat"),
            ("E-PMARK-PARK", 6, "Continuous", 1, "Existing", "SDS/LADOT compat"),
            ("E-PMARK-CURB", 1, "Continuous", 1, "Existing", "LADOT CAD Std p. 8 (Red 1 ex red curb)"),
            ("E-SIGN", 7, "Continuous", 1, "Existing", "LADOT CAD Std p. 8 (White 7)"),
            ("E-SIGEQ", 140, "Continuous", 1, "Existing", "LADOT CAD Std p. 10 (Color 140)"),
            ("E-SIGCOND", 140, "SIGCOND", 1, "Existing", "LADOT CAD Std p. 10"),
            ("SUBSTR", 9, "SUBSTR", 1, "Existing", "LADOT CAD Std p. 10 (Gray 9)"),
            ("P-CURB", 11, "Continuous", 1, "Proposed", "LADOT CAD Std p. 8 (Color 11)"),
            ("P-CURB-DWY", 3, "Continuous", 1, "Proposed", "LADOT CAD Std p. 8 (Green 3)"),
            ("P-PL", 2, "Continuous", 1, "Proposed", "LADOT CAD Std p. 8 (Yellow 2)"),
            ("P-STRP", 3, "Continuous", 1, "Proposed", "LADOT CAD Std p. 9 (Green 3)"),
            ("P-STRP-CNTR", 3, "Continuous", 1, "Proposed", "SDS/LADOT compat"),
            ("P-STRP-LANE", 3, "LANELN", 1, "Proposed", "LADOT CAD Std p. 9"),
            ("P-STRP-TWLTL", 3, "2WLTL", 1, "Proposed", "LADOT CAD Std p. 9"),
            ("P-STRP-BIKE", 3, "BIKELN", 1, "Proposed", "LADOT CAD Std p. 9"),
            ("P-STRP-BUS", 3, "Continuous", 1, "Proposed", "SDS/LADOT compat"),
            ("P-PMARK", 3, "Continuous", 1, "Proposed", "LADOT CAD Std p. 9"),
            ("P-PMARK-GREEN", 94, "Continuous", 1, "Proposed", "SDS/FHWA Detail 39A green MMA"),
            ("P-PMARK-RED", 10, "Continuous", 1, "Proposed", "SDS/FHWA IA-22 red transit MMA"),
            ("P-PMARK-XWLK", 3, "Continuous", 1, "Proposed", "LADOT S-481.1 / S-481.0"),
            ("P-PMARK-STOP", 3, "Continuous", 1, "Proposed", "SDS/LADOT compat"),
            ("P-PMARK-CURB", 3, "Continuous", 1, "Proposed", "LADOT CAD Std p. 8 (Green 3)"),
            ("P-SIGN", 3, "Continuous", 1, "Proposed", "LADOT CAD Std p. 8 (Green 3)"),
            ("P-SIGEQ", 3, "Continuous", 1, "Proposed", "LADOT CAD Std p. 10 (Green 3)"),
            ("P-SIGCOND", 3, "SIGCOND", 1, "Proposed", "LADOT CAD Std p. 10"),
            ("R-REMOVE", 1, "R-SOLID", 1, "Remove", "LADOT CAD Std pp. 8–9 (Red 1)"),
            ("R-REMOVAL", 1, "R-SOLID", 1, "Remove", "LADOT CAD Std p. 8 (Red 1)"),
            ("R-SIGEQ", 1, "R-SIGEQ", 1, "Remove", "LADOT CAD Std p. 10 (Red 1)"),
            ("R-SIGCOND", 1, "R-SIGCOND", 1, "Remove", "LADOT CAD Std p. 10 (Red 1)"),
            ("B-TEXT", 3, "Continuous", 1, "Annotation", "LADOT CAD Std p. 11 (Proposed Green 3)"),
            ("B-TEXT-EX", 7, "Continuous", 1, "Annotation", "LADOT CAD Std p. 11 (Existing White 7)"),
            ("B-TEXT-RM", 1, "Continuous", 1, "Annotation", "LADOT CAD Std p. 11 (Remove Red 1)"),
            ("B-TEXT-DIM", 50, "Continuous", 1, "Annotation", "LADOT CAD Std p. 11 (Dim Yellow 50)"),
            ("B-TEXT-ST", 4, "Continuous", 1, "Annotation", "LADOT CAD Std p. 11 (Street Cyan 4)"),
            ("FRAME", 7, "Continuous", 1, "Sheet", "LADOT CAD Std p. 11 (Title block)"),
            ("G-SHEET", 7, "Continuous", 1, "Sheet", "SDS sheet border compat"),
            ("G-SHEET-TEXT", 7, "Continuous", 1, "Sheet", "SDS sheet text compat"),
            ("NOPLOT", 8, "Continuous", 0, "Non-Plot", "SDS non-plot guides & coordinate notes"),
            ("VIEWPORTS", 7, "Continuous", 0, "Non-Plot", "Paperspace viewport frames"),
        ],
        "extra_styles": [
            ("15", "romans.shx", 1.5, 1.0, 0.0),
            ("20", "romans.shx", 2.0, 1.0, 0.0),
            ("25", "romans.shx", 2.5, 1.0, 0.0),
            ("25s", "romans.shx", 2.5, 1.0, 15.0),
            ("30", "romans.shx", 3.0, 1.0, 0.0),
            ("30s", "romans.shx", 3.0, 1.0, 15.0),
            ("35", "romans.shx", 3.5, 1.0, 0.0),
            ("40", "romans.shx", 4.0, 1.0, 0.0),
            ("45", "romans.shx", 4.5, 1.0, 0.0),
            ("80", "romans.shx", 8.0, 0.20, 0.0),
            ("STAR", "romans.shx", 1.5, 0.85, 0.0),
        ],
        "standard_notes": [
            "1. STRIPING REMOVAL BY WET SANDBLASTING/GRINDING PER LADOT SPEC 76-016-10; FINAL STRIPING HOT-APPLIED ALKYD THERMOPLASTIC PER SPECS 51-005-10 & 76-012-15.",
            "2. CONTACT LADOT CITYWIDE INVESTIGATIONS (213) 928-9625: (A) 10 WORKING DAYS PRIOR TO MARKOUT, (B) UPON MARKOUT COMPLETION, (C) UPON THERMOPLASTIC COMPLETION.",
            "3. MAINTAIN TEMPORARY OVERLAY MARKERS PER LADOT STD PLAN S-453.0 DURING ALL PHASES OF CONSTRUCTION.",
            "4. CONTINENTAL CROSSWALKS PER LADOT S-481.1 (CONTROLLED) / S-481.0 (UNCONTROLLED); EXCLUSIVE BUS LANE MARKINGS PER S-487.0 OR PROJECT DETAIL.",
            "5. PARKING METER REMOVAL/REINSTALLATION: CALL LADOT PARKING METER DIVISION (213) 473-8270 AT LEAST 5 WORKING DAYS IN ADVANCE.",
            "6. BUS STOP IMPACTS: COORDINATE WITH LA METRO STOPS & ZONES (213) 922-5185 AND METRO OPERATIONS (213) 922-4632 (5 WORKING DAYS ADVANCE).",
            "7. DUAL CALIFORNIA CIVIL PE AND TRAFFIC TE STAMPS + CITY OF LA BUSINESS TAX REG. NO. REQUIRED PER LADOT MCA CHECKLIST.",
            "8. COORDINATE SYSTEM: EPSG:2229 (NAD83 / CALIFORNIA ZONE 5, US SURVEY FEET). 1 DRAWING UNIT = 1 FOOT. PRIMARY PLAN SCALE 1\" = 40'.",
        ],
    },
    "burbank": {
        "slug": "burbank",
        "code": "BURBANK",
        "agency_full": "City of Burbank — Department of Public Works (Traffic Division)",
        "division": "Signing, Striping & Traffic Control Plans (BT-Series)",
        "file_prefix": "BURBANK-STRIPING-TEMPLATE",
        "dim_prefix": "BURBANK",
        "primary_scale": '1" = 40\'',
        "detail_scale": '1" = 20\'',
        "sheet_size": 'Arch-D (36" x 24")',
        "drawing_no_example": "BT-XXXX / T-1",
        "official_sources": [
            ("City of Burbank Traffic Standard Plans (BT-400 to BT-452)", "1992 to Rev. 1 07/23/2025 (27 sheets in SDS)", "Official Burbank Traffic details: BT-409A-1 High Visibility Crosswalk (11/14/2019), BT-410-1 Turn Arrows (11/14/2019), BT-411-1 Stop Bar (11/14/2019), BT-412-1 Sign Post (11/14/2019), BT-415-1 Bike Detector, BT-416 Bike Markings, BT-417 Speed Cushion (07/23/2025), BT-418 Speed Table (07/23/2025)."),
            ("City of Burbank General Traffic Requirements (TC-REQ)", "Revised 03/19/2019 (Rev. 8), approved by Asst. PW Director-Traffic", "Official contractor traffic control hours (6:00–8:30 AM & 3:30–7:00 PM open), Burbank Bus / Metro 5-day notice, Temporary No Parking / BPD Traffic (818) 238-3100, and Burbank TMC 5-day notice (818) 238-3953."),
            ("CA MUTCD 2026 & WATCH Manual + Caltrans Std Specs Sec. 12", "Eff. Jan 18, 2026 / 2026 Std Plans", "Governing statewide signing, striping, and temporary traffic control specifications explicitly mandated by TC-REQ Notes 1–3."),
            ("SDS Official Striping .LIN & Catalog DWGs", "2026 Caltrans A24A–F & CA MUTCD 2026", "Authoritative SDS catalog marking & sign DWG blocks imported verbatim; STRIPING-PLAN.lin & SIGNAL-PLAN.lin true-foot patterns."),
        ],
        "official_vs_compatible": {
            "official": [
                "Standard General Traffic & Construction Notes adapted verbatim from City of Burbank TC-REQ (Rev. 03/19/2019) including lane-closure hours, Burbank TMC (818) 238-3953, Burbank Bus (818) 238-5359, BPD Traffic (818) 238-3100, and PW (818) 238-3915.",
                "Sign hardware specification from Burbank BT-412-1 (11/14/2019): min 0.063\" aluminum, 3M HIP #3930 sheeting + #1160 overlay film, 2\"×2\" 12-ga square post in 2-1/4\" heavy-duty galvanized anchor sleeve (Telespar or equal).",
                "Crosswalk, stop bar, turn arrow, bikeway, and traffic-calming plan callout references aligned with BT-409A-1, BT-410-1, BT-411-1, BT-414/417/418, BT-415-1, and BT-416.",
            ],
            "compatible": [
                "City of Burbank does not publish a public AutoCAD .DWT layer-table manual; therefore the layer schema (E- screened gray 8, P- bold green/cyan/white, R- red dashed, NOPLOT, VIEWPORTS) is independently developed on the unified SDS/LADOT-compatible architecture so basemaps and BlockLab blocks transfer cleanly.",
                "Default text style ROMANS (romans.shx) height 3.25 drawing units (0.08125 in plotted at 1\"=40'), plus ROMANS-20 (1.625 units for 1\"=20' details) and ROMANS-VAR (0.0 height).",
                "Independently drafted Arch-D 36\"×24\" title block (TITLEBLOCK-BURBANK) matching Burbank Public Works / Traffic Division approval signature fields (Public Works Director / Asst. PW Director-Traffic / Traffic Engineer stamp), without copying any proprietary border.",
                "38 SDS catalog pavement marking and traffic sign blocks imported directly from SDS catalog DWGs.",
            ],
        },
        "romans_notes": (
            "Default plan text style is ROMANS (romans.shx) at height 3.25 drawing units (plots 0.08125 in at 1\"=40'). "
            "No published City of Burbank AutoCAD text-height table overrides this default; Burbank standard plan sheets "
            "(BT-409A-1 through BT-418) use clean RomanS-style vector lettering. For 1\"=20' detail insets (e.g., BT-417 "
            "speed cushions or intersection blow-ups), use ROMANS-20 (height 1.625 units) or ROMANS-VAR."
        ),
        "layers": [
            ("E-CL", 8, "CL", 1, "Existing", "SDS/Burbank compat (Screened gray 8)"),
            ("E-CURB", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-DRWY", 8, "Continuous", 1, "Existing", "SDS/Burbank compat (BT-406/452)"),
            ("E-PL", 8, "PHANTOM", 1, "Existing", "SDS/Burbank compat"),
            ("E-STRP", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-STRP-CNTR", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-STRP-LANE", 8, "LANELN", 1, "Existing", "SDS/Burbank compat"),
            ("E-STRP-EDGE", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-STRP-BIKE", 8, "BIKELN", 1, "Existing", "SDS/Burbank compat"),
            ("E-PMARK", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-PMARK-XWLK", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-PMARK-STOP", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-PMARK-PARK", 8, "Continuous", 1, "Existing", "SDS/Burbank compat (BT-404/405)"),
            ("E-PMARK-CURB", 1, "Continuous", 1, "Existing", "Existing red/colored curb"),
            ("E-SIGN", 8, "Continuous", 1, "Existing", "SDS/Burbank compat"),
            ("E-SIGNAL", 8, "Continuous", 1, "Existing", "Existing signal/loop equipment"),
            ("E-SITE", 8, "Continuous", 1, "Existing", "Existing sidewalk/buildings/trees"),
            ("E-UTIL", 9, "SUBSTR", 1, "Existing", "Existing utilities & pullboxes"),
            ("P-CURB", 4, "Continuous", 1, "Proposed", "Proposed curb / bulb-out / island"),
            ("P-STRP", 3, "Continuous", 1, "Proposed", "Proposed solid striping"),
            ("P-STRP-CNTR", 2, "Continuous", 1, "Proposed", "Proposed yellow centerline"),
            ("P-STRP-LANE", 3, "LANELN", 1, "Proposed", "Proposed broken lane line"),
            ("P-STRP-TWLTL", 2, "2WLTL", 1, "Proposed", "Proposed TWLTL"),
            ("P-STRP-BIKE", 3, "BIKELN", 1, "Proposed", "Proposed bike lane (BT-416)"),
            ("P-STRP-CALM", 3, "Continuous", 1, "Proposed", "Speed hump/cushion/table (BT-414/417/418)"),
            ("P-PMARK", 3, "Continuous", 1, "Proposed", "Proposed arrows & legends (BT-410-1)"),
            ("P-PMARK-GREEN", 94, "Continuous", 1, "Proposed", "Detail 39A green bike conflict"),
            ("P-PMARK-RED", 10, "Continuous", 1, "Proposed", "Red transit lane MMA (FHWA IA-22)"),
            ("P-PMARK-XWLK", 3, "Continuous", 1, "Proposed", "High-vis crosswalk (BT-409A-1)"),
            ("P-PMARK-STOP", 3, "Continuous", 1, "Proposed", "Stop / limit line (BT-411-1)"),
            ("P-PMARK-PARK", 3, "Continuous", 1, "Proposed", "Parking stalls (BT-404/405)"),
            ("P-PMARK-CURB", 1, "Continuous", 1, "Proposed", "Proposed red curb"),
            ("P-SIGN", 3, "Continuous", 1, "Proposed", "Proposed signs & posts (BT-412-1/413-1)"),
            ("P-SIGNAL", 3, "Continuous", 1, "Proposed", "Proposed signal / RRFB / PHB"),
            ("P-LOOP-BIKE", 4, "Continuous", 1, "Proposed", "Bicycle detector loop (BT-415-1)"),
            ("P-TEXT", 7, "Continuous", 1, "Annotation", "Proposed callouts (ROMANS 3.25)"),
            ("P-DIM", 2, "Continuous", 1, "Annotation", "Plan dimensions (BURBANK-40)"),
            ("R-STRP", 1, "R-SOLID", 1, "Remove", "Remove existing striping"),
            ("R-PMARK", 1, "R-SOLID", 1, "Remove", "Remove existing markings"),
            ("R-SIGN", 1, "R-SOLID", 1, "Remove", "Remove / relocate signs"),
            ("R-SIGNAL", 1, "R-SIGEQ", 1, "Remove", "Remove signal equipment"),
            ("R-CURB", 1, "R-SOLID", 1, "Remove", "Remove curb / concrete"),
            ("G-SHEET", 7, "Continuous", 1, "Sheet", "Arch-D sheet border & title block"),
            ("G-SHEET-TEXT", 7, "Continuous", 1, "Sheet", "Title block & sheet text"),
            ("G-NOTES", 7, "Continuous", 1, "Sheet", "General & TC-REQ notes"),
            ("NOPLOT", 8, "Continuous", 0, "Non-Plot", "Non-plot guides & coordinate notes"),
            ("VIEWPORTS", 7, "Continuous", 0, "Non-Plot", "Paperspace viewport frames"),
        ],
        "extra_styles": [],
        "standard_notes": [
            "1. ALL TRAFFIC CONTROL DEVICES SHALL CONFORM TO LATEST CA MUTCD, WATCH MANUAL & CALTRANS STD SPECS SEC. 12 (BURBANK TC-REQ NOTES 1-3).",
            "2. PEAK HOURS: ALL TRAVEL LANES OPEN 6:00-8:30 AM & 3:30-7:00 PM ON WORKING DAYS; MIN 1 LANE EACH DIR OPEN 8:30 AM-3:30 PM (TC-REQ NOTE 5).",
            "3. TRANSIT NOTICE: NOTIFY BURBANK BUS (818) 238-5359 OR LA METRO (213) 922-4632 AT LEAST 5 WORKING DAYS BEFORE BUS STOP IMPACTS (TC-REQ NOTE 6).",
            "4. TEMP NO PARKING SIGNS POSTED >= 5 WORKING DAYS PRIOR (MIN 3' HT); NOTIFY BURBANK PD TRAFFIC (818) 238-3100 (TC-REQ NOTE 7).",
            "5. NOTIFY BURBANK TMC (818) 238-3953 5 BUSINESS DAYS PRIOR TO SIGNALIZED CAPACITY REDUCTION; WRITTEN CONSENT REQUIRED BEFORE TOUCHING LOOPS/CAMERAS (TC-REQ 9-10).",
            "6. SIGNS PER BT-412-1: MIN 0.063\" ALUM, 3M HIP #3930 + #1160 OVERLAY, 2\"x2\" 12-GA SQUARE POST IN 2-1/4\" TELESPAR ANCHOR SLEEVE.",
            "7. CROSSWALKS PER BT-409A-1; TURN ARROWS PER BT-410-1; STOP BARS PER BT-411-1; BIKE MARKINGS PER BT-416; SPEED CUSHIONS PER BT-417.",
            "8. COORDINATE SYSTEM: EPSG:2229 (NAD83 / CALIFORNIA ZONE 5, US SURVEY FEET). 1 DRAWING UNIT = 1 FOOT. PRIMARY SCALE 1\" = 40'.",
        ],
    },
    "pasadena": {
        "slug": "pasadena",
        "code": "PASADENA",
        "agency_full": "City of Pasadena — Department of Transportation (DOT)",
        "division": "Signing, Striping & Traffic Control Plans (S-700 Series)",
        "file_prefix": "PASADENA-STRIPING-TEMPLATE",
        "dim_prefix": "PASADENA",
        "primary_scale": '1" = 40\'',
        "detail_scale": '1" = 20\'',
        "sheet_size": 'Arch-D (36" x 24")',
        "drawing_no_example": "S-XXXX / T-1",
        "official_sources": [
            ("City of Pasadena DOT Standard Plans (S-702 to S-718)", "Sheets dated 06/04/2001 to 12/26/2019–2023 (23 pages in SDS)", "Official Pasadena DOT details: S-702 Turn Bay Transition, S-705 SLOW SCHOOL XING, S-707 Speed Humps & Cushions, S-709 Crosswalk Installation (Rev. 2, 12/26/2019), S-710 RPMs, S-711 TWLTL, S-712 Turn Lanes, S-713 Limit Line & STOP, S-714 10' Turn Bay, S-715..S-718 Sign Posts."),
            ("CA MUTCD 2026 & Caltrans Standard Plans 2026", "Eff. Jan 18, 2026 / 09-18-26", "Statewide traffic stripes (A20A–D), arrows/symbols (A24A–G), and curb ramps (A88A–B) referenced across Pasadena PS&E."),
            ("SDS Official Striping .LIN & Catalog DWGs", "2026 Caltrans A24A–F & CA MUTCD 2026", "Authoritative SDS catalog marking & sign DWG blocks imported verbatim; STRIPING-PLAN.lin & SIGNAL-PLAN.lin true-foot patterns."),
        ],
        "official_vs_compatible": {
            "official": [
                "Standard Plan cross-references and construction notes drawn directly from Pasadena S-709 Rev. 2 (12/26/2019: 12\" white/yellow thermoplastic crosswalk striping, 12' crosswalk width, curb face / edge of gutter geometry), S-713 (12\" white limit line & STOP authorization), S-710 (RPM installation), S-711 (TWLTL), S-712/S-714 (turn bays), S-707 (speed cushions), and S-715..S-718 (sign post installation).",
                "Title block approval hierarchy from Pasadena S-709 / S-713: Drawn By, Checked By, Submitted By, Approved By Transportation Administrator, Revision, Units, Plan No., Sheet X of Y.",
            ],
            "compatible": [
                "City of Pasadena does not publish a public AutoCAD .DWT layer manual; therefore the layer architecture (E- screened gray 8 including E-GUTTER for S-709 curb/gutter tie-in, P- bold green/yellow/cyan including P-PMARK-RPM & P-PMARK-SCHOOL, R- red dashed, NOPLOT, VIEWPORTS) is independently developed and compatible with SDS basemaps and BlockLab.",
                "Units standardized to US Survey Feet ($INSUNITS = 2, EPSG:2229), matching Pasadena's 2019 S-709 imperial revision (whereas legacy 2001 sheets S-702/S-713/S-714 showed dual metric/imperial labels).",
                "Default text style ROMANS (romans.shx) height 3.25 drawing units (0.08125 in plotted at 1\"=40'), plus ROMANS-20 (1.625 units for 1\"=20' details) and ROMANS-VAR.",
                "Stop-bar setback note: Pasadena S-709 (2019) depicts a 4' limit line setback at signalized intersections (CA MUTCD §3B.16 min); Adrian's studio default uses 5' setback on proposed striping unless Pasadena DOT directs 4' per S-709 — explicitly recorded on this Source Sheet.",
            ],
        },
        "romans_notes": (
            "Default plan text style is ROMANS (romans.shx) at height 3.25 drawing units (plots 0.08125 in at 1\"=40'). "
            "No published Pasadena DOT AutoCAD text-height manual overrides this default; Pasadena S-709 (2019) uses clean "
            "single-stroke vector lettering in US feet. For 1\"=20' detail viewports, use ROMANS-20 (height 1.625 units) or "
            "ROMANS-VAR. Note: Legacy 2001 Pasadena sheets (S-702, S-713, S-714) show dual metric/imperial dimensions, whereas "
            "2019+ revisions (S-709) and this template operate in US survey feet (EPSG:2229)."
        ),
        "layers": [
            ("E-CL", 8, "CL", 1, "Existing", "SDS/Pasadena compat (Screened gray 8)"),
            ("E-CURB", 8, "Continuous", 1, "Existing", "Existing curb face (S-709)"),
            ("E-GUTTER", 9, "Continuous", 1, "Existing", "Existing edge of gutter (S-709)"),
            ("E-DRWY", 8, "Continuous", 1, "Existing", "SDS/Pasadena compat"),
            ("E-PL", 8, "PHANTOM", 1, "Existing", "Existing property line (S-713)"),
            ("E-STRP", 8, "Continuous", 1, "Existing", "SDS/Pasadena compat"),
            ("E-STRP-CNTR", 8, "Continuous", 1, "Existing", "Existing DYCL centerline"),
            ("E-STRP-LANE", 8, "LANELN", 1, "Existing", "SDS/Pasadena compat"),
            ("E-STRP-TWLTL", 8, "2WLTL", 1, "Existing", "Existing TWLTL (S-711)"),
            ("E-STRP-BIKE", 8, "BIKELN", 1, "Existing", "SDS/Pasadena compat"),
            ("E-PMARK", 8, "Continuous", 1, "Existing", "SDS/Pasadena compat"),
            ("E-PMARK-XWLK", 8, "Continuous", 1, "Existing", "SDS/Pasadena compat"),
            ("E-PMARK-STOP", 8, "Continuous", 1, "Existing", "SDS/Pasadena compat"),
            ("E-PMARK-CURB", 1, "Continuous", 1, "Existing", "Existing painted curb"),
            ("E-SIGN", 8, "Continuous", 1, "Existing", "SDS/Pasadena compat"),
            ("E-SIGNAL", 8, "Continuous", 1, "Existing", "Existing signal equipment"),
            ("E-SITE", 8, "Continuous", 1, "Existing", "Existing sidewalk/buildings/trees"),
            ("P-CURB", 4, "Continuous", 1, "Proposed", "Proposed curb / island / ramp"),
            ("P-STRP", 3, "Continuous", 1, "Proposed", "Proposed solid striping"),
            ("P-STRP-CNTR", 2, "Continuous", 1, "Proposed", "Proposed DYCL (S-702/S-709)"),
            ("P-STRP-LANE", 3, "LANELN", 1, "Proposed", "Proposed lane line"),
            ("P-STRP-TWLTL", 2, "2WLTL", 1, "Proposed", "Proposed TWLTL (S-711)"),
            ("P-STRP-TURN", 3, "Continuous", 1, "Proposed", "Turn bay transitions (S-702/S-712/S-714)"),
            ("P-STRP-BIKE", 3, "BIKELN", 1, "Proposed", "Proposed bike lane"),
            ("P-STRP-CALM", 3, "Continuous", 1, "Proposed", "Speed humps & cushions (S-707)"),
            ("P-PMARK", 3, "Continuous", 1, "Proposed", "Proposed arrows & legends"),
            ("P-PMARK-GREEN", 94, "Continuous", 1, "Proposed", "Detail 39A green bike conflict"),
            ("P-PMARK-RED", 10, "Continuous", 1, "Proposed", "Red transit lane MMA (FHWA IA-22)"),
            ("P-PMARK-XWLK", 3, "Continuous", 1, "Proposed", "12' crosswalk thermoplastic (S-709)"),
            ("P-PMARK-STOP", 3, "Continuous", 1, "Proposed", "12\" limit line & STOP (S-709/S-713)"),
            ("P-PMARK-SCHOOL", 2, "Continuous", 1, "Proposed", "SLOW SCHOOL XING yellow (S-705)"),
            ("P-PMARK-RPM", 4, "Continuous", 1, "Proposed", "Raised pavement markers (S-710)"),
            ("P-PMARK-CURB", 1, "Continuous", 1, "Proposed", "Proposed red curb"),
            ("P-SIGN", 3, "Continuous", 1, "Proposed", "Sign posts & mounts (S-715..S-718)"),
            ("P-SIGNAL", 3, "Continuous", 1, "Proposed", "Proposed signal / RRFB / PHB"),
            ("P-TEXT", 7, "Continuous", 1, "Annotation", "Proposed callouts (ROMANS 3.25)"),
            ("P-DIM", 2, "Continuous", 1, "Annotation", "Plan dimensions (PASADENA-40)"),
            ("R-STRP", 1, "R-SOLID", 1, "Remove", "Remove existing striping"),
            ("R-PMARK", 1, "R-SOLID", 1, "Remove", "Remove existing markings"),
            ("R-SIGN", 1, "R-SOLID", 1, "Remove", "Remove / relocate signs"),
            ("R-SIGNAL", 1, "R-SIGEQ", 1, "Remove", "Remove signal equipment"),
            ("R-CURB", 1, "R-SOLID", 1, "Remove", "Remove curb / concrete"),
            ("G-SHEET", 7, "Continuous", 1, "Sheet", "Arch-D sheet border & title block"),
            ("G-SHEET-TEXT", 7, "Continuous", 1, "Sheet", "Title block & sheet text"),
            ("G-NOTES", 7, "Continuous", 1, "Sheet", "General & Pasadena DOT notes"),
            ("NOPLOT", 8, "Continuous", 0, "Non-Plot", "Non-plot guides & coordinate notes"),
            ("VIEWPORTS", 7, "Continuous", 0, "Non-Plot", "Paperspace viewport frames"),
        ],
        "extra_styles": [],
        "standard_notes": [
            "1. ALL SIGNING, STRIPING & PAVEMENT MARKINGS SHALL CONFORM TO LATEST CA MUTCD & CITY OF PASADENA DOT STANDARD PLANS (S-702 THROUGH S-718).",
            "2. CROSSWALK INSTALLATION PER PASADENA STD PLAN S-709 (REV. 2, 12/26/2019): 12\" WHITE OR YELLOW THERMOPLASTIC; 12' STANDARD CROSSWALK WIDTH.",
            "3. LIMIT LINE PER S-709 / S-713: 12\" WHITE THERMOPLASTIC; 5' SETBACK PREFERRED (4' MIN PER S-709/CA MUTCD SEC. 3B.16 — CONFIRM W/ PASADENA DOT).",
            "4. STOP PAVEMENT MARKINGS INSTALLED ONLY WHEN AUTHORIZED BY TRAFFIC ENGINEER (PASADENA S-713); VERIFY EXISTING LIMIT LINE BEFORE REPAINTING.",
            "5. RAISED PAVEMENT MARKERS PER S-710; TWLTL PER S-711; TURN LANE MARKINGS PER S-702 / S-712 / S-714; SCHOOL XING PER S-705.",
            "6. NEW SIGN POSTS, EXTENSIONS & STOP SIGN REPLACEMENTS PER PASADENA STD PLANS S-715, S-716, S-717 AND S-718.",
            "7. SPEED HUMPS AND SPEED CUSHIONS PER PASADENA STD PLAN S-707; VERIFY FIELD DRAINAGE AND EMERGENCY VEHICLE CLEARANCES.",
            "8. COORDINATE SYSTEM: EPSG:2229 (NAD83 / CALIFORNIA ZONE 5, US SURVEY FEET). 1 DRAWING UNIT = 1 FOOT. PRIMARY SCALE 1\" = 40'.",
        ],
    },
}


def decode_catalog_blocks(tmp: Path, libredwg_dwg2dxf: Path) -> dict[str, dict[str, Any]]:
    """Decode all SDS catalog marking & sign DWGs once into reusable DXF files + provenance metadata."""
    cache: dict[str, dict[str, Any]] = {}
    dec_dir = tmp / "decoded_catalog"
    dec_dir.mkdir(parents=True, exist_ok=True)

    for bname in CATALOG_MARKING_BLOCKS:
        src_dwg = MARKING_DIR / f"{bname}.dwg"
        if not src_dwg.exists():
            raise FileNotFoundError(f"Missing SDS catalog marking DWG: {src_dwg}")
        raw = src_dwg.read_bytes()
        out_dxf = dec_dir / f"{bname}.dxf"
        subprocess.run([str(libredwg_dwg2dxf), "-y", str(src_dwg), "-o", str(out_dxf)], check=True, capture_output=True)
        cache[bname] = {
            "kind": "marking",
            "block_name": bname,
            "dxf": out_dxf,
            "source_rel": str(src_dwg.relative_to(ROOT)),
            "source_sha256": sha256_bytes(raw),
            "source_units": "feet",
            "import_from_msp": False,
        }

    for bname, zip_name, member in CATALOG_SIGN_BLOCKS:
        zpath = SIGN_ZIP_DIR / zip_name
        with zipfile.ZipFile(zpath) as zf:
            raw = zf.read(member)
        src_dwg = dec_dir / f"{bname}.dwg"
        src_dwg.write_bytes(raw)
        out_dxf = dec_dir / f"{bname}.dxf"
        subprocess.run([str(libredwg_dwg2dxf), "-y", str(src_dwg), "-o", str(out_dxf)], check=True, capture_output=True)
        cache[bname] = {
            "kind": "sign",
            "block_name": bname,
            "dxf": out_dxf,
            "source_rel": f"data/reference/cad-block-downloads/{zip_name}::{member}",
            "source_sha256": sha256_bytes(raw),
            "source_units": "inches",
            "import_from_msp": True,
        }
    return cache


def add_titleblock_and_symbols(doc: ezdxf.document.Drawing, spec: dict[str, Any]) -> None:
    """Create agency title block (Arch-D 36x24 inches), North Arrow, and 1\"=40' Graphic Scale Bar blocks."""
    code = spec["code"]
    tb_layer = "FRAME" if code == "LADOT" else "G-SHEET"
    txt_layer = "FRAME" if code == "LADOT" else "G-SHEET-TEXT"

    # 1. NORTH-ARROW block (paperspace inches, radius 0.65")
    na = doc.blocks.new("NORTH-ARROW")
    na.add_circle((0, 0), 0.65, dxfattribs={"layer": "0"})
    na.add_line((0, -0.85), (0, 0.85), dxfattribs={"layer": "0"})
    na.add_line((-0.85, 0), (0.85, 0), dxfattribs={"layer": "0"})
    na.add_lwpolyline([(0, 0.85), (-0.22, 0.20), (0, 0.35), (0.22, 0.20), (0, 0.85)], dxfattribs={"layer": "0"})
    na.add_text("N", dxfattribs={"layer": "0", "style": "ROMANS-VAR", "height": 0.24, "insert": (-0.09, 0.92)})

    # 2. SCALE-BAR-40 block (paperspace inches: 1" = 40', 4" bar = 0 to 160 FT)
    sb = doc.blocks.new("SCALE-BAR-40")
    sb.add_lwpolyline([(0, 0), (4.0, 0), (4.0, 0.14), (0, 0.14), (0, 0)], dxfattribs={"layer": "0"})
    for x in (0.5, 1.0, 2.0, 3.0):
        sb.add_line((x, 0), (x, 0.14), dxfattribs={"layer": "0"})
    sb.add_line((0, 0.07), (4.0, 0.07), dxfattribs={"layer": "0"})
    for x, lbl in [(0.0, "0"), (0.5, "20"), (1.0, "40"), (2.0, "80"), (3.0, "120"), (4.0, "160 FT")]:
        sb.add_text(lbl, dxfattribs={"layer": "0", "style": "ROMANS-VAR", "height": 0.10, "insert": (x - 0.06, 0.20)})
    sb.add_text('SCALE: 1" = 40\' (ORIG. ARCH-D 36"x24")', dxfattribs={"layer": "0", "style": "ROMANS-VAR", "height": 0.10, "insert": (0.0, -0.20)})

    # 3. Agency Arch-D 36" x 24" Title Block (inserted at (0,0) in paperspace SHEET 1)
    tb = doc.blocks.new(f"TITLEBLOCK-{code}")
    # Outer cut line (non-plot guide) + Inner neat border (left binding margin 1.0", others 0.5")
    tb.add_lwpolyline([(0.0, 0.0), (36.0, 0.0), (36.0, 24.0), (0.0, 24.0), (0.0, 0.0)], dxfattribs={"layer": "NOPLOT"})
    tb.add_lwpolyline([(1.0, 0.5), (35.5, 0.5), (35.5, 23.5), (1.0, 23.5), (1.0, 0.5)], dxfattribs={"layer": tb_layer})
    tb.add_lwpolyline([(1.08, 0.58), (35.42, 0.58), (35.42, 23.42), (1.08, 23.42), (1.08, 0.58)], dxfattribs={"layer": tb_layer})

    # Right sign callout strip (1.8" wide at x=33.62..35.42) — meets title block cleanly
    sign_strip_bot = 6.50 if code == "LADOT" else 3.15
    tb.add_line((33.62, sign_strip_bot), (33.62, 23.42), dxfattribs={"layer": tb_layer})
    tb.add_line((33.62, 22.90), (35.42, 22.90), dxfattribs={"layer": tb_layer})
    tb.add_text("SIGN DETAILS", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.13, "insert": (33.78, 23.08)})

    # Bottom title band (y=0.58..3.40) across right portion + agency-specific fields
    if code == "LADOT":
        # Authentic LADOT bottom-right title block + PE/TE stamp block + Revision column
        tb.add_lwpolyline([(24.0, 0.58), (35.42, 0.58), (35.42, 6.50), (24.0, 6.50), (24.0, 0.58)], dxfattribs={"layer": tb_layer})
        # Vertical dividers
        tb.add_line((27.2, 0.58), (27.2, 5.20), dxfattribs={"layer": tb_layer})
        tb.add_line((33.62, 0.58), (33.62, 6.50), dxfattribs={"layer": tb_layer})  # revision strip
        # Horizontal dividers
        for y in (1.25, 2.35, 3.85, 5.20, 5.85):
            tb.add_line((24.0, y), (33.62, y), dxfattribs={"layer": tb_layer})
        tb.add_text("CITY OF LOS ANGELES", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.16, "insert": (28.3, 4.75)})
        tb.add_text("DEPARTMENT OF TRANSPORTATION", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.16, "insert": (27.45, 4.35)})
        tb.add_text("SIGNING AND STRIPING PLAN", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.14, "insert": (28.0, 3.98)})
        tb.add_text("PROJECT CORRIDOR / LIMITS", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.20, "insert": (27.45, 3.10)})
        tb.add_text("FROM [STREET A] TO [STREET B]", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.13, "insert": (27.45, 2.65)})
        tb.add_text("PROJECT NO.: B-PERMIT / PRC-XXXX", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (27.35, 1.85)})
        tb.add_text("DRAWING NO.: A-XXXX   SHEET 1 OF X", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.12, "insert": (27.35, 1.42)})
        tb.add_text("INDEX NUMBER: ______________", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (27.35, 0.82)})
        tb.add_text("INSTALLATION DATES", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (24.20, 4.85)})
        tb.add_text("MARKOUT BEGAN:", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.08, "insert": (24.15, 4.45)})
        tb.add_text("STRIPING COMPLETED:", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.08, "insert": (24.15, 4.05)})
        tb.add_text("DISTRICT: ___  THOMAS GUIDE: ___", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.08, "insert": (24.15, 1.85)})
        tb.add_text("REVIEWED: ___________________", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.09, "insert": (24.15, 6.08)})
        tb.add_text("TRANSPORTATION ENGINEER", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.08, "insert": (24.35, 5.92)})
        tb.add_text("ACCEPTED: ___________________", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.09, "insert": (28.90, 6.08)})
        tb.add_text("SENIOR TRANSPORTATION ENGINEER", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.08, "insert": (29.00, 5.92)})
        tb.add_text("REVISIONS", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (33.85, 6.12)})
        # Dual Civil PE + Traffic TE stamp box (bottom-left per LADOT Geometric Plan Sample)
        tb.add_lwpolyline([(1.08, 0.58), (9.20, 0.58), (9.20, 3.10), (1.08, 3.10), (1.08, 0.58)], dxfattribs={"layer": tb_layer})
        tb.add_circle((5.70, 1.95), 0.78, dxfattribs={"layer": tb_layer})
        tb.add_circle((7.85, 1.95), 0.78, dxfattribs={"layer": tb_layer})
        tb.add_text("CA CIVIL PE", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (5.20, 1.90)})
        tb.add_text("CA TRAFFIC TE", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (7.22, 1.90)})
        tb.add_text("CONSULTANT / EOR FIRM & ADDRESS", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (1.28, 2.30)})
        tb.add_text("CITY OF LA BUSINESS TAX REG. NO.: ########-##", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.09, "insert": (1.28, 0.78)})
    elif code == "BURBANK":
        # Authentic City of Burbank Public Works / Traffic Division bottom title band (per BT-412-1)
        tb.add_lwpolyline([(1.08, 0.58), (35.42, 0.58), (35.42, 3.15), (1.08, 3.15), (1.08, 0.58)], dxfattribs={"layer": tb_layer})
        tb.add_line((1.08, 2.55), (35.42, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((8.50, 0.58), (8.50, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((23.50, 0.58), (23.50, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((29.60, 0.58), (29.60, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_text("CITY OF BURBANK — PUBLIC WORKS DEPARTMENT (TRAFFIC DIVISION)", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.22, "insert": (11.50, 2.74)})
        tb.add_text("REVIEW / INITIAL / DATE", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (1.30, 2.25)})
        tb.add_text("PROJECT TITLE: SIGNING, STRIPING & TRAFFIC PLAN", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.18, "insert": (8.80, 1.98)})
        tb.add_text("APPROVED BY: _____________________   DATE: ________", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (8.80, 1.15)})
        tb.add_text("PUBLIC WORKS DIRECTOR / ASST. PW DIRECTOR - TRAFFIC", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.09, "insert": (10.50, 0.80)})
        tb.add_circle((26.55, 1.56), 0.78, dxfattribs={"layer": tb_layer})
        tb.add_text("CA PE / TE", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (26.05, 1.50)})
        tb.add_text("PLAN / DWG NO.: BT-XXXX", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.14, "insert": (29.85, 1.98)})
        tb.add_text("SCALE: 1\" = 40' (EPSG:2229 FT)", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (29.85, 1.45)})
        tb.add_text("SHEET 1 OF X", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.14, "insert": (29.85, 0.88)})
    else:
        # Authentic City of Pasadena DOT bottom title band (per S-709 / S-713)
        tb.add_lwpolyline([(1.08, 0.58), (35.42, 0.58), (35.42, 3.15), (1.08, 3.15), (1.08, 0.58)], dxfattribs={"layer": tb_layer})
        tb.add_line((1.08, 2.55), (35.42, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((7.80, 0.58), (7.80, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((23.50, 0.58), (23.50, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((29.20, 0.58), (29.20, 2.55), dxfattribs={"layer": tb_layer})
        tb.add_line((1.08, 1.90), (7.80, 1.90), dxfattribs={"layer": tb_layer})
        tb.add_line((1.08, 1.24), (7.80, 1.24), dxfattribs={"layer": tb_layer})
        tb.add_text("CITY OF PASADENA — DEPARTMENT OF TRANSPORTATION", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.22, "insert": (12.20, 2.74)})
        tb.add_text("DRAWN BY:", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (1.25, 2.26)})
        tb.add_text("CHECKED BY:", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (1.25, 1.60)})
        tb.add_text("SUBMITTED BY:", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.10, "insert": (1.25, 0.94)})
        tb.add_text("SIGNING, STRIPING & TRAFFIC PLAN", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.18, "insert": (8.20, 1.98)})
        tb.add_text("APPROVED BY: ______________________   DATE: ________", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (8.20, 1.15)})
        tb.add_text("TRANSPORTATION ADMINISTRATOR", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.09, "insert": (9.80, 0.80)})
        tb.add_circle((26.35, 1.56), 0.78, dxfattribs={"layer": tb_layer})
        tb.add_text("CA PE / TE", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (25.85, 1.50)})
        tb.add_text("REV: 0   UNITS: US FT", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.11, "insert": (29.45, 2.15)})
        tb.add_text("PLAN NO.: S-XXXX", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.16, "insert": (29.45, 1.52)})
        tb.add_text("SHEET 1 OF X", dxfattribs={"layer": txt_layer, "style": "ROMANS-VAR", "height": 0.14, "insert": (29.45, 0.88)})


def populate_modelspace_template(doc: ezdxf.document.Drawing, spec: dict[str, Any]) -> None:
    """Populate Modelspace with clean EPSG:2229 coordinate guidance, Standard Agency Notes,
    Existing/Proposed/Removed Legend, and a Non-Plot Staging Strip of imported SDS catalog blocks."""
    import textwrap
    from ezdxf import bbox as ezbbox

    msp = doc.modelspace()
    code = spec["code"]
    p_strp = "P-STRP"
    e_strp = "E-STRP"
    r_strp = "R-REMOVE" if code == "LADOT" else "R-STRP"
    t_layer = "B-TEXT" if code == "LADOT" else "P-TEXT"

    # 1. Coordinate & Units Guidance Frame (NOPLOT, 480 x 285 ft)
    msp.add_lwpolyline([(0, 0), (480, 0), (480, 285), (0, 285), (0, 0)], dxfattribs={"layer": "NOPLOT"})
    msp.add_text(
        f"{spec['agency_full'].upper()} — CAD STRIPING TEMPLATE ({spec['primary_scale']} / ARCH-D)",
        dxfattribs={"layer": t_layer, "style": "ROMANS", "height": 3.25, "insert": (10, 271)},
    )
    msp.add_text(
        "COORDINATE GUIDANCE: EPSG:2229 (NAD83 / CALIFORNIA ZONE 5, US SURVEY FEET) | $INSUNITS=2 | LTSCALE=1 | PSLTSCALE=0 | ROMANS HT=3.25",
        dxfattribs={"layer": "NOPLOT", "style": "ROMANS", "height": 3.25, "insert": (10, 261)},
    )

    # 2. Existing vs. Proposed vs. Removed Linework Legend (x=10..202, y=156..252)
    msp.add_lwpolyline([(10, 156), (202, 156), (202, 252), (10, 252), (10, 156)], dxfattribs={"layer": "NOPLOT"})
    msp.add_text("EXISTING / PROPOSED / REMOVED LEGEND", dxfattribs={"layer": t_layer, "style": "ROMANS", "height": 3.25, "insert": (16, 242)})
    legend_rows = [
        (e_strp, "Continuous", "EXISTING STRIPING TO REMAIN (SCREENED)"),
        (e_strp, "LANELN", "EXISTING BROKEN LANE LINE (7' / 17')"),
        (p_strp, "Continuous", "PROPOSED SOLID STRIPING (THERMOPLASTIC)"),
        (p_strp, "LANELN", "PROPOSED LANE LINE (LANELN 7' / 17')"),
        (p_strp, "BIKELN", "PROPOSED BIKE LANE DASH (BIKELN 4' / 8')"),
        (r_strp, "R-SOLID", "REMOVE EXISTING STRIPING (R-SOLID)"),
        (r_strp, "R-LANELN", "REMOVE BROKEN LANE LINE (R-LANELN)"),
    ]
    y = 230.0
    for lyr, lt, lbl in legend_rows:
        msp.add_line((16, y + 1.5), (54, y + 1.5), dxfattribs={"layer": lyr, "linetype": lt})
        msp.add_text(lbl, dxfattribs={"layer": t_layer, "style": "ROMANS", "height": 3.25, "insert": (60, y)})
        y -= 10.5

    # 3. Standard Agency Construction Notes Block (x=212..470, y=156..252 — cleanly wrapped!)
    msp.add_lwpolyline([(212, 156), (470, 156), (470, 252), (212, 252), (212, 156)], dxfattribs={"layer": "NOPLOT"})
    msp.add_text(f"{code} STANDARD CONSTRUCTION NOTES", dxfattribs={"layer": t_layer, "style": "ROMANS", "height": 3.25, "insert": (218, 242)})
    ny = 233.0
    for note in spec["standard_notes"]:
        for idx_l, ln in enumerate(textwrap.wrap(note, width=102)):
            prefix = "" if idx_l == 0 else "   "
            msp.add_text(prefix + ln, dxfattribs={"layer": t_layer, "style": "ROMANS-20", "height": 1.625, "insert": (218, ny)})
            ny -= 4.4
        ny -= 1.2

    # 4. Imported SDS Catalog Pavement Marking Staging Strip (x=10..470, y=76..148)
    msp.add_lwpolyline([(10, 76), (470, 76), (470, 148), (10, 148), (10, 76)], dxfattribs={"layer": "NOPLOT"})
    msp.add_text(
        "SDS CATALOG PAVEMENT MARKING BLOCKS (IMPORTED VERBATIM FROM PUBLIC/DOWNLOADS/MARKINGS/CAD/ — DO NOT REDRAW)",
        dxfattribs={"layer": "NOPLOT", "style": "ROMANS", "height": 3.25, "insert": (16, 139)},
    )
    sample_marks = [
        "CT-A24A-TYPE-I-10FT", "CT-A24A-TYPE-IV-L", "CT-A24A-TYPE-IV-R",
        "CT-A24A-BIKE-LANE-ARROW", "CT-A24C-BIKE-SYMBOL", "CT-A24C-SHARROW",
        "CT-A24D-STOP", "CT-A24D-YIELD", "CT-A24E-BUS", "CT-A24E-ONLY",
        "CT-A24E-LANE", "CT-A24F-CONTINENTAL",
    ]
    mx = 32.0
    for bm in sample_marks:
        if bm in doc.blocks:
            ext = ezbbox.extents(doc.blocks.get(bm))
            cx = (ext.extmin.x + ext.extmax.x) / 2.0
            cy = (ext.extmin.y + ext.extmax.y) / 2.0
            msp.add_blockref(bm, (mx - cx, 112.0 - cy), dxfattribs={"layer": "P-PMARK"})
            lbl = bm.replace("CT-", "")
            msp.add_text(lbl, dxfattribs={"layer": "NOPLOT", "style": "ROMANS-20", "height": 1.625, "insert": (mx - len(lbl) * 0.65, 81)})
            mx += 37.5

    # 5. Imported SDS Catalog Sign Staging Strip (x=10..470, y=10..68)
    msp.add_lwpolyline([(10, 10), (470, 10), (470, 68), (10, 68), (10, 10)], dxfattribs={"layer": "NOPLOT"})
    msp.add_text(
        "SDS CATALOG SIGN BLOCKS (IMPORTED VERBATIM — STAGED AT 0.25x CALLOUT SCALE; TRUE FEET INSERTION = 1/12)",
        dxfattribs={"layer": "NOPLOT", "style": "ROMANS", "height": 3.25, "insert": (16, 59)},
    )
    sx = 28.0
    for bname, _, _ in CATALOG_SIGN_BLOCKS:
        if bname in doc.blocks:
            msp.add_blockref(bname, (sx, 38.0), dxfattribs={"layer": "P-SIGN", "xscale": 0.25, "yscale": 0.25})
            lbl = bname.replace("SIGN-", "")
            msp.add_text(lbl, dxfattribs={"layer": "NOPLOT", "style": "ROMANS-20", "height": 1.625, "insert": (sx - len(lbl) * 0.65, 15)})
            sx += 32.5


def build_agency_drawing(
    spec: dict[str, Any],
    catalog_cache: dict[str, dict[str, Any]],
    tmp: Path,
    libredwg_dxf2dwg: Path,
    libredwg_dwg2dxf: Path,
    libdxfrw_dwg2dxf: Path,
) -> dict[str, Any]:
    """Build DXF, DWG, and DWT for one agency and verify both DWG & DWT in two independent readers."""
    code = spec["code"]
    slug = spec["slug"]
    out_dir = OUT_ROOT / slug
    out_dir.mkdir(parents=True, exist_ok=True)

    doc = ezdxf.new("R2000", setup=False)
    for var, val in (
        ("$INSUNITS", 2),
        ("$MEASUREMENT", 0),
        ("$LUNITS", 2),
        ("$LUPREC", 2),
        ("$LTSCALE", 1.0),
        ("$PSLTSCALE", 0),
        ("$ELEVATION", 0.0),
        ("$THICKNESS", 0.0),
        ("$PLINEGEN", 1),
        ("$TEXTSIZE", 3.25),
    ):
        doc.header[var] = val

    # Linetypes from SDS official STRIPING-PLAN.lin + SIGNAL-PLAN.lin + civil extras
    loaded_linetypes: list[str] = ["Continuous"]
    for lin_src in (parse_simple_lin(STRIPING_LIN), parse_simple_lin(SIGNAL_LIN), EXTRA_CIVIL_LINETYPES):
        for lt_name, pattern, desc in lin_src:
            if lt_name not in doc.linetypes:
                doc.linetypes.add(lt_name, pattern=pattern, description=desc)
                loaded_linetypes.append(lt_name)

    # Text Styles — ROMANS height 3.25 is default!
    doc.styles.add("ROMANS", font="romans.shx", dxfattribs={"height": 3.25, "width": 1.0})
    doc.styles.add("ROMANS-VAR", font="romans.shx", dxfattribs={"height": 0.0, "width": 1.0})
    doc.styles.add("ROMANS-20", font="romans.shx", dxfattribs={"height": 1.625, "width": 1.0})
    doc.styles.add("ROMANS-OBL", font="romans.shx", dxfattribs={"height": 3.25, "width": 1.0, "oblique": 15.0})
    doc.styles.add("ROMANS-STREET", font="romans.shx", dxfattribs={"height": 6.5, "width": 1.0, "oblique": 20.0})
    for st_name, st_font, st_h, st_w, st_obl in spec["extra_styles"]:
        if st_name not in doc.styles:
            doc.styles.add(st_name, font=st_font, dxfattribs={"height": st_h, "width": st_w, "oblique": st_obl})
    doc.header["$TEXTSTYLE"] = "ROMANS"

    # Layers
    for lyr_name, lyr_col, lyr_lt, lyr_plot, _, _ in spec["layers"]:
        if lyr_name in doc.layers:
            continue
        lt_use = lyr_lt if lyr_lt in doc.linetypes else "Continuous"
        lyr = doc.layers.add(lyr_name, color=lyr_col, linetype=lt_use)
        if lyr_plot == 0:
            lyr.dxf.plot = 0

    # Dimension Styles
    if "Standard" not in doc.dimstyles:
        std_d = doc.dimstyles.new("Standard")
    else:
        std_d = doc.dimstyles.get("Standard")
    std_d.dxf.dimtxsty = "ROMANS"
    std_d.dxf.dimtxt = 3.25
    std_d.dxf.dimasz = 2.5

    d40_name = f"{spec['dim_prefix']}-40"
    d40 = doc.dimstyles.new(d40_name)
    d40.dxf.dimtxsty = "ROMANS"
    d40.dxf.dimtxt = 3.25
    d40.dxf.dimasz = 2.5
    d40.dxf.dimexe = 1.5
    d40.dxf.dimexo = 1.0
    d40.dxf.dimgap = 0.8
    d40.dxf.dimdec = 1
    d40.dxf.dimpost = "<>'"

    d20_name = f"{spec['dim_prefix']}-20"
    d20 = doc.dimstyles.new(d20_name)
    d20.dxf.dimtxsty = "ROMANS-VAR"
    d20.dxf.dimtxt = 1.625
    d20.dxf.dimasz = 1.25
    d20.dxf.dimexe = 0.75
    d20.dxf.dimexo = 0.5
    d20.dxf.dimgap = 0.4
    d20.dxf.dimdec = 1
    d20.dxf.dimpost = "<>'"

    dps = doc.dimstyles.new("ARCH-D-PS")
    dps.dxf.dimtxsty = "ROMANS-VAR"
    dps.dxf.dimtxt = 0.08125
    dps.dxf.dimasz = 0.0625
    dps.dxf.dimexe = 0.05
    dps.dxf.dimexo = 0.03
    doc.header["$DIMSTYLE"] = d40_name

    # Import EVERY SDS catalog marking & sign block verbatim via Importer (NEVER redrawn!)
    imported_blocks: list[dict[str, Any]] = []
    for bname, meta in catalog_cache.items():
        src = ezdxf.readfile(meta["dxf"])
        if meta["import_from_msp"]:
            sb = src.blocks.new(bname)
            for ent in list(src.modelspace()):
                sb.add_entity(ent.copy())
        if bname not in src.blocks:
            raise RuntimeError(f"Expected block {bname} not found in {meta['dxf']}")
        imp = Importer(src, doc)
        imp.import_block(bname, rename=False)
        imp.finalize()
        ent_count = len(list(doc.blocks.get(bname)))
        if ent_count == 0:
            raise RuntimeError(f"Imported block {bname} has 0 entities!")
        imported_blocks.append({
            "block_name": bname,
            "kind": meta["kind"],
            "entity_count": ent_count,
            "source_units": meta["source_units"],
            "source": meta["source_rel"],
            "source_sha256": meta["source_sha256"],
        })

    # Add agency title block, north arrow, scale bar, and modelspace reference/staging setup
    add_titleblock_and_symbols(doc, spec)
    populate_modelspace_template(doc, spec)

    # Configure Arch-D 36" x 24" Paperspace Layout (rename default Layout1 -> SHEET 1 for dual-reader fidelity)
    doc.layouts.rename("Layout1", "SHEET 1")
    ps = doc.layouts.get("SHEET 1")
    ps.page_setup(size=(36, 24), margins=(0, 0, 0, 0), units="inch")
    tb_layer = "FRAME" if code == "LADOT" else "G-SHEET"
    ps.add_blockref(f"TITLEBLOCK-{code}", (0.0, 0.0), dxfattribs={"layer": tb_layer})
    na_pos = (22.6, 2.0) if code == "LADOT" else (32.2, 4.35)
    ps.add_blockref("NORTH-ARROW", na_pos, dxfattribs={"layer": tb_layer})
    ps.add_blockref("SCALE-BAR-40", (11.2, 1.35 if code == "LADOT" else 3.85), dxfattribs={"layer": tb_layer})
    # Scaled 1" = 40' viewport viewing modelspace staging/plan canvas
    vp_h = 16.5 if code == "LADOT" else 19.2
    vp_cy = 14.8 if code == "LADOT" else 13.4
    ps.add_viewport(
        center=(17.3, vp_cy),
        size=(32.0, vp_h),
        view_center_point=(210.0, 130.0),
        view_height=vp_h * 40.0,
        dxfattribs={"layer": "VIEWPORTS"},
    )

    auditor = doc.audit()
    if auditor.errors:
        raise RuntimeError(f"ezdxf audit errors for {code}: {auditor.errors[:5]}")

    prefix = spec["file_prefix"]
    dxf_path = out_dir / f"{prefix}.dxf"

    doc.saveas(dxf_path)
    return encode_and_verify(spec, dxf_path, imported_blocks, loaded_linetypes, tmp,
                             libredwg_dxf2dwg, libredwg_dwg2dxf, libdxfrw_dwg2dxf)


def encode_and_verify(
    spec: dict[str, Any],
    dxf_path: Path,
    imported_blocks: list[dict[str, Any]],
    loaded_linetypes: list[str],
    tmp: Path,
    libredwg_dxf2dwg: Path,
    libredwg_dwg2dxf: Path,
    libdxfrw_dwg2dxf: Path,
) -> dict[str, Any]:
    """Write the DWG and DWT from an agency DXF and check both in two independent readers."""
    code = spec["code"]
    slug = spec["slug"]
    dwg_path = dxf_path.with_suffix(".dwg")
    dwt_path = dxf_path.with_suffix(".dwt")
    d40_name = f"{spec['dim_prefix']}-40"
    d20_name = f"{spec['dim_prefix']}-20"

    # Encode to native AutoCAD 2013 DWG (AC1027) via the patched LibreDWG dxf2dwg. AutoCAD 2000 output misplaces
    # the sheet's plan viewport. The 2013 copy of the DXF carries its text as UTF-8.
    source = ezdxf.readfile(dxf_path)
    source.dxfversion = "AC1027"
    encode_dxf = tmp / f"{slug}_2013.dxf"
    source.saveas(encode_dxf)
    conv = subprocess.run(
        [str(libredwg_dxf2dwg), "-y", "--as", "r2013", str(encode_dxf), "-o", str(dwg_path)],
        capture_output=True,
        text=True,
    )
    if conv.returncode != 0 or dwg_path.read_bytes()[:6] != b"AC1027":
        raise RuntimeError(f"dxf2dwg failed for {code}: rc={conv.returncode} stderr={conv.stderr[-400:]}")
    # AutoCAD .DWT template is native AC1027 DWG binary format
    shutil.copyfile(dwg_path, dwt_path)
    no_plot = {row[0] for row in spec["layers"] if row[3] == 0} | {"Defpoints"}
    source_views = sheet_views(source)
    source_texts = drawing_texts(source)

    # Independent verification in TWO real DWG readers (LibreDWG dwg2dxf + LibreCAD libdxfrw dwg2dxf)
    expected_layers = [row[0] for row in spec["layers"]]
    expected_blocks = [b["block_name"] for b in imported_blocks] + [f"TITLEBLOCK-{code}", "NORTH-ARROW", "SCALE-BAR-40"]
    expected_dimstyles = [d40_name, d20_name, "ARCH-D-PS", "Standard"]

    reader_results: dict[str, Any] = {}
    for target_ext, target_file in [("dwg", dwg_path), ("dwt", dwt_path)]:
        for rname in ("libredwg", "libdxfrw"):
            rb_dxf = tmp / f"{slug}_{target_ext}_{rname}.dxf"
            if rname == "libredwg":
                cmd = [str(libredwg_dwg2dxf), "-y", str(target_file), "-o", str(rb_dxf)]
            else:
                in_for_drw = target_file
                if target_file.suffix.lower() == ".dwt":
                    in_for_drw = tmp / f"{slug}_{target_ext}_for_libdxfrw.dwg"
                    shutil.copyfile(target_file, in_for_drw)
                cmd = [str(libdxfrw_dwg2dxf), str(in_for_drw), "-o", str(rb_dxf), "-v2007", "-y"]
            rr = subprocess.run(cmd, capture_output=True, text=True)
            if rr.returncode != 0 or not rb_dxf.exists():
                raise RuntimeError(f"{rname} failed reading {target_file.name}: {(rr.stderr or rr.stdout)[-300:]}")
            rb = ezdxf.readfile(rb_dxf)
            st_romans = rb.styles.get("ROMANS") if "ROMANS" in rb.styles else None
            missing_layers = [l for l in expected_layers if l not in rb.layers]
            missing_blocks = [b for b in expected_blocks if b not in rb.blocks]
            empty_blocks = [b for b in expected_blocks if b in rb.blocks and len(list(rb.blocks.get(b))) == 0]
            missing_dims = [d for d in expected_dimstyles if d not in rb.dimstyles]
            rb_no_plot = {l.dxf.name for l in rb.layers if l.dxf.get("plot", 1) == 0}
            lost_texts = source_texts - drawing_texts(rb)
            # libdxfrw does not read sheet viewports; LibreDWG checks them
            views_ok = rname == "libdxfrw" or sheet_views(rb) == source_views
            ok = (
                rb.header.get("$INSUNITS") == 2
                and st_romans is not None
                and st_romans.dxf.font.lower() == "romans.shx"
                and abs(float(st_romans.dxf.height) - 3.25) < 1e-4
                and not missing_layers
                and not missing_blocks
                and not empty_blocks
                and not missing_dims
                and no_plot <= rb_no_plot
                and rb_no_plot <= no_plot
                and not lost_texts
                and views_ok
            )
            reader_results[f"{target_ext}_{rname}"] = {
                "status": "PASS" if ok else "FAIL",
                "reader": rname,
                "file": target_file.name,
                "dxf_version": rb.dxfversion,
                "insunits": rb.header.get("$INSUNITS"),
                "textsize": rb.header.get("$TEXTSIZE"),
                "romans_font": st_romans.dxf.font if st_romans else None,
                "romans_height": float(st_romans.dxf.height) if st_romans else None,
                "layer_count": len(list(rb.layers)),
                "dimstyle_count": len(list(rb.dimstyles)),
                "linetype_count": len(list(rb.linetypes)),
                "block_count": len([b for b in rb.blocks if not b.name.startswith("*")]),
                "missing_layers": missing_layers,
                "missing_blocks": missing_blocks,
                "empty_blocks": empty_blocks,
                "missing_dimstyles": missing_dims,
                "no_plot_layers": sorted(rb_no_plot),
                "lost_texts": sorted(lost_texts)[:5],
                "sheet_viewports": "PASS" if views_ok and rname == "libredwg" else "FAIL" if not views_ok else "not read by libdxfrw",
            }
            if not ok:
                raise RuntimeError(f"Independent reader verification FAILED ({target_ext}/{rname}): {reader_results[f'{target_ext}_{rname}']}")

    return {
        "agency": spec["agency_full"],
        "slug": slug,
        "code": code,
        "files": {
            "dwt": {"name": dwt_path.name, "bytes": dwt_path.stat().st_size, "sha256": sha256_bytes(dwt_path.read_bytes())},
            "dwg": {"name": dwg_path.name, "bytes": dwg_path.stat().st_size, "sha256": sha256_bytes(dwg_path.read_bytes())},
            "dxf": {"name": dxf_path.name, "bytes": dxf_path.stat().st_size, "sha256": sha256_bytes(dxf_path.read_bytes())},
        },
        "units": {"insunits": 2, "label": "US Survey Feet (1 drawing unit = 1 ft)", "crs": "EPSG:2229 (NAD83 / California Zone 5 ftUS)"},
        "text_style_default": {"name": "ROMANS", "font": "romans.shx", "height": 3.25, "plotted_at_40_scale_in": 0.08125},
        "sheet_setup": {"size": spec["sheet_size"], "primary_scale": spec["primary_scale"], "detail_scale": spec["detail_scale"], "layout": "SHEET 1"},
        "layer_count": len(spec["layers"]),
        "linetypes": loaded_linetypes,
        "dimstyles": expected_dimstyles,
        "imported_catalog_blocks": imported_blocks,
        "template_blocks": [f"TITLEBLOCK-{code}", "NORTH-ARROW", "SCALE-BAR-40"],
        "verification": reader_results,
    }


def sheet_views(doc: ezdxf.document.Drawing) -> list[tuple[float, ...]]:
    """Center, size, target and height of every viewport on SHEET 1, the sheet's own view first."""
    return [
        tuple(round(v, 3) for v in (*view.dxf.center.vec2, view.dxf.width, view.dxf.height,
                                    *view.dxf.view_center_point.vec2, view.dxf.view_height))
        for view in sorted(doc.layouts.get("SHEET 1").query("VIEWPORT"), key=lambda v: v.dxf.id)
    ]


def drawing_texts(doc: ezdxf.document.Drawing) -> set[str]:
    return {t.dxf.text for block in doc.blocks for t in block.query("TEXT")}


def archivo_font_css() -> str:
    faces = []
    for w, fn in [(400, "Archivo-Regular.ttf"), (500, "Archivo-Medium.ttf"), (600, "Archivo-SemiBold.ttf"), (700, "Archivo-Bold.ttf"), (800, "Archivo-Bold.ttf")]:
        fp = ARCHIVO_DIR / fn
        if not fp.exists():
            raise FileNotFoundError(f"Missing {fp}: set ARCHIVO_DIR to the folder with the Archivo fonts")
        else:
            b64 = base64.b64encode(fp.read_bytes()).decode("ascii")
            faces.append(f"@font-face {{ font-family: 'Archivo'; font-weight: {w}; src: url(data:font/ttf;base64,{b64}) format('truetype'); }}")
    return "\n".join(faces)


def write_source_sheets(spec: dict[str, Any], info: dict[str, Any], built_at: str) -> tuple[Path, Path]:
    """Write 1-page SOURCE-SHEET.md and print-ready 1-page SOURCE-SHEET.pdf (Archivo + Personal Esquina Palette)."""
    out_dir = OUT_ROOT / spec["slug"]
    md_path = out_dir / "SOURCE-SHEET.md"
    pdf_path = out_dir / "SOURCE-SHEET.pdf"

    src_rows_md = "\n".join(f"| **{t}** | {ed} | {notes} |" for t, ed, notes in spec["official_sources"])
    off_li_md = "\n".join(f"- {item}" for item in spec["official_vs_compatible"]["official"])
    comp_li_md = "\n".join(f"- {item}" for item in spec["official_vs_compatible"]["compatible"])
    lyr_rows_md = "\n".join(
        f"| `{n}` | ACI {c} | `{lt}` | {'No-Plot' if pl == 0 else 'Plot'} | {cat} | {src} |"
        for n, c, lt, pl, cat, src in spec["layers"]
    )
    blk_count = len(info["imported_catalog_blocks"])
    md_text = f"""# {spec['agency_full']} — CAD Template Source Sheet

**Template Files:** `{info['files']['dwt']['name']}`, `{info['files']['dwg']['name']}`, `{info['files']['dxf']['name']}`
**Published:** {built_at} | **Units & CRS:** `EPSG:2229` (NAD83 / CA Zone 5, US Survey Feet, `$INSUNITS = 2`, 1 unit = 1 ft) | **Sheet:** {spec['sheet_size']} (`{spec['primary_scale']}` primary / `{spec['detail_scale']}` detail)

## 1. Official Agency Standards vs. Independently Developed Compatible Elements

### Official Agency Standard Elements
{off_li_md}

### Independently Developed & Compatible Elements
{comp_li_md}

## 2. Authoritative Source Documents & Revision Dates

| Source Document | Edition / Revision Date | Governing Scope in This Template |
|---|---|---|
{src_rows_md}

## 3. Text Style (`ROMANS 3.25`), Plot Scale & Agency Exceptions

{spec['romans_notes']}

- **Default Active Style:** `ROMANS` (`romans.shx`, fixed height `3.25` drawing units; `$TEXTSIZE = 3.25`).
- **Dimension Styles:** `{spec['dim_prefix']}-40` (`1"=40'`, `dimtxt=3.25`), `{spec['dim_prefix']}-20` (`1"=20'`, `dimtxt=1.625`), `ARCH-D-PS` (paperspace inches).
- **Linetype Scaling:** `$LTSCALE = 1.0`, `$PSLTSCALE = 0` so true-foot patterns (`STRIPING-PLAN.lin` & `SIGNAL-PLAN.lin`) read true in model space.
- **No-Plot Layer Note:** `NOPLOT`, `VIEWPORTS` and `Defpoints` are set to no-plot in the DWG, DWT and DXF.

## 4. Imported SDS Catalog Blocks ({blk_count} Verbatim Blocks — Never Redrawn)

All **{blk_count}** traffic sign and pavement marking blocks (24 Caltrans A24A–F / PM pavement markings from `public/downloads/markings/cad/*.dwg` + 14 CA MUTCD signs from `data/reference/cad-block-downloads/*.zip`) are imported directly from the canonical SDS catalog DWGs with SHA-256 provenance recorded in `manifest.json`. Sign blocks retain native inch contours and are staged at `1/12` scale in model space.

## 5. Layer Architecture ({len(spec['layers'])} Layers)

| Layer | ACI Color | Linetype | Plot | Role | Provenance |
|---|---|---|---|---|---|
{lyr_rows_md}

## 6. Independent Reader Verification Receipt

Both `{info['files']['dwg']['name']}` and `{info['files']['dwt']['name']}` (`AC1027`, AutoCAD 2013 and later) were opened and read back through **two independent real DWG readers**:
- **LibreDWG (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `{len(spec['layers'])}` layers, all `4` dimstyles, and all `{blk_count + 3}` blocks verified non-empty.
- **LibreCAD `libdxfrw` (`dwg2dxf`):** PASS — `$INSUNITS=2`, `ROMANS` (`romans.shx`, `3.25`), all `{len(spec['layers'])}` layers, all `4` dimstyles, and all `{blk_count + 3}` blocks verified non-empty.
"""
    md_path.write_text(md_text, encoding="utf-8")

    # Build strict 1-page print-ready Letter Portrait PDF (Archivo + Adrian Personal Esquina Palette)
    esc = html.escape
    src_rows_html = "".join(
        f"<tr><td><strong>{esc(t)}</strong></td><td>{esc(ed)}</td><td>{esc(notes)}</td></tr>"
        for t, ed, notes in spec["official_sources"]
    )
    off_li_html = "".join(f"<li>{esc(x)}</li>" for x in spec["official_vs_compatible"]["official"])
    comp_li_html = "".join(f"<li>{esc(x)}</li>" for x in spec["official_vs_compatible"]["compatible"])
    # Compact layer summary grouped by category for strict 1-page fit
    by_cat: dict[str, list[str]] = {}
    for n, c, lt, pl, cat, _ in spec["layers"]:
        by_cat.setdefault(cat, []).append(f"{n}({c})")
    lyr_summary_html = "".join(
        f"<tr><td><strong>{esc(cat)}</strong></td><td>{esc(', '.join(vals))}</td></tr>"
        for cat, vals in by_cat.items()
    )

    pdf_html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{esc(spec['code'])} CAD Template — Source Sheet</title>
<style>
{archivo_font_css()}
@page {{ size: letter portrait; margin: 0.34in 0.42in 0.34in 0.42in; }}
* {{ box-sizing: border-box; border-radius: 0px !important; }}
html, body {{ margin: 0; padding: 0; background: #FFFFFF; color: #22221F; font-family: 'Archivo', sans-serif; font-size: 7.5pt; line-height: 1.28; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
.hdr {{ background: #22221F; color: #F6F1E7; padding: 9px 14px; border-left: 7px solid #6E2B3F; margin-bottom: 6px; }}
.kicker {{ font-size: 6.8pt; font-weight: 800; letter-spacing: 0.09em; text-transform: uppercase; color: #E2CBA0; margin-bottom: 2px; }}
.hdr h1 {{ margin: 0 0 3px 0; font-size: 13.2pt; font-weight: 800; color: #FFFFFF; }}
.hdr-meta {{ font-size: 7.2pt; color: #CACFC1; }}
.kpis {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 6px; }}
.kpi {{ background: #F6F1E7; border: 1px solid #22221F; border-top: 3px solid #2E563B; padding: 5px 7px; }}
.kpi.alt {{ border-top-color: #6E2B3F; }}
.kv {{ font-size: 10.5pt; font-weight: 800; color: #22221F; }}
.kl {{ font-size: 6.2pt; font-weight: 700; text-transform: uppercase; color: #52514B; margin-top: 1px; }}
h2 {{ font-size: 8.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #22221F; border-bottom: 1.5px solid #2E563B; padding-bottom: 1.5px; margin: 6px 0 4px 0; }}
.grid2 {{ display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 5px; }}
.box {{ background: #FAF8F3; border: 1px solid #CACFC1; border-top: 3px solid #2E563B; padding: 5px 8px; }}
.box.comp {{ border-top-color: #6E2B3F; }}
.box h3 {{ margin: 0 0 3px 0; font-size: 7.6pt; font-weight: 800; text-transform: uppercase; color: #22221F; }}
ul {{ margin: 0; padding-left: 13px; }}
li {{ margin-bottom: 2px; }}
table {{ width: 100%; border-collapse: collapse; margin-bottom: 5px; font-size: 7.0pt; }}
th {{ background: #22221F; color: #F6F1E7; text-align: left; padding: 3px 5px; font-size: 6.6pt; text-transform: uppercase; border: 1px solid #22221F; }}
td {{ padding: 2.8px 5px; border: 1px solid #CACFC1; vertical-align: top; }}
tr:nth-child(even) td {{ background: #FAF8F3; }}
.note {{ background: #F6F1E7; border: 1px solid #CACFC1; border-left: 4px solid #2E563B; padding: 5px 8px; margin-bottom: 5px; font-size: 7.2pt; }}
.stamp {{ border: 1.2px solid #22221F; background: #F6F1E7; padding: 5px 9px; display: flex; justify-content: space-between; align-items: center; margin-top: 4px; }}
.badge {{ background: #2E563B; color: #FFFFFF; font-weight: 800; font-size: 7.2pt; padding: 3px 7px; letter-spacing: 0.05em; }}
</style>
</head>
<body>
  <div class="hdr">
    <div class="kicker">STREET DESIGN STUDIO · AGENCY CAD TEMPLATE ONE-PAGE SOURCE SHEET · {esc(spec['code'])}</div>
    <h1>{esc(spec['agency_full'])} — Striping &amp; Signing CAD Template</h1>
    <div class="hdr-meta">Files: {esc(info['files']['dwt']['name'])} · {esc(info['files']['dwg']['name'])} · {esc(info['files']['dxf']['name'])} | Built: {esc(built_at)}</div>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="kv">ROMANS 3.25</div><div class="kl">romans.shx · 0.08125&quot; @ 1&quot;=40&#39;</div></div>
    <div class="kpi alt"><div class="kv">EPSG:2229</div><div class="kl">LA County US Survey Feet ($INSUNITS=2)</div></div>
    <div class="kpi"><div class="kv">{len(spec['layers'])} Layers</div><div class="kl">Existing / Proposed / Remove / Sheet</div></div>
    <div class="kpi alt"><div class="kv">{blk_count} SDS Blocks</div><div class="kl">24 Markings + 14 Signs (Imported Verbatim)</div></div>
  </div>

  <div class="grid2">
    <div class="box">
      <h3>Official Agency Standard Elements</h3>
      <ul>{off_li_html}</ul>
    </div>
    <div class="box comp">
      <h3>Independently Developed &amp; Compatible Elements</h3>
      <ul>{comp_li_html}</ul>
    </div>
  </div>

  <h2>Authoritative Source Documents &amp; Revision Dates</h2>
  <table>
    <thead><tr><th style="width:27%;">Source Document</th><th style="width:22%;">Edition / Revision Date</th><th style="width:51%;">Scope &amp; Application in Template</th></tr></thead>
    <tbody>{src_rows_html}</tbody>
  </table>

  <h2>ROMANS 3.25 Text Standard, Plot-Scale Adjustments &amp; Agency Exceptions</h2>
  <div class="note">{esc(spec['romans_notes'])} Linetypes loaded at true feet ($LTSCALE=1.0, $PSLTSCALE=0) from STRIPING-PLAN.lin &amp; SIGNAL-PLAN.lin. NOPLOT, VIEWPORTS and Defpoints are set to no-plot. DWG and DWT open in AutoCAD 2013 and later.</div>

  <h2>Layer Architecture Summary (Layer Name &amp; ACI Color)</h2>
  <table>
    <thead><tr><th style="width:15%;">Role</th><th style="width:85%;">Layers &amp; ACI Colors</th></tr></thead>
    <tbody>{lyr_summary_html}</tbody>
  </table>

  <div class="stamp">
    <div>
      <strong>TWO-READER DWG/DWT VERIFICATION: PASS (LibreDWG dwg2dxf + LibreCAD libdxfrw dwg2dxf)</strong><br>
      <span style="color:#52514B;font-size:6.8pt;">DWT SHA-256: {esc(info['files']['dwt']['sha256'][:24])}… · Arch-D 36&quot;×24&quot; (1&quot;=40&#39;) · 38 SDS Catalog Blocks Verified Non-Empty · Personal Esquina Archivo Source Sheet</span>
    </div>
    <div class="badge">VERIFIED · {esc(spec['code'])}</div>
  </div>
</body>
</html>"""
    if BANNED_RE.search(re.sub(r"data:[^\"']+", "", pdf_html)):
        raise ValueError(f"BANNED F&P color/font detected in {spec['code']} SOURCE-SHEET.pdf")

    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as tf:
        tf.write(pdf_html)
        hf = tf.name
    try:
        subprocess.run(
            ["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={pdf_path}", f"file://{hf}"],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    finally:
        os.unlink(hf)
    return md_path, pdf_path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--libredwg", default="/tmp/cad_tools_src/libredwg/_b", help=f"build of LibreDWG cd50d4c with {LIBREDWG_PATCH}")
    ap.add_argument("--libdxfrw", default="/tmp/cad_tools_src/libdxfrw/_b/dwg2dxf/dwg2dxf")
    ap.add_argument("--agencies", nargs="*", default=["ladot", "burbank", "pasadena"])
    ap.add_argument("--from-dxf", action="store_true",
                    help="keep the committed DXFs and rebuild only the DWG, DWT, source sheets and manifests from them")
    args = ap.parse_args()

    libredwg_dir = Path(args.libredwg)
    dxf2dwg = libredwg_dir / "dxf2dwg"
    dwg2dxf = libredwg_dir / "dwg2dxf"
    libdxfrw = Path(args.libdxfrw)
    for b in (dxf2dwg, dwg2dxf, libdxfrw):
        if not b.exists():
            sys.exit(f"Missing CAD tool binary: {b}")

    built_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    tmp = Path(tempfile.mkdtemp(prefix="sds_agency_tpl_"))
    try:
        if not args.from_dxf:
            print("Decoding canonical SDS catalog marking & sign DWGs...", flush=True)
            catalog_cache = decode_catalog_blocks(tmp, dwg2dxf)
            print(f"Decoded {len(catalog_cache)} SDS catalog blocks (24 markings + 14 signs).", flush=True)

        index_entries = []
        for slug in args.agencies:
            spec = AGENCY_SPECS[slug]
            print(f"Building {spec['code']} CAD template (.dwt, .dwg, .dxf)...", flush=True)
            if args.from_dxf:
                before = json.loads((OUT_ROOT / slug / "manifest.json").read_text(encoding="utf-8"))
                info = encode_and_verify(spec, OUT_ROOT / slug / before["files"]["dxf"]["name"], before["imported_catalog_blocks"],
                                         before["linetypes"], tmp, dxf2dwg, dwg2dxf, libdxfrw)
            else:
                info = build_agency_drawing(spec, catalog_cache, tmp, dxf2dwg, dwg2dxf, libdxfrw)
            md_path, pdf_path = write_source_sheets(spec, info, built_at)
            info["files"]["source_sheet_md"] = {"name": md_path.name, "bytes": md_path.stat().st_size, "sha256": sha256_bytes(md_path.read_bytes())}
            info["files"]["source_sheet_pdf"] = {"name": pdf_path.name, "bytes": pdf_path.stat().st_size, "sha256": sha256_bytes(pdf_path.read_bytes())}
            info["built_at"] = built_at
            info["base_url"] = f"https://streetdesignstudio.github.io/downloads/cad-tools/templates/{slug}/"

            manifest_path = OUT_ROOT / slug / "manifest.json"
            manifest_path.write_text(json.dumps(info, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            print(
                f"PASS [{spec['code']}]: {info['layer_count']} layers, {len(info['imported_catalog_blocks'])} SDS blocks, "
                f"DWT={info['files']['dwt']['bytes']//1024}KB, DWG={info['files']['dwg']['bytes']//1024}KB, "
                f"DXF={info['files']['dxf']['bytes']//1024}KB (2-reader verified)",
                flush=True,
            )
            index_entries.append({
                "id": f"cad-template-{slug}",
                "slug": slug,
                "agency": spec["agency_full"],
                "division": spec["division"],
                "primary_scale": spec["primary_scale"],
                "sheet_size": spec["sheet_size"],
                "crs": "EPSG:2229",
                "units": "US Survey Feet ($INSUNITS=2)",
                "text_style": "ROMANS (romans.shx, height 3.25)",
                "layer_count": info["layer_count"],
                "catalog_block_count": len(info["imported_catalog_blocks"]),
                "downloads": {
                    "dwt": f"/downloads/cad-tools/templates/{slug}/{info['files']['dwt']['name']}",
                    "dwg": f"/downloads/cad-tools/templates/{slug}/{info['files']['dwg']['name']}",
                    "dxf": f"/downloads/cad-tools/templates/{slug}/{info['files']['dxf']['name']}",
                    "source_sheet_md": f"/downloads/cad-tools/templates/{slug}/SOURCE-SHEET.md",
                    "source_sheet_pdf": f"/downloads/cad-tools/templates/{slug}/SOURCE-SHEET.pdf",
                    "manifest": f"/downloads/cad-tools/templates/{slug}/manifest.json",
                },
                "sha256": {k: v["sha256"] for k, v in info["files"].items()},
                "verified_readers": ["LibreDWG dwg2dxf", "LibreCAD libdxfrw dwg2dxf"],
            })

        index_path = OUT_ROOT / "index.json"
        index_path.write_text(
            json.dumps(
                {
                    "version": 1,
                    "built_at": built_at,
                    "canonical_base_url": "https://streetdesignstudio.github.io",
                    "templates": index_entries,
                },
                indent=2,
                ensure_ascii=False,
            )
            + "\n",
            encoding="utf-8",
        )
        print(f"WROTE CANONICAL TEMPLATE INDEX: {index_path}", flush=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
