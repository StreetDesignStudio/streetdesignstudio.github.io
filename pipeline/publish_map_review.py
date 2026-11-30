"""Preserve map review PNGs on a fresh branch for each workflow run and attempt.

Uses the current repository's built-in Actions token. Adds review paths to the
tested source tree and creates a new ref; never updates an existing ref or file.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import urllib.error
import urllib.request

EXPECTED = (
    "desktop1440-map-context.png", "desktop1440-engineering-layers.png",
    "mobile390-map-context.png", "mobile390-engineering-layers.png",
    "desktop1440-concept.png", "mobile390-concept.png",
    "desktop1440-sources-downloads.png", "mobile390-sources-downloads.png",
    "desktop1440-cad-base-map.png", "mobile390-cad-base-map.png",
)
ROOT = Path(__file__).resolve().parents[1]


def main():
    folder = ROOT / "artifacts" / "unified-map"
    images = []
    for name in (*EXPECTED, "failure-current-page.png"):
        path = folder / name
        if not path.exists():
            continue
        if path.is_symlink() or not path.is_file():
            raise RuntimeError("Review image must be a regular file: " + name)
        data = path.read_bytes()
        if not (24 <= len(data) <= 5 * 1024 * 1024) or data[:8] != b"\x89PNG\r\n\x1a\n":
            raise RuntimeError("Invalid or oversized review PNG: " + name)
        width, height = struct.unpack(">II", data[16:24])
        if not (0 < width <= 10000 and 0 < height <= 10000):
            raise RuntimeError("Unexpected review image dimensions: " + name)
        images.append((name, data, width, height))
    outcome = os.environ.get("MAP_REVIEW_OUTCOME", "unknown")
    if outcome == "success" and {item[0] for item in images} != set(EXPECTED):
        raise RuntimeError("A successful browser gate must produce all ten review images.")
    if not images:
        print("No rendered map review images were produced.")
        return

    repo = os.environ["GITHUB_REPOSITORY"]
    tested = os.environ["GITHUB_SHA"]
    head = os.environ.get("MAP_REVIEW_HEAD", tested)
    run = os.environ["GITHUB_RUN_ID"]
    attempt = os.environ["GITHUB_RUN_ATTEMPT"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
        raise RuntimeError("Unexpected repository identifier")
    if not all(re.fullmatch(r"[0-9a-f]{40}", value) for value in (tested, head)):
        raise RuntimeError("Expected exact commit identifiers")
    if not run.isdecimal() or not attempt.isdecimal():
        raise RuntimeError("Expected numeric workflow identifiers")
    provenance = None
    provenance_path = os.environ.get("MAP_REVIEW_PROVENANCE_FILE")
    if provenance_path:
        source = Path(provenance_path)
        if source.is_symlink() or not source.is_file() or source.stat().st_size > 20000:
            raise RuntimeError("Invalid reused-build provenance file")
        provenance = json.loads(source.read_text())
        if outcome != "partial-support-only" or provenance.get("reviewToolsCommit") != tested:
            raise RuntimeError("Unexpected partial-review provenance")
        if provenance.get("headCommit") != head or not re.fullmatch(r"[0-9a-f]{40}", provenance.get("testedCommit", "")):
            raise RuntimeError("Rendered build commit mismatch")
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", provenance.get("artifactDigest", "")):
            raise RuntimeError("Missing source artifact digest")
        if provenance.get("reviewScope") != "Sources and CAD layout only" or provenance.get("geometryVerification") != "not performed":
            raise RuntimeError("Unexpected support-review scope")
        capture_outcome = os.environ["MAP_SUPPORT_CAPTURE_OUTCOME"]
        support_names = {name for name in EXPECTED if name.endswith(("-sources-downloads.png", "-cad-base-map.png"))}
        if capture_outcome == "success" and {item[0] for item in images} != support_names:
            raise RuntimeError("Support capture success requires exactly four support images")
    token = os.environ["GITHUB_TOKEN"]
    api_root = "https://api.github.com/repos/" + repo
    branch = "review/unified-map-" + run + "-" + attempt
    prefix = "artifacts/map-review/" + run + "-" + attempt + "/"

    def api(method, path, payload=None, missing_ok=False):
        body = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(api_root + path, data=body, method=method, headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "SSS-map-review",
        })
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if missing_ok and error.code == 404:
                return None
            raise RuntimeError("GitHub review publication failed: HTTP " + str(error.code) + " for " + path) from None

    if api("GET", "/git/ref/heads/" + branch, missing_ok=True) is not None:
        raise RuntimeError("Review branch already exists; preserving it: " + branch)
    base = api("GET", "/git/commits/" + tested)
    if api("GET", "/contents/" + prefix.rstrip("/") + "?ref=" + tested, missing_ok=True) is not None:
        raise RuntimeError("Review output path already exists in the tested tree; preserving it.")
    entries = []
    records = []

    def blob(path, data):
        result = api("POST", "/git/blobs", {
            "content": base64.b64encode(data).decode("ascii"), "encoding": "base64",
        })
        entries.append({"path": prefix + path, "mode": "100644", "type": "blob", "sha": result["sha"]})
        return result["sha"]

    for name, data, width, height in images:
        sha = blob(name, data)
        records.append({
            "file": name, "path": prefix + name, "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(), "gitBlobSha": sha,
            "width": width, "height": height,
        })
    manifest = {
        "schema": "sss.map-review.v1", "repository": repo,
        "headCommit": head, "testedCommit": tested, "workflowRun": int(run),
        "workflowAttempt": int(attempt), "browserGateOutcome": outcome,
        "branch": branch, "images": records,
    }
    if provenance:
        manifest.update({
            "testedCommit": provenance["testedCommit"],
            "headCommit": provenance["headCommit"],
            "reviewToolsCommit": tested,
            "renderedBuild": provenance,
            "reviewScope": "Sources and CAD layout only",
            "supportCaptureOutcome": capture_outcome,
            "geometryVerification": "not performed",
        })
        if provenance.get("sourceOverlayCommit"):
            manifest["sourceOverlayCommit"] = provenance["sourceOverlayCommit"]
            manifest["sourceOverlays"] = provenance["sourceOverlays"]
            manifest["renderingMethod"] = provenance["renderingMethod"]
    blob("manifest.json", (json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    lines = [
        "# Unified map rendered review", "",
        "Source head: \u0060" + head + "\u0060. Tested checkout: \u0060" + tested + "\u0060.", "",
        "Browser gate: **" + outcome + "**.", "",
        "[Workflow run](https://github.com/" + repo + "/actions/runs/" + run + ")",
        " · [Image manifest](manifest.json)", "",
    ]
    if provenance:
        lines = [
            "# Sources and CAD rendered review", "",
            "Rendered build head: " + head + ".",
            "Rendered build checkout: " + provenance["testedCommit"] + ".",
            "Review tools checkout: " + tested + ".", "",
            "[Reused source build](" + provenance["workflowUrl"] + "), attempt " + str(provenance["workflowAttempt"]) + ".",
            "Scope: Sources and CAD layout only. Geometry was not tested.",
            "Support capture outcome: **" + capture_outcome + "**. Overall browser gate: **partial-support-only**.", "",
            "[Capture workflow](https://github.com/" + repo + "/actions/runs/" + run + ")",
            " · [Image manifest](manifest.json)", "",
        ]
    if provenance and provenance.get("sourceOverlayCommit"):
        lines.extend([
            "Catalog source overlay: " + provenance["sourceOverlayCommit"] + ".",
            provenance["renderingMethod"] + ".",
            "Exact overlay paths, Git blob SHAs, SHA-256 values and sizes are in the image manifest.", "",
        ])
    lines.extend("- [" + row["file"] + "](" + row["file"] + ")" for row in records)
    lines.extend(["", "This new branch adds review images to the tested source tree. Earlier branches and outputs are retained.", ""])
    blob("README.md", "\n".join(lines).encode("utf-8"))
    tree = api("POST", "/git/trees", {"base_tree": base["tree"]["sha"], "tree": entries})
    commit = api("POST", "/git/commits", {
        "message": "Preserve unified map render review for run " + run + " attempt " + attempt,
        "tree": tree["sha"], "parents": [tested],
    })
    api("POST", "/git/refs", {"ref": "refs/heads/" + branch, "sha": commit["sha"]})
    url = "https://github.com/" + repo + "/tree/" + branch + "/" + prefix.rstrip("/")
    print("Preserved rendered map review: " + url)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            summary.write("\n## Rendered map review\n\n[Open preserved images](" + url + ")\n")


if __name__ == "__main__":
    main()
