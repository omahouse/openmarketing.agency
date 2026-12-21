#!/usr/bin/env python3
"""Build PyPI wheels that install the oma command from prebuilt oma-cli binaries.

    python3 packages/pypi/build.py --version X.Y.Z --bin-dir DIR --out DIR [--platform linux-amd64 ...]

DIR/<platform>/oma must hold the compiled CLI for every selected platform. Each
wheel puts the binary in its scripts directory, so pip, pipx, and uv install it
as `oma` on PATH with no Python wrapper.
"""

import argparse
import base64
import hashlib
import json
import re
import struct
import sys
import zipfile
from pathlib import Path

NAME = "openmarketing.agency"
# Wheel file names use the normalized distribution name.
DIST = re.sub(r"[-_.]+", "_", NAME).lower()
SUMMARY = "The oma command for installing and running Open Marketing Agency (OMA)."
PACKAGES = Path(__file__).resolve().parent.parent
CLI = PACKAGES.parent / "oma-cli"
# Wheels must not carry pre-1980 timestamps; a fixed one keeps builds reproducible.
EPOCH = (1980, 1, 1, 0, 0, 0)
LC_BUILD_VERSION = 0x32
MACHO = {b"\xcf\xfa\xed\xfe": "<", b"\xfe\xed\xfa\xcf": ">"}


def max_glibc(binary: bytes):
    found = [tuple(map(int, m.groups())) for m in re.finditer(rb"GLIBC_(\d+)\.(\d+)", binary)]
    return max(found) if found else None


def macos_minimum(binary: bytes):
    order = MACHO.get(binary[:4])
    if order is None:
        raise ValueError("not a 64-bit Mach-O executable")
    ncmds = struct.unpack_from(f"{order}I", binary, 16)[0]
    offset = 32
    for _ in range(ncmds):
        cmd, size = struct.unpack_from(f"{order}II", binary, offset)
        if cmd == LC_BUILD_VERSION:
            minos = struct.unpack_from(f"{order}I", binary, offset + 12)[0]
            return minos >> 16, (minos >> 8) & 0xFF
        offset += size
    raise ValueError("Mach-O executable has no LC_BUILD_VERSION")


def tag_version(pattern: str, tag: str):
    match = re.match(pattern, tag)
    if match is None:
        raise ValueError(f"unsupported wheel tag {tag}")
    return int(match.group(1)), int(match.group(2))


def check_tag(binary: bytes, target):
    """Refuse a wheel tag that claims older systems than the binary supports."""
    tag = target["wheel"].split(".")[0]
    if target["os"] == "linux":
        if binary[:4] != b"\x7fELF":
            raise ValueError(f"{target['platform']}: not an ELF executable")
        need = max_glibc(binary)
        claimed = tag_version(r"manylinux_(\d+)_(\d+)_", tag)
        if need and need > claimed:
            raise ValueError(f"{target['platform']}: binary needs glibc {need[0]}.{need[1]}, tag claims {tag}")
    else:
        need = macos_minimum(binary)
        claimed = tag_version(r"macosx_(\d+)_(\d+)_", tag)
        if need > claimed:
            raise ValueError(f"{target['platform']}: binary needs macOS {need[0]}.{need[1]}, tag claims {tag}")


def record_hash(data: bytes):
    digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
    return f"sha256={digest}"


def metadata(version: str, readme: str):
    headers = [
        ("Metadata-Version", "2.4"),
        ("Name", NAME),
        ("Version", version),
        ("Summary", SUMMARY),
        ("License-Expression", "Apache-2.0"),
        ("License-File", "LICENSE"),
        ("License-File", "LICENSE.omactl"),
        ("Project-URL", "Homepage, https://openmarketing.agency"),
        ("Project-URL", "Documentation, https://docs.openmarketing.agency"),
        ("Project-URL", "Source, https://github.com/openmarketing-agency/openmarketing.agency"),
        ("Project-URL", "Issues, https://github.com/openmarketing-agency/openmarketing.agency/issues"),
        ("Project-URL", "Changelog, https://github.com/openmarketing-agency/openmarketing.agency/releases"),
        ("Keywords", "oma,open-marketing-agency,marketing,marketing-automation,ai-agents,self-hosted,seo,social-media,cli"),
        ("Classifier", "Environment :: Console"),
        ("Classifier", "Operating System :: MacOS"),
        ("Classifier", "Operating System :: POSIX :: Linux"),
        ("Description-Content-Type", "text/markdown"),
    ]
    return "".join(f"{key}: {value}\n" for key, value in headers) + "\n" + readme


def build_wheel(version: str, binary: Path, target, out: Path, readme: str):
    data = binary.read_bytes()
    check_tag(data, target)
    tags = target["wheel"]
    info = f"{DIST}-{version}.dist-info"
    wheel_meta = "Wheel-Version: 1.0\nGenerator: openmarketing.agency packages/pypi/build.py\nRoot-Is-Purelib: false\n"
    wheel_meta += "".join(f"Tag: py3-none-{tag}\n" for tag in tags.split("."))
    files = [
        (f"{DIST}-{version}.data/scripts/oma", data, 0o755),
        (f"{info}/licenses/LICENSE", (CLI / "LICENSE").read_bytes(), 0o644),
        (f"{info}/licenses/LICENSE.omactl", (CLI / "LICENSE.omactl").read_bytes(), 0o644),
        (f"{info}/METADATA", metadata(version, readme).encode(), 0o644),
        (f"{info}/WHEEL", wheel_meta.encode(), 0o644),
    ]
    record = "".join(f"{path},{record_hash(content)},{len(content)}\n" for path, content, _ in files)
    record += f"{info}/RECORD,,\n"
    files.append((f"{info}/RECORD", record.encode(), 0o644))
    wheel = out / f"{DIST}-{version}-py3-none-{tags}.whl"
    with zipfile.ZipFile(wheel, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, content, mode in files:
            entry = zipfile.ZipInfo(path, EPOCH)
            entry.external_attr = (0o100000 | mode) << 16
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, content)
    return wheel


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--version", required=True)
    parser.add_argument("--bin-dir", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--platform", action="append", help="Build only this platform (repeatable).")
    parser.add_argument("--readme", type=Path, default=PACKAGES / "package-readme.md",
                        help="README to ship, such as one rendered by packages/readme.py (default: the source).")
    args = parser.parse_args()
    if not re.fullmatch(r"\d+\.\d+\.\d+", args.version):
        parser.error("--version must be a stable X.Y.Z version.")
    platforms = json.loads((PACKAGES / "platforms.json").read_text())
    by_id = {target["platform"]: target for target in platforms}
    selected = args.platform or list(by_id)
    unknown = [item for item in selected if item not in by_id]
    if unknown:
        parser.error(f"unknown platform: {', '.join(unknown)}")
    args.out.mkdir(parents=True, exist_ok=True)
    try:
        readme = args.readme.read_text()
        for item in selected:
            binary = args.bin_dir / item / "oma"
            if not binary.is_file():
                raise ValueError(f"missing {binary}")
            print(build_wheel(args.version, binary, by_id[item], args.out, readme))
    except (OSError, ValueError, struct.error) as exc:
        sys.exit(f"build.py: {exc}")


if __name__ == "__main__":
    main()
