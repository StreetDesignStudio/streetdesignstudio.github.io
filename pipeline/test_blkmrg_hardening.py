"""Static release checks for the transactional BLKMRG command."""

from pathlib import Path
import re
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
AUTOLISP = ROOT / "public/downloads/autolisp"
STANDALONE = AUTOLISP / "commands/BLKMRG.lsp"
SUITE = AUTOLISP / "EASYEDIT.lsp"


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


def parse_lisp_form(source: str):
    """Parse the small function forms used here so control flow is testable."""
    tokens = re.findall(r';[^\n]*|"(?:\\.|[^"\\])*"|[()\']|[^\s()\']+', source)
    tokens = [token for token in tokens if not token.startswith(";")]
    position = 0

    def parse():
        nonlocal position
        token = tokens[position]
        position += 1
        if token == "(":
            value = []
            while tokens[position] != ")":
                value.append(parse())
            position += 1
            return value
        if token == "'":
            return ["quote", parse()]
        assert token != ")"
        return token.lower()

    form = parse()
    assert position == len(tokens)
    return form


def assert_rollback_contract(source: str) -> None:
    """Require a checked two-step rollback, not merely two ordered commands."""
    rollback = function_body(source, "BMG:rollback").lower()
    end_call = rollback.index(
        '(setq ended (vl-catch-all-apply \'command-s (list "_.undo" "_end")))'
    )
    end_check = rollback.index("(vl-catch-all-error-p ended)", end_call)
    group_closed = rollback.index("(setq undo-open nil", end_check)
    undo_call = rollback.index(
        'undone (vl-catch-all-apply \'command-s (list "_.undo" "1"))',
        group_closed,
    )
    undo_check = rollback.index("(vl-catch-all-error-p undone)", undo_call)
    assert end_call < end_check < group_closed < undo_call < undo_check
    assert "(setq undo-open nil" not in rollback[:end_check]
    assert "vl-catch-all-error-message ended" in rollback
    assert "vl-catch-all-error-message undone" in rollback
    assert "could not close the undo group" in rollback
    assert "undo 1 failed" in rollback

    # Parse the function, not just its tokens: it has one return expression.
    # The only success after an open group is T in the non-error branch of the
    # checked UNDO 1 call. Either caught command failure returns diagnostic text.
    form = parse_lisp_form(function_body(source, "BMG:rollback"))
    assert form[:3] == ["defun", "bmg:rollback", ["/", "ended", "undone"]]
    assert len(form) == 4
    outer = form[3]
    assert outer[:3] == ["if", ["not", "undo-open"], "t"]
    closed_path = outer[3]
    assert closed_path[0] == "progn" and len(closed_path) == 3
    assert closed_path[1][0:2] == ["setq", "ended"]
    end_result = closed_path[2]
    assert end_result[0:2] == ["if", ["vl-catch-all-error-p", "ended"]]
    undo_path = end_result[3]
    assert undo_path[0] == "progn" and len(undo_path) == 3
    assert undo_path[1][0:3] == ["setq", "undo-open", "nil"]
    undo_result = undo_path[2]
    assert undo_result[0:2] == ["if", ["vl-catch-all-error-p", "undone"]]
    assert undo_result[3] == "t"


def assert_readback_contract(source: str) -> None:
    """Require every destructive-mode acceptance gate in one fail-closed AND."""
    verify = function_body(source, "BMG:insert-readback-p").lower()
    gate_start = verify.index("(and ")
    gates = (
        "(not (vlax-erased-p insert))",
        '(= "acdbblockreference" (vla-get-objectname insert))',
        "(= (strcase name) (strcase (vla-get-name insert)))",
        "(vlax-property-available-p insert 'effectivename)",
        "(= (strcase name) (strcase (vla-get-effectivename insert)))",
        "(equal base point 1e-8)",
        "(= (strcase layer) (strcase (vla-get-layer insert)))",
        "(equal 1.0 (vla-get-xscalefactor insert) 1e-8)",
        "(equal 1.0 (vla-get-yscalefactor insert) 1e-8)",
        "(equal 1.0 (vla-get-zscalefactor insert) 1e-8)",
        "(equal 0.0 (vla-get-rotation insert) 1e-8)",
        "(= (strcase name) (strcase (vla-get-name record)))",
        "(= expected-count (vla-get-count record))",
    )
    assert "(setq record (vla-item blocks name)" in verify[:gate_start]
    for gate in gates:
        assert verify.count(gate) == 1, gate
        assert verify.index(gate) > gate_start, gate
    # No permissive OR/default branch may turn a missing property or mismatch
    # into acceptance; every required gate participates in the same conjunction.
    assert "(or " not in verify[gate_start:]

    # The AND is the helper's final return form and every acceptance predicate
    # is its direct child. A trailing default T or a predicate outside the AND
    # would make this structural assertion fail.
    form = parse_lisp_form(function_body(source, "BMG:insert-readback-p"))
    assert form[:3] == [
        "defun",
        "bmg:insert-readback-p",
        [
            "blocks", "insert", "name", "base", "layer", "expected-count",
            "/", "record", "point",
        ],
    ]
    assert len(form) == 5 and form[3][0] == "setq"
    assert form[3][1:3] == ["record", ["vla-item", "blocks", "name"]]
    assert form[4][0] == "and" and len(form[4][1:]) == len(gates)


def test_transaction_and_parity() -> None:
    standalone = STANDALONE.read_text(encoding="latin1")
    suite = SUITE.read_text(encoding="latin1")
    names = (
        "BMG:point-list",
        "BMG:left-of-p",
        "BMG:object-array",
        "BMG:xref-p",
        "BMG:attributed-p",
        "BMG:explode-copy",
        "BMG:insert-readback-p",
        "BMG:rollback",
        "c:BLKMRG",
    )
    for name in names:
        assert function_body(standalone, name) == function_body(suite, name), name

    body = function_body(standalone, "c:BLKMRG")
    lowered = body.lower()
    handler = lowered.index("(defun *error*")
    begin = lowered.index('(command-s "_.undo" "_begin")')
    opened = lowered.index("(setq undo-open t", begin)
    end = lowered.index('(command-s "_.undo" "_end")', opened)
    restored = lowered.rindex('(setvar "cmdecho" old-cmdecho)')
    assert handler < begin < opened < end < restored
    handler_body = lowered[handler:lowered.index('(setq ss ', handler)]
    assert "(setq rollback-result (bmg:rollback))" in handler_body
    assert '(setvar "cmdecho" old-cmdecho)' in handler_body
    assert "rollback not verified" in handler_body
    assert all(token in handler_body for token in ("*break*", "*cancel*", "*exit*", "*quit*"))

    assert_rollback_contract(standalone)
    assert_readback_contract(standalone)

    # The old command edited live references with command EXPLODE/-BLOCK. The
    # new command works on temporary ActiveX copies and rolls the whole group back.
    for forbidden in ('"_.COPY"', '"_.EXPLODE"', '"_.-BLOCK"', '"_.-INSERT"'):
        assert forbidden.lower() not in lowered, forbidden
    assert "(bmg:explode-copy object)" in lowered
    assert "vla-copyobjects" in lowered
    assert "vla-insertblock" in lowered
    assert "vlax-make-safearray" in standalone.lower()

    # Reject references that would silently lose agency or user data before
    # the undo group and any drawing edit begins.
    checks = (
        '(/= "acdbblockreference" (vla-get-objectname object))',
        "(bmg:xref-p blocks object)",
        "(bmg:attributed-p object)",
    )
    for check in checks:
        assert lowered.index(check) < begin, check
    assert lowered.index('(if (= name "")') < begin

    # The optional user-selected grip is captured before any edit and converted
    # from the current UCS to the WCS used by every ActiveX geometry operation.
    auto_base = lowered.index(
        "(setq base (bmg:point-list (vla-get-insertionpoint (car objects))))"
    )
    base_prompt = lowered.index("(setq point (getpoint", auto_base)
    base_transform = lowered.index("(if point (setq base (trans point 1 0)))", base_prompt)
    name_prompt = lowered.index('(setq name (getstring t ', base_transform)
    assert auto_base < base_prompt < base_transform < name_prompt < begin
    assert "leftmost reference" in lowered[base_prompt:name_prompt]
    assert lowered.count("(trans point 1 0)") == 1

    # Replace acceptance is fail closed: a caught verifier error or any false
    # predicate records failure. The definition member count is derived from
    # the geometry copied into it, and originals remain until after read-back.
    expected = lowered.index("expected-count (length parts)")
    inserted = lowered.index("(vl-catch-all-apply 'vla-insertblock", expected)
    layer_set = lowered.index("(vl-catch-all-apply 'vla-put-layer", inserted)
    readback = lowered.index("(vl-catch-all-apply 'bmg:insert-readback-p", layer_set)
    rejected = lowered.index(
        "(if (or (vl-catch-all-error-p verified) (not verified))", readback
    )
    failure = lowered.index(
        'failed "the inserted reference or target definition failed read-back verification."',
        rejected,
    )
    delete_originals = lowered.index("(foreach object objects (vla-delete object))")
    assert expected < inserted < layer_set < readback < rejected < failure < delete_originals
    assert lowered.index('(if (= *blkmrg-mode* "replace")', failure) < delete_originals
    assert "(foreach key unlocked (vla-put-lock" in lowered

    # Rollback success is claimed only after the checked helper returns T.
    rollback_call = lowered.rindex("(setq rollback-result (bmg:rollback))")
    rollback_ok = lowered.index("(if (eq rollback-result t)", rollback_call)
    success_claim = lowered.index("the entire merge was rolled back", rollback_ok)
    failure_warning = lowered.index("rollback not verified", success_claim)
    assert rollback_call < rollback_ok < success_claim < failure_warning
    assert lowered.count("the entire merge was rolled back") == 1


def test_published_archives_match_sources() -> None:
    standalone = STANDALONE.read_bytes()
    suite = SUITE.read_bytes()
    with ZipFile(AUTOLISP / "EASYEDIT.zip") as archive:
        assert archive.read("EASYEDIT/EASYEDIT.lsp") == suite
    with ZipFile(AUTOLISP / "AUTOLISP-ALL-SUITES.zip") as archive:
        assert archive.read("AUTOLISP/commands/BLKMRG.lsp") == standalone
        assert archive.read("AUTOLISP/EASYEDIT.lsp") == suite


if __name__ == "__main__":
    test_transaction_and_parity()
    test_published_archives_match_sources()
    print("PASS BLKMRG transaction, rejection gates, standalone-suite parity and archive bytes")
