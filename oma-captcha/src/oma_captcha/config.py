"""Where the browser and the vision model are: read from the calling agent's own Hermes home, never printed.

A campaign role runs with HERMES_HOME set to its profile. Its `.env` holds CAMOFOX_URL and CAMOFOX_API_KEY, its
`config.yaml` names the Camofox session (`browser.camofox.user_id`) and the model the role thinks with. The solver
uses that same model for pictures, so it needs no key of its own. Environment variables override every value.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

import yaml

OPENROUTER = "https://openrouter.ai/api/v1"
# Base URLs for providers that Hermes names without one in config.yaml.
PROVIDER_URLS = {
    "openrouter": OPENROUTER,
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "anthropic": "https://api.anthropic.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "google": "https://generativelanguage.googleapis.com/v1beta/openai",
    "xai": "https://api.x.ai/v1",
    "mistral": "https://api.mistral.ai/v1",
    "groq": "https://api.groq.com/openai/v1",
}
PROVIDER_KEYS = {
    "openrouter": "OPENROUTER_API_KEY", "openai": "OPENAI_API_KEY", "deepseek": "DEEPSEEK_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY", "gemini": "GEMINI_API_KEY", "google": "GOOGLE_API_KEY", "xai": "XAI_API_KEY",
    "mistral": "MISTRAL_API_KEY", "groq": "GROQ_API_KEY",
}


class ConfigError(RuntimeError):
    pass


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return values
    for line in lines:
        match = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$", line)
        if match:
            value = match.group(2)
            if len(value) > 1 and value[0] == value[-1] and value[0] in "'\"":
                value = value[1:-1]
            values[match.group(1)] = value
    return values


def _expand(value: object, env: dict[str, str]) -> str:
    text = str(value or "").strip()
    ref = re.fullmatch(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}", text)
    return env.get(ref.group(1), "") if ref else text


def hermes_home() -> Path | None:
    home = os.environ.get("HERMES_HOME", "").strip()
    return Path(home) if home else None


def _homes() -> list[Path]:
    """The role's home, then the workspace's default agent home (a role lives in <agent>/profiles/<role>), whose
    .env holds the model key when the role's own doesn't."""
    home = hermes_home()
    if home is None:
        return []
    homes = [home]
    if home.parent.name == "profiles":
        homes.append(home.parent.parent)
    return homes


def _merged() -> tuple[dict, dict[str, str]]:
    """Model, browser and .env values from the default home, then the role's (the role's win)."""
    config: dict = {}
    env: dict[str, str] = {}
    for home in reversed(_homes()):
        found, saved = _home_files(home)
        env.update(saved)
        for key in ("model", "browser"):
            if found.get(key):
                config[key] = found[key]
    return config, env


def _home_files(home: Path | None) -> tuple[dict, dict[str, str]]:
    if home is None:
        return {}, {}
    try:
        config = yaml.safe_load((home / "config.yaml").read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError):
        config = {}
    return (config if isinstance(config, dict) else {}), read_env(home / ".env")


@dataclass(frozen=True)
class BrowserSettings:
    url: str
    key: str
    user: str


@dataclass(frozen=True)
class VisionSettings:
    base_url: str
    model: str
    key: str
    anthropic: bool = False


def browser_settings(user: str | None = None) -> BrowserSettings:
    config, saved = _home_files(hermes_home())
    env = {**saved, **os.environ}
    url = (env.get("CAMOFOX_URL") or "").strip().rstrip("/")
    camofox = ((config.get("browser") or {}).get("camofox") or {}) if isinstance(config.get("browser"), dict) else {}
    user = (user or env.get("OMA_CAPTCHA_USER") or str(camofox.get("user_id") or "")).strip()
    if not url:
        raise ConfigError("CAMOFOX_URL is not set: run this from an agent that uses OMA's browser, or set it.")
    if not user:
        raise ConfigError("No Camofox session: pass --user or run from a role whose config names browser.camofox.user_id.")
    return BrowserSettings(url=url, key=(env.get("CAMOFOX_API_KEY") or "").strip(), user=user)


def vision_settings() -> VisionSettings | None:
    """The model the calling role uses, for reading pictures. None when no model is configured."""
    config, saved = _merged()
    env = {**saved, **os.environ}
    if env.get("OMA_CAPTCHA_VISION_MODEL"):
        base = env.get("OMA_CAPTCHA_VISION_BASE_URL") or OPENROUTER
        return VisionSettings(base_url=base.rstrip("/"), model=env["OMA_CAPTCHA_VISION_MODEL"],
                              key=env.get("OMA_CAPTCHA_VISION_KEY") or env.get("OPENROUTER_API_KEY", ""),
                              anthropic="anthropic.com" in base)
    model = config.get("model")
    if isinstance(model, str):
        model = {"default": model}
    if not isinstance(model, dict) or not model.get("default"):
        return None
    provider = str(model.get("provider") or "").strip().lower()
    base = _expand(model.get("base_url"), env) or PROVIDER_URLS.get(provider, "")
    key = _expand(model.get("api_key"), env) or env.get(PROVIDER_KEYS.get(provider, ""), "")
    if not base:
        return None
    return VisionSettings(base_url=base.rstrip("/"), model=str(model["default"]), key=key,
                          anthropic=provider == "anthropic" or "anthropic.com" in base)


def evidence_dir() -> Path:
    explicit = os.environ.get("OMA_CAPTCHA_EVIDENCE", "").strip()
    if explicit:
        return Path(explicit)
    home = hermes_home()
    return (home / "cache" / "captcha") if home else Path(os.environ.get("TMPDIR", "/tmp")) / "oma-captcha"


def models_dir() -> Path:
    explicit = os.environ.get("OMA_CAPTCHA_MODELS", "").strip()
    if explicit:
        return Path(explicit)
    return Path.home() / ".cache" / "oma-captcha"
