"""Campaign roles' skill copies follow the shared bundle, and a bundle update brings the plays' functions."""

import json
from pathlib import Path

from hermes_cli.config import atomic_config_replace
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
ROOT = Path(__file__).resolve().parents[2]



def _skills(result):
    """The skill part of a refresh; re-rendered souls are reported apart under ``souls``."""
    return {key: result[key] for key in ("updated", "skipped")}

def _skill(path: Path, name: str, body: str) -> None:
    path.mkdir(parents=True, exist_ok=True)
    (path / "SKILL.md").write_text(f"---\nname: {name}\ndescription: Test skill.\n---\n\n{body}\n", encoding="utf-8")


def _installed(bundle, capsys):
    home, source, main = bundle
    assert main(["install", "demo"]) == 0, capsys.readouterr().err
    capsys.readouterr()
    lead = home / "profiles/demo__orchestrator/skills"
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Contents.\n")
    _skill(lead / "own-notes", "own-notes", "The role wrote this.")
    _skill(home / "oma-bundle/skills/category/shared", "shared", "Version 2.")
    return home, source, main, lead


def test_refresh_updates_managed_copies_and_keeps_role_made_skills(bundle, capsys):
    from agent.skill_selection import OMA_SKILL_INVENTORY
    from hermes_cli.oma_campaigns.sync import refresh_role_skills

    home, _, _, lead = _installed(bundle, capsys)
    inventory = (lead / OMA_SKILL_INVENTORY).read_bytes()

    assert _skills(refresh_role_skills(home)) == {"updated": {"demo": ["demo__orchestrator"]}, "skipped": {}}
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Version 2.\n")
    assert (lead / "own-notes/SKILL.md").read_text(encoding="utf-8").endswith("The role wrote this.\n")
    assert (lead / OMA_SKILL_INVENTORY).read_bytes() == inventory
    assert _skills(refresh_role_skills(home)) == {"updated": {}, "skipped": {}}


def test_refresh_leaves_a_copy_whose_skill_left_the_bundle(bundle, capsys):
    import shutil

    from hermes_cli.oma_campaigns.sync import refresh_role_skills

    home, _, _, lead = _installed(bundle, capsys)
    shutil.rmtree(home / "oma-bundle/skills/category/shared")
    assert _skills(refresh_role_skills(home)) == {"updated": {}, "skipped": {}}
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Contents.\n")


def test_refresh_skips_a_busy_campaign(bundle, capsys):
    from hermes_cli.oma_campaigns.install import _install_lock
    from hermes_cli.oma_campaigns.sync import refresh_role_skills

    home, source, _, lead = _installed(bundle, capsys)
    with _install_lock(source / "campaigns/demo/config.yaml"):
        result = refresh_role_skills(home)
    assert result["updated"] == {} and "demo" in result["skipped"]
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Contents.\n")


def test_refresh_skills_command_is_for_the_default_agent(bundle, capsys, monkeypatch):
    home, _, main, lead = _installed(bundle, capsys)
    assert main(["refresh-skills", "demo"]) == 0
    assert json.loads(capsys.readouterr().out)["updated"] == {"demo": ["demo__orchestrator"]}
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Version 2.\n")

    monkeypatch.setenv("HERMES_HOME", str(home / "profiles/demo__orchestrator"))
    assert main(["refresh-skills"]) == 1
    assert "Only the default agent" in capsys.readouterr().err


def test_resume_refreshes_role_skills(bundle, capsys):
    _, source, main, lead = _installed(bundle, capsys)
    config = source / "campaigns/demo/config.yaml"
    atomic_config_replace(config, {**read_mapping(config), "model": "provider/test-model"})
    assert main(["lifecycle", "demo", "resumed"]) == 0, capsys.readouterr().err
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Version 2.\n")
    assert (lead / "own-notes/SKILL.md").is_file()


def test_a_role_saves_lessons_where_a_refresh_keeps_them(bundle, capsys, monkeypatch):
    """A role can't write a lesson into OMA's copy, which the next start replaces: it is told to keep its own skill."""
    from hermes_cli.oma_campaigns.sync import refresh_role_skills
    from tools.skill_manager_tool import skill_manage

    home, _, _, lead = _installed(bundle, capsys)
    monkeypatch.setenv("HERMES_HOME", str(lead.parent))
    lesson = {"old_string": "Contents.", "new_string": "Contents. Post before 9:00."}
    for refused in (skill_manage("patch", "shared", **lesson),
                    skill_manage("write_file", "shared", file_path="references/lessons.md", file_content="Post early."),
                    skill_manage("", "shared", operations=[{"action": "patch", **lesson}])):
        answer = json.loads(refused)
        assert answer["success"] is False and "shared-notes" in answer["error"], answer
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Contents.\n")

    made = json.loads(skill_manage("create", "shared-notes", content=(
        "---\nname: shared-notes\ndescription: What we learned.\n---\n\nPost before 9:00.\n")))
    assert made["success"], made
    kept = json.loads(skill_manage("patch", "shared-notes", old_string="9:00", new_string="8:00"))
    assert kept["success"], kept
    monkeypatch.setenv("HERMES_HOME", str(home))
    assert _skills(refresh_role_skills(home))["updated"] == {"demo": ["demo__orchestrator"]}
    assert "Post before 8:00." in (lead / "shared-notes/SKILL.md").read_text(encoding="utf-8")


def test_the_main_agent_still_changes_its_skills(tmp_path, monkeypatch):
    from agent.skill_selection import OMA_SKILL_INVENTORY
    from tools.skill_manager_tool import skill_manage

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    _skill(tmp_path / "skills/shared", "shared", "Contents.")
    (tmp_path / "skills" / OMA_SKILL_INVENTORY).write_text('{"owned": {"shared": "shared"}, "pruned": []}', encoding="utf-8")
    changed = json.loads(skill_manage("patch", "shared", old_string="Contents.", new_string="Ours."))
    assert changed["success"], changed


def test_oma_update_refreshes_role_skills(bundle, capsys):
    from hermes_cli.oma_campaigns.standalone import seed_standalone_agents

    home, _, _, lead = _installed(bundle, capsys)
    result = seed_standalone_agents(home, install_dir=ROOT)
    assert _skills(result["role_skills"]) == {"updated": {"demo": ["demo__orchestrator"]}, "skipped": {}}
    # The update also renders the role souls again, so they carry the update's fixed sections.
    assert "demo__orchestrator" in result["role_skills"]["souls"]["demo"]
    assert (lead / "shared/SKILL.md").read_text(encoding="utf-8").endswith("Version 2.\n")


def test_bundle_update_adds_and_refreshes_function_skills(tmp_path):
    from hermes_cli.oma_campaigns.bundle import seed_bundle

    source, home = tmp_path / "source", tmp_path / "home"
    _skill(source / "skills/functions/answer-write", "answer-write", "Version 1.")
    _skill(source / "skills/functions/intent-check", "intent-check", "Shipped.")
    home.mkdir()
    # A bundle from before the functions shipped, with an operator's own skill named intent-check.
    _skill(home / "oma-bundle/skills/mine/intent-check", "intent-check", "The operator's.")
    functions = home / "oma-bundle/skills/functions"

    seed_bundle(source, home)
    assert (functions / "answer-write/SKILL.md").read_text(encoding="utf-8").endswith("Version 1.\n")
    assert not (functions / "intent-check").exists()  # Two skills with one name would not resolve.

    _skill(source / "skills/functions/answer-write", "answer-write", "Version 2.")
    seed_bundle(source, home)
    assert (functions / "answer-write/SKILL.md").read_text(encoding="utf-8").endswith("Version 2.\n")
    assert (home / "oma-bundle/skills/mine/intent-check/SKILL.md").read_text(encoding="utf-8").endswith("The operator's.\n")
