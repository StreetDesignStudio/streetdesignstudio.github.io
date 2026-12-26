"""Static AutoLISP guards and distribution parity. Run with Python 3."""
import re
import sys
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1] / "public/downloads/autolisp"
DYNBUILD_KIT = ROOT.parents[2] / "build-kit/dynamic"
SUITES = dict(TEXTFLIP="EASYTEXT", LAYCB="EASYSELECT",
              COPYINPLACE="EASYEDIT", LISPY="EASYWORKFLOW")


def test_packages():
    sources = {p.name: p.read_bytes() for p in ROOT.rglob("*.lsp")}
    assert len(sources) == 138
    archives = list(ROOT.glob("*.zip"))
    assert len(archives) == 9
    for path in archives:
        with ZipFile(path) as archive:
            assert archive.testzip() is None, path
            names = [n for n in archive.namelist() if n.endswith(".lsp")]
            expected = set(sources) if path.stem == "AUTOLISP-ALL-SUITES" else {path.stem + ".lsp"}
            assert len(names) == len(expected)
            assert {Path(n).name for n in names} == expected
            for name in names:
                assert archive.read(name) == sources[Path(name).name], (path, name)


def test_dynbuild_package():
    with ZipFile(DYNBUILD_KIT / "DYNBUILD.zip") as archive:
        bad_member = archive.testzip()
        assert bad_member is None, f"DYNBUILD.zip has a corrupt member: {bad_member}"
        names = archive.namelist()
        for name in ("DYNBUILD.lsp", "DYNAMIC-SOURCE.dwg", "DYNAMIC-FAMILY-MAP.csv"):
            assert names.count(name) == 1, f"DYNBUILD.zip must contain exactly one {name}"
            assert archive.read(name) == (DYNBUILD_KIT / name).read_bytes(), (
                f"DYNBUILD.zip member differs from the build kit: {name}"
            )


def test_command_guards():
    for cmd, suite in SUITES.items():
        standalone = (ROOT / "commands" / (cmd + ".lsp")).read_text(encoding="latin1")
        combined = (ROOT / (suite + ".lsp")).read_text(encoding="latin1")
        for text in (standalone, combined):
            level = 0
            for token in re.findall(r'(?s)"(?:\\.|[^"\\])*"|;[^\n]*|[()]', text):
                level += (token == "(") - (token == ")")
                assert level >= 0, cmd
            assert level == 0, cmd
        start = standalone.index("(defun c:" + cmd + " ")
        body = standalone[start:standalone.index("\n)", start) + 2]
        assert body in combined, cmd
        if cmd == "TEXTFLIP":
            for text in (standalone, combined):
                assert "(boole 6 old 4)" in text and "(logxor " not in text
                assert "(if (entmod (TXF:set71 ed new))" in text
                assert "(or (null result) (vl-catch-all-error-p result))" in body
            continue
        assert "*error* old-cmdecho" in body.splitlines()[0]
        assert '(if old-cmdecho (setvar "CMDECHO" old-cmdecho))' in body
        assert body.index('(getvar "CMDECHO")') < body.index('(setvar "CMDECHO" 0)') < body.rindex('(setvar "CMDECHO" old-cmdecho)')
        if cmd == "COPYINPLACE":
            assert "(vl-catch-all-apply" in body and "(vl-catch-all-error-p result)" in body
            assert body.index("(entnext lastBefore)") < body.index('"_.COPY"')
        elif cmd == "LISPY":
            for text in (standalone, combined):
                assert "[Folder/Hours/Subfolders/Skip/Name/Save/Done]" in text


def test_direct_downloads(site_root=None):
    page = (ROOT.parents[2] / "data/cad/autolisp/release/page.html").read_text()
    linked = set(re.findall(r'/downloads/autolisp/commands/([^"?]+\.lsp)', page))
    sources = {path.name for path in (ROOT / "commands").glob("*.lsp")}
    assert len(sources) == 130
    assert linked == sources
    if site_root:
        # Downloads ship either inside this site or from the separate
        # streetdesign-media-2 Pages project the deployed page links to.
        published = Path(site_root) / "downloads/autolisp/commands"
        deployed = (Path(site_root) / "cad/autolisp/index.html").read_text()
        media = "/streetdesign-media-2/downloads/autolisp/commands/"
        for name in sources:
            expected = (ROOT / "commands" / name).read_bytes()
            if (published / name).is_file():
                assert (published / name).read_bytes() == expected, name
                continue
            assert f'"{media}{name}"' in deployed, "unpublished command: " + name
            import time, urllib.error, urllib.request
            for attempt in range(5):  # Pages returns brief 5xx bursts during deploys.
                try:
                    with urllib.request.urlopen("https://streetdesignstudio.github.io" + media + name, timeout=60) as reply:
                        data = reply.read()
                    break
                except (urllib.error.URLError, ConnectionError, TimeoutError):
                    if attempt == 4:
                        raise
                    time.sleep(2 ** attempt)
            assert data == expected, "media copy differs: " + name


if __name__ == "__main__":
    site_root = None
    if len(sys.argv) > 1:
        assert len(sys.argv) == 3 and sys.argv[1] == "--site-root"
        site_root = Path(sys.argv[2])
    test_command_guards()
    test_packages()
    test_dynbuild_package()
    test_direct_downloads(site_root)
    published = ", 130 artifact bytes matched" if site_root else ""
    print(f"PASS static guards for 4 commands, 138 source files matched across 9 ZIPs, "
          f"130 direct links matched sources{published}, 3 DYNBUILD ZIP members matched the build kit")
