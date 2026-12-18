"""`oma_campaigns captcha`: runs OMA's CAPTCHA solver from the role's terminal."""

import json
import os
import stat

from hermes_cli.oma_campaigns import captcha
from hermes_cli.oma_campaigns.__main__ import main


def _solver(path, report):
    path.parent.mkdir(parents=True)
    path.write_text("#!/bin/sh\n"
                    "printf '%s\\n' \"$*\" > \"$OMA_CAPTCHA_MODELS.args\"\n"
                    f"echo '{json.dumps(report)}'\n"
                    "exit 2\n")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)


def test_the_solver_beside_the_workspace_gets_the_arguments_and_its_exit_code(tmp_path, monkeypatch, capfd):
    oma = tmp_path / "oma-src" / ".oma"
    role = oma / "agent" / "profiles" / "demo__publisher"
    role.mkdir(parents=True)
    _solver(oma / "captcha-venv" / "bin" / "oma-captcha", {"status": "unsolved", "next": "hand it over"})
    monkeypatch.setenv("HERMES_HOME", str(role))
    monkeypatch.delenv("OMA_CAPTCHA_BIN", raising=False)
    monkeypatch.delenv("OMA_CAPTCHA_MODELS", raising=False)

    assert main(["captcha", "solve", "--url", "alternativeto.net", "--timeout", "90"]) == 2
    assert json.loads(capfd.readouterr().out)["status"] == "unsolved"
    assert (oma / "captcha-models.args").read_text().strip() == "solve --url alternativeto.net --timeout 90"


def test_without_the_solver_the_agent_is_told_to_carry_on(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "agent"))
    monkeypatch.delenv("OMA_CAPTCHA_BIN", raising=False)
    assert captcha.solver() is None
    assert main(["captcha", "scan"]) == 1
    report = json.loads(capsys.readouterr().out)
    assert report["status"] == "error" and "Carry on with the CAPTCHA steps" in report["error"]


def test_the_search_stops_at_the_workspace(tmp_path, monkeypatch):
    outside = tmp_path / "captcha-venv" / "bin" / "oma-captcha"
    _solver(outside, {})
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "work" / ".oma" / "agent"))
    monkeypatch.delenv("OMA_CAPTCHA_BIN", raising=False)
    assert captcha.solver() is None
    assert os.access(outside, os.X_OK)
