#!/usr/bin/env python3
"""Publish selected release assets to R2 before advertising a stable OMA release."""

import argparse
import hashlib
import json
import os
import re
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

PREFIX = {"stack": "versions", "cli": "oma-cli/versions"}
PLATFORMS = tuple(f"{system}/{arch}" for system in ("linux", "darwin") for arch in ("amd64", "arm64"))
VERSION = re.compile(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")
# A separate release line has its own folder and index, so nobody on the stable line is offered its versions.
LINE = re.compile(r"[a-z][a-z0-9-]{0,31}")
CONFLICT = re.compile(r"\((?:PreconditionFailed|ConditionalRequestConflict|OperationAborted|409|412)\)")
# Large assets upload as parallel parts; a single PUT stream ran at about 10 MB/s.
# R2 evaluates If-None-Match on CompleteMultipartUpload atomically, so the write stays immutable:
# https://developers.cloudflare.com/r2/api/s3/api/
MULTIPART_THRESHOLD = 256 * 1024**2
PART_SIZE = 64 * 1024**2  # R2 requires equal-sized parts except the last.
PART_WORKERS = 8
# Package README images (packages/readme.py) are served from R2 too.
MIME = {".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg"}


def aws(endpoint, operation, *args):
    return subprocess.run(
        ["aws", "s3api", operation, "--endpoint-url", endpoint, "--region", "auto", "--output", "json", *args],
        capture_output=True, text=True, check=False,
        env={**os.environ, "AWS_PAGER": "", "AWS_REQUEST_CHECKSUM_CALCULATION": "when_required"},
    )


def version_list(values):
    return isinstance(values, list) and all(isinstance(v, str) and VERSION.fullmatch(v) for v in values)


def update_index(bucket, endpoint, key, version, *, darwin=False, bundles=False, platform=None):
    common = ("--bucket", bucket, "--key", key)
    with tempfile.TemporaryDirectory() as work:
        body = Path(work) / "releases.json"
        for attempt in range(6):
            current = aws(endpoint, "get-object", *common, str(body))
            if current.returncode == 0:
                etag = json.loads(current.stdout).get("ETag")
                old = json.loads(body.read_text(encoding="utf-8"))
                if not isinstance(old, dict):
                    raise ValueError(f"Invalid R2 index {key}; refusing to overwrite it.")
                versions = old.get("versions")
                mac = old.get("darwin", [])
                if not etag or not version_list(versions) or not version_list(mac) or not all(v in versions for v in mac):
                    raise ValueError(f"Invalid R2 index {key}; refusing to overwrite it.")
                condition = ("--if-match", etag)
            elif "(NoSuchKey)" in current.stderr or "(404)" in current.stderr:
                old, versions, mac, condition = {"versions": []}, [], [], ("--if-none-match", "*")
            else:
                raise ValueError(current.stderr.strip() or f"Could not read R2 index {key}.")

            def ordered(values):
                return sorted(set(values), key=lambda v: tuple(map(int, v.split("."))), reverse=True)

            platform_key = "bundlesByPlatform" if bundles else "versionsByPlatform"
            by_platform = old.get(platform_key, {})
            if not isinstance(by_platform, dict) or not all(
                host in PLATFORMS and version_list(releases) for host, releases in by_platform.items()
            ):
                raise ValueError(f"Invalid R2 {platform_key} index {key}; refusing to overwrite it.")
            bundled = old.get("bundles", []) if bundles else []
            if not version_list(bundled):
                raise ValueError(f"Invalid R2 bundle index {key}; refusing to overwrite it.")
            if platform:
                legacy = mac if platform.startswith("darwin/") else versions
                selected = by_platform.get(platform, [])
                if version in selected or version in (bundled if bundles else legacy):
                    return
                updated = {**old, platform_key: {**by_platform, platform: ordered([*selected, version])}}
            elif bundles:
                if version in bundled:
                    return
                # Keep all-platform bundles visible to clients that predate platform-specific discovery.
                updated = {**old, "bundles": ordered([*bundled, version])}
            else:
                if version in versions and (not darwin or version in mac):
                    return
                updated = {**old, "versions": ordered([*versions, version])}
                if mac or darwin:
                    updated["darwin"] = ordered([*mac, version] if darwin else mac)
            body.write_text(json.dumps(updated) + "\n", encoding="utf-8")
            written = aws(endpoint, "put-object", *common, "--body", str(body), *condition,
                          "--content-type", "application/json", "--cache-control", "no-cache")
            if written.returncode == 0:
                return
            if not CONFLICT.search(written.stderr):
                raise ValueError(written.stderr.strip() or f"Could not write R2 index {key}.")
            time.sleep(min(2 ** attempt, 8))
    raise ValueError(f"Concurrent writes prevented updating R2 index {key}; rerun publication.")


def sha256(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def archive_digests(archives, sidecars):
    digests = {}
    for archive, sidecar in zip(archives, sidecars):
        name = archive.name.encode("ascii")
        # Match the packager's exact format and read at most one excess byte.
        with sidecar.open("rb") as source:
            data = source.read(64 + 2 + len(name) + 2)
        match = re.fullmatch(rb"([0-9a-f]{64})  " + re.escape(name) + rb"\n", data)
        if not match:
            raise ValueError(f"Invalid SHA-256 sidecar for {archive.name}.")
        digest = sha256(archive)
        if digest != match[1].decode("ascii"):
            raise ValueError(f"SHA-256 mismatch for {archive.name}.")
        digests[archive] = digest
        digests[sidecar] = hashlib.sha256(data).hexdigest()
    return digests


def upload_parts(bucket, endpoint, key, path, upload_id):
    common = ("--bucket", bucket, "--key", key, "--upload-id", upload_id)

    def part(number):
        with tempfile.NamedTemporaryFile(prefix="oma-r2-part-") as chunk:
            with path.open("rb") as source:
                source.seek((number - 1) * PART_SIZE)
                chunk.write(source.read(PART_SIZE))
            chunk.flush()
            result = aws(endpoint, "upload-part", *common, "--part-number", str(number), "--body", chunk.name)
        if result.returncode != 0:
            raise ValueError(result.stderr.strip() or f"Could not upload part {number} of R2 object {key}.")
        return {"ETag": json.loads(result.stdout)["ETag"], "PartNumber": number}

    with ThreadPoolExecutor(PART_WORKERS) as pool:
        return list(pool.map(part, range(1, -(-path.stat().st_size // PART_SIZE) + 1)))


def put_immutable(bucket, endpoint, key, path, headers):
    common = ("--bucket", bucket, "--key", key)
    if path.stat().st_size < MULTIPART_THRESHOLD:
        return aws(endpoint, "put-object", *common, "--body", str(path), "--if-none-match", "*", *headers)
    created = aws(endpoint, "create-multipart-upload", *common, *headers)
    if created.returncode != 0:
        raise ValueError(created.stderr.strip() or f"Could not start R2 upload {key}.")
    upload_id = json.loads(created.stdout)["UploadId"]
    result = None
    try:
        parts = upload_parts(bucket, endpoint, key, path, upload_id)
        with tempfile.TemporaryDirectory() as work:
            manifest = Path(work) / "parts.json"
            manifest.write_text(json.dumps({"Parts": parts}), encoding="utf-8")
            result = aws(endpoint, "complete-multipart-upload", *common, "--upload-id", upload_id,
                         "--multipart-upload", f"file://{manifest}", "--if-none-match", "*")
    finally:
        if result is None or result.returncode != 0:
            aws(endpoint, "abort-multipart-upload", *common, "--upload-id", upload_id)
    return result


def upload_asset(bucket, endpoint, key, path, *, digest=None):
    if digest is None:
        digest = sha256(path)
    common = ("--bucket", bucket, "--key", key)
    mime = "application/gzip" if path.name.endswith(".tar.gz") else MIME.get(path.suffix, "text/plain")
    result = put_immutable(bucket, endpoint, key, path, ("--content-type", mime, "--metadata", f"sha256={digest}",
                                                         "--cache-control", "public, max-age=31536000, immutable"))
    if result.returncode == 0:
        return
    if not CONFLICT.search(result.stderr):
        raise ValueError(result.stderr.strip() or f"Could not upload R2 object {key}.")
    existing = aws(endpoint, "head-object", *common)
    if existing.returncode != 0:
        raise ValueError(existing.stderr.strip() or f"Could not verify existing R2 object {key}.")
    metadata = json.loads(existing.stdout)
    if metadata.get("Metadata", {}).get("sha256") != digest or metadata.get("ContentLength") != path.stat().st_size:
        raise ValueError(f"R2 object {key} already exists with different contents; use a new version.")


def require_public(base, key, size):
    url = f"{base}/{key}"
    # Cloudflare answers 403 to urllib's default User-Agent (Python-urllib) for image objects.
    headers = {"Cache-Control": "no-cache", "User-Agent": "oma-release-publisher"}
    with urlopen(Request(url, method="HEAD", headers=headers), timeout=30) as response:
        if response.status != 200 or response.geturl() != url or response.headers.get("Content-Length") != str(size):
            raise ValueError(f"R2 public endpoint did not serve the expected object: {key}")


def publish(channel, version, folder, bucket, endpoint, public_base, *, platform=None, line=None):
    if line is not None and not LINE.fullmatch(line):
        raise ValueError("Use a lowercase name for a separate release line.")
    prefix = f"{line}/{PREFIX[channel]}" if line else PREFIX[channel]
    if not VERSION.fullmatch(version):
        raise ValueError("Use a bare X.Y.Z version.")
    stack = channel == "stack"
    if platform is not None and platform not in PLATFORMS:
        raise ValueError("Select a supported platform for release publication.")
    project = "oma" if stack else "oma-cli"
    archives = [folder / f"{project}-v{version}-{host.replace('/', '-')}.tar.gz"
                for host in ((platform,) if platform else PLATFORMS)]
    sidecars = [path.with_name(f"{path.name}.sha256") for path in archives] if stack else [folder / "SHA256SUMS"]
    paths = archives + sidecars
    for path in paths:
        if not path.is_file():
            raise ValueError(f"Missing release asset: {path.name}")
        if path.stat().st_size == 0:
            raise ValueError(f"Missing release asset: {path.name}")
    # Restricted CLI releases have one archive, so SHA256SUMS uses the same single-line format.
    digests = archive_digests(archives, sidecars) if stack or platform else {}
    for path in paths:
        key = f"{prefix}/{version}/{path.name}"
        upload_asset(bucket, endpoint, key, path, digest=digests.get(path))
        require_public(public_base, key, path.stat().st_size)
        print(f"Verified public R2 object: {key}", flush=True)
    index = f"{prefix}/releases.json"
    update_index(bucket, endpoint, index, version, darwin=not stack, bundles=stack, platform=platform)
    print(f"Published {version} in {index}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("channel", choices=PREFIX)
    parser.add_argument("version")
    parser.add_argument("assets", type=Path)
    parser.add_argument("--platform", choices=PLATFORMS, help="Publish only this platform's archive and checksum.")
    parser.add_argument("--line", help="Publish to a separate release line (its own folder and index), not the stable one.")
    args = parser.parse_args()
    for name in ("R2_BUCKET", "R2_ACCOUNT_ID", "R2_PUBLIC_URL", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"):
        if not os.environ.get(name):
            parser.error(f"Configure {name}.")
    base = os.environ["R2_PUBLIC_URL"].rstrip("/")
    url = urlsplit(base)
    if url.scheme != "https" or not url.hostname or url.username is not None or any(char in base for char in "?#"):
        parser.error("R2_PUBLIC_URL must be an HTTPS URL without credentials, a query, or a fragment.")
    account = os.environ["R2_ACCOUNT_ID"]
    if not re.fullmatch(r"[0-9a-f]{32}", account):
        parser.error("R2_ACCOUNT_ID is not a Cloudflare account ID.")
    endpoint = f"https://{account}.r2.cloudflarestorage.com"
    try:
        publish(args.channel, args.version, args.assets, os.environ["R2_BUCKET"], endpoint, base,
                platform=args.platform, line=args.line)
    except (OSError, ValueError) as exc:
        raise SystemExit(f"OMA R2 release: {exc}") from exc


if __name__ == "__main__":
    main()
