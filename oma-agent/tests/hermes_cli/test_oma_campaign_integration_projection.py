"""Check the campaign projection for declared sources and older records."""

import os

from hermes_cli.oma_workspace.server import project


def test_campaign_projection_ignores_legacy_tool_suggestions(tmp_path):
    source = b"""id: demo
name: Demo
description: Campaign with provider options.
integrations: [instagram, x, listmonk, special-external]
integration_connections:
  instagram:
    source: composio
  special-external:
    source: external-mcp
    endpoint_id: fixture
tool_suggestions: [gmail, instagram, wordpress-com, openscreen, x, gmail, unknown-provider]
tool_plan:
  tasks:
    - task: Research relevant audiences
      connectors: [gmail, listmonk, special-external, openscreen, unknown-provider, wordpress]
integration_categories: [email, analytics, ' email ', '', 5]
"""

    campaign = project("campaigns", source, None, home=tmp_path)

    assert campaign["requiredIntegrations"] == [
        {"id": "instagram", "name": "Instagram", "slug": "instagram", "managed": True},
    ]
    assert "suggestedIntegrations" not in campaign
    assert campaign["toolPlan"]["tasks"] == [{"task": "Research relevant audiences",
                                               "connectors": ["gmail", "listmonk", "special-external", "wordpress"]}]
    assert campaign["integrationCategories"] == ["email", "analytics"]
    assert not campaign["integrationConfigInvalid"]


def test_campaign_keeps_its_catalog_hints(tmp_path):
    source = b"""id: demo
integration_categories: [web search & research]
"""

    campaign = project("campaigns", source, None, home=tmp_path)
    assert campaign["integrationCategories"] == ["web search & research"]
    assert not campaign["integrationConfigInvalid"]


def test_campaign_shows_the_notice_of_its_play(tmp_path):
    play = tmp_path / "oma" / "plays" / "cartoon" / "play.yaml"
    play.parent.mkdir(parents=True)

    def notice(source=b"id: demo\nplay: cartoon\n"):
        return project("campaigns", source, None, home=tmp_path)["notice"]

    play.write_text("id: cartoon\nnotice: Needs a large model.\n")
    os.utime(play, ns=(1, 1))
    assert notice() == "Needs a large model."
    assert notice(b"id: demo\n") == ""

    # An update of the play reaches the campaign, and a play that can't be read never hides it.
    play.write_text("id: cartoon\nnotice: Any model works.\n")
    os.utime(play, ns=(2, 2))
    assert notice() == "Any model works."
    play.write_text("id: [cartoon\n")
    os.utime(play, ns=(3, 3))
    assert notice() == ""


def test_a_campaign_without_a_short_plan_shows_the_one_of_its_play(tmp_path):
    play = tmp_path / "oma" / "plays" / "cartoon" / "play.yaml"
    play.parent.mkdir(parents=True)
    play.write_text("id: cartoon\nflow:\n  goal: People laugh.\n  steps: [{title: Drawing, text: Draws it., agent: artist, glyph: draft}]\n")

    def campaign(source):
        return project("campaigns", source, None, home=tmp_path)

    draft = campaign(b"id: demo\nplay: cartoon\n")
    assert draft["playFlow"]["goal"] == "People laugh." and "flow" not in draft
    own = campaign(b"id: demo\nplay: cartoon\nflow: {goal: People subscribe., steps: []}\n")
    assert own["flow"]["goal"] == "People subscribe." and "playFlow" not in own
    assert "playFlow" not in campaign(b"id: demo\n")
