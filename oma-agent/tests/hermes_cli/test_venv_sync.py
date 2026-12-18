"""venv_sync must work on trees where the venv does not exist yet.

It is the stdlib-only-at-import pre-venv entry point: the installers call
it on a fresh clone before any dependency is importable, and post_update
calls it after a tree swap when the venv is not trustworthy. Its
behaviour is driven through PM's public client; package resolution and
publication belong to PM, not this CLI entry point.
"""

from __future__ import annotations

import json
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

from hermes_cli import venv_sync

REPO_ROOT = Path(__file__).resolve().parents[2]


def _run_bare(snippet: str) -> subprocess.CompletedProcess:
    program = f"import sys\nsys.path.insert(0, {str(REPO_ROOT)!r})\n" + textwrap.dedent(snippet)
    return subprocess.run([sys.executable, '-I', '-S', '-c', program],
                          capture_output=True, text=True, cwd=REPO_ROOT, timeout=120, check=False)


def test_bare_import_and_passive_paths(tmp_path):
    result = _run_bare(f"""
        from pathlib import Path
        from hermes_cli import venv_sync
        assert 'pm' not in sys.modules
        root = Path({str(tmp_path)!r})
        assert venv_sync.sync(root, check=True)['state'] == 'failed'
        (root / 'install-stamp.json').write_text('{{"updateMechanism":"external"}}')
        assert venv_sync.sync(root) == {{'state': 'sealed', 'ok': True}}
        assert venv_sync.prepare_launch(root, []) is None
        assert 'pm.install' not in sys.modules
    """)
    assert result.returncode == 0, result.stderr


def test_bare_harness_rejects_third_party_import():
    result = _run_bare('import requests')
    assert result.returncode != 0 and 'ModuleNotFoundError' in result.stderr


def _checkout(tmp_path: Path, name: str = "co") -> Path:
    root = tmp_path / name
    (root / ".git").mkdir(parents=True)
    (root / "pyproject.toml").write_text("[project]\nname='x'\n")
    (root / "uv.lock").write_text("lock-v1\n")
    return root


def _wire_pm(monkeypatch, *, current=False, error=None):
    import pm

    calls = []
    monkeypatch.setattr(pm, "venv_is_current", lambda *, project_root: current)

    # A tree without PM facts also carries its old venv's extras (the first sync).
    def sync(extras=None, *, explicit, project_root, evict_incompatible_plugins, **carried):
        assert evict_incompatible_plugins, "an update sync must disable misfit plugins, not fail"
        calls.append((project_root, explicit))
        if error:
            raise pm.InstallError("venv", error)

    monkeypatch.setattr(pm, "sync_venv", sync)
    return calls


class TestCheckoutSync:
    @pytest.mark.parametrize("foreign", [False, True])
    def test_each_root_uses_the_public_pm_transaction(self, tmp_path, monkeypatch, foreign):
        root = _checkout(tmp_path)
        monkeypatch.setattr(venv_sync, "_project_root", lambda: root)
        calls = _wire_pm(monkeypatch)
        assert venv_sync.sync(root if foreign else None) == {"state": "synced", "ok": True}
        assert calls == [(root, True)]


    def test_check_is_passive(self, tmp_path, monkeypatch):
        root = _checkout(tmp_path)
        calls = _wire_pm(monkeypatch)
        before = set(tmp_path.rglob("*"))
        assert venv_sync.sync(root, check=True) == {"state": "would-sync", "ok": True}
        assert calls == []
        assert set(tmp_path.rglob("*")) == before

    def test_a_failed_sync_is_reported_and_retried(self, tmp_path, monkeypatch):
        root = _checkout(tmp_path)
        calls = _wire_pm(monkeypatch, error="resolution failed")
        for _ in range(2):
            out = venv_sync.sync(root)
            assert out["state"] == "failed" and not out["ok"]
            assert "resolution failed" in out["detail"]
        assert calls == [(root, True), (root, True)]


class TestSealedTrees:
    def test_a_sealed_tree_is_a_clean_noop(self, tmp_path, monkeypatch):
        """The desktop payload and nix bundle must not fail, must not sync."""
        root = tmp_path / "sealed"
        root.mkdir()
        (root / "install-stamp.json").write_text(
            json.dumps({"commit": "abc123", "payload": "full", "updateMechanism": "electron-updater"})
        )
        calls = _wire_pm(monkeypatch)

        out = venv_sync.sync(root)

        assert out == {"state": "sealed", "ok": True}
        assert calls == []

    def test_a_dev_tree_with_both_stamp_and_git_is_a_checkout(
        self, tmp_path, monkeypatch
    ):
        root = _checkout(tmp_path)
        (root / "install-stamp.json").write_text(
            json.dumps({"commit": "abc", "updateMechanism": "electron-updater"})
        )
        _wire_pm(monkeypatch)

        assert venv_sync.sync(root)["state"] == "synced"

    def test_a_stamp_without_update_mechanism_is_a_build_lane_bug(self, tmp_path):
        root = tmp_path / "sealed"
        root.mkdir()
        (root / "install-stamp.json").write_text(json.dumps({"commit": "abc"}))
        with pytest.raises(RuntimeError, match="updateMechanism"):
            venv_sync.sync(root)


class TestReleaseRefresh:
    """A side-by-side OMA release syncs once, only when out of date, and never raises."""

    @staticmethod
    def _wire(monkeypatch, tmp_path, *, current, error=None):
        import os
        import pm

        monkeypatch.setenv("HERMES_HOME", str(tmp_path / "home"))
        monkeypatch.delenv("HERMES_INSTALL_STATE_DIR", raising=False)
        calls = []
        monkeypatch.setattr(pm, "venv_is_current", lambda *, project_root: current)

        def sync(extras=None, *, explicit, project_root, **rest):
            calls.append((extras, explicit, project_root, rest))
            os.write(1, b"uv output\n")  # a child's output goes to the log, not the caller
            if error:
                raise pm.InstallError("venv", error)

        monkeypatch.setattr(pm, "sync_venv", sync)
        return calls

    def test_a_current_release_is_left_alone(self, tmp_path, monkeypatch):
        calls = self._wire(monkeypatch, tmp_path, current=True)
        assert venv_sync.refresh_release_dependencies(tmp_path) == {"state": "current", "ok": True}
        assert calls == []

    def test_an_out_of_date_release_syncs_the_discovered_selection(self, tmp_path, monkeypatch, capfd):
        calls = self._wire(monkeypatch, tmp_path, current=False)
        assert venv_sync.refresh_release_dependencies(tmp_path) == {"state": "synced", "ok": True}
        # No extras and no plugin input: the recorded extras plus the plugins the data root enables.
        assert calls == [(None, True, tmp_path.resolve(), {})]
        assert "uv output" not in capfd.readouterr().out
        assert "uv output" in (tmp_path / "home" / "logs" / "release-dependency-sync.log").read_text()

    def test_a_failed_sync_is_reported_with_its_log(self, tmp_path, monkeypatch):
        self._wire(monkeypatch, tmp_path, current=False, error="resolution failed")
        out = venv_sync.refresh_release_dependencies(tmp_path)
        assert out["state"] == "failed" and not out["ok"]
        assert "resolution failed" in out["detail"] and "release-dependency-sync.log" in out["detail"]

    def test_a_launcher_chosen_environment_is_not_synced(self, tmp_path, monkeypatch):
        calls = self._wire(monkeypatch, tmp_path, current=False)
        monkeypatch.setenv("HERMES_INSTALL_STATE_DIR", str(tmp_path / "named"))
        assert venv_sync.refresh_release_dependencies(tmp_path) == {"state": "skipped", "ok": True}
        assert calls == []

    def test_cli_prints_one_json_line(self, tmp_path, monkeypatch, capsys):
        self._wire(monkeypatch, tmp_path, current=True)
        assert venv_sync.main(["--release", "--project-root", str(tmp_path), "--json"]) == 0
        assert json.loads(capsys.readouterr().out) == {"state": "current", "ok": True}


class TestReleaseStateCleanup:
    """Each release's refresh leaves a state that names the release. Once a stack update removes a
    release, the gateway's hourly cleanup removes that state and keeps the live release's."""

    def test_a_replaced_release_state_is_reclaimed_and_the_live_one_stays(self, tmp_path, monkeypatch):
        import shutil
        from types import SimpleNamespace

        import pm
        from pm import environments, install, paths

        oma = tmp_path / ".oma"
        releases = oma / "agent-runtime" / "releases"
        old, new = releases / "dev-old" / "oma-agent", releases / "dev-new" / "oma-agent"
        old.mkdir(parents=True)
        new.mkdir(parents=True)
        monkeypatch.setenv("HERMES_HOME", str(oma / "agent"))
        monkeypatch.delenv("HERMES_INSTALL_STATE_DIR", raising=False)
        monkeypatch.setattr(pm, "venv_is_current", lambda *, project_root: False)
        monkeypatch.setattr(install, "_feature_policy", lambda extras, *, repair: (None, None))

        def worker_sync(extras=None, *, explicit, project_root, **rest):
            # The PM worker runs a release's sync with that release as its root.
            monkeypatch.setattr(paths, "repo_root", lambda: project_root)
            package = SimpleNamespace(project_root=lambda: project_root,
                                      expected_stamp=lambda enabled, **_: "stamp", apply=lambda enabled, **_: {})
            monkeypatch.setattr(install, "get_package", lambda name: package)
            install.sync_venv(extras, explicit=explicit, **rest)

        monkeypatch.setattr(pm, "sync_venv", worker_sync)
        for release in (old, new):
            assert venv_sync.refresh_release_dependencies(release) == {"state": "synced", "ok": True}
        states = {release: environments.install_state_dir(release) for release in (old, new)}
        for release, state in states.items():
            assert (state / "inputs" / ".project-root").read_text(encoding="utf-8") == str(release.resolve())

        shutil.rmtree(old.parent)  # the stack update removes the replaced release
        venv_sync.reclaim_unused_dependency_state()  # the gateway's hourly cleanup, in the live release
        assert not states[old].exists() and states[new].is_dir()


class TestCliContract:
    def test_json_output_and_exit_codes(self, tmp_path):
        """post_update and the installers read exactly this."""
        root = tmp_path / "sealed"
        root.mkdir()
        (root / "install-stamp.json").write_text(
            json.dumps({"commit": "x", "updateMechanism": "electron-updater"})
        )

        proc = subprocess.run(
            [
                sys.executable,
                "-m",
                "hermes_cli.venv_sync",
                "--project-root",
                str(root),
                "--json",
            ],
            capture_output=True,
            text=True,
            cwd=REPO_ROOT,
            check=False,
        )

        assert proc.returncode == 0, proc.stderr
        assert json.loads(proc.stdout) == {"state": "sealed", "ok": True}

    def test_failure_exits_nonzero(self, tmp_path):
        proc = subprocess.run(
            [
                sys.executable,
                "-m",
                "hermes_cli.venv_sync",
                "--project-root",
                str(tmp_path),  # empty dir: no pyproject, no stamp
                "--json",
            ],
            capture_output=True,
            text=True,
            cwd=REPO_ROOT,
            check=False,
        )

        assert proc.returncode == 1
        assert json.loads(proc.stdout)["state"] == "failed"
