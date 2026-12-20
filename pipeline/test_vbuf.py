"""Focused static and pure-logic acceptance checks for VBUF.

AutoCAD execution is intentionally outside this test. The reference planner here
locks the documented feet-based spacing contract while source checks lock the
transaction, diagnostic and package surfaces shipped by SDS.
"""
from __future__ import annotations

import json
import math
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
AUTOLISP = ROOT / "public/downloads/autolisp"
STANDALONE = AUTOLISP / "commands/VBUF.lsp"
SUITE = AUTOLISP / "EASYCREATE.lsp"
PAGE = ROOT / "src/content/docs/cad/autolisp.md"
RELEASE_PAGE = ROOT / "data/cad/autolisp/release/page.html"
ILLUSTRATION = ROOT / "public/cad/autolisp/ill/VBUF.svg"


def start_distances(length: float, spacing: float = 7.0, end: float = 2.0,
                    *, zicla_short_line: bool = False) -> list[float]:
    if length < 4.0 - 1e-8:
        raise ValueError("4-foot minimum")
    if length < 2.0 * end - 1e-8:
        raise ValueError("end clearance")
    if zicla_short_line and 7.0 < length < 9.0:
        return mid_distances(length, spacing, end)
    if math.isclose(length, 2.0 * end, abs_tol=1e-8):
        return [length / 2.0]
    values, distance = [], end
    while distance <= length - end + 1e-8:
        values.append(distance)
        distance += spacing
    return values or [length / 2.0]


def mid_distances(length: float, spacing: float = 7.0,
                  end: float = 2.0) -> list[float]:
    if length < 4.0 - 1e-8:
        raise ValueError("4-foot minimum")
    if length < 2.0 * end - 1e-8:
        raise ValueError("end clearance")
    count = 1 + math.floor(max(0.0, length - 2.0 * end) / spacing)
    span = (count - 1) * spacing
    pad = (length - span) / 2.0
    return [pad + i * spacing for i in range(count)]


def current_space(cvport: int, ctab: str = "Layout1") -> tuple[str, str]:
    """Mirror the CVPORT routing contract used by VBUF."""
    return ("PaperSpace", ctab) if cvport == 1 else ("ModelSpace", "Model")


def suppress_planned(groups: list[list[float]], tolerance: float = 0.01) -> list[list[bool]]:
    """Mark duplicates while immediately reserving accepted planned points."""
    accepted: list[float] = []
    result: list[list[bool]] = []
    for group in groups:
        flags: list[bool] = []
        for point in group:
            duplicate = any(abs(point - prior) <= tolerance for prior in accepted)
            flags.append(duplicate)
            if not duplicate:
                accepted.append(point)
        result.append(flags)
    return result


def function_body(source: str, name: str) -> str:
    """Return one balanced defun, ignoring parentheses in strings/comments."""
    start = source.index(f"(defun {name}")
    depth = 0
    in_string = False
    escaped = False
    in_comment = False
    for index in range(start, len(source)):
        char = source[index]
        if in_comment:
            if char == "\n":
                in_comment = False
            continue
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
            continue
        if char == ";":
            in_comment = True
        elif char == '"':
            in_string = True
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
            if depth == 0:
                return source[start:index + 1]
    raise AssertionError(f"unclosed function {name}")


def test_reference_plans() -> None:
    try:
        start_distances(3.99)
        raise AssertionError("3.99-foot run did not fail closed")
    except ValueError:
        pass
    assert start_distances(4.0) == [2.0]
    assert start_distances(7.5) == [2.0]
    assert start_distances(7.5, zicla_short_line=True) == [3.75]
    assert start_distances(8.0, zicla_short_line=True) == [4.0]
    assert start_distances(9.0, zicla_short_line=True) == [2.0]
    assert start_distances(11.0) == [2.0, 9.0]
    assert start_distances(30.0) == [2.0, 9.0, 16.0, 23.0]
    assert mid_distances(4.0) == [2.0]
    assert mid_distances(7.5) == [3.75]
    assert mid_distances(8.0) == [4.0]
    assert mid_distances(9.0) == [4.5]
    assert mid_distances(11.0) == [2.0, 9.0]
    assert mid_distances(30.0) == [4.5, 11.5, 18.5, 25.5]
    assert start_distances(60.0, spacing=24.0) == [2.0, 26.0, 50.0]
    assert mid_distances(60.0, spacing=24.0) == [6.0, 30.0, 54.0]
    # Every guideline starts a new series; no residual distance is carried.
    assert [start_distances(value) for value in (11.0, 11.0)] == [
        [2.0, 9.0], [2.0, 9.0]
    ]
    # Feet and inches hosts produce identical physical locations.
    assert [value * 12.0 for value in start_distances(30.0)] == [24.0, 108.0, 192.0, 276.0]
    # TILEMODE is insufficient: MSPACE in a paper layout has CVPORT > 1.
    assert current_space(1) == ("PaperSpace", "Layout1")
    assert current_space(2) == ("ModelSpace", "Model")
    assert current_space(7) == ("ModelSpace", "Model")
    # The second coincident guide is suppressed by the first guide's plan.
    assert suppress_planned([[2.0, 9.0], [2.0, 9.0]]) == [
        [False, False], [True, True]
    ]
    assert suppress_planned([[2.0], [2.005, 9.0]]) == [[False], [True, False]]


def test_source_contract() -> None:
    source = STANDALONE.read_text()
    assert source.count("(defun c:VBUF ") == 1
    assert source.count("(defun c:VBUFMID ") == 1
    assert source.count("(defun c:VBUFDUMP ") == 1
    assert source.count("(defun c:VBUFCFG ") == 1
    for required in (
        '(= *VBUF:MODE* "Zicla") 7.0',
        '(= *VBUF:MODE* "K71") 24.0',
        '(< feet (- 4.0 1e-8))',
        '(< *VBUF:ENDCLEAR* 2.0)',
        '(> feet 7.0)',
        '(< feet 9.0)',
        '(vbuf:duplicate point existing tolerance)',
        '(= 1 (getvar "CVPORT"))',
        "(list 'planned point)",
        "(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"_Begin\"))",
        "(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"_End\"))",
        "(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"1\"))",
        'ROLLBACK NOT VERIFIED',
        'duplicate position(s) skipped',
        '(vla-put-Plottable layer :vlax-false)',
        'Nothing changed.',
    ):
        assert required in source, required
    assert '(setvar "OSMODE"' not in source
    assert '(setvar "UCS' not in source
    assert 'vla-StartUndoMark' not in source
    assert 'vla-EndUndoMark' not in source
    assert 'vla-Undo' not in source
    assert '(getvar "TILEMODE")' not in source
    assert 'existing duplicate(s) skipped' not in source
    assert ';; STUB:' not in source
    rollback = function_body(source, "vbuf:rollback")
    end_call = rollback.index("(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"_End\"))")
    end_check = rollback.index("(vl-catch-all-error-p ended)", end_call)
    undo_call = rollback.index("(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"1\"))", end_check)
    undo_check = rollback.index("(vl-catch-all-error-p undone)", undo_call)
    assert end_call < end_check < undo_call < undo_check
    assert "could not close the undo group" in rollback
    assert "UNDO 1 failed" in rollback
    commit = function_body(source, "vbuf:commit")
    begin_call = commit.index("(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"_Begin\"))")
    mutation = commit.index("(setq result", begin_call)
    failure_check = commit.index("(vl-catch-all-error-p result)", mutation)
    rollback_call = commit.index("(vbuf:rollback undo-open)", failure_check)
    success_end = commit.index("(vl-catch-all-apply 'command-s (list \"_.UNDO\" \"_End\"))", rollback_call)
    assert begin_call < mutation < failure_check < rollback_call < success_end
    assert commit.count('(setvar "CMDECHO" old-cmdecho)') >= 3
    curve_plan = function_body(source, "vbuf:curve-plan")
    duplicate_check = curve_plan.index("(vbuf:duplicate point existing tolerance)")
    reservation = curve_plan.index("(list 'planned point)", duplicate_check)
    assert duplicate_check < reservation
    space = function_body(source, "vbuf:space")
    layout = function_body(source, "vbuf:current-layout")
    assert '(= 1 (getvar "CVPORT"))' in space
    assert '(= 1 (getvar "CVPORT"))' in layout
    # Parentheses outside strings/comments.
    level = 0
    for token in re.findall(r'(?s)"(?:\\.|[^"\\])*"|;[^\n]*|[()]', source):
        level += (token == "(") - (token == ")")
        assert level >= 0
    assert level == 0


def test_suite_archive_and_catalog_parity() -> None:
    standalone = STANDALONE.read_bytes()
    suite = SUITE.read_bytes()
    assert standalone.replace(b"\n", b"\r\n") in suite
    assert b'"VBUF" "VBUFMID" "VBUFDUMP" "VBUFCFG"' in suite
    menu = re.search(
        rb"\(defun c:EASYCREATE .*?\(setq cmds '\((.*?)\)\)",
        suite,
        re.DOTALL,
    )
    assert menu
    assert len(re.findall(rb'"[A-Z0-9]+"', menu.group(1))) == 12
    with ZipFile(AUTOLISP / "EASYCREATE.zip") as archive:
        assert archive.read("EASYCREATE/EASYCREATE.lsp") == suite
        assert archive.read("EASYCREATE/images/VBUF.svg") == ILLUSTRATION.read_bytes()
    with ZipFile(AUTOLISP / "AUTOLISP-ALL-SUITES.zip") as archive:
        assert archive.read("AUTOLISP/commands/VBUF.lsp") == standalone
        assert archive.read("AUTOLISP/EASYCREATE.lsp") == suite
    for page in (PAGE, RELEASE_PAGE):
        text = page.read_text()
        assert text.count('id="cmd-vbuf"') == 1
        assert '/downloads/autolisp/commands/VBUF.lsp' in text
        assert '/cad/autolisp/ill/VBUF.svg' in text
        assert 'Geometry creation · 6 main tasks · 12 commands' in text
        assert 'place separator blocks along guidelines' in text
        assert 'Geometry creation · 5 commands' not in text
    ET.parse(ILLUSTRATION)
    patches = json.loads((ROOT / "data/reference/ux-search-lisp-patches.json").read_text())
    assert len(patches) == 2
    assert 'id="cmd-vbuf"' not in patches[0]["before"]
    assert patches[0]["after"].count('id="cmd-vbuf"') == 1
    media_prefix = 'href="/streetdesign-media-2/downloads/autolisp/'
    assert patches[0]["before"].count(media_prefix) == 129
    assert patches[0]["after"].count(media_prefix) == 130
    assert 'href="/downloads/autolisp/' not in patches[0]["before"]
    assert 'href="/downloads/autolisp/' not in patches[0]["after"]
    assert patches[1]["before"] == "129 AutoLISP commands"
    assert patches[1]["after"] == "130 AutoLISP commands"
    # The CAD-home card says documented AutoLISP; animated describes the catalog page.
    release_patches = json.loads((ROOT / "data/cad/autolisp/release/text-replacements.json").read_text())
    assert release_patches == [{
        "path": "cad/index.html",
        "before": "<span>129 documented AutoLISP commands for",
        "after": "<span>130 documented AutoLISP commands for",
        "expectedCount": 1,
    }]


if __name__ == "__main__":
    test_reference_plans()
    test_source_contract()
    test_suite_archive_and_catalog_parity()
    print("PASS VBUF 4/7.5/8/9/11/30/60-foot plans, transaction guards, catalog and package parity")
