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


def command_body(source: str, command: str) -> str:
    match = re.search(r"\(defun\s+c:" + re.escape(command) + r"\b", source, re.I)
    assert match, command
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
            assert depth >= 0, command
            if depth == 0:
                return source[start:index + 1]
    raise AssertionError(f"Unclosed command body: {command}")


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


def test_sources() -> None:
    for command, suite in SUITES.items():
        standalone = (ROOT / "commands" / f"{command}.lsp").read_text(encoding="latin1")
        combined = (ROOT / f"{suite}.lsp").read_text(encoding="latin1")
        body = command_body(standalone, command)
        check_cleanup(body, command)
        assert body == command_body(combined, command), (command, suite)


if __name__ == "__main__":
    test_sources()
    print("PASS 6 CMDECHO/UNDO cleanup guards and standalone-suite parity")
