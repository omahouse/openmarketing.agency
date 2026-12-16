"""Native campaign provisioning fixture shared by campaign integration tests."""

from pathlib import Path

import pytest


DEMO_AGENTS = ("demo__orchestrator", "demo__worker", "demo__publisher")
# The demo plan already has its flow, so OMA queues no "write the plan flow" card on the demo board.
DEMO_FLOW = "flow: {steps: [{title: Evidence, text: Reviews the evidence of demand., agent: worker, glyph: baseline}], goal: Measure demand.}\n"


@pytest.fixture
def bundle(tmp_path, monkeypatch):
    from hermes_cli import default_plugins
    from hermes_cli.oma_campaigns import __main__ as cli

    monkeypatch.setattr(default_plugins, "spawn_install", lambda _path: True)
    from hermes_cli.oma_campaigns import platform_rules, publications

    # Approval waits for the platform's connection. A test campaign that saved none counts every social platform as
    # connected; a test that writes its own integration_connections gets the real answer.
    connected = publications._connected_platforms
    monkeypatch.setattr(publications, "_connected_platforms", lambda config: connected(config)
                        if "integration_connections" in config else set(platform_rules.rules()))
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("HERMES_KANBAN_HOME", str(home))
    monkeypatch.delenv("HERMES_KANBAN_DB", raising=False)
    monkeypatch.delenv("HERMES_KANBAN_BOARD", raising=False)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    source = home / "oma"
    campaigns = source / "campaigns"
    skills = home / "oma-bundle" / "skills"
    team = campaigns / "demo"
    team.mkdir(parents=True)
    (team / "config.yaml").write_text(
        "id: demo\nname: Demo\ndescription: Test team.\norchestrator: demo__orchestrator\n"
        f"agents: [{', '.join(DEMO_AGENTS)}]\ngoals: [Measure demand]\nplans: [Review evidence]\n{DEMO_FLOW}",
        encoding="utf-8",
    )
    for agent_id in DEMO_AGENTS:
        role = agent_id.removeprefix("demo__")
        dependencies = "[shared]" if role == "orchestrator" else "[]"
        candidate = source / "agents" / agent_id
        candidate.mkdir(parents=True)
        jobs = "[{id: sample, schedule: '1d', prompt: Review evidence.}]" if role == "orchestrator" else "[]"
        (candidate / "config.yaml").write_text(
            f"id: demo__{role}\nname: {role.title()}\ndescription: Test role.\ncampaign_id: demo\noma_skills: {dependencies}\n"
            f"agent: {{enabled_toolsets: [file, kanban]}}\njobs: {jobs}\n", encoding="utf-8",
        )
        (candidate / "SOUL.md").write_text(f"I am the {role}.\n", encoding="utf-8")
    for name in ("shared", "unused"):
        skill = skills / "category" / name
        skill.mkdir(parents=True)
        (skill / "SKILL.md").write_text(f"---\nname: {name}\ndescription: Test skill.\n---\n\nContents.\n",
                                       encoding="utf-8")
        (skill / "support.txt").write_text("Support file.", encoding="utf-8")
    return home, source, cli.main


def legacy_draft(home, draft, *, campaign_id="demo", scheduled_at=None, author="demo__worker"):
    """Store an unrouted draft the way releases before required destinations saved it; returns its ID."""
    import json
    from uuid import uuid4

    from hermes_cli.oma_campaigns import publications
    from hermes_cli.oma_campaigns.storage import connect_campaign_data

    directory, _config = publications._campaign(home, campaign_id)
    item, at = uuid4().hex, publications._now()
    with connect_campaign_data(directory, write=True) as conn:
        conn.execute("INSERT INTO publications (id, revision, status, created_at, updated_at, scheduled_at, "
                     "schedule_version, author) VALUES (?, 1, 'draft', ?, ?, ?, 1, ?)",
                     (item, at, at, scheduled_at, author))
        conn.execute("INSERT INTO publication_revisions VALUES (?, 1, ?)", (item, json.dumps(draft, sort_keys=True)))
    return item
