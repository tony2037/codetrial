"""Exercise nested, checksum-pinned speech assets without external downloads."""

import hashlib
import http.server
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parents[1]
GIT_BASH = Path(os.environ.get("ProgramFiles", "C:/Program Files")) / "Git/bin/bash.exe"
SHELL = str(GIT_BASH) if GIT_BASH.is_file() else shutil.which("sh")
PAYLOAD = b"offline speech asset fixture\n"


class AssetHandler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(PAYLOAD)

    def log_message(self, _format, *args):
        pass


@unittest.skipUnless(SHELL, "POSIX shell unavailable")
class VendorFetchTests(unittest.TestCase):
    def run_fetch(self, pinned_hash):
        with tempfile.TemporaryDirectory(prefix="codetrial-vendor-test-") as directory:
            root = Path(directory)
            (root / "scripts").mkdir()
            shutil.copyfile(
                ROOT / "scripts/fetch-vendor.sh", root / "scripts/fetch-vendor.sh"
            )
            nested = root / "web/vendor/speech/onnx"
            nested.mkdir(parents=True)
            server = http.server.HTTPServer(("127.0.0.1", 0), AssetHandler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                (nested / "FETCH").write_text(
                    f"http://127.0.0.1:{server.server_port}/\nencoder.onnx\n",
                    encoding="utf-8",
                    newline="\n",
                )
                (nested / "SHA256SUMS").write_text(
                    f"{pinned_hash}  encoder.onnx\n", encoding="utf-8", newline="\n"
                )
                result = subprocess.run(
                    [SHELL, "scripts/fetch-vendor.sh"],
                    cwd=root,
                    capture_output=True,
                    text=True,
                    timeout=20,
                    check=False,
                )
                downloaded = nested / "encoder.onnx"
                return result, downloaded.read_bytes() if downloaded.exists() else None
            finally:
                server.shutdown()
                server.server_close()
                thread.join()

    def test_nested_manifest_is_fetched(self):
        result, data = self.run_fetch(hashlib.sha256(PAYLOAD).hexdigest())
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(data, PAYLOAD)

    def test_nested_checksum_failure_cannot_install_bytes(self):
        result, data = self.run_fetch("0" * 64)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("pinned", result.stderr)
        self.assertIsNone(data)


if __name__ == "__main__":
    unittest.main()
