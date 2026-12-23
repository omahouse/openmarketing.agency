"""A campaign's planned posts: the next 3 days only, planned a day before they go live, then replaced by a draft."""

from datetime import UTC, datetime
from http.client import HTTPConnection
import io
import json
from threading import Thread

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import planned_posts, publications
from hermes_cli.oma_campaigns.publications import PublicationError
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import planned_posts as workspace, preferences
from hermes_cli.oma_workspace.calendar import publication_calendar
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer
from tests.oma_campaign_fixtures import bundle

LEAD, WRITER = "demo__orchestrator", "demo__worker"
WEEK = "start=2035-01-01T00%3A00%3A00Z&end=2035-01-20T00%3A00%3A00Z"
# Monday 1 January 2035, 09:00 in Kathmandu (UTC+05:45).
START = datetime(2035, 1, 1, 3, 15, tzinfo=UTC)


class Clock:
    at = START


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr(publications, "_now", lambda: clock.at.isoformat())
    return clock


@pytest.fixture
def home(bundle, clock):
    home, _source, cli = bundle
    atomic_config_write(home / "config.yaml", {"timezone": "Asia/Kathmandu", "model": "provider/test-model"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    # Most tests here plan for an owner who approves each draft as it comes; the last ones use the daily approval.
    preferences.set_approvals(home, ["each"])
    return home


@pytest.fixture
def daily(home):
    preferences.set_approvals(home, ["default"])
    return home


def post(at, **fields):
    return {"go_live_at": at, "platform": "x", "account": {"id": "fixture"}, **fields}


def add(home, *posts):
    revision = planned_posts.list_planned(home, "demo")["revision"]
    before = {item["id"] for item in planned_posts.list_planned(home, "demo")["posts"]}
    listed = planned_posts.add_planned(home, "demo", revision, list(posts))
    return [item for item in listed["posts"] if item["id"] not in before]


def tick(home):
    with connect_closing(board="campaign-demo") as conn:
        task_id = planned_posts.queue_due_planning(conn)
        return kanban_db.get_task(conn, task_id) if task_id else None


def save(home, at, planned, text="Exact copy", **fields):
    draft = {"kind": "post", "platform": "x", "account": {"id": "fixture"}, "content": {"text": text},
             "scheduled_at": at, **fields}
    return publications.save_publication(home, "demo", WRITER, draft, planned=planned)


def shown(home):
    return {item["id"]: item for item in publication_calendar(home / "oma", WEEK)["planned_posts"]}


@pytest.mark.parametrize("go_live, plan_at", [
    ("2035-01-01T18:00:00+05:45", "2035-01-01T09:00+05:45"),  # today: plan now
    ("2035-01-02T08:00:00+05:45", "2035-01-01T09:00+05:45"),  # under a day away: plan now
    ("2035-01-03T09:00:00+05:45", "2035-01-02T09:00+05:45"),
    ("2035-01-04T23:30:00+05:45", "2035-01-03T23:30+05:45"),  # the window's last day, on the owner's clock
])
def test_planning_runs_a_day_before_a_post_goes_live(home, go_live, plan_at):
    [item] = add(home, post(go_live))
    assert (item["status"], item["plan_at"], item["kind"]) == ("planned", plan_at, "post")


@pytest.mark.parametrize("given, problem", [
    (post("2035-01-05T00:00:00+05:45"), "too far ahead"),
    (post("2035-01-01T08:59:00+05:45"), "in the past"),
    (post("2035-01-03T09:00:00"), "UTC offset"),
    (post("2035-01-03T09:00:00+05:45", plan_at="2035-01-02T10:00:00+05:45"), "too late"),
    (post("2035-01-03T09:00:00+05:45", colour="red"), "Unknown planned post fields: colour"),
    (post("2035-01-03T09:00:00+05:45", kind="reply"), "kind must be"),
    ({"go_live_at": "2035-01-03T09:00:00+05:45"}, "needs platform"),
])
def test_a_refused_post_reserves_none_of_its_batch(home, given, problem):
    revision = planned_posts.list_planned(home, "demo")["revision"]
    with pytest.raises(PublicationError, match=problem):
        planned_posts.add_planned(home, "demo", revision, [post("2035-01-02T09:00:00+05:45"), given])
    assert planned_posts.list_planned(home, "demo")["posts"] == []


def test_two_runs_that_read_the_same_plan_cannot_both_fill_it(home):
    revision = planned_posts.list_planned(home, "demo")["revision"]
    planned_posts.add_planned(home, "demo", revision, [post("2035-01-03T09:00:00+05:45")])
    with pytest.raises(PublicationError, match="changed since you read"):
        planned_posts.add_planned(home, "demo", revision, [post("2035-01-03T10:00:00+05:45")])
    with pytest.raises(PublicationError, match="already goes live"):
        add(home, post("2035-01-03T09:00:00+05:45"))
    add(home, post("2035-01-03T09:00:00+05:45", account={"id": "another"}))


def test_one_card_asks_for_the_due_post_and_the_rest_of_its_day_once(home, clock):
    early, late, next_day = add(home, post("2035-01-03T09:00:00+05:45"),
                                post("2035-01-03T17:00:00+05:45", topic="Release notes"),
                                post("2035-01-04T09:00:00+05:45"))
    clock.at = datetime(2035, 1, 2, 3, 14, tzinfo=UTC)
    assert tick(home) is None
    clock.at = datetime(2035, 1, 2, 3, 15, tzinfo=UTC)
    card = tick(home)
    assert card.assignee == LEAD and card.title == "Plan the posts for Wednesday, January 3" and card.status == "ready"
    assert early["id"] in card.body and late["id"] in card.body and "Release notes" in card.body
    assert next_day["id"] not in card.body and "2035-01-03T17:00+05:45" in card.body
    assert tick(home) is None
    states = {item["id"]: item["status"] for item in planned_posts.list_planned(home, "demo")["posts"]}
    assert states == {early["id"]: "planning", late["id"]: "planning", next_day["id"]: "planned"}


def test_moving_or_removing_a_planned_post_moves_or_cancels_its_planning(home, clock):
    moved, removed = add(home, post("2035-01-03T09:00:00+05:45"), post("2035-01-03T12:00:00+05:45"))
    moved = planned_posts.update_planned(home, "demo", moved["id"], moved["version"],
                                         {"go_live_at": "2035-01-04T12:00:00+05:45", "topic": "Pricing"})
    assert (moved["plan_at"], moved["topic"], moved["version"]) == ("2035-01-03T12:00+05:45", "Pricing", 2)
    with pytest.raises(PublicationError, match="Read it again"):
        planned_posts.remove_planned(home, "demo", moved["id"], 1, "Stale")
    planned_posts.remove_planned(home, "demo", removed["id"], removed["version"], "The week's posts are met.")
    clock.at = datetime(2035, 1, 2, 12, tzinfo=UTC)
    assert tick(home) is None
    listed = planned_posts.list_planned(home, "demo")
    assert [item["id"] for item in listed["posts"]] == [moved["id"]] == list(shown(home))
    assert [item["removed_reason"] for item in listed["removed"]] == ["The week's posts are met."]


def test_a_paused_or_control_campaign_queues_no_planning(home, clock, bundle):
    _home, source, cli = bundle
    [item] = add(home, post("2035-01-02T09:00:00+05:45"))
    assert cli(["lifecycle", "demo", "paused"]) == 0
    assert tick(home) is None
    assert cli(["mode", "demo", "control"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    assert read_mapping(source / "campaigns/demo/config.yaml")["mode"] == "control"
    assert tick(home) is None
    assert cli(["lifecycle", "demo", "paused"]) == 0
    assert cli(["mode", "demo", "approve"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    assert item["id"] in tick(home).body


def test_the_gateway_tick_queues_due_planning_before_it_dispatches(home, monkeypatch):
    from gateway.kanban_watchers_dispatcher import _resolve_dispatcher_settings
    from gateway import kanban_watchers_dispatcher as dispatcher
    from hermes_cli import kanban_db_dispatch

    add(home, post("2035-01-02T08:00:00+05:45"))
    seen = []
    monkeypatch.setattr(kanban_db_dispatch, "dispatch_once", lambda conn, **_: seen.append(
        [row["title"] for row in conn.execute("SELECT title FROM tasks WHERE created_by = ?", (planned_posts.AUTHOR,))]))
    ticker = next(value for value in vars(dispatcher).values()
                  if isinstance(value, type) and hasattr(value, "tick_once_for_board"))
    ticker(kanban_db, _resolve_dispatcher_settings({}, kanban_db)).tick_once_for_board("campaign-demo")
    assert seen == [["Plan the posts for Tuesday, January 2"]]


def test_the_saved_draft_takes_the_planned_posts_place(home):
    [item] = add(home, post("2035-01-03T09:00:00+05:45"))
    assert shown(home)[item["id"]]["go_live_at"] == "2035-01-03T03:15:00+00:00"
    with pytest.raises(PublicationError, match="goes live at 2035-01-03T03:15"):
        save(home, "2035-01-03T10:00:00+05:45", item["id"])
    with pytest.raises(PublicationError, match="for x, not linkedin"):
        save(home, "2035-01-03T09:00:00+05:45", item["id"], platform="linkedin")
    assert publications.list_publications(home, "demo")["publications"] == []  # a refused save leaves nothing
    saved = save(home, "2035-01-03T09:00:00+05:45", item["id"])
    calendar = publication_calendar(home / "oma", WEEK)
    assert calendar["planned_posts"] == [] and [entry["id"] for entry in calendar["publications"]] == [saved["id"]]
    with pytest.raises(PublicationError, match="A draft took"):
        save(home, "2035-01-03T09:00:00+05:45", item["id"], text="Another post entirely")
    with pytest.raises(PublicationError, match="A draft took"):
        planned_posts.remove_planned(home, "demo", item["id"], 2, "Late")


def owner(home, request, planned_id=None, action=None):
    return workspace.save(home / "oma", "demo", planned_id, action, request)


def test_the_team_lead_keeps_the_time_the_owner_chose(home):
    [item] = add(home, post("2035-01-03T09:00:00+05:45"))
    moved = owner(home, {"version": 1, "go_live_at": "2035-01-10T04:00:00Z"}, item["id"], "update")
    assert (moved["version"], moved["plan_at"]) == (2, "2035-01-09T04:00:00+00:00")  # past the window: the owner may
    for bad, status in (({"version": 1, "go_live_at": "2035-01-11T04:00:00Z"}, 409),
                        ({"version": 2, "go_live_at": "2034-01-11T04:00:00Z"}, 422), ({"version": 2}, 422),
                        ({"version": 2, "plan_at": "2035-01-02T04:00:00Z"}, 422)):
        with pytest.raises(WorkspaceError) as caught:
            owner(home, bad, item["id"], "update")
        assert caught.value.status == status
    with pytest.raises(PublicationError, match="The owner chose"):
        planned_posts.update_planned(home, "demo", item["id"], 2, {"go_live_at": "2035-01-03T09:00:00+05:45"})
    kept = planned_posts.update_planned(home, "demo", item["id"], 2, {"topic": "Pricing"})
    assert kept["owner_time"] and kept["go_live_at"] == "2035-01-10T09:45+05:45"


def test_the_owner_plans_a_post_on_any_day_and_removes_it(home):
    given = post("2035-01-15T04:00:00Z", topic="Launch recap")
    added = owner(home, given)
    assert (added["version"], added["plan_at"], added["topic"]) == (1, "2035-01-14T04:00:00+00:00", "Launch recap")
    assert list(shown(home)) == [added["id"]] and planned_posts.list_planned(home, "demo")["posts"][0]["owner_time"]
    for bad, status in ((given, 409), (post("2034-01-15T04:00:00Z"), 422), ({"platform": "x"}, 422), ([], 422)):
        with pytest.raises(WorkspaceError) as caught:
            owner(home, bad)  # sending the same post again plans it once
        assert caught.value.status == status
    owner(home, {"version": 1, "reason": "Too early"}, added["id"], "remove")
    listed = planned_posts.list_planned(home, "demo")
    assert listed["posts"] == [] and [entry["removed_reason"] for entry in listed["removed"]] == [
        "The owner removed it: Too early"]


def test_once_oma_makes_a_post_the_owner_can_only_move_or_remove_it(home):
    added = owner(home, post("2035-01-02T08:00:00+05:45"))
    changed = owner(home, {"version": 1, "topic": "Pricing"}, added["id"], "update")
    assert "topic: Pricing" in tick(home).body
    with pytest.raises(WorkspaceError, match="already making this post") as caught:
        owner(home, {"version": changed["version"], "topic": "Hiring"}, added["id"], "update")
    assert caught.value.status == 409
    moved = owner(home, {"version": 2, "go_live_at": "2035-01-02T10:00:00+05:45"}, added["id"], "update")
    owner(home, {"version": moved["version"]}, added["id"], "remove")
    with pytest.raises(PublicationError, match="The owner removed it"):
        save(home, "2035-01-02T10:00:00+05:45", added["id"])


def test_a_missed_post_leaves_the_calendar_and_is_planned_again_once_moved(home, clock):
    [item] = add(home, post("2035-01-02T08:00:00+05:45"))
    first = tick(home)
    clock.at = datetime(2035, 1, 2, 6, tzinfo=UTC)
    listed = planned_posts.list_planned(home, "demo")
    assert listed["posts"] == [] and [entry["status"] for entry in listed["missed"]] == ["missed"]
    assert shown(home) == {}
    planned_posts.update_planned(home, "demo", item["id"], 1, {"go_live_at": "2035-01-03T08:00:00+05:45"})
    again = tick(home)
    assert again.id != first.id and item["id"] in again.body


def test_only_the_team_lead_plans_from_the_command_line(home, bundle, monkeypatch, capsys):
    _home, _source, cli = bundle

    def run(profile, *argv, stdin=None):
        monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / profile if profile else home))
        monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps(stdin)))
        capsys.readouterr()
        code = cli(list(argv))
        out = capsys.readouterr()
        return code, json.loads(out.out) if code == 0 else out.err

    code, error = run(WRITER, "planned-posts")
    assert code == 1 and "team lead" in error
    code, listed = run(LEAD, "planned-posts")
    assert code == 0 and listed["window"] == {"from": "2035-01-01T09:00+05:45", "through": "2035-01-04T23:59:59+05:45",
                                              "days": 3}
    code, listed = run(LEAD, "planned-posts-add", "--revision", listed["revision"],
                       stdin=[post("2035-01-03T09:00:00+05:45")])
    planned_id = listed["posts"][0]["id"]
    assert code == 0
    code, changed = run(LEAD, "planned-posts-update", planned_id, "--version", "1", stdin={"topic": "Pricing"})
    assert code == 0 and changed["topic"] == "Pricing"
    code, listed = run(None, "planned-posts", "--campaign", "demo")
    assert code == 0 and listed["posts"][0]["version"] == 2
    code, removed = run(LEAD, "planned-posts-remove", planned_id, "--version", "2", "--reason", "Not needed")
    assert code == 0 and removed["status"] == "removed"


def test_the_workspace_server_saves_the_owners_changes(home):
    key, base = "a" * 64, "/workspace/campaigns/demo/planned-posts"
    server = WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", key)
    Thread(target=server.serve_forever, daemon=True).start()

    def send(path, body):
        conn = HTTPConnection("127.0.0.1", server.server_address[1], timeout=10)
        conn.request("POST", path, json.dumps(body), {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        response = conn.getresponse()
        return response.status, json.loads(response.read())

    try:
        status, added = send(base, post("2035-01-15T04:00:00Z"))
        assert status == 200 and list(shown(home)) == [added["id"]]
        status, changed = send(f"{base}/{added['id']}/update", {"version": 1, "topic": "Pricing"})
        assert status == 200 and (changed["version"], changed["topic"]) == (2, "Pricing")
        status, stale = send(f"{base}/{added['id']}/remove", {"version": 1})
        assert status == 409 and "Read it again" in stale["message"]
        assert send(f"{base}/{added['id']}/remove", {"version": 2})[0] == 200 and shown(home) == {}
        assert send(f"{base}/nope/update", {"version": 1})[0] == 404
        assert send("/workspace/campaigns/other/planned-posts", post("2035-01-15T04:00:00Z"))[0] == 404
    finally:
        server.shutdown()
        server.server_close()


def test_the_posts_of_one_approval_are_planned_together_with_time_to_read(daily, clock):
    # 10:00 is the owner's approval time. At 09:00 it is too close for a post with no content, so the next one counts.
    listed = planned_posts.list_planned(daily, "demo")
    assert listed["window"]["from"] == "2035-01-02T12:00+05:45" and listed["next_approval"] == "2035-01-01T10:00+05:45"
    with pytest.raises(PublicationError, match="too soon"):
        add(daily, post("2035-01-02T11:00:00+05:45"))
    noon, morning, later = add(daily, post("2035-01-02T12:00:00+05:45"), post("2035-01-03T11:00:00+05:45"),
                               post("2035-01-03T12:00:00+05:45"))
    assert {item["plan_at"] for item in (noon, morning)} == {"2035-01-01T10:00+05:45"}
    assert later["plan_at"] == "2035-01-02T10:00+05:45"
    assert tick(daily) is None
    clock.at = datetime(2035, 1, 1, 4, 15, tzinfo=UTC)  # 10:00: right after the day's approval
    card = tick(daily)
    assert noon["id"] in card.body and morning["id"] in card.body and later["id"] not in card.body
    assert "The owner approves these posts together at 2035-01-02T10:00+05:45" in card.body


def test_the_window_reaches_the_approval_after_next_when_the_owner_approves_weekly(daily):
    preferences.set_approvals(daily, ["mon", "10:00"])
    window = planned_posts.list_planned(daily, "demo")["window"]
    assert window["from"] == "2035-01-08T12:00+05:45" and window["through"].startswith("2035-01-15T23:59")


def test_a_new_approval_time_starts_posts_that_were_already_planned_in_time(daily, clock):
    add(daily, post("2035-01-03T12:00:00+05:45"))
    preferences.set_approvals(daily, ["8:00"])
    clock.at = datetime(2035, 1, 2, 2, 15, tzinfo=UTC)  # Tuesday 08:00, a day before the new time
    assert tick(daily)
