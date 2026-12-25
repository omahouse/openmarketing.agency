"""The owner changes the brand, a campaign or a draft from the chat, and the default agent saves it in one call."""

import json

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_replace, atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.learning import plan_changes
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures
from tests.hermes_cli.test_oma_blocked_publications import _listed, clock
from tests.hermes_cli.test_oma_owner_posts import _draft, home, say

bundle = oma_campaign_fixtures.bundle
__all__ = ["clock", "home", "say"]


@pytest.fixture
def brand(home):
    folder = home / "oma" / "brand"
    folder.mkdir(parents=True, exist_ok=True)
    atomic_config_write(folder / "config.yaml", {
        "id": "acme", "name": "Acme", "description": "Beans by post.", "knowledge_base_file": "knowledge-base.md",
        "palette": {"primary": "#112233"}, "website": {"status": "verified", "url": "https://acme.example"}})
    (folder / "knowledge-base.md").write_text("# Acme\n\nThe plan costs $19 – cancel anytime.\n", encoding="utf-8")
    return folder


def _change(say, *what, ok=True, **request):
    return say("change", *what, text=json.dumps(request), ok=ok)


def _cards():
    with connect_closing(board="campaign-demo") as conn:
        return [task.id for task in kanban_db.list_tasks(conn)]


def test_one_call_changes_the_brands_fields_and_knowledge(brand, say):
    shown = say("show", "brand")
    assert shown["knowledge"].endswith("The plan costs $19 – cancel anytime.\n") and shown["name"] == "Acme"
    saved = _change(say, "brand", set={"palette.primary": "#445566", "palette.accent": "#ffffff", "website": None},
                    replace={"$19 – cancel": "$29 – cancel"})
    assert saved["saved"] is True and set(saved["changed"]) == {"palette", "website", "knowledge"}
    assert saved["now"]["knowledge"] == ["The plan costs $29 – cancel anytime."]
    record = read_mapping(brand / "config.yaml")
    assert record["palette"] == {"primary": "#445566", "accent": "#ffffff"} and "website" not in record
    assert "knowledge" not in record and record["knowledge_base_file"] == "knowledge-base.md"
    assert (brand / "knowledge-base.md").read_text(encoding="utf-8") == "# Acme\n\nThe plan costs $29 – cancel anytime.\n"
    assert _change(say, "brand", set={"name": "Acme"})["saved"] is False


@pytest.mark.parametrize("request_, says", [
    ({"set": {"palette.primary": "blue"}, "replace": {"$19": "$29"}}, "palette"),
    ({"set": {"nickname": "A"}}, "additionalProperties"),
    ({"set": {"id": "other"}}, "id"),
    ({"set": {"name.first": "A"}}, "not a field"),
    ({"replace": {"$99": "$29"}}, "The plan costs $19 –"),  # Shows what is saved, for the next try.
    ({"rename": {"name": "A"}}, "Supply JSON"),
])
def test_a_brand_change_that_does_not_fit_saves_nothing(brand, say, request_, says):
    before = {path.name: path.read_bytes() for path in brand.iterdir() if path.is_file()}
    assert says in _change(say, "brand", ok=False, **request_)
    assert {path.name: path.read_bytes() for path in brand.iterdir() if path.is_file()} == before


def test_knowledge_kept_in_the_record_stays_there(brand, say):
    record = read_mapping(brand / "config.yaml")
    del record["knowledge_base_file"]
    atomic_config_replace(brand / "config.yaml", {**record, "knowledge_base": "Open Monday."})
    _change(say, "brand", replace={"Monday": "Tuesday"})
    assert read_mapping(brand / "config.yaml")["knowledge_base"] == "Open Tuesday."


def test_a_campaigns_goals_and_plan_change_in_the_chat_without_a_card(home, say):
    path = home / "oma/campaigns/demo/config.yaml"
    before, cards = read_mapping(path), _cards()
    assert say("show", "campaign", "demo")["goals"] == before["goals"]
    request = {"set": {"name": "Spring demo"}, "add": {"goals": ["100 trials by May"]},
               "remove": {"plans": [before["plans"][0].split()[-1].upper()]}}
    saved = say("change", "campaign", before["name"].upper(), json.dumps(request))["now"]
    assert saved["goals"] == [*before["goals"], "100 trials by May"] and saved["plans"] == before["plans"][1:]
    after = read_mapping(path)
    assert after["name"] == "Spring demo" and after["goals"] == saved["goals"]
    assert {key: after[key] for key in ("agents", "kanban_board", "orchestrator")} == {
        key: before[key] for key in ("agents", "kanban_board", "orchestrator")}
    [change] = plan_changes(path.parent)
    assert change["goals"] == before["goals"] and change["reason"]
    assert _cards() == cards


def test_a_campaign_change_refuses_what_has_its_own_command(home, say):
    path = home / "oma/campaigns/demo/config.yaml"
    before = path.read_bytes()
    for request in ({"set": {"mode": "yolo"}}, {"set": {"agents": []}}, {"add": {"agents": ["x"]}},
                    {"set": {"goals": [""]}}, {"add": {"goals": ["x" * 2001]}}, {"remove": {"goals": ["no such goal"]}}):
        _change(say, "campaign", "demo", ok=False, **request)
    assert "No campaign" in _change(say, "campaign", "other", ok=False, set={"name": "x"})
    assert path.read_bytes() == before


PICKED = {"setup": [{"campaign": "demo", "card": "campaign-1"}], "briefs": [{"campaign": "demo", "revision": 0}]}
IDEA = {**PICKED, "setup": []}


@pytest.mark.parametrize("plan, card, says", [
    (PICKED, "running", "board steer"),
    (PICKED, "blocked", "board steer"),
    (PICKED, "done", "being installed right now"),
    ({**PICKED, "provisioned": {"demo": "failed"}}, "done", None),
    # OMA prepares the plan of the campaign it suggests before the owner picks one.
    (IDEA, "todo", "board steer"),
    (IDEA, "done", None),
    ({**IDEA, "briefs": [{"campaign": "demo", "revision": 0, "dropped": True}]}, "archived", None),
    ({**IDEA, "campaigns": ["other"]}, "running", None),
])
def test_a_change_never_goes_into_a_draft_that_its_plan_will_replace(home, say, monkeypatch, plan, card, says):
    from hermes_cli.oma_workspace import onboarding

    path = home / "oma/campaigns/demo/config.yaml"
    atomic_config_replace(path, {key: value for key, value in read_mapping(path).items() if key != "installation_state"})
    (home / "oma/brand").mkdir(parents=True, exist_ok=True)
    atomic_config_write(home / "oma/brand/.onboarding.yaml",
                        {"campaigns": ["demo"], "confirmed_at": "2026-12-24T10:00:00+00:00", **plan})
    monkeypatch.setattr(onboarding, "_cards", lambda: (True, [{"key": "campaign-1", "status": card}]))
    before = path.read_bytes()
    answer = _change(say, "campaign", "demo", ok=says is None, set={"name": "Spring demo"})
    if says:
        assert says in answer and path.read_bytes() == before
    else:
        assert answer["saved"] and read_mapping(path)["name"] == "Spring demo"


def test_only_the_owners_chat_changes_things(brand, say, monkeypatch):
    for name in ("HERMES_KANBAN_TASK", "HERMES_CRON_SESSION", "HERMES_SESSION_AUTOMATIC"):
        with monkeypatch.context() as patch:
            patch.setenv(name, "1")
            _change(say, "brand", ok=False, set={"name": "Other"})
    assert read_mapping(brand / "config.yaml")["name"] == "Acme"


def test_a_draft_is_read_whole_and_reworded_without_its_whole_text(home, say):
    ident = _draft(home, "Beans – fresh on Friday." + " More." * 30)
    text = say("post", "show", "demo", ident)["text"]
    assert text.startswith("Beans – fresh on Friday.") and len(text) > 150
    other = _draft(home, "Meet Rosa, who grows them.")
    say("post", "edit", "Demo", "fresh on friday", "--replace", json.dumps({"on Friday": "on Monday"}), "--to", "2035-01-07T09:00")
    item = _listed(home, ident)
    assert item["content"]["text"] == text.replace("Friday", "Monday") and item["status"] == "pending_approval"
    assert item["scheduled_at"] == "2035-01-07T03:15:00+00:00"
    assert "Meet Rosa" in say("post", "show", "demo", other)["text"]
    assert "2 open posts" in say("post", "cancel", "demo", "e", ok=False)
    say("post", "edit", "demo", ident, "--replace", "--to", "monday", text=json.dumps({"Monday": "Sunday"}), ok=False)
    assert "Monday" in _listed(home, ident)["content"]["text"]
    assert "doesn't say" in say("post", "edit", "demo", ident, "--replace", text=json.dumps({"Sunday": "x"}), ok=False)
