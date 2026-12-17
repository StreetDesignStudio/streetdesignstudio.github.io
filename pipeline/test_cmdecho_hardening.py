"""Focused static checks for interruption-safe AutoLISP cleanup."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1] / "public/downloads/autolisp"
SUITES = {
    "BRKALL": "EASYEDIT",
    "BRKSPINE": "EASYEDIT",
    "SUPERBREAK": "EASYEDIT",
    "MTFIT": "EASYTEXT",
    "QUICKMASK": "EASYTEXT",
    "UNWRAPTEXT": "EASYTEXT",
}
STATEFUL = {
    "DCOMBO": ("dc:place-one", "EASYANNO", (("SELECTIONCYCLING", "old-selcycle"), ("DIMTIH", "old-dimtih"), ("DIMTOH", "old-dimtoh"), ("CLAYER", "old-clayer"))),
    "DTAPER": ("dc:place-one", "EASYANNO", (("SELECTIONCYCLING", "old-selcycle"), ("DIMTIH", "old-dimtih"), ("DIMTOH", "old-dimtoh"), ("CLAYER", "old-clayer"))),
    "RCURVE": ("c:RCURVE", "EASYCREATE", (("SELECTIONCYCLING", "old-selcycle"),)),
}


def function_body(source: str, name: str) -> str:
    match = re.search(r"\(defun\s+" + re.escape(name) + r"\b", source, re.I)
    assert match, name
    start = match.start()
    depth = 0
    string = False
    comment = False
    escaped = False
    for index in range(start, len(source)):
        char = source[index]
        if comment:
            if char == "\n":
                comment = False
            continue
        if string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                string = False
            continue
        if char == ";":
            comment = True
        elif char == '"':
            string = True
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
            assert depth >= 0, name
            if depth == 0:
                return source[start:index + 1]
    raise AssertionError(f"Unclosed function body: {name}")


def command_body(source: str, command: str) -> str:
    return function_body(source, "c:" + command)


def check_cleanup(body: str, command: str) -> None:
    lowered = body.lower()
    assert "/ *error*" in lowered, command
    assert "undo-open" in lowered, command
    handler = lowered.index("(defun *error*")
    captured = lowered.index('(setq cmdecho (getvar "cmdecho"))')
    suppress = lowered.index('(setvar "cmdecho" 0)')
    begin = lowered.index('"_begin"', suppress)
    opened = lowered.index("(setq undo-open t)", begin)
    end = lowered.index('"_end"', opened)
    closed = lowered.index("(setq undo-open nil)", end)
    restored = lowered.index('(setvar "cmdecho" cmdecho)', closed)
    assert handler < captured < suppress < begin < opened < end < closed < restored, command
    handler_body = lowered[handler:suppress]
    assert "vl-catch-all-apply 'command-s" in handler_body, command
    assert handler_body.index("(if undo-open") < handler_body.index("vl-catch-all-apply 'command-s"), command
    assert '"_end"' in handler_body, command
    assert '(setvar "cmdecho" cmdecho)' in handler_body, command
    assert all(word in handler_body for word in
               ("*break*", "*cancel*", "*exit*", "*quit*")), command


def check_stateful_cleanup(body: str, command: str, variables: tuple[tuple[str, str], ...]) -> None:
    lowered = body.lower()
    assert "/ " in lowered and "old-cmdecho" in lowered and "undo-open" in lowered, command
    captured = lowered.index('(setq old-error')
    captured_cmdecho = lowered.index('(getvar "cmdecho")', captured)
    initialized = lowered.index('undo-open     nil', captured)
    handler = lowered.index('(defun *error*', initialized)
    first_prompt = lowered.index('(getpoint', handler)
    suppress = lowered.index('(setvar "cmdecho" 0)', handler)
    begin = lowered.index('"_begin"', suppress)
    opened = lowered.index('(setq undo-open t)', begin)
    end = lowered.index('"_end"', opened)
    closed = lowered.index('(setq undo-open nil)', end)
    restored = lowered.index('(setvar "cmdecho" old-cmdecho)', closed)
    assert captured < captured_cmdecho < initialized < handler < first_prompt, command
    assert handler < suppress < begin < opened < end < closed < restored, command
    handler_body = lowered[handler:suppress]
    assert handler_body.index('(if undo-open') < handler_body.index("vl-catch-all-apply 'command-s"), command
    assert handler_body.index("vl-catch-all-apply 'command-s") < handler_body.index('(setq undo-open nil)'), command
    assert '"_end"' in handler_body, command
    assert '(setvar "cmdecho" old-cmdecho)' in handler_body, command
    assert all(word in handler_body for word in
               ("*break*", "*cancel*", "*exit*", "*quit*")), command
    assert '(setvar "cmdecho" 1)' not in lowered, command
    for variable, local in variables:
        get = f'(getvar "{variable.lower()}")'
        restore = f'(setvar "{variable.lower()}" {local})'
        assert lowered.index(get, captured) < handler, (command, variable)
        assert restore in handler_body, (command, variable)
        assert lowered.rindex(restore) > closed, (command, variable)


def test_sources() -> None:
    for command, suite in SUITES.items():
        standalone = (ROOT / "commands" / f"{command}.lsp").read_text(encoding="latin1")
        combined = (ROOT / f"{suite}.lsp").read_text(encoding="latin1")
        body = command_body(standalone, command)
        check_cleanup(body, command)
        assert body == command_body(combined, command), (command, suite)
    for command, (function, suite, variables) in STATEFUL.items():
        standalone = (ROOT / "commands" / f"{command}.lsp").read_text(encoding="latin1")
        combined = (ROOT / f"{suite}.lsp").read_text(encoding="latin1")
        body = function_body(standalone, function)
        check_stateful_cleanup(body, command, variables)
        assert body == function_body(combined, function), (command, suite)


def test_literal_setvar_capture() -> None:
    omissions = {}
    for path in ROOT.rglob("*.lsp"):
        source = path.read_text(encoding="latin1")
        setvars = {name.upper() for name in re.findall(r'\(setvar\s+"([^"]+)"', source, re.I)}
        getvars = {name.upper() for name in re.findall(r'\(getvar\s+"([^"]+)"', source, re.I)}
        if missing := sorted(setvars - getvars):
            omissions[str(path.relative_to(ROOT))] = missing
    assert omissions == {}, omissions


if __name__ == "__main__":
    test_sources()
    test_literal_setvar_capture()
    print("PASS 9 CMDECHO/UNDO cleanup guards, standalone-suite parity and literal state capture")
