"""Static AutoLISP guards and distribution parity. Run with Python 3."""
import re
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1] / "public/downloads/autolisp"
SUITES = dict(TEXTFLIP="EASYTEXT", LAYCB="EASYSELECT",
              COPYINPLACE="EASYEDIT", LISPY="EASYWORKFLOW")


def test_packages():
    sources = {p.name: p.read_bytes() for p in ROOT.rglob("*.lsp")}
    assert len(sources) == 137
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


if __name__ == "__main__":
    test_command_guards()
    test_packages()
    print("PASS static guards for 4 commands, 137 source files matched across 9 ZIPs")
