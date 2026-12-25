"""Standalone agents and campaign overrides accept every Hermes provider, including account sign-in."""

from hashlib import sha256
from pathlib import Path

import pytest

from hermes_cli.config import atomic_config_replace, read_user_config_raw
from hermes_cli.oma_workspace import host_keys, model_catalog
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.server import (
    load_standalone_models, update_campaign_configuration, update_standalone_model,
)
from tests.oma_campaign_fixtures import bundle

BASE_TOOLSETS = ["file", "terminal", "web", "skills", "memory", "session_search", "browser"]


@pytest.fixture
def root(tmp_path, monkeypatch):
    from hermes_cli.oma_campaigns.standalone import seed_standalone_agents

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    for path in (tmp_path, tmp_path / "profiles" / "maintenance"):
        path.mkdir(parents=True, exist_ok=True)
        atomic_config_replace(path / "config.yaml", {
            "model": {"default": "openrouter/test", "provider": "openrouter", "base_url": "https://openrouter.ai/api/v1"},
            "agent": {"enabled_toolsets": BASE_TOOLSETS},
        })
        (path / "SOUL.md").write_text("Persona", encoding="utf-8")
    seed_standalone_agents(tmp_path, install_dir=Path(__file__).resolve().parents[2])
    return tmp_path / "oma"


@pytest.fixture
def signed_in(monkeypatch):
    state = {"value": True}
    monkeypatch.setattr(model_catalog, "signed_in", lambda home, provider: state["value"])
    return state


def _request(root, **fields):
    return {"revision": load_standalone_models(root)["revision"], "modelId": "gpt-5.5",
            "provider": "openai-codex", "baseUrl": "", **fields}


def _saved(root, agent_id):
    return read_user_config_raw(root / "agents" / agent_id / "config.yaml")["model"]


def test_account_provider_saves_without_key_or_base_url_once_signed_in(root, signed_in):
    signed_in["value"] = False
    with pytest.raises(WorkspaceError, match="Sign in"):
        update_standalone_model(root, _request(root))
    signed_in["value"] = True
    update_standalone_model(root, _request(root))
    for agent_id in ("default", "maintenance"):
        model = _saved(root, agent_id)
        assert (model["provider"], model["default"]) == ("openai-codex", "gpt-5.5")
        assert "base_url" not in model and "api_key" not in model


def test_account_provider_refuses_an_api_key(root, signed_in):
    with pytest.raises(WorkspaceError, match="API key"):
        update_standalone_model(root, _request(root, setModelKey=True))


def test_named_provider_may_omit_its_base_url_but_custom_may_not(root):
    update_standalone_model(root, _request(root, provider="anthropic", modelId="claude-sonnet-4-6", setModelKey=True))
    model = _saved(root, "default")
    assert model["api_key"] == "${" + model_catalog.credential_env("anthropic") + "}"
    assert "base_url" not in model
    with pytest.raises(WorkspaceError, match="base URL"):
        update_standalone_model(root, _request(root, provider="custom", setModelKey=True))


def test_a_host_that_supplies_the_keys_is_remembered_only_when_it_says_so(root):
    named = {"provider": "anthropic", "modelId": "claude-sonnet-4-6", "setModelKey": True}
    with pytest.raises(WorkspaceError):
        update_standalone_model(root, _request(root, **named, hostKeys=False))
    update_standalone_model(root, _request(root, **named))
    assert not host_keys.supplied(root)
    update_standalone_model(root, _request(root, **named, hostKeys=True))
    assert host_keys.supplied(root)
    # A later save that says nothing leaves it: only the host sets it up, and nothing hands the keys back.
    update_standalone_model(root, _request(root, **named))
    assert host_keys.supplied(root)


def _save_and_sync(root, **fields):
    """Console's flow: save both records, then sync each agent so its profile reads back the change."""
    from hermes_cli.oma_campaigns.standalone import sync_standalone_agent

    update_standalone_model(root, _request(root, **fields))
    for agent_id in ("default", "maintenance"):
        sync_standalone_agent(root.parent, agent_id)


def test_speed_saves_to_both_agents_and_reads_back(root, signed_in):
    _save_and_sync(root, speed="auto")
    for agent_id in ("default", "maintenance"):
        assert read_user_config_raw(root / "agents" / agent_id / "config.yaml")["agent"]["service_tier"] == "auto"
    assert load_standalone_models(root)["default"]["speed"] == "auto"
    # Standard is saved explicitly, so campaigns that copied a faster speed follow it back.
    _save_and_sync(root, speed="")
    assert read_user_config_raw(root / "agents" / "default" / "config.yaml")["agent"]["service_tier"] == ""
    assert load_standalone_models(root)["maintenance"]["speed"] == ""
    with pytest.raises(WorkspaceError, match="speed"):
        update_standalone_model(root, _request(root, speed="turbo"))


def test_catalog_lists_the_speeds_each_model_supports(tmp_path, monkeypatch):
    rows = [{"slug": "openai", "name": "OpenAI", "models": ["gpt-6", "gpt-6-mini", "gpt-4o"], "capabilities": {
        "gpt-6": {"fast": True, "ultrafast": True, "reasoning": True},
        "gpt-6-mini": {"fast": True, "reasoning": True}, "gpt-4o": {"fast": False, "reasoning": False}}}]
    monkeypatch.setattr(model_catalog, "_cards", lambda home: {})
    monkeypatch.setattr(model_catalog, "_rows", lambda home, path, timeout: rows)
    [openai, _custom] = model_catalog.catalog(tmp_path)["providers"]
    assert openai["speeds"] == {"gpt-6": ["fast", "ultrafast", "auto", "cold"], "gpt-6-mini": ["fast", "auto", "cold"]}


def test_campaigns_inherit_the_default_agents_speed_unless_they_set_one(tmp_path):
    from hermes_cli.oma_campaigns.defaults import snapshot
    from hermes_cli.oma_campaigns.settings import apply_profile_settings

    atomic_config_replace(tmp_path / "config.yaml", {"agent": {"reasoning_effort": "high", "service_tier": "fast"}})
    campaign, _ = snapshot(tmp_path, {"id": "demo"})
    assert campaign["agent"] == {"reasoning_effort": "high", "service_tier": "fast"}
    assert snapshot(tmp_path, {"id": "demo", "agent": {"service_tier": "cold"}})[0]["agent"]["service_tier"] == "cold"
    native, changed = apply_profile_settings({"agent": {"enabled_toolsets": BASE_TOOLSETS}}, {}, campaign, "demo__writer")
    assert native["agent"]["service_tier"] == "fast" and "agent.service_tier" in changed
    with pytest.raises(ValueError, match="service_tier"):
        apply_profile_settings({}, {"agent": {"service_tier": "turbo"}}, {}, "demo__writer")


def _campaign(bundle_home):
    record = bundle_home / "oma" / "campaigns" / "demo" / "config.yaml"
    return record, sha256(record.read_bytes()).hexdigest()


def _override(revision, **fields):
    return {"revision": revision, "provider": "openai-codex", "modelId": "gpt-5.5", "baseUrl": "",
            "setModelKey": False, **fields}


def test_campaign_override_accepts_a_signed_in_account_provider(bundle, signed_in):
    home, source, _cli = bundle
    record, revision = _campaign(home)
    signed_in["value"] = False
    with pytest.raises(WorkspaceError, match="Sign in"):
        update_campaign_configuration(source, "demo", _override(revision))
    signed_in["value"] = True
    saved = update_campaign_configuration(source, "demo", _override(revision))
    assert (saved["provider"], saved["modelId"], saved["hasModelKey"]) == ("openai-codex", "gpt-5.5", False)
    model = read_user_config_raw(record)["model"]
    assert "api_key" not in model and "base_url" not in model


def test_campaign_override_stages_a_named_providers_key_without_a_base_url(bundle):
    home, source, _cli = bundle
    record, revision = _campaign(home)
    update_campaign_configuration(source, "demo", _override(
        revision, provider="anthropic", modelId="claude-sonnet-4-6", setModelKey=True))
    model = read_user_config_raw(record)["model"]
    assert model["api_key"] == "${" + model_catalog.credential_env("anthropic") + "}"
    assert "key_env" not in model and "base_url" not in model
    _record, revision = _campaign(home)
    with pytest.raises(WorkspaceError):
        update_campaign_configuration(source, "demo", _override(revision, provider="custom", setModelKey=True))


@pytest.mark.parametrize("agent", ["", "profiles/maintenance"], ids=["default", "maintenance"])
def test_an_impossible_date_in_an_agents_settings_never_stops_the_workspace(root, signed_in, agent):
    request = _request(root)
    config = root.parent / agent / "config.yaml"
    config.write_text(config.read_text(encoding="utf-8") + "note: 2026-02-30\n", encoding="utf-8")
    assert load_standalone_models(root) is None
    with pytest.raises(WorkspaceError, match="invalid YAML") as refused:
        update_standalone_model(root, request)
    assert refused.value.status == 422
