"""A new campaign never guesses a person's gender from a name, in its text or its roles' personas."""

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import install
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


def staged(home, source, **fields):
    path = home / "oma" / "staging" / "demo.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_config_write(path, {**read_mapping(source / "campaigns/demo/config.yaml"), **fields})
    return path


def test_create_refuses_a_guessed_pronoun_and_names_where_it_is(bundle):
    home, source, _ = bundle
    plans = ["Answer the comments on Suraj's posts in his voice and bring leads to him."]
    with pytest.raises(ValueError) as refused:
        install.create(home, staged(home, source, plans=plans))
    message = str(refused.value)
    assert "never guesses them from a name" in message and "\"they\"" in message
    assert "plans: 'his'" in message and "plans: 'him'" in message

    (source / "agents/demo__worker/SOUL.md").write_text("I write Suraj's posts in his own voice.\n", encoding="utf-8")
    with pytest.raises(ValueError, match=r"demo__worker SOUL.md: 'his'"):
        install.create(home, staged(home, source))


def test_names_and_they_pass_the_check(bundle):
    home, source, _ = bundle
    plans = ["Answer the comments on Suraj's posts in Suraj's voice and bring leads to them. The theme: hero shots."]
    assert install._gendered_words(home, read_mapping(staged(home, source, plans=plans))) == []
