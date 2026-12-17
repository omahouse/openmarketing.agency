"""Chromium's host libraries: verify names what the loader can't find, the install repairs it."""
from pathlib import Path

import pytest

from pm import chromium_libs
from pm.packages import Chromium

_TARGET = "linux-x64"


def _chrome(entry: Path) -> Path:
    binary = entry / "chrome-linux64" / "chrome"
    binary.parent.mkdir(parents=True)
    binary.write_bytes(b"browser-fixture")
    binary.chmod(0o755)
    (entry / "INSTALLATION_COMPLETE").write_text("")
    return binary


def _script(path: Path, body: str) -> None:
    path.write_text(f"#!/bin/sh\n{body}\n")
    path.chmod(0o755)


@pytest.mark.platforms("posix")
def test_missing_libraries_reads_ldd_not_found_lines(tmp_path, monkeypatch):
    ldd = tmp_path / "bin" / "ldd"
    ldd.parent.mkdir()
    _script(ldd, "printf '\\tlibnspr4.so => not found\\n\\tlibc.so.6 => /lib/libc.so.6 (0x1)\\n"
                 "\\tlibnss3.so => not found\\n\\tlibnss3.so => not found\\n'")
    monkeypatch.setenv("PATH", str(ldd.parent))
    assert chromium_libs.missing_libraries(tmp_path / "chrome") == ["libnspr4.so", "libnss3.so"]


def test_verify_names_the_libraries_chromium_cannot_load(tmp_path, monkeypatch):
    _chrome(tmp_path)
    monkeypatch.setattr("pm.packages.current_target", lambda: _TARGET)
    monkeypatch.setattr(chromium_libs, "missing_libraries", lambda binary: ["libnspr4.so", "libnss3.so"])
    assert Chromium().verify(tmp_path, _TARGET) == f"{chromium_libs.MISSING_PREFIX} libnspr4.so, libnss3.so"
    # A cross-staged target is never probed on this host.
    monkeypatch.setattr("pm.packages.current_target", lambda: "linux-arm64")
    assert Chromium().verify(tmp_path, _TARGET) == ""


def test_install_repairs_missing_libraries_then_reverifies(tmp_path, monkeypatch):
    _chrome(tmp_path)
    monkeypatch.setattr("pm.packages.current_target", lambda: _TARGET)
    missing = ["libnss3.so"]
    monkeypatch.setattr(chromium_libs, "missing_libraries", lambda binary: list(missing))
    calls = []

    def install(names):
        calls.append(names)
        missing.clear()
        return True, "install Chromium's system libraries with sudo apt-get install -y libnss3 and rerun"

    monkeypatch.setattr(chromium_libs, "try_install", install)
    package = Chromium()
    reason = package.verify(tmp_path, _TARGET)
    assert package.repair_staged_verification(tmp_path, _TARGET, reason) == ("", "")
    assert calls == [["libnss3.so"]]


def test_failed_repair_keeps_the_reason_and_gives_the_remedy(tmp_path, monkeypatch):
    _chrome(tmp_path)
    monkeypatch.setattr("pm.packages.current_target", lambda: _TARGET)
    monkeypatch.setattr(chromium_libs, "missing_libraries", lambda binary: ["libnss3.so"])
    monkeypatch.setattr(chromium_libs, "try_install", lambda names: (False, "run sudo apt-get install -y libnss3"))
    package = Chromium()
    reason = package.verify(tmp_path, _TARGET)
    assert package.repair_staged_verification(tmp_path, _TARGET, reason) == (reason, "run sudo apt-get install -y libnss3")
    # Any other verification failure is left to the installer's own error.
    assert package.repair_staged_verification(tmp_path, _TARGET, "chrome is not a linux-x64 binary")[1] == ""


@pytest.mark.parametrize(("tokens", "manager", "expected"), [
    ({"ubuntu", "debian"}, "apt-get", ("apt-get", "install", "-y", "libasound2", "libnspr4", "libnss3")),
    ({"fedora"}, "dnf", ("dnf", "install", "-y", "alsa-lib", "nspr", "nss", "nss-util")),
])
def test_install_command_maps_sonames_to_distro_packages(monkeypatch, tokens, manager, expected):
    monkeypatch.setattr(chromium_libs, "_release_tokens", lambda: tokens)
    monkeypatch.setattr(chromium_libs.shutil, "which", lambda name: f"/usr/bin/{name}" if name == manager else None)
    command, unmapped = chromium_libs.install_command(
        ["libnspr4.so", "libnss3.so", "libnssutil3.so", "libasound.so.2", "libweird.so.9"])
    assert command == expected and unmapped == ["libweird.so.9"]


def test_repair_never_reads_a_tty_and_names_the_manual_command(monkeypatch):
    from pm import libatomic

    monkeypatch.setattr(chromium_libs, "_ATTEMPT", None)
    monkeypatch.setattr(chromium_libs, "_release_tokens", lambda: {"ubuntu"})
    monkeypatch.setattr(libatomic, "_is_root", lambda: False)
    # pm.chromium_libs and pm.libatomic share the shutil module: one which() answers for both.
    monkeypatch.setattr(chromium_libs.shutil, "which",
                        lambda name: f"/usr/bin/{name}" if name in ("apt-get", "sudo") else None)
    captured = []

    def run(argv, **kwargs):
        captured.append((argv, kwargs))
        return type("Result", (), {"returncode": 1})()

    monkeypatch.setattr(libatomic.subprocess, "run", run)
    attempted, remedy = chromium_libs.try_install(["libnss3.so"])
    assert attempted is False
    assert captured[0][0] == ["/usr/bin/sudo", "-n", "apt-get", "install", "-y", "libnss3"]
    assert captured[0][1]["stdin"] is libatomic.subprocess.DEVNULL
    assert "sudo apt-get install -y libnss3" in remedy
