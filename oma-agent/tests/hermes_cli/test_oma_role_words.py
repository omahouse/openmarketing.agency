"""Every campaign role gets the same rules for words about people and for the owner."""

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


def test_every_role_uses_they_and_plain_words_for_the_owner(bundle, capsys):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    assert main(["install", "demo"]) == 0
    souls = sorted((home / "profiles").glob("demo__*/SOUL.md"))
    assert souls
    for soul in souls:
        text = soul.read_text()
        assert "Never guess a gender from a name" in text, soul.parent.name
        assert "never task or publication IDs" in text, soul.parent.name
