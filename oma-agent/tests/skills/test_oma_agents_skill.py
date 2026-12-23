"""The OMA agent-record skill is available without changing profile state."""

import json
from pathlib import Path

from hermes_cli.oma_campaigns.source import _skill_index, resolve_agent_skills
from hermes_yaml import safe_load
from tests.oma_starters import install_oma_starters
from tools.skills_tool import skill_view


def test_oma_agents_loads_on_demand_without_creating_agent_records(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))

    assert (install_oma_starters(tmp_path) / "oma-agents").is_dir()
    loaded = json.loads(skill_view("oma-agents"))
    assert loaded["success"], loaded
    assert loaded["name"] == "oma-agents"
    assert not (tmp_path / "oma" / "agents").exists()


def test_only_campaign_orchestrator_templates_grant_standing_kanban_access(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    install_oma_starters(tmp_path)
    skill = json.loads(skill_view("oma-agents"))
    assert skill["success"], skill
    for path in skill["linked_files"]["references"]:
        if not path.endswith("-template.md"):
            continue
        item = json.loads(skill_view("oma-agents", file_path=path))
        assert item["success"], item
        _, _, code = item["content"].partition("```yaml\n")
        record = safe_load(code.split("```", 1)[0])
        role = record["id"].split("__", 1)[1]
        toolsets = record["agent"]
        assert ("kanban" in toolsets["enabled_toolsets"]) == (role == "orchestrator"), path
        assert "kanban" not in toolsets.get("disabled_toolsets", []), path


def test_every_template_names_skills_its_role_can_be_installed_with():
    """A role copied from a template must pass campaign creation, which refuses an unknown or reserved skill."""
    bundle = Path(__file__).resolve().parents[2] / "oma-bundle/skills"
    index = _skill_index(bundle)
    for path in sorted((bundle / "oma/oma-agents/references").glob("*-template.md")):
        _, _, code = path.read_text(encoding="utf-8").partition("```yaml\n")
        record = safe_load(code.split("```", 1)[0])
        assert set(record["oma_skills"]) <= set(resolve_agent_skills(record["oma_skills"], record["id"], index)), path.name
