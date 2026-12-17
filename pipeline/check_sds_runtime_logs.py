"""Fail closed on incomplete native AutoCAD acceptance logs."""
from pathlib import Path
import sys


def check(text):
    rows = text.splitlines()
    if len(rows) != 27 or rows[-1] != "END|PASS" or not rows[-2].startswith("NOT RUN|"):
        raise ValueError("Incomplete run or failure")
    header = rows[0].split("|")
    if len(header) != 4 or header[0] != "BEGIN" or header[1] not in {"SUITE", "SINGLE"}:
        raise ValueError("Missing mode, version or date")
    records = rows[1:-2]
    if len(set(records)) != 24 or not all(line.startswith("PASS|") for line in records):
        raise ValueError("Expected 24 distinct passes")
    groups = ["EASYTEXT", "EASYSELECT", "EASYEDIT", "EASYWORKFLOW"]
    commands = ["TEXTFLIP", "LAYCB", "COPYINPLACE", "LISPY"]
    for i, command in enumerate(commands):
        source = groups[i] if header[1] == "SUITE" else command
        if records[i].upper() != f"PASS|LOAD {source} AND RESOLVE C:{command}":
            raise ValueError(f"Missing load check for {source}")
    return header[1]


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Pass one SINGLE and one SUITE result log")
    modes = {check(Path(p).read_text(encoding="latin1")) for p in sys.argv[1:]}
    if modes != {"SINGLE", "SUITE"}:
        raise SystemExit("Both modes required")
    print("Both logged modes passed. See NOT RUN rows for excluded operations.")
