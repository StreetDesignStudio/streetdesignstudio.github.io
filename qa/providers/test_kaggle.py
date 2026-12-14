import contextlib
import hashlib
import unittest
from types import SimpleNamespace as S
from unittest.mock import patch

import kaggle_readback as k
from kagglesdk.kernels.types.kernels_enums import KernelWorkerStatus as Status


class Check(unittest.TestCase):
    def setUp(self):
        self.target = "owner/notebook/7"
        self.contents = b'{"fixture":true}'
        self.digest = hashlib.sha256(self.contents).hexdigest()
        self.entry = S(
            name="qa.json", file_name="qa.json", size=len(self.contents), url="unused"
        )
        self.state = Status.COMPLETE
        self.private = True
        self.api = S(
            kernels_list=lambda **kw: (
                [S(ref="owner/notebook", is_private=self.private)] if kw["mine"] else []
            ),
            kernels_status=lambda t: S(status=self.state),
            kernels_list_files=lambda *a, **kw: S(files=[self.entry]),
            build_kaggle_client=lambda: contextlib.nullcontext(
                S(kernels=S(kernels_api_client=self))
            ),
        )

    def list_kernel_session_output(self, req):
        self.assertEqual(
            (req.user_name, req.kernel_slug, req.version_label),
            ("owner", "notebook", "v7"),
        )
        return S(files=[self.entry])

    def test_ok(self):
        with patch.object(k, "read_signed", return_value=self.contents):
            k.readback(self.api, self.target, "qa.json", self.digest)

    def test_refs(self):
        with patch.object(k, "read_signed") as read:
            for target in ["owner/notebook", "owner/notebook/latest", "owner/other/1"]:
                with self.assertRaises(ValueError):
                    k.readback(self.api, target, "qa.json", self.digest)
            self.private = False
            with self.assertRaises(ValueError):
                k.readback(self.api, self.target, "qa.json", self.digest)
            self.private = True
            self.state = Status.RUNNING
            with self.assertRaises(ValueError):
                k.readback(self.api, self.target, "qa.json", self.digest)
            read.assert_not_called()

    def test_wrong_output(self):
        with patch.object(k, "read_signed", return_value=self.contents):
            for name in ["../qa.json", "x.log", "qa.json"]:
                with self.assertRaises(ValueError):
                    k.readback(self.api, self.target, name, "0" * 64)

    def test_origin(self):
        with patch.object(k.http.client, "HTTPSConnection") as conn:
            for url in (
                "https://storage.googleapis.com.other/x?a",
                "http://storage.googleapis.com/x?a",
                "https://name@storage.googleapis.com/x?a",
            ):
                with self.assertRaises(ValueError):
                    k.read_signed(url)
            conn.assert_not_called()


if __name__ == "__main__":
    unittest.main()
