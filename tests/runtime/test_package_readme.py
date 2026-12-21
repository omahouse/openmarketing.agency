import hashlib
import importlib.util
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("package_readme", ROOT / "packages/readme.py")
assert spec is not None and spec.loader is not None
readme = importlib.util.module_from_spec(spec)
spec.loader.exec_module(readme)

BASE = "https://r2.example.test"


class PackageReadmeTest(unittest.TestCase):
    def test_every_image_in_the_shipped_readme_resolves_to_a_repository_file(self):
        found = readme.images(readme.SOURCE.read_text())
        self.assertTrue(found)
        for path, key in found.values():
            self.assertTrue(key.startswith("oma-cli/readme/") and key.endswith(path.suffix))

    def test_images_render_to_content_addressed_r2_urls_and_urls_stay(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "img").mkdir()
            (root / "img/a.png").write_bytes(b"a")
            text = '![Banner](img/a.png) <img src="img/a.png" width="40"> ![Kept](https://example.test/x.png)'
            found = readme.images(text, root)
            key = f"oma-cli/readme/{hashlib.sha256(b'a').hexdigest()[:16]}.png"
            self.assertEqual(found, {"img/a.png": ((root / "img/a.png").resolve(), key)})
            self.assertEqual(readme.render(text, BASE, found),
                             f'![Banner]({BASE}/{key}) <img src="{BASE}/{key}" width="40"> '
                             "![Kept](https://example.test/x.png)")

    def test_missing_outside_or_unsupported_images_are_rejected(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work) / "repo"
            root.mkdir()
            (Path(work) / "outside.png").write_bytes(b"x")
            (root / "page.svg").write_bytes(b"<svg/>")
            for name in ("missing.png", "../outside.png", "page.svg"):
                with self.subTest(name=name), self.assertRaises(ValueError):
                    readme.images(f"![x]({name})", root)

    def test_upload_sends_each_image_once_and_checks_it_is_public(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "a.webp").write_bytes(b"a")
            found = readme.images("![a](a.webp) ![again](a.webp)", root)
            env = {"R2_BUCKET": "bucket", "R2_ACCOUNT_ID": "0" * 32,
                   "AWS_ACCESS_KEY_ID": "id", "AWS_SECRET_ACCESS_KEY": "secret"}
            calls = []

            def aws(endpoint, operation, *args):
                calls.append((operation, args))
                return subprocess.CompletedProcess([], 0, "{}", "")

            with patch.dict("os.environ", env), patch("subprocess.run") as run, \
                    patch("urllib.request.urlopen") as urlopen:
                run.side_effect = lambda cmd, **_: aws(cmd[4], cmd[2], *cmd[9:])
                response = urlopen.return_value.__enter__.return_value
                response.status = 200
                key = next(iter(found.values()))[1]
                response.geturl.return_value = f"{BASE}/{key}"
                response.headers = {"Content-Length": "1"}
                with patch("urllib.request.Request"):
                    readme.upload(found, BASE)
            puts = [args for operation, args in calls if operation == "put-object"]
            self.assertEqual(len(puts), 1)
            self.assertIn(key, puts[0])
            self.assertIn("image/webp", puts[0])

    def test_upload_requires_r2_credentials(self):
        with patch.dict("os.environ", {}, clear=True), self.assertRaises(ValueError):
            readme.upload({}, BASE)


if __name__ == "__main__":
    unittest.main()
