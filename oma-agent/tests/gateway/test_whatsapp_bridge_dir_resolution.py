"""Tests for resolve_whatsapp_bridge_dir() — read-only install tree handling.

Regression coverage for #49561: in the Docker image the install tree
(/opt/hermes/scripts/whatsapp-bridge) is read-only, so `npm install` fails
with EACCES. The resolver must detect the read-only install dir and mirror the
bridge source into a writable HERMES_HOME location instead.
"""
import importlib
from pathlib import Path

import pytest

from gateway.platforms import whatsapp_common


def _seed_install_tree(install_bridge: Path) -> None:
    """Create a minimal fake bridge source tree."""
    install_bridge.mkdir(parents=True, exist_ok=True)
    (install_bridge / "bridge.js").write_text("// bridge\n")
    (install_bridge / "package.json").write_text('{"name": "whatsapp-bridge"}\n')


def test_readonly_install_mirrors_to_hermes_home(tmp_path, monkeypatch):
    """A read-only install tree is mirrored into a writable HERMES_HOME."""
    install_root = tmp_path / "install"
    install_bridge = install_root / "scripts" / "whatsapp-bridge"
    _seed_install_tree(install_bridge)

    hermes_home = tmp_path / "hermes_home"
    hermes_home.mkdir()

    monkeypatch.setattr(
        "hermes_cli._startup_fast.project_root_str", lambda: str(install_root)
    )
    monkeypatch.setattr(
        "hermes_constants.get_hermes_home", lambda: hermes_home
    )

    # Simulate a read-only install tree. chmod(0o555) is unreliable under
    # root (CI/Docker bypass permission bits), so force the write probe to
    # fail by raising on the .write_test touch for the install dir only.
    _real_touch = Path.touch

    def _fake_touch(self, *a, **kw):
        if self.name == ".write_test" and install_bridge in self.parents:
            raise PermissionError("read-only install tree")
        return _real_touch(self, *a, **kw)

    monkeypatch.setattr(Path, "touch", _fake_touch)

    resolved = whatsapp_common.resolve_whatsapp_bridge_dir()

    expected = hermes_home / "scripts" / "whatsapp-bridge"
    assert resolved == expected
    # Source was mirrored, not symlinked.
    assert (expected / "bridge.js").read_text() == "// bridge\n"
    assert (expected / "package.json").exists()




def test_existing_mirror_is_refreshed_from_the_install_tree_and_keeps_its_deps(tmp_path, monkeypatch):
    """After an update the read-only install ships new bridge source (e.g. the token proof); a mirror frozen at its
    first copy would keep spawning the old bridge forever. Source is refreshed; the mirror's node_modules survive."""
    install_root = tmp_path / "install"
    install_bridge = install_root / "scripts" / "whatsapp-bridge"
    _seed_install_tree(install_bridge)
    (install_bridge / "bridge_auth.js").write_text("// new auth\n")
    hermes_home = tmp_path / "hermes_home"
    mirror = hermes_home / "scripts" / "whatsapp-bridge"
    (mirror / "node_modules" / "dep").mkdir(parents=True)
    (mirror / "node_modules" / "dep" / "index.js").write_text("// installed\n")
    (mirror / "bridge.js").write_text("// stale bridge\n")

    monkeypatch.setattr("hermes_cli._startup_fast.project_root_str", lambda: str(install_root))
    monkeypatch.setattr("hermes_constants.get_hermes_home", lambda: hermes_home)
    _real_touch = Path.touch

    def _fake_touch(self, *a, **kw):
        if self.name == ".write_test" and install_bridge in self.parents:
            raise PermissionError("read-only install tree")
        return _real_touch(self, *a, **kw)

    monkeypatch.setattr(Path, "touch", _fake_touch)

    assert whatsapp_common.resolve_whatsapp_bridge_dir() == mirror
    assert (mirror / "bridge.js").read_text() == "// bridge\n"
    assert (mirror / "bridge_auth.js").read_text() == "// new auth\n"
    assert (mirror / "node_modules" / "dep" / "index.js").read_text() == "// installed\n"


def _seal(tree: Path) -> None:
    """Make a tree read-only the way a sealed OMA release is (dirs 0o555, files 0o444)."""
    for path in sorted(tree.rglob("*"), reverse=True):
        path.chmod(0o555 if path.is_dir() else 0o444)
    tree.chmod(0o555)


def _owner_writable(path: Path) -> bool:
    return bool(path.stat().st_mode & 0o200)


def test_mirror_of_a_sealed_release_is_writable_so_npm_can_install(tmp_path, monkeypatch):
    """A sealed release ships the bridge read-only; copytree keeps those modes, so the mirror was read-only too and
    pairing failed with "npm install failed for WhatsApp bridge" (npm can't write package-lock.json or node_modules).
    Both a first copy and an existing read-only mirror end up writable by their owner, and the refresh still lands."""
    install_root = tmp_path / "install"
    install_bridge = install_root / "scripts" / "whatsapp-bridge"
    _seed_install_tree(install_bridge)
    (install_bridge / "lib").mkdir()
    (install_bridge / "lib" / "helper.js").write_text("// helper\n")
    hermes_home = tmp_path / "hermes_home"
    hermes_home.mkdir()
    monkeypatch.setattr("hermes_cli._startup_fast.project_root_str", lambda: str(install_root))
    monkeypatch.setattr("hermes_constants.get_hermes_home", lambda: hermes_home)
    _real_touch = Path.touch

    def _fake_touch(self, *a, **kw):  # root ignores the modes below, so the probe is refused here as well
        if self.name == ".write_test" and install_bridge in self.parents:
            raise PermissionError("read-only install tree")
        return _real_touch(self, *a, **kw)

    monkeypatch.setattr(Path, "touch", _fake_touch)
    _seal(install_bridge)
    mirror = hermes_home / "scripts" / "whatsapp-bridge"
    try:
        assert whatsapp_common.resolve_whatsapp_bridge_dir() == mirror
        for path in (mirror, mirror / "package.json", mirror / "lib", mirror / "lib" / "helper.js"):
            assert _owner_writable(path), path

        # A mirror an older build left read-only is repaired, and refreshed from a newer release.
        _seal(mirror)
        install_bridge.chmod(0o755)
        (install_bridge / "bridge.js").chmod(0o644)
        (install_bridge / "bridge.js").write_text("// new bridge\n")
        _seal(install_bridge)
        assert whatsapp_common.resolve_whatsapp_bridge_dir() == mirror
        assert (mirror / "bridge.js").read_text() == "// new bridge\n"
        assert _owner_writable(mirror) and _owner_writable(mirror / "bridge.js")
    finally:
        for tree in (install_bridge, mirror):
            for path in (tree, *tree.rglob("*")):
                path.chmod(0o755 if path.is_dir() else 0o644)


def test_sealed_bundle_mirrors_without_probing_install_tree(tmp_path, monkeypatch):
    """A user-writable sealed desktop bundle (macOS .app) must mirror to HERMES_HOME
    without touching or unlinking .write_test inside the signed bundle."""
    import json

    install_root = tmp_path / "Hermes.app" / "Contents" / "Resources" / "agent-payload" / "hermes-agent"
    install_bridge = install_root / "scripts" / "whatsapp-bridge"
    _seed_install_tree(install_bridge)
    (install_root / "install-stamp.json").write_text(
        json.dumps({"payload": "bundled", "distribution": "desktop-app"}), encoding="utf-8",
    )

    hermes_home = tmp_path / "hermes_home"
    hermes_home.mkdir()

    monkeypatch.setattr("hermes_cli._startup_fast.project_root_str", lambda: str(install_root))
    monkeypatch.setattr("hermes_constants.get_hermes_home", lambda: hermes_home)

    touches: list[Path] = []
    real_touch = Path.touch

    def _track_touch(self, *a, **kw):
        if install_root in self.parents or self == install_root:
            touches.append(self)
        return real_touch(self, *a, **kw)

    monkeypatch.setattr(Path, "touch", _track_touch)

    resolved = whatsapp_common.resolve_whatsapp_bridge_dir()

    expected = hermes_home / "scripts" / "whatsapp-bridge"
    assert resolved == expected
    assert touches == []
    assert (expected / "bridge.js").read_text(encoding="utf-8-sig") == "// bridge\n"


def test_sealed_bundle_refuses_instead_of_returning_its_own_bridge_dir(tmp_path, monkeypatch):
    """When the mirror can't be made, a bundle must not hand back its own dir: setup and pairing npm install
    into whatever dir they get, which would write node_modules into the signed .app."""
    import json

    install_root = tmp_path / "Hermes.app" / "Contents" / "Resources" / "agent-payload" / "hermes-agent"
    install_bridge = install_root / "scripts" / "whatsapp-bridge"
    _seed_install_tree(install_bridge)
    (install_root / "install-stamp.json").write_text(
        json.dumps({"payload": "bundled", "distribution": "desktop-app"}), encoding="utf-8",
    )
    hermes_home = tmp_path / "hermes_home"
    hermes_home.write_text("not a directory\n", encoding="utf-8")  # the mirror's parent can't be created

    monkeypatch.setattr("hermes_cli._startup_fast.project_root_str", lambda: str(install_root))
    monkeypatch.setattr("hermes_constants.get_hermes_home", lambda: hermes_home)

    with pytest.raises(RuntimeError, match="out of the desktop app"):
        whatsapp_common.resolve_whatsapp_bridge_dir()
    assert sorted(p.name for p in install_bridge.iterdir()) == ["bridge.js", "package.json"]
