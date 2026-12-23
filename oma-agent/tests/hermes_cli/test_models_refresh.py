"""An explicit refresh asks every provider again, and a provider that fails keeps its last good list."""

import time

import pytest

from hermes_cli import model_switch, models, models_refresh


@pytest.fixture
def catalogs(monkeypatch):
    """Two providers with a key each: what each one answers now, and how often it was asked."""
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-fake")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "sk-fake")
    monkeypatch.setattr("agent.models_dev.fetch_models_dev", lambda *a, **k: {})
    monkeypatch.setattr("hermes_cli.model_catalog.get_catalog", lambda **k: {})
    answers = {"anthropic": ["claude-new"], "deepseek": ["deepseek-new"]}
    asked = []

    def live(provider, *, force_refresh=False):
        asked.append(provider)
        return answers.get(provider, [])

    monkeypatch.setattr(models, "provider_model_ids", live)
    monkeypatch.setattr(models, "_spawn_swr_refresh", lambda *a, **k: None)
    for slug, model in (("anthropic", "claude-old"), ("deepseek", "deepseek-old")):
        models._store_cache_entry(slug, models._cache_entry(models._credential_fingerprint(slug), [model]))
    return answers, asked


def _listed(**kwargs):
    rows = model_switch.list_authenticated_providers(**kwargs)
    return {row["slug"]: row["models"] for row in rows if row["slug"] in ("anthropic", "deepseek")}


def test_refresh_replaces_fresh_lists_and_asks_each_provider_once(catalogs):
    _, asked = catalogs
    assert _listed() == {"anthropic": ["claude-old"], "deepseek": ["deepseek-old"]}
    assert asked == []
    assert _listed(refresh=True) == {"anthropic": ["claude-new"], "deepseek": ["deepseek-new"]}
    assert sorted(slug for slug in asked if slug in ("anthropic", "deepseek")) == ["anthropic", "deepseek"]


@pytest.mark.parametrize("outage", [[], models.CuratedFallbackModels(["claude-built-in"])])
def test_a_provider_that_fails_during_a_refresh_keeps_its_last_good_list(catalogs, outage):
    answers, asked = catalogs
    answers["anthropic"] = outage
    expected = {"anthropic": ["claude-old"], "deepseek": ["deepseek-new"]}
    assert _listed(refresh=True) == expected
    assert asked.count("anthropic") == 1
    # The next open shows it too, and it counts as stale so the provider is asked again.
    assert _listed(non_blocking_catalogs=True) == expected
    row = models._load_provider_models_cache()["anthropic"]
    assert models._disk_serve_tier(row, models._credential_fingerprint("anthropic"), time.time(), is_ollama=False) == "stale"


def test_a_failed_refresh_never_makes_an_old_list_younger(catalogs):
    long_ago = time.time() - 30 * 24 * 3600
    row = models._cache_entry(models._credential_fingerprint("anthropic"), ["claude-old"], long_ago)
    models._store_cache_entry("anthropic", row)
    for _ in range(2):  # a second refresh before the first one settled
        models_refresh.expire_saved_models()
    models_refresh.restore_unrefreshed()
    assert models._load_provider_models_cache()["anthropic"] == row


def test_a_custom_endpoint_is_asked_again_and_survives_an_outage():
    def read(answer, **kwargs):
        return models.cached_fetch_api_models("k", "https://llm.example/v1", fetch_models=lambda: answer, **kwargs)

    assert read(["old"]) == ["old"]
    models_refresh.expire_saved_models()
    assert read(["new"]) == ["new"]
    models_refresh.expire_saved_models()
    assert read(None) == ["new"]
    models_refresh.restore_unrefreshed()
    assert read(None, cache_only=True) == ["new"]


def test_openrouter_is_fetched_again_and_survives_an_outage(monkeypatch):
    manifest_at = 5.0
    monkeypatch.setattr("hermes_cli.model_catalog.manifest_written_at", lambda: manifest_at)
    monkeypatch.setattr("hermes_cli.model_catalog.get_curated_openrouter_models", lambda: None)
    models._write_openrouter_catalog_disk([("vendor/saved", "")], manifest_at)
    fetched = []
    monkeypatch.setattr(models, "_fetch_live_catalog_index", lambda *a, **k: fetched.append(1))
    assert models.fetch_openrouter_models() == [("vendor/saved", "")]
    assert fetched == []
    models_refresh.expire_saved_models()
    assert models.fetch_openrouter_models() == [("vendor/saved", "")]
    assert fetched == [1]
