"""The host libraries the Chrome-for-Testing build loads on Linux, and their repair.

The CfT archive carries Chromium itself but not the system libraries it links (NSS, ATK, GBM, ALSA,
X11...). A server image without a desktop has several of them missing, and the browser then fails on
every start ("error while loading shared libraries: libnss3.so"). Chromium.verify() names what the
loader can't find; Chromium.repair_staged_verification() installs the distro packages that provide it,
the way pm.libatomic does for Node: non-interactively (``sudo -n`` or as root), once per process.
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

from pm.libatomic import _command_plan, _install, _manager_order, _release_tokens

# Soname -> the package that provides it, for the managers whose names are stable enough to map.
# Debian/Ubuntu names are the pre-t64 ones: on Ubuntu 24.04 and later each is a virtual package with
# one provider (libasound2 -> libasound2t64), which apt-get selects itself.
_APT = {
    "libnspr4.so": "libnspr4", "libplc4.so": "libnspr4", "libplds4.so": "libnspr4",
    "libnss3.so": "libnss3", "libnssutil3.so": "libnss3", "libsmime3.so": "libnss3", "libssl3.so": "libnss3",
    "libatk-1.0.so.0": "libatk1.0-0", "libatk-bridge-2.0.so.0": "libatk-bridge2.0-0",
    "libatspi.so.0": "libatspi2.0-0", "libcups.so.2": "libcups2", "libdrm.so.2": "libdrm2",
    "libgbm.so.1": "libgbm1", "libxkbcommon.so.0": "libxkbcommon0", "libasound.so.2": "libasound2",
    "libpango-1.0.so.0": "libpango-1.0-0", "libcairo.so.2": "libcairo2", "libdbus-1.so.3": "libdbus-1-3",
    "libglib-2.0.so.0": "libglib2.0-0", "libgobject-2.0.so.0": "libglib2.0-0", "libgio-2.0.so.0": "libglib2.0-0",
    "libexpat.so.1": "libexpat1", "libudev.so.1": "libudev1", "libX11.so.6": "libx11-6", "libxcb.so.1": "libxcb1",
    "libXcomposite.so.1": "libxcomposite1", "libXdamage.so.1": "libxdamage1", "libXext.so.6": "libxext6",
    "libXfixes.so.3": "libxfixes3", "libXrandr.so.2": "libxrandr2",
}
_RPM = {
    "libnspr4.so": "nspr", "libplc4.so": "nspr", "libplds4.so": "nspr",
    "libnss3.so": "nss", "libnssutil3.so": "nss-util", "libsmime3.so": "nss", "libssl3.so": "nss",
    "libatk-1.0.so.0": "atk", "libatk-bridge-2.0.so.0": "at-spi2-atk", "libatspi.so.0": "at-spi2-core",
    "libcups.so.2": "cups-libs", "libdrm.so.2": "libdrm", "libgbm.so.1": "mesa-libgbm",
    "libxkbcommon.so.0": "libxkbcommon", "libasound.so.2": "alsa-lib", "libpango-1.0.so.0": "pango",
    "libcairo.so.2": "cairo", "libdbus-1.so.3": "dbus-libs", "libglib-2.0.so.0": "glib2",
    "libgobject-2.0.so.0": "glib2", "libgio-2.0.so.0": "glib2", "libexpat.so.1": "expat",
    "libudev.so.1": "systemd-libs", "libX11.so.6": "libX11", "libxcb.so.1": "libxcb",
    "libXcomposite.so.1": "libXcomposite", "libXdamage.so.1": "libXdamage", "libXext.so.6": "libXext",
    "libXfixes.so.3": "libXfixes", "libXrandr.so.2": "libXrandr",
}
_PACKAGES = {"apt-get": _APT, "dnf": _RPM, "yum": _RPM}
_INSTALL = {"apt-get": ("apt-get", "install", "-y"), "dnf": ("dnf", "install", "-y"), "yum": ("yum", "install", "-y")}

MISSING_PREFIX = "Chromium cannot load the system libraries"

# One attempt per process, as for libatomic: a failed repair is not retried under the same install lock.
_ATTEMPT: tuple[bool, str] | None = None


def missing_libraries(binary: Path) -> list[str]:
    """The sonames the dynamic loader can't find for *binary*, from ``ldd`` (read-only, never runs it)."""
    ldd = shutil.which("ldd")
    if ldd is None:
        return []
    try:
        proc = subprocess.run([ldd, os.fspath(binary)], capture_output=True, text=True, timeout=30,
                              env=dict(os.environ, LC_ALL="C"), check=False)
    except (OSError, subprocess.TimeoutExpired):
        return []
    missing = {line.split("=>")[0].strip() for line in proc.stdout.splitlines() if "=> not found" in line}
    return sorted(name for name in missing if name)


def missing_reason(binary: Path) -> str:
    """'' when every library Chromium links is found, else the diagnosis Chromium.verify() returns."""
    missing = missing_libraries(binary)
    return f"{MISSING_PREFIX} {', '.join(missing)}" if missing else ""


def install_command(missing: list[str]) -> tuple[tuple[str, ...] | None, list[str]]:
    """The host package-manager command for *missing*, and the sonames no mapped package provides."""
    for manager in _manager_order(_release_tokens()):
        if manager in _PACKAGES and shutil.which(manager):
            table = _PACKAGES[manager]
            packages = sorted({table[name] for name in missing if name in table})
            unmapped = [name for name in missing if name not in table]
            return ((*_INSTALL[manager], *packages) if packages else None), unmapped
    return None, list(missing)


def try_install(missing: list[str]) -> tuple[bool, str]:
    """Install the packages providing *missing*; return (attempt_succeeded, remedy). The caller re-verifies."""
    global _ATTEMPT
    if _ATTEMPT is None:
        _ATTEMPT = _attempt(missing)
    return _ATTEMPT


def _attempt(missing: list[str]) -> tuple[bool, str]:
    command, unmapped = install_command(missing)
    if command is None:
        return False, (f"install the distribution packages that provide {', '.join(missing)} and rerun "
                       "(Chromium's browser needs them)")
    argv, attempt_display, remedy_display = _command_plan(command)
    remedy = f"install Chromium's system libraries with {remedy_display} and rerun"
    if unmapped:
        remedy += f"; also install the packages that provide {', '.join(unmapped)}"
    if argv is None:
        return False, remedy
    print(f"→ Chromium needs {', '.join(missing)}; trying non-interactive {attempt_display}", flush=True)
    return _install(argv[: len(argv) - len(command)], command), remedy
