"""Provision and inspect OMA campaigns from local records."""

import argparse
import json
import os
import sys
from pathlib import Path

from hermes_cli.oma_campaigns import owner_edits, owner_posts, owner_tasks
from hermes_cli.oma_campaigns.analytics import campaign_dir, list_analytics, save_observations
from hermes_cli.oma_campaigns.analytics_cron import analyst_profile, analytics_status
from hermes_cli.oma_campaigns.delete import delete_campaign
from hermes_cli.oma_campaigns.error_reports import guarded
from hermes_cli.oma_campaigns.install import configure, create, default_home, install, installed
from hermes_cli.oma_campaigns.integrations import brand_candidates
from hermes_cli.oma_campaigns.lifecycle import set_lifecycle, set_mode
from hermes_cli.oma_campaigns.tool_links import link, link_connected_tools, resume
from hermes_cli.oma_campaigns.waiting import answer, app_login, waiting
from hermes_cli.oma_campaigns.waiting import waiting
from hermes_cli.oma_campaigns.overview import overview
from hermes_cli.oma_campaigns.liaison import campaign_learnings, campaign_state, list_campaigns
from hermes_cli.oma_campaigns.collectors import collector_status, run_collectors, save_collector, try_collector
from hermes_cli.oma_campaigns.monitoring import move_to_gap, read_plan
from hermes_cli.oma_campaigns.plan_flow_notes import flow_notes
from hermes_cli.oma_campaigns.plan_review import plan_tools, save_plan
from hermes_cli.oma_campaigns.schema import KINDS, validate_record
from hermes_cli.oma_campaigns.skips import owner_skips, since_time
from hermes_cli.oma_campaigns.source import campaign_role_id, read_mapping
from hermes_constants import get_default_hermes_root, get_hermes_home


def _analytics_home(campaign_id: str, *, write: bool) -> Path:
    profile = get_hermes_home().resolve()
    home = get_default_hermes_root(home=profile).resolve()
    if not write and profile == home:
        return default_home()
    # The team lead reads results to learn from them; only the analyst writes them.
    if not write and profile == home / "profiles" / campaign_role_id(campaign_id, "orchestrator"):
        return home
    if (profile.name != campaign_role_id(campaign_id, "analyst") or profile.parent != home / "profiles"
            or not analyst_profile(profile)):
        raise ValueError("Use the installed Analyst profile for this campaign.")
    return home


def _plan_campaign(campaign_id: str | None) -> tuple[Path, str]:
    return _orchestrator_campaign(campaign_id, "Only the campaign's orchestrator reviews its plan.")


_LIAISON_COMMANDS = frozenset({
    "campaigns", "campaign-state", "campaign-learnings", "message", "message-reply", "messages",
})


def _liaison_caller() -> tuple[Path, str | None]:
    """The default agent (no campaign of its own) or a campaign's team lead; every other profile is refused."""
    profile = get_hermes_home().resolve()
    if profile == get_default_hermes_root(home=profile).resolve():
        return default_home(), None
    from .publications import _agent_campaign

    refusal = "Only the default agent and campaign team leads read or message other campaigns."
    try:
        home, own, agent_id = _agent_campaign()
    except ValueError:
        raise ValueError(refusal) from None
    if agent_id != campaign_role_id(own, "orchestrator"):
        raise ValueError(refusal)
    return home, own


def _liaison(args) -> dict:
    home, own = _liaison_caller()
    if args.command == "campaigns":
        return list_campaigns(home, own)
    if args.command == "campaign-state":
        return campaign_state(home, args.id)
    if args.command == "campaign-learnings":
        return campaign_learnings(home, args.id)
    from . import comms

    if args.command == "messages":
        return comms.messages(home, own, open_only=args.open)
    text = sys.stdin.read(comms.MAX_BODY + 1)
    if args.command == "message":
        return comms.send(home, own, args.id, args.kind, args.title, text)
    if own is None:
        raise ValueError("Only the team lead a question was sent to can answer it.")
    return comms.reply(home, own, args.message_id, text)


def _orchestrator_campaign(campaign_id: str | None, refusal: str) -> tuple[Path, str]:
    """The default profile names the campaign; a campaign profile must be that campaign's orchestrator."""
    profile = get_hermes_home().resolve()
    if profile == get_default_hermes_root(home=profile).resolve():
        if not campaign_id:
            raise ValueError("Name the campaign.")
        return default_home(), campaign_id
    from .publications import _agent_campaign

    home, own, agent_id = _agent_campaign()
    if campaign_id not in (None, own) or agent_id != campaign_role_id(own, "orchestrator"):
        raise ValueError(refusal)
    return home, own


def _activity(args) -> dict:
    from .watchers import remove_watcher, run_due, save_watcher, skip_watcher, try_watcher, wait_watcher, watcher_status

    home, campaign_id = _orchestrator_campaign(args.id, "Only the campaign's orchestrator manages its activity watchers.")
    actions = {
        "activity-watcher-save": lambda: save_watcher(home, campaign_id, args.tool, _stdin_code(), args.every),
        "activity-watcher-test": lambda: try_watcher(home, campaign_id, args.tool),
        "activity-watcher-skip": lambda: skip_watcher(home, campaign_id, args.tool, args.reason),
        "activity-watcher-wait": lambda: wait_watcher(home, campaign_id, args.tool, args.until, args.reason),
        "activity-watcher-remove": lambda: remove_watcher(home, campaign_id, args.tool),
        "activity-watchers": lambda: watcher_status(home, campaign_id),
        "activity-check": lambda: run_due(home, campaign_id, force=True) or {
            "campaign_id": campaign_id, "ran": [], "note": "No tested activity watchers yet."},
    }
    return actions[args.command]()


def _stdin_code() -> str:
    code = sys.stdin.read(20_001)
    if len(code) > 20_000:
        raise ValueError("Code exceeds 20,000 characters.")
    return code


def _analytics_lead(args) -> dict:
    """The team lead (or the default agent naming the campaign) asks for fresh data; the analyst revises the plan.

    The team lead never changes what is measured: it assigns that to the analyst on Kanban. The default agent's
    saved plan queues the analyst's cards; the analyst writes and tests the collectors in the task it is working.
    """
    if args.command == "analytics-refresh":
        from .analytics_cron import refresh_analytics

        return refresh_analytics(*_orchestrator_campaign(
            args.id, "Only the campaign's orchestrator asks for an analytics refresh."))
    return _save_monitoring_plan(*_plan_author(args.id))


def _plan_author(campaign_id: str) -> tuple[Path, str, bool]:
    """(home, campaign, by_analyst): the default agent naming the campaign, or that campaign's installed analyst."""
    profile = get_hermes_home().resolve()
    home = get_default_hermes_root(home=profile).resolve()
    if profile == home:
        return default_home(), campaign_id, False
    own = profile.name.partition("__")[0]
    if profile.parent == home / "profiles" and profile.name == campaign_role_id(own, "orchestrator"):
        raise ValueError("Assign analytics changes to the campaign's analyst on Kanban; the analyst revises the plan.")
    if (profile.name != campaign_role_id(campaign_id, "analyst") or profile.parent != home / "profiles"
            or not analyst_profile(profile)):
        raise ValueError("Only the campaign's analyst revises its analytics plan.")
    return home, campaign_id, True


def _save_monitoring_plan(home: Path, campaign_id: str, by_analyst: bool) -> dict:
    from . import monitoring

    limit = 64 * 1024
    payload = sys.stdin.read(limit + 1)
    if len(payload.encode("utf-8")) > limit:
        raise ValueError("The monitoring plan exceeds 64 KiB.")
    try:
        plan = json.loads(payload)
    except (ValueError, RecursionError):
        raise ValueError('Supply the plan as JSON on stdin: '
                         '{"summary": "...", "measures": [...], "gaps": [...]}.') from None
    ctx = monitoring.context(home, campaign_id)
    saved = monitoring.save_plan(home, campaign_id, monitoring.validate(plan, ctx), monitoring.context_digest(ctx))
    if by_analyst:
        # The analyst's own card covers the collectors; recording it keeps a later start from queuing them again.
        current = os.environ.get("HERMES_KANBAN_TASK")
        return {"campaign_id": campaign_id, "saved": True, "task_id": None,
                "plan": monitoring.mark_queued(home, campaign_id, saved, current) if current else saved,
                "note": "Plan saved. Write and test a collector for each new or changed measure in this task with "
                        "analytics-collector-save and analytics-collector-test."}
    try:
        # The key includes the new plan's created_at, so every revision gets its own pair of analyst cards.
        task_id = monitoring.queue_task(home, campaign_id, saved)
    except monitoring.MonitoringError as error:
        return {"campaign_id": campaign_id, "saved": True, "task_id": None, "plan": saved,
                "note": f"{error} The plan is saved; OMA queues the analyst's cards when the campaign starts."}
    return {"campaign_id": campaign_id, "saved": True, "task_id": task_id,
            "plan": monitoring.mark_queued(home, campaign_id, saved, task_id),
            "note": "The analyst was asked to write and test a collector for each measure."}


def _instructions(args) -> dict:
    """The team lead reads the owner's instructions, edits its teammates' SOULs, and records the version applied."""
    from . import instructions

    if args.command == "soul-save":
        home, campaign_id = _orchestrator_campaign(
            args.agent_id.partition("__")[0], "Only a campaign's team lead edits its teammates' SOULs.")
        return instructions.save_soul(home, campaign_id, args.agent_id, args.version, args.revision,
                                      sys.stdin.read(32 * 1024 + 1))
    home, campaign_id = _orchestrator_campaign(args.id, "Only the campaign's team lead applies its owner's instructions.")
    if args.command == "instructions":
        return instructions.lead_view(home, campaign_id)
    return instructions.mark_applied(home, campaign_id, args.version, args.summary)


def _add_plan_commands(commands) -> None:
    """The team lead's commands for the campaign's plan, its planned posts and the owner's instructions."""
    from . import planned_posts

    planned_posts.add_commands(commands)
    commands.add_parser("plan-tools", help="Read the campaign's tools, what changed since its plan was reviewed, "
                        "and the plan").add_argument("id", nargs="?")
    plan_save = commands.add_parser("plan-save", help="Save the revised goals, plan and flow from stdin "
                                    "({\"goals\": [...], \"plans\": [...], \"flow\": {...}} or {})")
    plan_save.add_argument("id", nargs="?")
    plan_save.add_argument("--reviewed", required=True, help="tools_digest from plan-tools")
    plan_save.add_argument("--revision", required=True, help="plans_revision from plan-tools")
    plan_save.add_argument("--reason", help="What changed in the goals or plan, and the evidence for it")
    plan_save.add_argument("--results-through", help="results_through from plan-tools, once you learned from the "
                           "results up to it")
    skips = commands.add_parser("skips", help="Team lead: the drafts the owner skipped and why, newest first, with how "
                                "often each reason came back")
    skips.add_argument("id", nargs="?")
    skips.add_argument("--since", help="Only skips after this time (the one the learn step gives)")
    commands.add_parser("instructions", help="Team lead: read the owner's instructions, the version waiting to be "
                        "applied, and each teammate's SOUL with its revision").add_argument("id", nargs="?")
    soul_save = commands.add_parser("soul-save", help="Team lead: save a teammate's whole edited SOUL from stdin for the "
                                    "pending version and bring it to the teammate's profile")
    soul_save.add_argument("agent_id", help="A teammate on your own campaign")
    soul_save.add_argument("--version", type=int, required=True, help="pending.version from instructions")
    soul_save.add_argument("--revision", required=True, help="The teammate's soul_revision from instructions")
    applied = commands.add_parser("instructions-applied", help="Team lead: record that your teammates' SOULs now follow "
                                  "the pending version of the owner's instructions")
    applied.add_argument("id", nargs="?")
    applied.add_argument("--version", type=int, required=True, help="pending.version from instructions")
    applied.add_argument("--summary", required=True, help="What you changed, per teammate, in a sentence or two")


def _quota(args) -> dict:
    """The default agent names the campaign; a campaign agent reads its own campaign's quota."""
    from .quota import campaign_quota

    profile = get_hermes_home().resolve()
    if profile == get_default_hermes_root(home=profile).resolve():
        if not args.id:
            raise ValueError("Name the campaign.")
        return campaign_quota(default_home(), args.id, deliverable=args.deliverable)
    from .publications import _agent_campaign

    home, own, _agent_id = _agent_campaign()
    if args.id not in (None, own):
        raise ValueError("A campaign agent reads only its own campaign's quota.")
    return campaign_quota(home, own, deliverable=args.deliverable)


def _planned_posts(args) -> dict:
    from . import planned_posts

    return planned_posts.run_command(*_orchestrator_campaign(
        args.campaign, "Only the campaign's team lead plans its posts."), args)


def _play_numbers_save(_args) -> dict:
    """A campaign agent saves the numbers its play made (a weekly check) for the campaign's dashboard."""
    from . import monitoring
    from .publications import _agent_campaign

    home, campaign_id, agent_id = _agent_campaign()
    payload = sys.stdin.read(256 * 1024 + 1)
    if len(payload.encode("utf-8")) > 256 * 1024:
        raise ValueError("The rows exceed 256 KiB.")
    try:
        rows = json.loads(payload)
    except (ValueError, RecursionError):
        raise ValueError("Supply the rows as a JSON array on stdin.") from None
    return monitoring.save_play_numbers(home, campaign_id, agent_id, rows)


def _workspace_tools(args) -> dict:
    """Any of a campaign's agents reads the tools connected elsewhere for its own campaign; the default agent names one."""
    from .workspace_tools import view

    profile = get_hermes_home().resolve()
    if profile == get_default_hermes_root(home=profile).resolve():
        if not args.id:
            raise ValueError("Name the campaign.")
        home, campaign_id = default_home(), args.id
    else:
        from .publications import _agent_campaign

        home, campaign_id, _agent = _agent_campaign()
        if args.id not in (None, campaign_id):
            raise ValueError("A campaign's agents read the workspace tools for their own campaign only.")
    return view(home, campaign_id, args.tool)


# Commands whose caller (and campaign) comes from the active profile rather than the default home.
_CALLER_COMMANDS = {**dict.fromkeys(_LIAISON_COMMANDS, _liaison),
                    "play-numbers-save": _play_numbers_save,
                    "workspace-tools": _workspace_tools,
                    **dict.fromkeys(("analytics-plan-save", "analytics-refresh"), _analytics_lead),
                    **dict.fromkeys(("instructions", "soul-save", "instructions-applied"), _instructions),
                    **dict.fromkeys(("planned-posts", "planned-posts-add", "planned-posts-update",
                                     "planned-posts-remove"), _planned_posts),
                    "quota": _quota}


def _answer(home: Path, args) -> dict:
    """Only a chat with the default agent carries the owner's answer; a card's run or a schedule has no owner in it."""
    actor = owner_posts.owner_chat_actor()
    return answer(home, args.id, args.task_id, args.question_id, sys.stdin.read(16 * 1024), actor)


def _save_analytics(home: Path, campaign_id: str) -> dict:
    limit = 256 * 1024
    payload = sys.stdin.read(limit + 1)
    if len(payload.encode("utf-8")) > limit:
        raise ValueError("Analytics input exceeds 256 KiB.")
    try:
        rows = json.loads(payload)
    except (ValueError, RecursionError) as exc:
        raise ValueError("Supply a JSON array of analytics observations on stdin.") from exc
    if not isinstance(rows, list) or not 1 <= len(rows) <= 100 or any(not isinstance(row, dict) for row in rows):
        raise ValueError("Supply 1–100 analytics observations on stdin.")
    if any(row.get("source") == "oma-publications" for row in rows):
        raise ValueError("OMA publication counts are managed locally, not written by the Analyst.")
    if any(row.get("source") == "oma-play" for row in rows):
        raise ValueError("The play's own numbers are saved by its agents with play-numbers-save, not by the Analyst.")
    return {"campaign_id": campaign_id, "saved": save_observations(home, campaign_id, rows)}


def _save_work(args) -> dict:
    """A campaign agent records what it did in one of its play's Results sections."""
    from .publications import _agent_campaign
    from .work_done import save_work

    home, _own, agent_id = _agent_campaign()
    limit = 1024 * 1024
    payload = sys.stdin.read(limit + 1)
    if len(payload.encode("utf-8")) > limit:
        raise ValueError("The work exceeds 1 MiB.")
    try:
        data = json.loads(payload)
    except (ValueError, RecursionError):
        raise ValueError('Supply {"records": [...], "facts": {...}, "status": {...}} as JSON on stdin.') from None
    return save_work(home, args.id, agent_id, args.section, data)


def _create(home, args) -> dict:
    result = create(home, args.path)
    # Tools Composio already connects are linked now, so the reply names only the ones still to connect.
    login = app_login(home, read_mapping(home / "oma" / "campaigns" / result["id"] / "config.yaml"))
    return {**result, "tools": link_connected_tools(home, result["id"]), **({"app_login": login} if login else {})}


def _app_login(args) -> int:
    """Any OMA agent: read the saved app sign-ins, keep a check's result, or run a program signed in."""
    from . import app_logins

    home = get_default_hermes_root(home=get_hermes_home().resolve())
    if args.action == "run":
        argv = args.program[1:] if args.program[:1] == ["--"] else args.program
        return app_logins.run(home, args.url, argv)
    if args.action == "checked":
        result = app_logins.record_check(home, args.url, args.state, args.note)
    else:
        result = {"logins": app_logins.list_logins(home), "no_sign_in_needed": app_logins.open_apps(home)}
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0


def _directory_browser(home, args):
    from .directory_live import real_browser, set_real_browser

    if args.state == "status":
        return {"campaign_id": args.id, "real_browser": real_browser(home, args.id)}
    return set_real_browser(home, args.id, args.state == "on")


def _search_properties(home, args):
    from .search_properties import check

    return check(home, args.hosts)


def _mode(home, args):
    chosen = {name: getattr(args, name) for name in ("replies", "captcha_directories", "badge_directories")}
    return set_mode(home, args.id, args.mode, {name: value for name, value in chosen.items() if value})


def _replies(home, args):
    from .publications import set_reply_approval

    return set_reply_approval(home, args.id, args.value)


def _captcha_directories(home, args):
    from .publications import set_captcha_directories

    return set_captcha_directories(home, args.id, args.value)


def _badge_directories(home, args):
    from .publications import set_badge_directories

    return set_badge_directories(home, args.id, args.value)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="List installed or incomplete campaigns")
    commands.add_parser("status", help="Inspect a saved campaign and its provisioning status").add_argument("id")
    commands.add_parser("configure", help="Fill missing routing metadata for a verified installed campaign").add_argument("id")
    commands.add_parser("create", help="Create a paused campaign with its team and Kanban board").add_argument("path", type=Path)
    commands.add_parser("install", help="Provision a legacy saved campaign definition without starting it").add_argument("id")
    commands.add_parser("delete", help="Delete a paused campaign: its role profiles, records, saves, previews and "
                                       "draft; its board is archived").add_argument("id")
    commands.add_parser("integrations", help="List brand-derived candidate integrations")
    search = commands.add_parser("search-properties", help="Default agent: which connected Search Console and Bing "
                                 "Webmaster properties cover the brand's hosts, read-only through Composio; saves the "
                                 "check and each covering property's top queries under research/search/")
    search.add_argument("hosts", nargs="+", help="Every host the brand publishes on, such as www.example.com "
                        "docs.example.com")
    added = commands.add_parser("directory-add",
                                help="Add a directory that is not in the catalog, or one it left out, so OMA can list there")
    added.add_argument("url", help="The directory's https:// address")
    added.add_argument("--name", help="The directory's name")
    added.add_argument("--submit-url", help="Its submit page, when that is not the address above")
    added.add_argument("--notes", help="One line on what the free listing needs, such as a badge or an account")
    added.add_argument("--dr", type=int, help="Its Domain Rating (0-100), when a source gives it")
    added.add_argument("--cost", choices=("free", "free_with_badge", "unknown"), default="unknown",
                       help="free (no badge), free_with_badge, or unknown until its live page is checked")
    directories = commands.add_parser("directories", help="Find directory candidates in the catalog and the added "
                                                         "directories: free without a badge first, then by Domain Rating")
    directories.add_argument("query", nargs="?", default="")
    directories.add_argument("--niche")
    directories.add_argument("--automated", action="store_true", help="Show directories with supported automatic submission")
    directories.add_argument("--include-social-sign-in", action="store_true",
                             help="Also show directories that sign in only with an outside account (skipped by default)")
    directories.add_argument("--min-dr", type=int, help="Leave out directories below this Domain Rating")
    directories.add_argument("--limit", type=int, default=20)
    submit = commands.add_parser("directory-submit", help="Queue an approved directory listing from the publisher task")
    submit.add_argument("publication_id")
    submit.add_argument("revision", type=int)
    commands.add_parser("directory-status", help="Read a listing attempt from its campaign profile").add_argument("publication_id")
    launch_boards = commands.add_parser("launches", help="List the free product launch boards OMA launches on")
    launch_boards.add_argument("--no-person", action="store_true",
                               help="Leave out boards where a person has a one-time step")
    launch_submit = commands.add_parser("launch-submit", help="Book an approved product launch from the publisher task")
    launch_submit.add_argument("publication_id")
    launch_submit.add_argument("revision", type=int)
    commands.add_parser("launch-status", help="Read a product launch from its campaign profile").add_argument("publication_id")
    commands.add_parser("launch-list", help="List a campaign's launches and their launch pages").add_argument(
        "id", nargs="?", help="Campaign ID; from a campaign profile, its own campaign")
    commands.add_parser("directory-list", help="List a campaign's directory listings with their stage and links").add_argument(
        "id", nargs="?", help="Campaign ID; from a campaign profile, its own campaign")
    web_account = commands.add_parser("directory-account",
                                      help="Get the publisher's account for a catalog directory or browser launch board, "
                                           "creating its password once")
    web_account.add_argument("directory_id")
    web_account.add_argument("email", help="The connected Gmail address used for the listing")
    web_account.add_argument("--mark", choices=("registered", "confirmed", "reset"),
                             help="Record that the account was registered, its email confirmed, or its password reset")
    existing = commands.add_parser("directory-existing",
                                   help="Check where the product is already listed, before drafting any directory")
    existing.add_argument("action", choices=("check", "record", "skip", "badge", "reviewed", "list"))
    existing.add_argument("directory_ids", nargs="*", help="Catalog directory IDs")
    existing.add_argument("--listed", choices=("yes", "no"), help="record: whether the directory lists the product")
    existing.add_argument("--url", help="record: the existing listing's public link")
    existing.add_argument("--inbox", help="check: the listing inbox, for directories that look up by maker email")
    existing.add_argument("--outcome", choices=("accurate", "updated", "needs_person"),
                          help="reviewed: what the check of an existing listing found")
    existing.add_argument("--reason", choices=("paid", "sign_in", "broken", "captcha", "not_a_fit", "same_site"),
                          help="skip: paid-only listing, sign-in only with an outside account, a broken form, entry "
                               "rules the product doesn't meet, or the same site as another directory; list: only these skips")
    existing.add_argument("--detail", help="skip: what the directory showed, such as its price; badge: the badge "
                                           "rule its free listing has, in one line")
    imap = commands.add_parser("directory-imap",
                               help="Save IMAP access for a listing inbox that is not on Gmail (JSON on stdin)")
    imap.add_argument("email")
    web_inbox = commands.add_parser("directory-inbox",
                                    help="Read a catalog directory's confirmation link or one-time code from Gmail")
    web_inbox.add_argument("directory_id")
    web_inbox.add_argument("email")
    web_inbox.add_argument("--since", type=int, required=True, help="Unix time the sign-up or submission started")
    commands.add_parser("captcha", help="Find and clear the human checks on a page in this role's browser "
                        "(scan | solve [--url TEXT] | doctor); prints a JSON report ending with what to do next",
                        add_help=False).add_argument("solver_args", nargs=argparse.REMAINDER)
    chrome = commands.add_parser("directory-browser",
                                 help="Let the campaign's publisher browse with your Chrome sign-ins (on), or not (off)")
    chrome.add_argument("id")
    chrome.add_argument("state", choices=("on", "off", "status"))
    launch_key = commands.add_parser("launch-saas-page-key",
                                     help="Publisher: save the SaaS Page Agent API key it created, from standard input")
    launch_key.add_argument("email", help="The connected Gmail address the key was created with")
    launch_key.add_argument("--check", action="store_true", help="Only say whether a key is saved for this address")
    saas_page_key = commands.add_parser("directory-saas-page-key", help="Store the operator-created SaaS Page API key from standard input")
    saas_page_key.add_argument("email", help="The connected Gmail address used to create the SaaS Page key")
    commands.add_parser("analytics-status", help="Read campaign analytics refresh status").add_argument("id")
    commands.add_parser("analytics-save", help="Save observed analytics from a JSON array on stdin").add_argument("id")
    commands.add_parser("play-numbers-save", help="Campaign agent: save the numbers your play made (its "
                        "kpis.from_play metrics, source oma-play) from a JSON array on stdin")
    read = commands.add_parser("analytics-read", help="Read saved campaign observations without calling providers")
    read.add_argument("id")
    for flag in ("source", "account", "metric", "start", "end", "breakdown"):
        read.add_argument(f"--{flag}")
    read.add_argument("--before", type=int)
    read.add_argument("--limit", type=int, default=50)
    commands.add_parser("analytics-plan", help="Read the campaign's saved monitoring plan").add_argument("id")
    commands.add_parser("analytics-plan-save", help="Analyst: save the whole revised monitoring plan from stdin "
                        "({\"summary\": ..., \"measures\": [...], \"gaps\": [...]}); from the default profile it also "
                        "queues the analyst's collector cards").add_argument("id")
    commands.add_parser("analytics-refresh", help="Orchestrator: refresh the campaign's analytics now, or queue the "
                        "analyst").add_argument("id")
    plan_gap = commands.add_parser("analytics-plan-gap", help="Move a planned measure its source can't give to the plan's gaps")
    plan_gap.add_argument("id")
    plan_gap.add_argument("measure")
    plan_gap.add_argument("--reason", required=True, help="What is missing, and what would make it measurable")
    for verb, text in (("analytics-collector-save", "Save a measure's collector code from stdin"),
                       ("analytics-collector-test", "Run a measure's collector and check its rows without saving them")):
        collector = commands.add_parser(verb, help=text)
        collector.add_argument("id")
        collector.add_argument("measure")
    commands.add_parser("analytics-collectors", help="List the campaign's collectors and their test status").add_argument("id")
    commands.add_parser("analytics-collect", help="Run the tested collectors and save their rows").add_argument("id")
    for verb, text in (("activity-watcher-save", "Save a connected tool's activity watcher code from stdin"),
                       ("activity-watcher-test", "Replay, quiet-run and format-check a tool's activity watcher"),
                       ("activity-watcher-skip", "Record that a connected tool has no activity to watch"),
                       ("activity-watcher-wait", "Record that a tool's provider is out until a reset time"),
                       ("activity-watcher-remove", "Remove a tool's activity watcher")):
        watcher = commands.add_parser(verb, help=text)
        watcher.add_argument("id")
        watcher.add_argument("tool")
        if verb == "activity-watcher-save":
            watcher.add_argument("--every", type=int, help="Minutes between checks (5-60, default 10)")
        if verb == "activity-watcher-skip":
            watcher.add_argument("--reason", required=True, help="Why the tool has nothing to watch")
        if verb == "activity-watcher-wait":
            watcher.add_argument("--until", required=True, help="When the provider resets (ISO 8601 with a UTC offset)")
            watcher.add_argument("--reason", required=True, help="What ran out, such as the daily API quota")
    commands.add_parser("activity-watchers", help="List the campaign's activity watchers and their state").add_argument("id")
    commands.add_parser("activity-check", help="Run the campaign's tested activity watchers now").add_argument("id")
    breakdown = commands.add_parser("analytics-breakdown", help="Read a saved campaign analytics breakdown")
    breakdown.add_argument("id")
    breakdown.add_argument("source")
    breakdown.add_argument("breakdown")
    breakdown.add_argument("--metric")
    breakdown.add_argument("--before", type=int)
    breakdown.add_argument("--limit", type=int, default=50)
    commands.add_parser("link-tools", help="Link the tools Composio connects now and bring them to the campaign's "
                        "roles (the chat's Check again)").add_argument("id")
    elsewhere = commands.add_parser("workspace-tools", help="Campaign agent: the tools another campaign or OMA "
                                    "connects that your campaign doesn't, with the account and where each is used")
    elsewhere.add_argument("id", nargs="?")
    elsewhere.add_argument("--tool", action="append", help="Only this tool id (repeat for more)")
    commands.add_parser("waiting", help="What the campaign waits for from its owner: drafts to approve, "
                        "steps the owner does by hand (late ones marked late) and cards that ask the owner something").add_argument("id")
    answers = commands.add_parser("answer", help="Default agent: record what the owner answered in this chat to one "
                                  "question from waiting, as text on stdin, and continue its task")
    answers.add_argument("id")
    answers.add_argument("task_id")
    answers.add_argument("question_id", type=int, help="The question_id that waiting shows for the task")
    owner_posts.add_command(commands)
    owner_tasks.add_command(commands)
    owner_edits.add_commands(commands)
    commands.add_parser("overview", help="Every campaign at a glance: what it waits for from its owner, what its "
                        "team is doing and has just done, and its publications by status")
    lifecycle = commands.add_parser("lifecycle", help="Pause or resume an installed campaign")
    lifecycle.add_argument("id")
    lifecycle.add_argument("state", choices=("paused", "resumed"))
    mode = commands.add_parser("mode", help="Change the automation policy of a stopped campaign")
    mode.add_argument("id")
    mode.add_argument("mode", choices=("yolo", "approve", "control"))
    for option, values in (("replies", ("approve", "auto")), ("captcha-directories", ("skip", "ask")),
                           ("badge-directories", ("github", "owner", "skip"))):
        mode.add_argument(f"--{option}", choices=values, help=f"Save this choice with the mode; see the {option} command")
    _add_plan_commands(commands)
    commands.add_parser("campaigns", help="Default agent or team lead: list the installed campaigns, their goals, "
                        "and when their learnings last changed")
    commands.add_parser("campaign-state", help="Default agent or team lead: read a campaign's lifecycle, goals, "
                        "plan, tools, and what its team did, is doing and will do next (from its board, "
                        "publications and schedules)").add_argument("id")
    commands.add_parser("campaign-learnings", help="Default agent or team lead: read a campaign's "
                        "learnings.md").add_argument("id")
    message = commands.add_parser("message", help="Default agent or team lead: ask or tell another campaign's team "
                                  "lead something; the message text comes from stdin")
    message.add_argument("id", help="The campaign to message")
    message.add_argument("--kind", choices=("ask", "share"), required=True,
                         help="ask: a question that needs a reply; share: information that needs none")
    message.add_argument("--title", required=True, help="One line saying what the message is about")
    commands.add_parser("message-reply", help="Team lead: answer a question sent to your campaign; the reply comes "
                        "from stdin").add_argument("message_id")
    commands.add_parser("messages", help="Default agent or team lead: your sent and received messages and their "
                        "replies").add_argument("--open", action="store_true", help="Only questions still waiting")
    replies = commands.add_parser("replies", help="In approve mode, approve each reply (default) or send replies "
                                  "automatically once saved")
    replies.add_argument("id")
    replies.add_argument("value", choices=("approve", "auto"))
    captcha = commands.add_parser("captcha-directories",
                                  help="Skip directories with a CAPTCHA (default), or ask a person to clear each one")
    captcha.add_argument("id")
    captcha.add_argument("value", choices=("skip", "ask"))
    badges = commands.add_parser("badge-directories",
                                 help="Directories that list for free only with their badge on the site: OMA adds the "
                                      "badges through GitHub, the owner adds them, or OMA leaves them out")
    badges.add_argument("id")
    badges.add_argument("value", choices=("github", "owner", "skip"))
    commands.add_parser("refresh-skills", help="Default agent: bring each role's copies of OMA skills up to the "
                        "bundle after a skill there changed").add_argument("id", nargs="?",
                                                                         help="One campaign; all when left out")
    spend_record = commands.add_parser("spend-record", help="Campaign agent: add a paid tool call to the campaign's "
                                       "spend ledger, then read the totals")
    spend_record.add_argument("tool", help="The paid tool, such as GETANYAPI_FACEBOOK_SEARCH_POSTS")
    spend_record.add_argument("cost_usd", help="What the call cost in US dollars, such as 0.0012")
    spend_record.add_argument("--key", help="The call's idempotency key, so a retry is counted once")
    spend_record.add_argument("--note", help="One line on what the call read")
    work_save = commands.add_parser("work-save", help="Campaign agent: save your work for one Results section that "
                                    "the campaign's play declares, as JSON on stdin: {\"records\": [{\"id\", "
                                    "\"title\", \"detail\", \"stage\", \"at\", \"effect\": {\"tone\", "
                                    "\"text\"}}], \"facts\": {\"<fact id>\": number}, \"status\": {\"tone\", "
                                    "\"text\"}}, each part optional")
    work_save.add_argument("id", help="Your campaign's ID")
    work_save.add_argument("section", help="The section's id from the play's results.work")
    quota = commands.add_parser("quota", help="The play's pace for each kind of work: drafts waiting for the owner, "
                                "the ones approved in the pace window, free slots, and when the next slot frees")
    quota.add_argument("id", nargs="?", help="Campaign ID; from a campaign profile, its own campaign")
    quota.add_argument("--deliverable", help="Only the pace of this play deliverable, such as article")
    spend = commands.add_parser("spend", help="Paid tool calls today, this month (UTC) and since the campaign began")
    spend.add_argument("id", nargs="?", help="Campaign ID; from a campaign profile, its own campaign")
    spend.add_argument("--tool", action="append", help="Count only this tool; repeat for more")
    login = commands.add_parser("app-login", help="The test account saved for the product: list it, keep a sign-in "
                                                 "check, or run a program that signs in with it").add_subparsers(
        dest="action", required=True)
    login.add_parser("list", help="The saved sign-ins and whether they work; never a password")
    checked = login.add_parser("checked", help="Keep what happened when you signed in")
    checked.add_argument("url")
    checked.add_argument("state", choices=("works", "failed"))
    checked.add_argument("--note", default="", help="What the page showed, in one plain sentence")
    signed_in = login.add_parser("run", help="Run a program with APP_EMAIL, APP_USERNAME and APP_PASSWORD set for it "
                                             "alone; its output shows the password masked")
    signed_in.add_argument("url")
    signed_in.add_argument("program", nargs=argparse.REMAINDER)
    validate = commands.add_parser("validate", help="Check an OMA YAML record without applying it")
    validate.add_argument("kind", choices=KINDS)
    validate.add_argument("path", type=Path)

    handlers = {
        "list": lambda home, args: installed(home),
        "status": lambda home, args: installed(home, args.id)[0],
        "configure": lambda home, args: configure(home, args.id),
        "create": _create,
        "install": lambda home, args: install(home, args.id),
        "delete": lambda home, args: delete_campaign(home, args.id),
        "integrations": lambda home, args: brand_candidates(home),
        "search-properties": _search_properties,
        "analytics-status": lambda home, args: analytics_status(home, args.id),
        "analytics-save": lambda home, args: _save_analytics(home, args.id),
        "analytics-read": lambda home, args: list_analytics(
            home, args.id, source=args.source, account=args.account, metric=args.metric, start=args.start,
            end=args.end, breakdown=args.breakdown, before=args.before, limit=args.limit),
        "analytics-breakdown": lambda home, args: list_analytics(
            home, args.id, source=args.source, breakdown=args.breakdown, metric=args.metric,
            before=args.before, limit=args.limit),
        "analytics-collector-save": lambda home, args: save_collector(home, args.id, args.measure, _stdin_code()),
        "analytics-collector-test": lambda home, args: try_collector(home, get_hermes_home().resolve(), args.id, args.measure),
        "analytics-collectors": lambda home, args: collector_status(home, args.id),
        "analytics-collect": lambda home, args: run_collectors(home, get_hermes_home().resolve(), args.id) or {
            "campaign_id": args.id, "results": [], "note": "No tested collectors yet."},
        "analytics-plan-gap": lambda home, args: move_to_gap(home, args.id, args.measure, args.reason),
        "analytics-plan": lambda home, args: read_plan(home, args.id) or {
            "campaign_id": args.id, "plan": None, "note": "No monitoring plan is saved yet; collect what the goals ask for."},
        "link-tools": lambda home, args: link(home, args.id),
        "waiting": lambda home, args: waiting(home, args.id),
        "answer": _answer,
        "posts": owner_posts.run_command,
        "post": owner_posts.run_command,
        "task": owner_tasks.run_command,
        "show": owner_edits.run_command,
        "change": owner_edits.run_command,
        "overview": lambda home, args: overview(home),
        "lifecycle": lambda home, args: resume(home, args.id) if args.state == "resumed" else set_lifecycle(home, args.id, args.state),
        "mode": _mode,
        "replies": _replies,
        "captcha-directories": _captcha_directories,
        "badge-directories": _badge_directories,
        "directory-browser": _directory_browser,
    }
    args = parser.parse_args(argv)
    if args.command == "captcha":
        from .captcha import run as run_captcha

        return run_captcha(args.solver_args)
    try:
        if args.command == "validate":
            record = read_mapping(args.path)
            validate_record(args.kind, record, args.path)
            _check_reserved_skills(args.kind, record)
            notes = flow_notes(get_default_hermes_root(home=get_hermes_home().resolve()), record) if args.kind == "campaign" else []
            print(json.dumps({"kind": args.kind, "valid": True, **({"flow_notes": notes} if notes else {})}))
            return 0
        if args.command == "directory-add":
            from .directory_catalog import add_directory

            print(json.dumps({"directory": add_directory(args.url, name=args.name, submission_url=args.submit_url,
                                                         notes=args.notes, domain_rating=args.dr,
                                                         cost=args.cost)}, indent=2))
            return 0
        if args.command == "directories":
            from .directory_catalog import match_directories

            matches = match_directories(args.query, niche=args.niche, limit=args.limit, automated_only=args.automated,
                                        min_dr=args.min_dr,
                                        skip_social_sign_in=not args.include_social_sign_in)
            print(json.dumps({"directories": matches}, indent=2))
            return 0
        if args.command == "launches":
            from .launch_catalog import match_launches, own_campaign_boards

            print(json.dumps({"launches": match_launches(no_person=args.no_person),
                              "own_campaigns": own_campaign_boards()}, indent=2))
            return 0
        if args.command in {"launch-list", "directory-list"}:
            from .launches import campaign_launches, campaign_listings
            from .publications import _agent_campaign

            if args.id is None:
                home, campaign_id, _agent = _agent_campaign()
            else:
                home, campaign_id = default_home(), args.id
            if args.command == "launch-list":
                output = {"campaign_id": campaign_id, "launches": campaign_launches(home, campaign_id)}
            else:
                from .publications import campaign_badge_route

                # shortlist.py reads the badge route from here, so the program, not the model, follows the choice.
                output = {"campaign_id": campaign_id, "listings": campaign_listings(home, campaign_id),
                          "badges": campaign_badge_route(home, campaign_id)}
            print(json.dumps(output, indent=2))
            return 0
        if args.command == "directory-saas-page-key":
            from .directory_provider import DirectoryGmail
            from .directory_saaspage import save_api_key

            home = default_home()
            email = args.email.lower()
            DirectoryGmail(home).mailbox(email)
            save_api_key(home, sys.stdin.read(513).strip(), email)
            print(json.dumps({"platform": "saas-page", "configured": True}))
            return 0
        if args.command == "launch-saas-page-key":
            from .directory_provider import DirectoryGmail, DirectoryProviderError
            from .directory_saaspage import SaasPageProvider, save_api_key
            from .publications import _agent_campaign, _campaign, _publisher

            home, campaign_id, agent_id = _agent_campaign()
            _, config = _campaign(home, campaign_id)
            if agent_id != _publisher(home, config)[0]:
                raise ValueError("Only the campaign publisher saves the SaaS Page key.")
            email = args.email.lower()
            if args.check:
                try:
                    SaasPageProvider(home)._headers(email)
                    saved = True
                except DirectoryProviderError:
                    saved = False
                print(json.dumps({"platform": "saas-page", "email": email, "configured": saved}))
                return 0
            DirectoryGmail(home).mailbox(email)
            save_api_key(home, sys.stdin.read(513).strip(), email)
            print(json.dumps({"platform": "saas-page", "email": email, "configured": True}))
            return 0
        if args.command == "directory-imap":
            from .directory_web import save_imap

            try:
                settings = json.loads(sys.stdin.read(4096))
            except ValueError:
                raise ValueError("Supply JSON with host, optional port, username and password on stdin.") from None
            print(json.dumps(save_imap(default_home(), args.email, settings)))
            return 0
        if args.command == "directory-existing":
            from . import directory_existing
            from .publications import _agent_campaign

            home, campaign_id, _agent = _agent_campaign()
            if args.action == "check":
                result = directory_existing.check(home, campaign_id, args.directory_ids, inbox=args.inbox)
            elif args.action == "list":
                directory_existing.sync_submitted(home, campaign_id)
                result = sorted((item for item in directory_existing.load(home, campaign_id).values()
                                 if args.reason is None or item.get("skipped") == args.reason),
                                key=lambda item: item["directory"])
            elif len(args.directory_ids) != 1:
                raise ValueError("Name one directory.")
            elif args.action == "record":
                if args.listed is None:
                    raise ValueError("Add --listed yes or --listed no.")
                result = directory_existing.record(home, campaign_id, args.directory_ids[0], listed=args.listed == "yes",
                                                   url=args.url)
            elif args.action == "skip":
                if args.reason is None:
                    raise ValueError("Add --reason paid or --reason sign_in.")
                result = directory_existing.skip(home, campaign_id, args.directory_ids[0], args.reason,
                                                 detail=args.detail)
            elif args.action == "badge":
                from .publications import campaign_badge_route

                if not args.detail:
                    raise ValueError("Add --detail with the badge rule in one line.")
                result = directory_existing.badge(home, campaign_id, args.directory_ids[0], rule=args.detail,
                                                  route=campaign_badge_route(home, campaign_id))
            else:
                if args.outcome is None:
                    raise ValueError("Add --outcome accurate, updated or needs_person.")
                result = directory_existing.mark_reviewed(home, campaign_id, args.directory_ids[0], outcome=args.outcome)
            print(json.dumps(result, indent=2))
            return 0
        if args.command in {"directory-account", "directory-inbox"}:
            from .directory_web import directory_account, directory_inbox, record_account
            from .publications import _agent_campaign, _campaign, _publisher

            home, campaign_id, agent_id = _agent_campaign()
            _, config = _campaign(home, campaign_id)
            if agent_id != _publisher(home, config)[0]:
                raise ValueError("Only the campaign publisher signs in to directories.")
            if args.command == "directory-inbox":
                result = directory_inbox(home, args.directory_id, args.email, args.since)
            elif args.mark:
                result = record_account(home, args.directory_id, args.email, args.mark)
            else:
                result = directory_account(home, args.directory_id, args.email)
            print(json.dumps(result, indent=2))
            return 0
        if args.command in {"directory-submit", "directory-status", "launch-submit", "launch-status"}:
            from .directory_listings import start_submission, submission_status
            from .publications import _agent_campaign, _campaign

            home, campaign_id, agent_id = _agent_campaign()
            _, config = _campaign(home, campaign_id)
            if agent_id not in config["agents"]:
                raise ValueError("This profile does not belong to the campaign.")
            # A launch with an API runs the same reserved, followed delivery as a routed directory listing.
            result = (start_submission(home, campaign_id, agent_id, args.publication_id, args.revision)
                      if args.command.endswith("-submit") else submission_status(home, campaign_id, args.publication_id))
            print(json.dumps(result, indent=2))
            return 0
        if args.command in {"spend", "spend-record"}:
            from .publications import _agent_campaign, _campaign
            from .spend import record_spend, spend_totals

            if args.command == "spend" and args.id is not None:
                home, campaign_id, agent_id = default_home(), args.id, None
            else:
                home, campaign_id, agent_id = _agent_campaign()
                if agent_id not in _campaign(home, campaign_id)[1]["agents"]:
                    raise ValueError("This profile does not belong to the campaign.")
            result = (spend_totals(home, campaign_id, args.tool) if args.command == "spend"
                      else record_spend(home, campaign_id, agent_id, args.tool, args.cost_usd,
                                        call_key=args.key, note=args.note))
            print(json.dumps(result, indent=2))
            return 0
        if args.command == "work-save":
            print(json.dumps(_save_work(args), indent=2, ensure_ascii=False))
            return 0
        if args.command == "app-login":
            return _app_login(args)
        if args.command == "refresh-skills":
            from .sync import refresh_role_skills

            profile = get_hermes_home().resolve()
            if profile != get_default_hermes_root(home=profile).resolve():
                raise ValueError("Only the default agent refreshes the campaign roles' skills.")
            print(json.dumps(refresh_role_skills(default_home(), args.id), indent=2))
            return 0
        if args.command in {"plan-tools", "plan-save", "skips"}:
            home, campaign_id = _plan_campaign(args.id)
            if args.command == "plan-tools":
                result = plan_tools(home, campaign_id)
            elif args.command == "skips":
                result = owner_skips(campaign_dir(home, campaign_id), since_time(args.since))
            else:
                try:
                    payload = json.loads(sys.stdin.read(128 * 1024))
                except ValueError:
                    raise ValueError('Supply {"goals": [...], "plans": [...], "flow": {...}} or {} as JSON on stdin.') from None
                result = save_plan(home, campaign_id, args.reviewed, args.revision, payload, args.reason,
                                   args.results_through)
            print(json.dumps(result, indent=2, ensure_ascii=False))
            return 0
        if args.command.startswith("activity-"):
            print(json.dumps(_activity(args), indent=2, ensure_ascii=False))
            return 0
        if args.command in _CALLER_COMMANDS:
            print(json.dumps(_CALLER_COMMANDS[args.command](args), indent=2, ensure_ascii=False))
            return 0
        writes = ("analytics-save", "analytics-collector-save", "analytics-collector-test", "analytics-collect",
                  "analytics-plan-gap")
        home = (_analytics_home(args.id, write=args.command in writes)
                if args.command.startswith("analytics-") else default_home())
        result = handlers[args.command](home, args)
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return 3 if args.command == "lifecycle" and result.get("missing_model") is True else 0
    except (ValueError, OSError) as exc:
        print(f"OMA campaigns: {exc}", file=sys.stderr)
        return 1


def _check_reserved_skills(kind: str, record: dict) -> None:
    """Catch analyst-only skills while the planner drafts, before install refuses them."""
    from agent.skill_selection import OMA_ANALYST_SKILLS

    agent_id = str(record.get("id") or "")
    skills = record.get("oma_skills") if isinstance(record.get("oma_skills"), list) else []
    reserved = sorted(set(skills) & OMA_ANALYST_SKILLS)
    if kind == "agent" and reserved and not agent_id.endswith("__analyst"):
        raise ValueError(f"{agent_id}: {', '.join(reserved)} belong to the campaign analyst that OMA adds; "
                         "remove them from this role's oma_skills")


if __name__ == "__main__":
    raise SystemExit(guarded(main, default_home, part="campaigns"))
