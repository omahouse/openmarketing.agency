#!/usr/bin/env python3
"""Render the npm and PyPI README with its images served from R2.

packages/package-readme.md names images by their path in this repository, as the
repository README does. npm and PyPI cannot resolve those paths, so this script
rewrites each one to a content-addressed R2 key under oma-cli/readme/ and, with
--upload, uploads the images there first. A changed image gets a new key, so the
README of every published version keeps showing the images it shipped with.

  python3 packages/readme.py --out README.md            # render only
  python3 packages/readme.py --out README.md --upload   # also upload (release CI)
"""

import argparse
import hashlib
import importlib.util
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "packages" / "package-readme.md"
PREFIX = "oma-cli/readme"
DEFAULT_BASE = "https://release.openmarketing.agency"
TYPES = {".webp", ".png", ".jpg"}
# Markdown images and HTML src attributes whose target is a path, not a URL.
IMAGE = re.compile(r'(!\[[^\]]*\]\(|src=")(?![a-z][a-z0-9+.-]*:)([^)"\s]+)')


def images(text: str, root: Path = ROOT):
    """Map each image path in the README to its file and R2 key."""
    found = {}
    for match in IMAGE.finditer(text):
        name = match.group(2)
        path = (root / name).resolve()
        if root.resolve() not in path.parents or path.suffix not in TYPES or not path.is_file():
            raise ValueError(f"README image is not a .webp, .png or .jpg file in the repository: {name}")
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        found[name] = (path, f"{PREFIX}/{digest[:16]}{path.suffix}")
    return found


def render(text: str, base: str, found) -> str:
    return IMAGE.sub(lambda m: f"{m.group(1)}{base}/{found[m.group(2)][1]}", text)


def upload(found, base: str):
    spec = importlib.util.spec_from_file_location("publish_release", ROOT / "oma" / "publish-release.py")
    assert spec is not None and spec.loader is not None
    publisher = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(publisher)
    for name in ("R2_BUCKET", "R2_ACCOUNT_ID", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        if not os.environ.get(name):
            raise ValueError(f"Configure {name}.")
    account = os.environ["R2_ACCOUNT_ID"]
    if not re.fullmatch(r"[0-9a-f]{32}", account):
        raise ValueError("R2_ACCOUNT_ID is not a Cloudflare account ID.")
    endpoint = f"https://{account}.r2.cloudflarestorage.com"
    for path, key in dict(found.values()).items():
        # Keys are content-addressed, so an image uploaded by an earlier release is accepted as is.
        publisher.upload_asset(os.environ["R2_BUCKET"], endpoint, key, path)
        publisher.require_public(base, key, path.stat().st_size)
        print(f"Verified public R2 object: {key}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--upload", action="store_true", help="Upload the images to R2 before writing the README.")
    args = parser.parse_args()
    base = (os.environ.get("R2_PUBLIC_URL") or DEFAULT_BASE).rstrip("/")
    url = urlsplit(base)
    if url.scheme != "https" or not url.hostname or url.username is not None or any(c in base for c in "?#"):
        parser.error("R2_PUBLIC_URL must be an HTTPS URL without credentials, a query, or a fragment.")
    try:
        text = SOURCE.read_text()
        found = images(text)
        if args.upload:
            upload(found, base)
        args.out.write_text(render(text, base, found))
    except (OSError, ValueError) as exc:
        sys.exit(f"readme.py: {exc}")
    print(args.out)


if __name__ == "__main__":
    main()
