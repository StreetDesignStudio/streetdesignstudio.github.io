"""Read exactly one versioned, rights-cleared private QA receipt. Never push or fetch notebook logs to disk."""

import contextlib
import hashlib
import http.client
import json
import logging
import os
import re
import sys
from importlib.metadata import version
from pathlib import Path
from urllib.parse import urlsplit


def require(test):
    if not test:
        raise ValueError()


def read_signed(url):
    # A separate TLS client ensures that account authorization never reaches storage.
    p = urlsplit(url)
    require(
        p.scheme == "https" and p.hostname == p.netloc and not p.fragment and p.query
    )
    require(
        p.hostname == "storage.googleapis.com"
        or p.hostname.endswith(".storage.googleapis.com")
    )
    require(p.path.startswith("/") and not p.path.startswith("//"))
    conn = http.client.HTTPSConnection(p.hostname, timeout=18)
    try:
        conn.request("GET", p.path + "?" + p.query)
        with conn.getresponse() as r:
            require(r.status == 200)
            data = r.read(1048577)
            require(0 < len(data) <= 1048576)
            return data
    finally:
        conn.close()


def readback(api, kernel, filename, digest):
    from kagglesdk.kernels.types.kernels_api_service import (
        ApiListKernelSessionOutputRequest,
    )
    from kagglesdk.kernels.types.kernels_enums import KernelWorkerStatus

    require(re.fullmatch(r"[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+/[1-9][0-9]*", kernel))
    require(re.fullmatch(r"[a-zA-Z0-9_-]+[.]json", filename))
    require(re.fullmatch("[0-9a-f]{64}", digest))
    user, slug, number = kernel.split("/")
    owned = api.kernels_list(mine=True, search=slug, page_size=100)
    require(
        any(item.ref == user + "/" + slug and item.is_private is True for item in owned)
    )
    state = api.kernels_status(kernel)
    require(state.status == KernelWorkerStatus.COMPLETE)
    listing = api.kernels_list_files(kernel, page_size=100)
    found = [f for f in listing.files if f.name == filename]
    require(len(found) == 1 and 0 < found[0].size <= 1048576)
    # The CLI output subcommand writes a log even with a file filter. Avoid it.
    request = ApiListKernelSessionOutputRequest()
    request.user_name = user
    request.kernel_slug = slug
    request.version_label = "v" + number
    request.page_size = 100
    with api.build_kaggle_client() as client:
        response = client.kernels.kernels_api_client.list_kernel_session_output(request)
        matched = [f for f in response.files if f.file_name == filename]
        require(len(matched) == 1)
        raw = read_signed(matched[0].url)
    require(len(raw) == found[0].size and hashlib.sha256(raw).hexdigest() == digest)
    result = json.loads(raw)
    require(isinstance(result, dict) and result)


def main():
    # The version, known JSON filename and independent digest stay in the protected runtime.
    if os.getenv("SDS_APPROVED_USE") != "private-receipt" or not os.getenv(
        "SDS_KERNEL_VERSION"
    ):
        print("BLOCKED no authorized existing notebook version")
        return 2
    try:
        require(not os.environ.get("SSLKEYLOGFILE"))
        require(version("kaggle") == "2.2.5")
        require(len(sys.argv) == 2)
        (Path(sys.argv[1]) / "SDS-117-PV1-kaggle.started").touch(exist_ok=False)
        logging.disable(logging.CRITICAL)
        with (
            open(os.devnull, "w") as sink,
            contextlib.redirect_stdout(sink),
            contextlib.redirect_stderr(sink),
        ):
            from kaggle import api

            readback(
                api,
                os.environ["SDS_KERNEL_VERSION"],
                os.environ["SDS_OUTPUT_NAME"],
                os.environ["SDS_OUTPUT_SHA256"],
            )
    except (Exception, SystemExit):  # noqa: BLE001 - suppress SDK errors and signed URLs
        print("STOP private run or receipt not verified")
        return 1
    print(
        "PASS private version, completion, output length, SHA-256 and JSON. No model approval."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
