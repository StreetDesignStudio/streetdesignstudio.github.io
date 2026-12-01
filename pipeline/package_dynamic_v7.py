#!/usr/bin/env python3
"""Recover the exact validated v7 backend kit from immutable committed inputs.

No CAD authoring, source geometry conversion, test rerun or website deployment.
The output must match the previously verified ZIP and Git blob checksums before
it is written. Native desktop AutoCAD acceptance remains pending.
"""
from pathlib import Path
import hashlib
import io
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT / "build-kit/dynamic"
EXPECTED_ZIP_SHA256 = "a9929fa9163b4c2598f072268628125dede13f4a4b1ea56ba5bb45b5022a283c"
EXPECTED_GIT_BLOB = "4e3682f02ea487a0a7ef6180967df0480a90a1ff"
EXPECTED_SIZE = 1037276
INPUT_SHA256 = {
    "DYNBUILD.zip": "29dd1df48b0703d95793d5375d96c1f6fbe2d02a325f48e1fae551df3cca8a86",
    "DYNBUILD.lsp": "434457b8610f65acd74e6c35954e1210438aaab8f5c53dbd3ccf52d306af885e",
    "CAD-TOOLS.lsp": "a5ab2b8d5331f6d19e88212aab59518d5648f19333bfa9ef046f78bc281dacb6",
    "VALIDATION.md": "33f5eed0f5eb68c5dd22b295cf23b708f37be4d3da7a847c5bc0e0d907a1bfa7",
}

README = """Dynamic build kit v7 — ready for AutoCAD acceptance (plan revision 2)

This is a backend authoring kit, not a completed dynamic library.
Windows AutoCAD 2018+ with Visual LISP/ActiveX and ObjectDBX is required.
Read VALIDATION.md for the six native acceptance steps and tested limits.

1. Unzip into a new folder, keeping masters beside the drawing.
2. Open a COPY of DYNAMIC-SOURCE.dwg; save as DYNAMIC-WORK-v7-001.dwg.
3. APPLOAD DYNBUILD.lsp. Run DYNTEST (four samples), then DYNBUILD.
4. Review every final PASS/FAIL and test native states, dimensions and grips.
5. Only after acceptance, save a new versioned DYNAMIC-LIBRARY DWG and retain
   DYNBUILD.log. No finished library or real AutoCAD pass is supplied here.

DYNSWAP asks for the accepted library. It retains originals unless replacement
state, flip, transform and supported display properties pass readback. Existing
dynamic settings, attributes, non-default normals, true-color/transparency and
unmapped dimensions are kept and logged rather than approximated.

APPLOAD CAD-TOOLS.lsp to run DYNEXPORT from a saved drawing. It exports through
an isolated ObjectDBX copy into new numbered DWG/CSV/log files; earlier output
and the active source drawing remain untouched. COMPLETE requires both files.

MANIFEST.json records every payload hash. Source DWG, map and all 18 masters are
unchanged from v6. The earlier DYNBUILD.zip is preserved separately in Git.
"""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def main():
    inputs = {}
    for name, expected in INPUT_SHA256.items():
        data = (KIT / name).read_bytes()
        actual = digest(data)
        if actual != expected:
            raise SystemExit(f"Input checksum mismatch: {name}: {actual} != {expected}")
        inputs[name] = data

    with zipfile.ZipFile(io.BytesIO(inputs["DYNBUILD.zip"])) as original:
        if len(original.namelist()) != 22 or original.testzip() is not None:
            raise SystemExit("The preserved v6 ZIP has unexpected contents or invalid CRCs")
        payload = {name: original.read(name) for name in original.namelist()}

    masters = sorted(name for name in payload if name.startswith("masters/"))
    if len(masters) != 18 or not all(name.endswith(".dwg") for name in masters):
        raise SystemExit("The preserved kit must contain exactly 18 master DWGs")
    if digest(payload["DYNAMIC-SOURCE.dwg"]) != "3f93010ec5d5aa47e17c525b29b353de8d2a32c342f23baef4c7c6dde54b822d":
        raise SystemExit("Original source drawing checksum mismatch")
    if digest(payload["DYNAMIC-FAMILY-MAP.csv"]) != "c66b689aeefb88b3629218d71c225f100ba67521e1a3ff656bea8236aab1f4b2":
        raise SystemExit("Original map checksum mismatch")

    preserved = {name: payload[name] for name in
                 ["DYNAMIC-SOURCE.dwg", "DYNAMIC-FAMILY-MAP.csv", *masters]}
    for name in ("DYNBUILD.lsp", "CAD-TOOLS.lsp", "VALIDATION.md"):
        payload[name] = inputs[name]
    payload["README.txt"] = README.replace("\n", "\r\n").encode("utf-8")
    if len(payload) != 24:
        raise SystemExit(f"Expected 24 payloads before the manifest, found {len(payload)}")

    # Key order, indentation, final newline, timestamps, permissions and compression
    # match the completed, locally verified package exactly.
    manifest = dict(
        version="7.0",
        status="ready for AutoCAD acceptance",
        completed_dynamic_library=False,
        plan_families=74,
        family_records=78,
        build_families=49,
        existing_master_records=29,
        masters=18,
        files=[dict(path=name, bytes=len(data), sha256=digest(data))
               for name, data in sorted(payload.items())],
    )
    payload["MANIFEST.json"] = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(payload.items()):
            entry = zipfile.ZipInfo(name, date_time=(2026, 12, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o644 << 16
            archive.writestr(entry, data)
    output = stream.getvalue()

    actual_sha256 = digest(output)
    actual_blob = hashlib.sha1(
        f"blob {len(output)}\0".encode("ascii") + output
    ).hexdigest()
    if len(output) != EXPECTED_SIZE or actual_sha256 != EXPECTED_ZIP_SHA256 or actual_blob != EXPECTED_GIT_BLOB:
        raise SystemExit(
            f"Recovered package differs from the validated artifact: "
            f"bytes={len(output)} sha256={actual_sha256} git_blob={actual_blob}"
        )
    with zipfile.ZipFile(io.BytesIO(output)) as archive:
        if len(archive.namelist()) != 25 or archive.testzip() is not None:
            raise SystemExit("Recovered ZIP failed its member/CRC check")
        for name, data in preserved.items():
            if archive.read(name) != data:
                raise SystemExit(f"Protected source bytes changed: {name}")
        if any("DYNAMIC-LIBRARY" in name or name.endswith(".log") for name in archive.namelist()):
            raise SystemExit("A completed library or native acceptance log must not be fabricated")

    target = KIT / "DYNBUILD-v7.zip"
    if target.exists() and target.read_bytes() != output:
        raise SystemExit("Refusing to overwrite a different existing v7 package")
    target.write_bytes(output)
    print(json.dumps(dict(
        status="recovered exact validated backend candidate",
        path=target.relative_to(ROOT).as_posix(),
        bytes=len(output),
        sha256=actual_sha256,
        git_blob=actual_blob,
        entries=25,
        source_map_and_18_masters_unchanged=True,
        completed_dynamic_library=False,
        native_autocad_acceptance="pending",
    ), indent=2))


if __name__ == "__main__":
    main()
