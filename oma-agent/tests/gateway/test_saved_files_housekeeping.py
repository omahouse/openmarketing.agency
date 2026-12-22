"""Saved web pages and CAPTCHA pictures go after 30 days, in every profile: also in one that no gateway serves,
such as a role of a paused or finished campaign."""

import os
from pathlib import Path
import time
from types import SimpleNamespace

import pytest

from gateway.run_housekeeping_disk import housekeeping_saved_files
from hermes_cli import profiles


@pytest.fixture
def homes(tmp_path, monkeypatch):
    launch = tmp_path / ".hermes"
    role = launch / "profiles" / "news__writer"
    for home in (launch, role):
        home.mkdir(parents=True)
        (home / "config.yaml").write_text("model:\n  provider: nous\n", encoding="utf-8")
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path))
    monkeypatch.setenv("HERMES_HOME", str(launch))
    return launch, role


def _saved(path: Path, days: float) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("saved", encoding="utf-8")
    when = time.time() - days * 86400
    os.utime(path, (when, when))
    return path


def _captcha_run(home: Path, name: str, days: float) -> Path:
    folder = home / "cache" / "captcha" / name
    _saved(folder / "01-start.png", days)
    when = time.time() - days * 86400
    os.utime(folder, (when, when))
    return folder


def _names(folder: Path) -> list[str]:
    return sorted(path.name for path in folder.iterdir())


def _sweep(multiplex: bool = True) -> None:
    housekeeping_saved_files(SimpleNamespace(config=SimpleNamespace(multiplex_profiles=multiplex)))


def test_old_files_go_in_every_profile_and_recent_ones_stay(homes):
    for home in homes:
        for name, days in (("old.md", 31), ("recent.md", 29)):
            _saved(home / "cache" / "web" / name, days)
        _captcha_run(home, "20260101-101010", 31)
        _captcha_run(home, "20260103-101010", 29)
    _sweep()
    for home in homes:
        assert _names(home / "cache" / "web") == ["recent.md"]
        assert _names(home / "cache" / "captcha") == ["20260103-101010"]


def test_a_role_that_the_gateway_does_not_serve_is_cleaned_too(homes, monkeypatch):
    _launch, role = homes
    page = _saved(role / "cache" / "web" / "old.md", 31)
    monkeypatch.setattr("hermes_cli.oma_campaigns.admission.profile_work_paused", lambda home: Path(home) == role)
    assert "news__writer" not in dict(profiles.profiles_to_serve(multiplex=True))
    _sweep()
    assert not page.exists()


def test_the_solvers_shared_note_and_other_files_stay(homes):
    launch, _role = homes
    kept = [_saved(launch / "cache" / "captcha" / "recaptcha-audio-refused", 90),
            _saved(launch / "cache" / "images" / "approval.png", 90),
            _saved(launch / "notes.md", 90)]
    target = _captcha_run(launch.parent, "elsewhere", 90)
    link = launch / "cache" / "captcha" / "20260101-101010"
    link.symlink_to(target)
    _sweep()
    assert all(path.exists() for path in [*kept, target / "01-start.png"]) and link.is_symlink()


def test_a_gateway_of_one_profile_cleans_only_its_own(homes):
    launch, role = homes
    own, other = (_saved(home / "cache" / "web" / "old.md", 31) for home in (launch, role))
    _sweep(multiplex=False)
    assert not own.exists() and other.exists()


def test_the_older_folder_name_is_cleaned(homes):
    page = _saved(homes[0] / "web_cache" / "old.md", 31)
    _sweep()
    assert not page.exists()
