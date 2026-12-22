"""Run OMA's CAPTCHA solver (the oma-captcha project) for the calling role.

`hermes --run-module hermes_cli.oma_campaigns captcha solve --url <site>` from a role's terminal. The solver has its
own environment (OCR, speech-to-text and image models stay out of the agent's), built next to the workspace as
`<oma>/captcha-venv`; it reads the role's browser session and model from HERMES_HOME and prints a JSON report.
"""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

from terminal_backends.local import build_subprocess_env

NOT_INSTALLED = ("OMA's CAPTCHA solver isn't installed on this host. Carry on with the CAPTCHA steps without it "
                 "(look again, the checkbox, the puzzle with browser_vision, a later retry, then the person).")


def _workspace_dirs() -> list[Path]:
    """Directories that may hold captcha-venv: the parents of HERMES_HOME up to the `.oma` directory."""
    home = os.environ.get("HERMES_HOME", "").strip()
    if not home:
        return []
    found: list[Path] = []
    for parent in [Path(home), *Path(home).parents]:
        found.append(parent)
        if parent.name == ".oma":
            break
    return found


def solver() -> tuple[Path, Path] | None:
    """The solver executable and its models folder."""
    explicit = os.environ.get("OMA_CAPTCHA_BIN", "").strip()
    if explicit and Path(explicit).is_file():
        return Path(explicit), Path(explicit).resolve().parent.parent.parent / "captcha-models"
    for directory in _workspace_dirs():
        candidate = directory / "captcha-venv" / "bin" / "oma-captcha"
        if candidate.is_file():
            return candidate, directory / "captcha-models"
    return None


def run(args: list[str]) -> int:
    found = solver()
    if found is None:
        print(json.dumps({"status": "error", "error": NOT_INSTALLED}))
        return 1
    binary, models = found
    env = build_subprocess_env(scrub_secrets=False, inherit_profile_home=False)
    env.setdefault("OMA_CAPTCHA_MODELS", str(models))
    return subprocess.run([str(binary), *args], env=env, check=False).returncode
