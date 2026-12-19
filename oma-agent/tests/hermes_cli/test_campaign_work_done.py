"""The Results tab's "What OMA did": OMA's own sections from the site-health list and the publications, then the
sections a play declares, which the campaign's agents fill with `work-save`."""

import copy
from http.client import HTTPResponse
import io
import json
from pathlib import Path
import socket
from threading import Lock
from types import SimpleNamespace

import pytest

from hermes_cli.oma_campaigns import work_done
from hermes_cli.oma_campaigns.__main__ import main
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_yaml import safe_dump

SAMPLE = json.loads((Path(__file__).parent / "fixtures" / "site_health_issues.json").read_text(encoding="utf-8"))
ACTIONS = {"id": "actions", "title": "Changes OMA made",
           "stages": [{"id": "planned", "label": "Planned"}, {"id": "written", "label": "Written", "owner": True},
                      {"id": "live", "label": "Live"}],
           "aside": [{"id": "dropped", "label": "Dropped"}],
           "facts": [{"id": "checks_run", "label": "Weekly checks", "unit": "count"},
                     {"id": "cost", "label": "Cost", "unit": "currency"}]}


@pytest.fixture
def home(tmp_path: Path) -> Path:
    campaign = tmp_path / "oma/campaigns/seo"
    campaign.mkdir(parents=True)
    (campaign / "config.yaml").write_text(safe_dump({
        "id": "seo", "name": "Site", "description": "Site health.", "orchestrator": "seo__orchestrator",
        "agents": ["seo__orchestrator", "seo__auditor"], "play": "site-results"}), encoding="utf-8")
    play = tmp_path / "oma/plays/site-results"
    play.mkdir(parents=True)
    (play / "play.yaml").write_text(safe_dump({"id": "site-results", "results": {"work": [ACTIONS]}}), encoding="utf-8")
    return tmp_path


def _issues(home: Path, data) -> None:
    folder = home / "oma/campaigns/seo/site-health"
    folder.mkdir(exist_ok=True)
    (folder / "ISSUES.json").write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")


def _moved(issue: dict, state: str, at: str) -> dict:
    moved = copy.deepcopy(issue)
    moved.update(id=f"{issue['id']}-{state}", state=state)
    moved["history"].append({"at": at, "state": state, "note": "check passed on card t_secret"})
    return moved


def test_problems_follow_the_issue_list_in_the_owners_words(home):
    data = copy.deepcopy(SAMPLE)
    broken_link = data["issues"][-1]
    data["issues"] += [_moved(broken_link, "live", "2026-12-18T09:00:00+00:00"),
                       _moved(broken_link, "confirmed", "2026-12-19T09:00:00+01:00")]
    _issues(home, data)

    [problems] = work_done.work_view(home, "seo")["sections"]

    assert problems["title"] == "Problems on your site"
    assert [(stage["id"], stage["count"], stage["owner"]) for stage in problems["stages"]] == [
        ("found", 2, False), ("proposed", 2, True), ("applied", 1, False), ("live", 1, False), ("confirmed", 1, False)]
    assert problems["aside"] == [{"id": "accepted", "label": "Left as you chose", "count": 1}]
    assert problems["status"] == {"tone": "bad", "text": "1 urgent problem"}
    # The runs are not in time order: the newest of each kind counts.
    assert problems["facts"] == [{"label": "Last check", "at": "2026-12-18T13:21:39+00:00"},
                                 {"label": "Full check", "at": "2026-12-17T12:26:18+00:00"}]
    records = problems["records"]
    assert [(record["stage"], record["at"]) for record in records] == [
        ("proposed", "2026-12-17T15:00:43+00:00"),  # the urgent one first, at its newest move to its state
        ("confirmed", "2026-12-19T08:00:00+00:00"), ("live", "2026-12-18T09:00:00+00:00"),
        ("applied", "2026-12-17T15:48:48+00:00"),  # then what was fixed, newest first
        ("proposed", "2026-12-17T13:13:16+00:00"), ("found", "2026-12-17T12:20:43+00:00"),
        ("found", "2026-12-17T12:20:43+00:00")]  # then the rest by rank
    assert records[0]["detail"] == "Urgent · quiet-otter-1234.hostingersite.com · 2 pages"
    assert records[3]["detail"] == "docs.rotafox.ai/archive/* · 163 pages"
    assert records[3]["title"] == "Pages of an old version can win in search over the current page"
    assert records[0]["title"] == "Another host serves a copy of the site that search engines may index."
    assert all(record["effect"] is None for record in records)
    shown = json.dumps(problems)
    assert "t_5e170e17" not in shown and "t_secret" not in shown and "site-health/" not in shown


def test_a_missing_or_broken_list_shows_no_problems_and_bad_entries_are_skipped(home):
    assert work_done.work_view(home, "seo")["sections"] == []
    _issues(home, '{"issues": [')
    assert work_done.work_view(home, "seo")["sections"] == []
    _issues(home, {"issues": "none"})
    assert work_done.work_view(home, "seo")["sections"] == []

    found = {"id": "broken-link:rotafox.ai", "state": "found", "priority": "P1", "what": 7, "count": "many",
             "history": [{"at": "yesterday", "state": "found"}, "noise"]}
    _issues(home, {"issues": [found, "noise", {"id": "x", "state": "lost"}, {"state": "found"}],
                   "runs": [{"at": "not a time"}, {"at": "2026-12-01T10:00:00"}, {"mode": "full"}]})
    [problems] = work_done.work_view(home, "seo")["sections"]
    assert [stage["count"] for stage in problems["stages"]] == [1, 0, 0, 0, 0]
    assert problems["status"] == {"tone": "good", "text": "No urgent problems"}
    assert problems["facts"] == []
    assert problems["records"] == [{"title": "A site problem", "detail": "0 pages", "stage": "found", "at": None,
                                    "effect": None}]


def test_publications_count_by_stage_once_the_campaign_has_any(home):
    directory = home / "oma/campaigns/seo"
    with connect_campaign_data(directory, write=True):
        pass
    assert work_done.work_view(home, "seo")["sections"] == []
    with connect_campaign_data(directory, write=True) as conn:
        for index, status in enumerate(("draft", "pending_approval", "pending_approval", "approved", "publishing",
                                        "published", "failed")):
            conn.execute("INSERT INTO publications (id, revision, status, created_at, updated_at) "
                         "VALUES (?, 1, ?, '2026-12-01', '2026-12-01')", (f"p{index}", status))
    [publications] = work_done.work_view(home, "seo")["sections"]
    assert publications == {
        "id": "publications", "title": "What OMA published",
        "stages": [{"id": "draft", "label": "Drafts", "count": 1, "owner": False},
                   {"id": "pending_approval", "label": "Waiting for your yes", "count": 2, "owner": True},
                   {"id": "approved", "label": "Approved", "count": 2, "owner": False},
                   {"id": "published", "label": "Published", "count": 1, "owner": False}],
        "aside": [{"id": "failed", "label": "Failed", "count": 1}], "status": None, "facts": [], "records": []}


def _save(home, monkeypatch, capsys, payload, *, agent="seo__auditor", section="actions"):
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / agent))
    monkeypatch.setattr("sys.stdin", io.StringIO(payload if isinstance(payload, str) else json.dumps(payload)))
    code = main(["work-save", "seo", section])
    out, err = capsys.readouterr()
    return code, json.loads(out) if code == 0 else err


def test_agents_fill_their_plays_sections_and_the_owner_reads_them_after_omas_own(home, monkeypatch, capsys):
    _issues(home, SAMPLE)
    assert [section["id"] for section in work_done.work_view(home, "seo")["sections"]] == ["problems"]

    code, saved = _save(home, monkeypatch, capsys, {
        "records": [{"id": "a", "title": "Close the preview host", "stage": "planned"},
                    {"id": "b", "title": "Noindex old docs", "detail": "Six archived versions", "stage": "written",
                     "at": "2026-12-18T10:00:00+01:00", "effect": {"tone": "wait", "text": "Google reads it soon"}}],
        "facts": {"checks_run": 3, "cost": 1.25}, "status": {"tone": "good", "text": "On track"}})
    assert code == 0 and (saved["saved"], saved["records"]) == (2, 2)
    # The next save moves one item on and adds one: it comes first, the earlier items keep their order after it.
    code, saved = _save(home, monkeypatch, capsys, {"records": [
        {"id": "a", "title": "Close the preview host", "stage": "live",
         "effect": {"tone": "good", "text": "Key sk-proj-abcdefghijklmnopqrstuvwxyz1234567890 works"}},
        {"id": "c", "title": "Redirect the old blog", "stage": "dropped"}]})
    assert code == 0 and (saved["saved"], saved["records"]) == (2, 3)
    assert saved["facts"] == {"checks_run": 3, "cost": 1.25} and saved["status"]["text"] == "On track"

    problems, actions = work_done.work_view(home, "seo")["sections"]
    assert problems["id"] == "problems"
    assert actions["title"] == "Changes OMA made"
    assert [(stage["id"], stage["count"], stage["owner"]) for stage in actions["stages"]] == [
        ("planned", 0, False), ("written", 1, True), ("live", 1, False)]
    assert actions["aside"] == [{"id": "dropped", "label": "Dropped", "count": 1}]
    assert actions["status"] == {"tone": "good", "text": "On track"}
    assert actions["facts"] == [{"label": "Weekly checks", "value": 3, "unit": "count"},
                                {"label": "Cost", "value": 1.25, "unit": "currency"}]
    assert [(record["title"], record["stage"]) for record in actions["records"]] == [
        ("Close the preview host", "live"), ("Redirect the old blog", "dropped"), ("Noindex old docs", "written")]
    assert actions["records"][2] == {"title": "Noindex old docs", "detail": "Six archived versions",
                                     "stage": "written", "at": "2026-12-18T09:00:00+00:00",
                                     "effect": {"tone": "wait", "text": "Google reads it soon"}}
    assert "abcdefghijklmnopqrstuvwxyz" not in json.dumps(actions)

    # Facts and status, when sent, replace the saved ones; null clears the status.
    code, saved = _save(home, monkeypatch, capsys, {"facts": {"cost": 2}, "status": None})
    assert code == 0 and saved["facts"] == {"cost": 2} and saved["status"] is None and saved["records"] == 3


@pytest.mark.parametrize(("payload", "problem"), [
    ({"records": [{"id": "a", "title": "x", "stage": "shipped"}]}, "`stage` must be one of planned, written"),
    ({"facts": {"visits": 4}}, "`visits` isn't a fact of `actions`"),
    ({"facts": {"cost": "1.25"}}, "`cost` must be a finite number"),
    ({"facts": {"cost": True}}, "`cost` must be a finite number"),
    ({"status": {"tone": "great", "text": "Fine"}}, "`status` is {\"tone\": good | warn | bad"),
    ({"records": [{"id": "a", "title": "x", "stage": "live", "effect": {"tone": "warn", "text": "y"}}]},
     "good | bad | neutral | wait"),
    ({"records": [{"id": "a", "title": "x" * 161, "stage": "live"}]}, "`title` is at most 160 characters"),
    ({"records": [{"id": "a", "title": "x", "detail": "y" * 241, "stage": "live"}]}, "at most 240"),
    ({"records": [{"id": "a", "title": "x", "stage": "live", "at": "today"}]}, "ISO time"),
    ({"records": [{"id": "a", "title": "x", "stage": "live", "url": "https://x.test"}]}, "use only"),
    ({"records": [{"id": "a", "title": "x", "stage": "live"}] * 2}, "its own `id`"),
    ({"records": [{"id": str(n), "title": "x", "stage": "live"} for n in range(501)]}, "at most 500"),
    ({"notes": "x"}, "each part optional"),
    ("[1", "as JSON on stdin"),
])
def test_work_save_refuses_what_the_play_does_not_declare(home, monkeypatch, capsys, payload, problem):
    code, error = _save(home, monkeypatch, capsys, payload)
    assert code == 1 and problem in error
    assert not (home / "oma/campaigns/seo/work/actions.json").exists()


def test_only_the_campaigns_own_agents_save_its_declared_sections(home, monkeypatch, capsys):
    good = {"records": [{"id": "a", "title": "x", "stage": "live"}]}
    code, error = _save(home, monkeypatch, capsys, good, agent="other__auditor")
    assert code == 1 and "own agents" in error
    code, error = _save(home, monkeypatch, capsys, good, section="problems")
    assert code == 1 and "declares no Results section `problems`; it declares actions" in error
    assert _save(home, monkeypatch, capsys, good)[0] == 0


def _get(root: Path, path: str):
    key = "a" * 64
    server = SimpleNamespace(root=root, edit_lock=Lock(), workspace_key=key)
    from hermes_cli.oma_workspace.server import AuthenticatedWorkspaceHandler

    client, listener = socket.socketpair()
    with client, listener:
        client.sendall(f"GET {path} HTTP/1.0\r\nAuthorization: Bearer {key}\r\n\r\n".encode())
        AuthenticatedWorkspaceHandler(listener, None, server)
        with HTTPResponse(client) as response:
            response.begin()
            return response.status, json.load(response)


def test_the_workspace_serves_what_oma_did(home):
    _issues(home, SAMPLE)
    status, body = _get(home / "oma", "/workspace/campaigns/seo/work")
    assert status == 200 and set(body) == {"sections", "updatedAt"}
    assert [section["id"] for section in body["sections"]] == ["problems"]
    for path in ("/workspace/campaigns/missing/work", "/workspace/campaigns/Bad..id/work"):
        status, body = _get(home / "oma", path)
        assert status == 404 and body["message"] == "Campaign not found."
