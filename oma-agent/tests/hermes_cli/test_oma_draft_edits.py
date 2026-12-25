"""What the owner changes in a draft's words is kept beside the words its agent wrote, and the campaign's agents read
both before they write again."""

import json
from pathlib import Path

import pytest

from hermes_cli.oma_campaigns import draft_edits, publications
from tests.hermes_cli import test_oma_draft_skip as skip_tests
from tests.hermes_cli.test_oma_draft_skip import ACCOUNT, AUTHOR

bundle, clock, campaign, home = skip_tests.bundle, skip_tests.clock, skip_tests.campaign, skip_tests.home
_save, _skip, _tick = skip_tests._save, skip_tests._skip, skip_tests._tick


def _edit(home: Path, draft: dict, text: str) -> dict:
    return publications.edit_publication(home, "demo", draft["id"], draft["revision"], "user-1", text)


def _edits(home: Path, since: str | None = None, limit: int = 10) -> dict:
    return draft_edits.read_edits(home, "demo", AUTHOR, since, limit)


def test_an_edit_shows_the_changed_lines_and_the_text_as_the_owner_left_it(home, clock):
    assert _edits(home) == {"count": 0, "edits": []}
    draft = _save(home, "We are excited to launch auto-cover.\n\nIt asks the people with free hours.")
    assert _edits(home)["count"] == 0, "the agent's own words are not an edit"
    _tick(clock)
    _edit(home, draft, "Auto-cover is live.\n\nIt asks the people with free hours.")

    [edit] = _edits(home)["edits"]
    assert edit["id"] == draft["id"] and edit["platform"] == "x" and edit["kind"] == "post"
    assert edit["changes"] == [{"was": "We are excited to launch auto-cover.", "now": "Auto-cover is live."}]
    assert edit["text"] == "Auto-cover is live.\n\nIt asks the people with free hours."


def test_several_saves_in_a_row_are_one_edit_from_the_agents_words(home, clock):
    draft = _save(home, "One line by the agent.")
    first = _edit(home, draft, "Half way.")
    _edit(home, first, "The owner's line.")
    [edit] = _edits(home)["edits"]
    assert edit["changes"] == [{"was": "One line by the agent.", "now": "The owner's line."}]


def test_a_new_revision_by_the_agent_starts_a_new_edit(home, clock):
    draft = _save(home, "Agent one.")
    owner = _edit(home, draft, "Owner one.")
    _tick(clock)
    agent = publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": "x", "account": ACCOUNT, "content": {"text": "Agent two."},
        "scheduled_at": "2035-01-09T09:00:00+00:00"}, publication_id=draft["id"], revision=owner["revision"])
    _tick(clock)
    _edit(home, agent, "Owner two.")
    assert [edit["changes"] for edit in _edits(home)["edits"]] == [
        [{"was": "Agent two.", "now": "Owner two."}], [{"was": "Agent one.", "now": "Owner one."}]]


def test_since_and_limit_choose_the_newest(home, clock):
    for number in range(3):
        _edit(home, _save(home, f"Agent draft number {number} about rotas."), f"Owner words {number} about cafés.")
        _tick(clock)
    found = _edits(home, limit=2)
    assert found["count"] == 3
    assert [edit["text"] for edit in found["edits"]] == ["Owner words 2 about cafés.", "Owner words 1 about cafés."]
    assert _edits(home, since=found["edits"][1]["at"])["count"] == 1
    with pytest.raises(ValueError, match="offset"):
        _edits(home, since="yesterday")


def test_a_draft_the_owner_edited_and_then_skipped_is_no_example(home, clock):
    edited = _edit(home, _save(home, "Agent words here."), "Owner words here.")
    _skip(home, edited, {})
    assert _edits(home)["count"] == 0
    restored = publications.restore_publication(home, "demo", edited["id"], "user-1")
    assert _edits(home)["count"] == 0, "put back, it holds only the revision it was stopped at"

    again = _edit(home, restored, "Owner words, once more.")
    _edit(home, again, "Owner words, final.")
    assert [edit["changes"] for edit in _edits(home)["edits"]] == [
        [{"was": "Owner words here.", "now": "Owner words, final."}]], "an edit after that counts from the restored words"


def test_an_agent_reads_the_edits_of_its_own_campaign_only(home, clock, monkeypatch, capsys):
    _edit(home, _save(home, "Agent words here."), "Owner words here.")
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / AUTHOR))
    assert draft_edits.main(["--limit", "5"]) == 0
    assert json.loads(capsys.readouterr().out)["edits"][0]["text"] == "Owner words here."
    with pytest.raises(publications.PublicationError, match="does not belong"):
        draft_edits.read_edits(home, "demo", "other__writer")
