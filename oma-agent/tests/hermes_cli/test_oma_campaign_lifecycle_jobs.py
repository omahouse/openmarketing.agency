"""Pausing a campaign pauses its jobs, and its first start queues the play's kickoff tasks once."""

from datetime import UTC, datetime, timedelta
import json

from cron.extra_fire import RESTORE_KEY, queued
from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import instructions, kickoff
from hermes_cli.oma_campaigns.kickoff import AUTHOR
from hermes_cli.oma_campaigns.lifecycle import CAMPAIGN_PAUSED
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_campaigns.sync import sync_campaign
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

KICKOFF = [
    {"owner": "orchestrator", "task": "Collect the founder's voice samples and the first intake. Plan the first week."},
    {"owner": "demo__worker", "title": "Write the first posts", "task": "Write the first week's posts for approval."},
]


def install(bundle, capsys, **fields):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", **fields})
    assert main(["install", "demo"]) == 0
    sync_campaign(home, "demo")
    capsys.readouterr()
    return home, path, main


def native_jobs(home, agent="demo__orchestrator"):
    return json.loads((home / "profiles" / agent / "cron" / "jobs.json").read_text())["jobs"]


def role_job(home):
    return next(job for job in native_jobs(home) if job.get("oma_job_id") == "sample")


def kickoff_cards():
    with connect_closing(board="campaign-demo") as conn:
        return [task for task in kanban_db.list_tasks(conn, include_archived=True) if task.created_by == AUTHOR]


def test_pause_pauses_the_campaign_jobs_and_resume_restarts_only_those(bundle, capsys):
    home, _, main = install(bundle, capsys)
    assert main(["lifecycle", "demo", "resumed"]) == 0
    job = role_job(home)
    assert job["enabled"] is True and job["state"] == "scheduled"
    # A job the owner paused on its own stays paused through a campaign pause and resume.
    store = home / "profiles/demo__orchestrator/cron/jobs.json"
    jobs = native_jobs(home)
    jobs.append({**job, "id": "ownerpaused", "oma_job_id": None, "name": "Owner job", "enabled": False,
                 "state": "paused", "paused_reason": "Paused by the owner."})
    store.write_text(json.dumps({"jobs": jobs}))

    assert main(["lifecycle", "demo", "paused"]) == 0
    job = role_job(home)
    assert (job["enabled"], job["state"], job["paused_reason"]) == (False, "paused", CAMPAIGN_PAUSED)

    assert main(["lifecycle", "demo", "resumed"]) == 0
    job = role_job(home)
    assert job["enabled"] is True and job["state"] == "scheduled" and job["paused_reason"] is None
    owner = next(job for job in native_jobs(home) if job["id"] == "ownerpaused")
    assert owner["enabled"] is False and owner["paused_reason"] == "Paused by the owner."


def test_a_mode_change_while_paused_keeps_restored_jobs_paused(bundle, capsys):
    home, _, main = install(bundle, capsys)
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert main(["mode", "demo", "control"]) != 0  # a running campaign must stop first
    assert main(["lifecycle", "demo", "paused"]) == 0
    assert main(["mode", "demo", "control"]) == 0
    assert main(["mode", "demo", "approve"]) == 0
    assert role_job(home)["paused_reason"] == CAMPAIGN_PAUSED
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert role_job(home)["enabled"] is True


def test_first_start_queues_the_kickoff_once_before_the_role_jobs(bundle, capsys):
    home, path, main = install(bundle, capsys, kickoff=KICKOFF)
    assert kickoff_cards() == []
    assert main(["lifecycle", "demo", "resumed"]) == 0

    first, second = sorted(kickoff_cards(), key=lambda task: task.created_at)
    assert (first.assignee, first.title) == ("demo__orchestrator", "Collect the founder's voice samples and the first intake")
    assert first.body == KICKOFF[0]["task"] and first.status == "ready"
    assert (second.assignee, second.title, second.status) == ("demo__worker", "Write the first posts", "todo")
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.parent_ids(conn, second.id) == [first.id]
    assert read_mapping(path)["kickoff_queued_at"]
    # The kickoff is the first work: the role job keeps its real next run instead of a run-now.
    job = role_job(home)
    assert not queued(job) and RESTORE_KEY not in job
    assert datetime.fromisoformat(job["next_run_at"]) > datetime.now(UTC) + timedelta(hours=23)

    # A later stop and start, even after the cards were archived, queues nothing again.
    with connect_closing(board="campaign-demo") as conn:
        for task in kickoff_cards():
            kanban_db.archive_task(conn, task.id)
    assert main(["lifecycle", "demo", "paused"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert len(kickoff_cards()) == 2
    # A role job that hasn't run yet still waits for its slot after a restart.
    assert not queued(role_job(home))


def test_kickoff_tasks_wait_only_for_the_tasks_they_name(bundle, capsys):
    kickoff = [*KICKOFF,
               {"owner": "demo__worker", "title": "Capture the site", "task": "Capture the live site.", "after": []},
               {"owner": "orchestrator", "title": "Queue the first picks", "task": "Queue them.", "after": [1, 2]}]
    _, _, main = install(bundle, capsys, kickoff=kickoff)
    assert main(["lifecycle", "demo", "resumed"]) == 0
    cards = {task.title: task for task in kickoff_cards()}
    first, second = cards["Collect the founder's voice samples and the first intake"], cards["Write the first posts"]
    capture, picks = cards["Capture the site"], cards["Queue the first picks"]
    with connect_closing(board="campaign-demo") as conn:
        # Without `after` a task waits for the one before it; `after: []` starts at once beside the first task.
        assert kanban_db.parent_ids(conn, second.id) == [first.id]
        assert kanban_db.parent_ids(conn, capture.id) == [] and capture.status == "ready"
        assert sorted(kanban_db.parent_ids(conn, picks.id)) == sorted([first.id, second.id])


def test_first_tasks_wait_for_the_owners_instructions(bundle, capsys):
    """The owner writes them before the first start; the team has them before anyone begins."""
    first_tasks = [*KICKOFF, {"owner": "demo__worker", "title": "Capture the site", "task": "Capture it.", "after": []}]
    home, path, main = install(bundle, capsys, kickoff=first_tasks, integrations=["gmail"])
    instructions.save_text(home, "demo", "Write in British English.", instructions.saved_text(home, "demo")[1])
    atomic_config_write(path, {**read_mapping(path), "integrations": ["slack"]})  # so the plan is reviewed first
    assert main(["lifecycle", "demo", "resumed"]) == 0

    def lead(author):
        with connect_closing(board="campaign-demo") as conn:
            return next(task for task in kanban_db.list_tasks(conn, assignee="demo__orchestrator") if task.created_by == author)

    def waiting():
        """Each kickoff task that is still on the board, with the cards it waits for."""
        with connect_closing(board="campaign-demo") as conn:
            return {task.title: (task.status, set(kanban_db.parent_ids(conn, task.id))) for task in kickoff_cards()
                    if task.status != "archived"}

    review, words = lead("oma-plan-tools"), lead(instructions.AUTHOR)
    voice, posts = "Collect the founder's voice samples and the first intake", "Write the first posts"
    assert waiting()[voice] == waiting()["Capture the site"] == ("todo", {words.id})
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.parent_ids(conn, words.id) == [review.id], "the instructions go to the team of the reviewed plan"

    # The review may rewrite the first tasks; the new ones wait for the instructions too.
    config = {**read_mapping(path), "kickoff": [*first_tasks, {"owner": "demo__worker", "title": "Post in Slack", "task": "Post there.", "after": []}]}
    atomic_config_write(path, config)
    kickoff.replace_waiting(home, config)
    assert waiting()["Post in Slack"] == waiting()[voice] == ("todo", {review.id, words.id})
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.complete_task(conn, review.id, summary="Plan moved to Slack.")
        assert kanban_db.get_task(conn, words.id).status == "ready"
    assert {status for status, _ in waiting().values()} == {"todo"}
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.complete_task(conn, words.id, summary="Worker: British English.")
    assert {title for title, (status, _) in waiting().items() if status == "ready"} == {
        voice, "Capture the site", "Post in Slack"}
    assert waiting()[posts][0] == "todo", "it follows the first task"


def test_a_changed_role_job_keeps_its_last_run(bundle, capsys):
    from hermes_cli.oma_campaigns.role_jobs import _reconcile, role_job_definition

    home, _, _ = install(bundle, capsys, kickoff=KICKOFF)
    existing = {**role_job(home), "last_run_at": "2026-12-14T08:00:00+00:00", "last_status": "ok"}
    changed = role_job_definition({"id": "sample", "schedule": "1d", "prompt": "Review the new evidence."})
    (replacement,), removed = _reconcile([existing], {"sample": changed})
    assert removed == {existing["id"]} and replacement["prompt"] == "Review the new evidence."
    assert (replacement["last_run_at"], replacement["last_status"]) == ("2026-12-14T08:00:00+00:00", "ok")


def test_without_a_kickoff_the_first_start_runs_new_jobs_at_once(bundle, capsys):
    home, _, main = install(bundle, capsys)
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert kickoff_cards() == []
    assert queued(role_job(home))


def test_a_kickoff_owner_must_be_in_the_roster(bundle, capsys):
    _, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "kickoff": [*KICKOFF, {"owner": "scout", "task": "Listen."}]})
    assert main(["install", "demo"]) != 0
    assert "kickoff owner 'scout'" in capsys.readouterr().err


def test_resume_renders_the_role_souls_again_and_keeps_the_owners_jobs(bundle, capsys):
    home, _, main = install(bundle, capsys)
    soul = home / "profiles/demo__orchestrator/SOUL.md"
    current = soul.read_text()
    # A role made before an OMA update: its soul lacks the update's fixed sections.
    soul.write_text("I am the orchestrator, from an older OMA.\n")
    store = home / "profiles/demo__orchestrator/cron/jobs.json"
    jobs = native_jobs(home)
    jobs.append({**jobs[0], "id": "ownerjob", "oma_job_id": None, "name": "Owner job"})
    store.write_text(json.dumps({"jobs": jobs}))

    assert main(["lifecycle", "demo", "paused"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert soul.read_text() == current
    assert any(job["id"] == "ownerjob" for job in native_jobs(home))


def _authored(home):
    """The campaign's authored records, as OMA writes them before it creates the campaign."""
    return {path: path.read_bytes() for path in [home / "oma/campaigns/demo/config.yaml",
                                                 *sorted((home / "oma/agents").glob("demo__*/*"))]}


def test_delete_removes_the_campaign_folders_so_its_id_starts_clean(bundle, capsys):
    authored = _authored(bundle[0])
    home, _, main = install(bundle, capsys)
    saves = home / "oma/agents/demo__worker/saves"
    (saves / "draft.md").write_text("Last run's draft.\n")
    preview = home / "oma/previews/demo/landing/v1"
    preview.mkdir(parents=True)
    (preview / "index.html").write_text("<p>old</p>")
    staging = home / "oma/staging/demo.yaml"
    staging.parent.mkdir(parents=True)
    staging.write_text("id: demo\n")
    others = [home / "oma/agents/demo-two__worker", home / "oma/previews/demo-two", home / "profiles/demo-two__worker"]
    for other in others:
        other.mkdir(parents=True)

    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert main(["delete", "demo"]) != 0  # a running campaign must stop first
    assert "Pause campaign 'demo'" in capsys.readouterr().err
    assert saves.joinpath("draft.md").is_file() and (home / "profiles/demo__worker").is_dir()

    assert main(["lifecycle", "demo", "paused"]) == 0
    capsys.readouterr()
    assert main(["delete", "demo"]) == 0
    result = json.loads(capsys.readouterr().out)
    assert result["deleted"] is True and result["board_archived_to"]
    assert not list(home.glob("profiles/demo__*")) and not list(home.glob("oma/agents/demo__*"))
    assert not (home / "oma/campaigns/demo").exists() and not (home / "oma/previews/demo").exists()
    assert not staging.exists()
    assert all(other.is_dir() for other in others)
    assert kanban_db.read_board_metadata("campaign-demo")["archived"] is True
    assert list((home / "kanban/boards/_archived").glob("campaign-demo-*"))
    assert main(["delete", "demo"]) != 0  # nothing of it is left

    # OMA authors the campaign again under the same ID: it installs on a new board, with no old saves.
    for path, data in authored.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    home, _, main = install(bundle, capsys)
    assert not list(saves.iterdir())
    assert kanban_db.read_board_metadata("campaign-demo")["archived"] is False
    assert main(["status", "demo"]) == 0
    assert json.loads(capsys.readouterr().out)["state"] == "installed"
