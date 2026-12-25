"""The model picker offers exactly this installation's Hermes providers, models and sign-in flows."""

from pathlib import Path

import pytest

from hermes_cli import models
from hermes_cli.oma_workspace import claude_sign_in, model_catalog
from hermes_cli.oma_workspace.errors import WorkspaceError

OPTIONS = {"providers": [
    {"slug": "openrouter", "name": "OpenRouter", "auth_type": "api_key", "models": ["deepseek/deepseek-v4.1-flash"]},
    {"slug": "openai-codex", "name": "OpenAI Codex", "auth_type": "oauth_external", "models": []},
    {"slug": "qwen-oauth", "name": "Qwen", "auth_type": "oauth_external", "models": []},
    {"slug": "custom", "name": "Custom endpoint", "models": []},
    {"slug": "my-proxy", "name": "My proxy", "is_user_defined": True, "api_url": "https://proxy.example.test/v1",
     "models": ["proxy-model"]},
]}
CARDS = {"providers": [
    {"id": "openai-codex", "flow": "device_code", "status": {"logged_in": True}},
    {"id": "qwen-oauth", "flow": "external", "status": {"logged_in": False}},
]}


@pytest.fixture
def dashboard(monkeypatch):
    calls = []

    def fake(home, path, method="GET", body=None, *, timeout=2):
        calls.append((path, method))
        return 200, CARDS if path == "/api/providers/oauth" else OPTIONS

    monkeypatch.setattr(model_catalog, "request_local_dashboard", fake)
    return calls


def test_catalog_lists_hermes_providers_with_their_sign_in_kind(dashboard, tmp_path):
    rows = {row["id"]: row for row in model_catalog.catalog(tmp_path)["providers"]}
    assert rows["openrouter"]["auth"] == "api_key"
    assert rows["openrouter"]["models"] == ["deepseek/deepseek-v4.1-flash"]
    codex = rows["openai-codex"]
    assert (codex["auth"], codex["signedIn"], codex["canSignIn"], codex["provider"]) == (
        "account", True, True, "openai-codex")
    assert len(codex["models"]) >= 1  # filled from Hermes' static catalog
    assert rows["qwen-oauth"]["auth"] == "unsupported"
    assert rows["custom"]["needsBaseUrl"] is True and rows["custom"]["auth"] == "api_key"
    assert ("/api/model/options?include_unconfigured=true", "GET") in dashboard


def test_a_signed_in_account_provider_stays_an_account_row(monkeypatch, tmp_path):
    """Once signed in, the dashboard lists the provider with models and no ``auth_type`` hint."""
    options = {"providers": [{"slug": "openai-codex", "name": "OpenAI Codex", "models": ["gpt-5.5"]}]}
    monkeypatch.setattr(model_catalog, "request_local_dashboard",
                        lambda home, path, **_: (200, CARDS if path == "/api/providers/oauth" else options))
    codex = {row["id"]: row for row in model_catalog.catalog(tmp_path)["providers"]}["openai-codex"]
    assert (codex["auth"], codex["signedIn"], codex["needsBaseUrl"]) == ("account", True, False)


def test_a_refresh_asks_the_dashboard_to_rediscover_models(dashboard, tmp_path):
    """Account-only models (GPT-6.2 on Codex) appear only after live discovery, not from a cold cache."""
    model_catalog.catalog(tmp_path, refresh=True)
    assert ("/api/model/options?include_unconfigured=true&refresh=true", "GET") in dashboard


def test_hermes_custom_providers_are_offered_as_custom_endpoints(dashboard, tmp_path):
    rows = {row["id"]: row for row in model_catalog.catalog(tmp_path)["providers"]}
    proxy = rows["my-proxy"]
    assert (proxy["provider"], proxy["baseUrl"], proxy["models"], proxy["needsBaseUrl"]) == (
        "custom", "https://proxy.example.test/v1", ["proxy-model"], True)


def test_catalog_rejects_a_malformed_dashboard_reply(monkeypatch, tmp_path):
    monkeypatch.setattr(model_catalog, "request_local_dashboard", lambda *a, **k: (200, {"providers": "nope"}))
    with pytest.raises(WorkspaceError) as caught:
        model_catalog.catalog(tmp_path)
    assert caught.value.status == 502


def test_credential_env_follows_the_hermes_registry():
    assert model_catalog.credential_env("custom") == "HERMES_MODEL_API_KEY"
    assert model_catalog.credential_env("openrouter") == "OPENROUTER_API_KEY"
    assert model_catalog.credential_env("openai-codex") is None
    assert model_catalog.account_provider("openai-codex") and not model_catalog.account_provider("openrouter")


def test_profiles_read_the_default_profiles_account_sign_in(tmp_path, monkeypatch):
    """Console signs in once, on the default profile; maintenance and campaign profiles reuse it."""
    from agent.runtime_scope import bind_profile_scope
    from hermes_cli import auth

    monkeypatch.setattr(Path, "home", lambda: tmp_path / "user")
    root = tmp_path / "oma-home"
    profile = root / "profiles" / "maintenance"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text("model: {provider: openai-codex, default: gpt-5.5}\n", encoding="utf-8")
    monkeypatch.setenv("HERMES_HOME", str(root))
    auth._save_active_provider_state("openai-codex", {"tokens": {"access_token": "fixture", "refresh_token": "r"}})
    with bind_profile_scope(profile, hydrate_secrets=False):
        state = auth._load_provider_state(auth._load_auth_store(), "openai-codex")
    assert state["tokens"]["access_token"] == "fixture"


TOKEN = "sk-ant-oat01-not-a-real-token"


@pytest.mark.parametrize("model", [
    {"provider": "anthropic"},
    {"provider": "anthropic", "base_url": "https://api.anthropic.com"},
])
def test_a_claude_token_is_accepted_on_anthropics_own_endpoint(model):
    model_catalog.check_claude_token(model, TOKEN)


@pytest.mark.parametrize("model", [
    # A third-party Anthropic-compatible gateway would receive the token as x-api-key.
    {"provider": "anthropic", "base_url": "https://gateway.example.com/anthropic"},
    {"provider": "anthropic", "base_url": "https://api.anthropic.com.evil.example"},
    {"provider": "custom", "base_url": "https://proxy.example.test/v1"},
    {"provider": "openrouter"},
])
def test_a_claude_token_is_refused_anywhere_else(model):
    with pytest.raises(WorkspaceError) as error:
        model_catalog.check_claude_token(model, TOKEN)
    assert error.value.status == 422


def test_ordinary_keys_are_not_checked():
    model_catalog.check_claude_token({"provider": "anthropic", "base_url": "https://gateway.example.com"}, "sk-ant-api03-x")
    model_catalog.check_claude_token({"provider": "openrouter"}, "sk-or-v1-x")


@pytest.fixture
def anthropic_unsaved(monkeypatch):
    """Anthropic without a saved key: the dashboard's row has no models."""
    options = {"providers": [{"slug": "anthropic", "name": "Anthropic", "auth_type": "api_key", "models": []}]}
    monkeypatch.setattr(model_catalog, "request_local_dashboard",
                        lambda home, path, **_: (200, CARDS if path == "/api/providers/oauth" else options))
    released = {"claude-known": "2026-09-22", "claude-older": "2026-01-01", "claude-next": "2026-12-21",
                "claude-next-20261221": "2026-12-21", "claude-later": "2026-12-22"}
    public = {"anthropic": {"models": {model: {"release_date": date, "tool_call": True} for model, date in released.items()}}}
    asked = []
    monkeypatch.setattr("agent.models_dev.fetch_models_dev",
                        lambda *, allow_network: asked.append(allow_network) or public)
    monkeypatch.setitem(models._PROVIDER_MODELS, "anthropic", ["claude-known", "claude-next"])
    monkeypatch.setattr(claude_sign_in, "_sessions", {})
    return asked


def _offered(home, provider, **kwargs):
    return next(row for row in model_catalog.catalog(home, **kwargs)["providers"] if row["id"] == provider)["models"]


def _claude(home, **kwargs):
    return _offered(home, "anthropic", **kwargs)


def test_without_a_key_newer_public_claude_models_lead_the_built_in_list(anthropic_unsaved, monkeypatch, tmp_path):
    assert _claude(tmp_path) == ["claude-later", "claude-known", "claude-next"]
    monkeypatch.setitem(models._PROVIDER_MODELS, "anthropic", ["claude-known"])
    assert _claude(tmp_path, refresh=True)[0] == "claude-later"
    assert "claude-older" not in _claude(tmp_path)
    assert anthropic_unsaved == [False, True, False]  # only a refresh may use the network


def test_an_unsaved_claude_sign_in_lists_what_anthropic_offers_that_account(anthropic_unsaved, monkeypatch, tmp_path):
    session = claude_sign_in._Session("s" * 22, status="approved", token="sign-in-token", token_expires=float("inf"))
    claude_sign_in._sessions[session.id] = session
    answers, keys = [["claude-next", "claude-account"], None], []
    monkeypatch.setattr(models, "_fetch_anthropic_models", lambda *, api_key: keys.append(api_key) or answers.pop(0))
    expected = ["claude-known", "claude-next", "claude-account"]
    assert _claude(tmp_path) == expected
    assert _claude(tmp_path) == expected and keys == ["sign-in-token"]  # asked once
    assert _claude(tmp_path, refresh=True) == expected and len(keys) == 2  # an outage keeps the last answer
    assert anthropic_unsaved == []


@pytest.fixture
def in_use(monkeypatch, tmp_path):
    """Sets the saved model. No provider has a credential, and the dashboard's answer is its real one."""
    from hermes_cli import inventory

    def dashboard(home, path, **_):
        if path == "/api/providers/oauth":
            return 200, {"providers": []}
        return 200, inventory.build_model_options_payload(
            inventory.load_picker_context(), include_unconfigured=True, refresh="refresh=true" in path)

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(model_catalog, "request_local_dashboard", dashboard)
    monkeypatch.setattr("agent.models_dev.fetch_models_dev",
                        lambda *_, **__: {"openrouter": {"env": ["OPENROUTER_API_KEY"]}})
    monkeypatch.setattr("agent.account_usage_cache.refresh_account_usage_async", lambda *_, **__: None)
    monkeypatch.setattr("agent.anthropic_credentials.read_claude_code_credentials", lambda: None)  # this machine's own
    return lambda provider, model: (tmp_path / "config.yaml").write_text(
        f"model: {{provider: {provider}, default: {model}}}\n", encoding="utf-8")


@pytest.mark.parametrize("provider", ["openrouter", "anthropic"])
def test_openrouter_offers_the_same_models_before_and_after_its_key_is_saved(in_use, monkeypatch, tmp_path, provider):
    """OpenRouter lists its models without a key. A new installation already names it, with a starter model."""
    public, asked = ["vendor/newest", "vendor/starter"], []
    monkeypatch.setattr(models, "fetch_openrouter_models",
                        lambda **how: asked.append(how) or [(model, "") for model in public])
    in_use(provider, "vendor/starter")
    assert _offered(tmp_path, "openrouter") == public
    assert _offered(tmp_path, "openrouter", refresh=True) == public
    # Only a refresh waits for OpenRouter.
    assert asked == [{"force_refresh": False, "cache_only": True}, {"force_refresh": True, "cache_only": False}]
    monkeypatch.setenv("OPENROUTER_API_KEY", "saved")
    assert _offered(tmp_path, "openrouter") == public


@pytest.mark.parametrize("provider", ["deepseek", "anthropic", "openai-codex"])
def test_a_provider_in_use_without_its_credential_offers_more_than_the_saved_model(in_use, tmp_path, provider):
    in_use(provider, "saved-model")
    assert _offered(tmp_path, provider) == [*models.static_catalog(provider), "saved-model"]
