"""What OMA did for a campaign, as the owner reads it on the Results tab.

Each section is one kind of work: its stages in order with how many items are in each, what stands aside, a
status line, a few facts and the latest items. OMA fills two sections from its own records: the problems on the
site of a Technical SEO campaign (its site-health list) and the campaign's publications. A play can declare more
in play.yaml under `results.work`; the campaign's agents fill them with `work-save`, and OMA keeps each in
`work/<section>.json` in the campaign folder.
"""

from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
import json
import math
from pathlib import Path
import re

from hermes_cli.oma_campaigns import site_issues
from hermes_cli.oma_campaigns.analytics import AnalyticsError, campaign_dir
from hermes_cli.oma_campaigns.monitoring import UNITS
from hermes_cli.oma_campaigns.source import _member, read_mapping
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_cli.oma_workspace.kanban_projection import progress_content, progress_excerpt
from tools.skill_usage import skill_file_lock
from utils import atomic_write_text

FOLDER = "work"
SECTION_ID = re.compile(r"[a-z][a-z0-9-]{0,39}")
ITEM_ID = re.compile(r"[a-z][a-z0-9_-]{0,39}")
# The built-in sections' ids: a play can't declare a section that would stand beside them under the same name.
BUILT_IN = ("problems", "publications")
STATUS_TONES, EFFECT_TONES = ("good", "warn", "bad"), ("good", "bad", "neutral", "wait")
TITLE, DETAIL, EFFECT, STATUS, LABEL, SECTION_TITLE = 160, 240, 160, 160, 40, 60
MIN_STAGES, MAX_STAGES, MAX_ASIDE, MAX_FACTS = 2, 8, 4, 6
SHOWN, MAX_RECORDS, MAX_RECORD_ID = 20, 500, 200
RECORD_KEYS = frozenset({"id", "title", "detail", "stage", "at", "effect"})


class WorkError(ValueError):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class Step:
    id: str
    label: str
    owner: bool = False


@dataclass(frozen=True)
class Fact:
    id: str
    label: str
    unit: str


@dataclass(frozen=True)
class Section:
    id: str
    title: str
    stages: tuple[Step, ...]
    aside: tuple[Step, ...]
    facts: tuple[Fact, ...]

    @property
    def places(self) -> dict[str, Step]:
        return {step.id: step for step in (*self.stages, *self.aside)}


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _label(value, limit: int = LABEL) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() and len(value.strip()) <= limit else None


def _step(item, *, may_wait: bool) -> Step | None:
    """A stage, or an aside entry (which never waits for the owner)."""
    if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not ITEM_ID.fullmatch(item["id"]):
        return None
    label, owner = _label(item.get("label")), item.get("owner", False)
    if label is None or not isinstance(owner, bool) or (owner and not may_wait):
        return None
    return Step(item["id"], label, owner)


def _fact(item) -> Fact | None:
    if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not ITEM_ID.fullmatch(item["id"]):
        return None
    label = _label(item.get("label"))
    return Fact(item["id"], label, item["unit"]) if label and item.get("unit") in UNITS else None


def parse_section(item) -> Section | None:
    """A play's declared section, or None when it breaks a rule (scripts/plays.py validate says which)."""
    if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not SECTION_ID.fullmatch(item["id"]):
        return None
    title, stages, aside, facts = (_label(item.get("title"), SECTION_TITLE), item.get("stages"),
                                   item.get("aside", []), item.get("facts", []))
    if (item["id"] in BUILT_IN or title is None or not isinstance(stages, list)
            or not MIN_STAGES <= len(stages) <= MAX_STAGES or not isinstance(aside, list) or len(aside) > MAX_ASIDE
            or not isinstance(facts, list) or len(facts) > MAX_FACTS):
        return None
    steps = [_step(entry, may_wait=True) for entry in stages] + [_step(entry, may_wait=False) for entry in aside]
    measures = [_fact(entry) for entry in facts]
    if None in steps or None in measures or len({step.id for step in steps}) != len(steps) or len(
            {fact.id for fact in measures}) != len(measures):
        return None
    return Section(item["id"], title, tuple(steps[:len(stages)]), tuple(steps[len(stages):]), tuple(measures))


def declared(home: Path, campaign_id: str, config: dict) -> dict[str, Section]:
    """The Results sections the campaign's play declares, by id."""
    from hermes_cli.oma_campaigns.kickoff import campaign_play, play_dir

    play = campaign_play(home, {"id": campaign_id, **config})
    folder = play_dir(home, play) if play else None
    try:
        results = read_mapping(folder / "play.yaml").get("results") if folder else None
    except (OSError, ValueError):
        return {}
    work = results.get("work") if isinstance(results, dict) else None
    sections = {}
    for section in map(parse_section, work if isinstance(work, list) else []):
        if section is not None:
            sections.setdefault(section.id, section)
    return sections


def _plain(value, limit: int) -> str:
    """Text the owner reads, with credentials and secret-looking strings redacted as on the progress view."""
    return " ".join(progress_content(value, None).split())[:limit] if isinstance(value, str) else ""


def _text(item: dict, key: str, limit: int, where: str, *, required: bool) -> str | None:
    value = item.get(key)
    if value is None and not required:
        return None
    if not isinstance(value, str) or not value.strip():
        raise WorkError(f"{where}: `{key}` must be a non-empty string.")
    if len(" ".join(value.split())) > limit:
        raise WorkError(f"{where}: `{key}` is at most {limit} characters.")
    return _plain(value, limit)


def _tone(value, tones: tuple[str, ...], limit: int, where: str) -> dict:
    if not isinstance(value, dict) or set(value) != {"tone", "text"} or value["tone"] not in tones:
        raise WorkError(f"{where} is {{\"tone\": {' | '.join(tones)}, \"text\": \"...\"}}.")
    return {"tone": value["tone"], "text": _text(value, "text", limit, where, required=True)}


def _record(item, index: int, section: Section) -> dict:
    where = f"records[{index}]"
    if not isinstance(item, dict) or not set(item) <= RECORD_KEYS:
        raise WorkError(f"{where}: use only {', '.join(sorted(RECORD_KEYS))}.")
    record_id = item.get("id")
    if not isinstance(record_id, str) or not record_id.strip() or len(record_id) > MAX_RECORD_ID:
        raise WorkError(f"{where}: `id` is your own stable name for the item, 1 to {MAX_RECORD_ID} characters.")
    if item.get("stage") not in section.places:
        raise WorkError(f"{where}: `stage` must be one of {', '.join(section.places)} (the play's stages for "
                        f"`{section.id}`).")
    at = item.get("at")
    if at is not None and site_issues.moment(at) is None:
        raise WorkError(f"{where}: `at` is an ISO time with its time zone, or null.")
    return {"id": record_id, "title": _text(item, "title", TITLE, where, required=True),
            "detail": _text(item, "detail", DETAIL, where, required=False), "stage": item["stage"],
            "at": site_issues.moment(at), "effect": None if item.get("effect") is None
            else _tone(item["effect"], EFFECT_TONES, EFFECT, f"{where}: `effect`")}


def _facts(value, section: Section) -> dict:
    names = {fact.id for fact in section.facts}
    if not isinstance(value, dict):
        raise WorkError("`facts` is an object of the play's fact ids and numbers.")
    for key, number in value.items():
        if key not in names:
            raise WorkError(f"`facts`: `{key}` isn't a fact of `{section.id}`; its facts are "
                            f"{', '.join(sorted(names)) or 'none'}.")
        if isinstance(number, bool) or not isinstance(number, (int, float)) or not math.isfinite(number):
            raise WorkError(f"`facts`: `{key}` must be a finite number.")
    return dict(value)


def _stored(path: Path) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError, RecursionError):
        data = None
    data = data if isinstance(data, dict) else {}
    return {"records": [item for item in data.get("records") or [] if isinstance(item, dict)],
            "facts": data["facts"] if isinstance(data.get("facts"), dict) else {},
            "status": data.get("status") if isinstance(data.get("status"), dict) else None}


def save_work(home: Path, campaign_id: str, agent_id: str, section_id: str, payload) -> dict:
    """Save an agent's update of one declared section: records upsert by id and the latest saved come first;
    facts and status, when given, replace the saved ones."""
    directory = campaign_dir(home, campaign_id)
    config = read_mapping(_member(directory, "config.yaml"))
    if agent_id not in (config.get("agents") or []):
        raise WorkError("Only the campaign's own agents save its results.", 403)
    sections = declared(home, campaign_id, config)
    section = sections.get(section_id)
    if section is None:
        raise WorkError(f"The campaign's play declares no Results section `{section_id}`; it declares "
                        f"{', '.join(sections) or 'none'}.", 404)
    if not isinstance(payload, dict) or not payload or not set(payload) <= {"records", "facts", "status"}:
        raise WorkError('Send {"records": [...], "facts": {...}, "status": {...}}, each part optional.')
    raw = payload.get("records", [])
    if not isinstance(raw, list) or len(raw) > MAX_RECORDS:
        raise WorkError(f"`records` is a list of at most {MAX_RECORDS} items.")
    records = [_record(item, index, section) for index, item in enumerate(raw)]
    if len({record["id"] for record in records}) != len(records):
        raise WorkError("Each record needs its own `id`.")
    facts = _facts(payload["facts"], section) if "facts" in payload else None
    status = (_tone(payload["status"], STATUS_TONES, STATUS, "`status`") if payload.get("status") is not None
              else None)
    folder = _member(directory, FOLDER)
    folder.mkdir(mode=0o700, exist_ok=True)
    path = _member(folder, f"{section_id}.json")
    with skill_file_lock(_member(folder, f".{section_id}.lock")):
        saved = _stored(path) or {"records": [], "facts": {}, "status": None}
        fresh = {record["id"] for record in records}
        record = {
            "records": [*records, *(item for item in saved["records"] if item.get("id") not in fresh)][:MAX_RECORDS],
            "facts": saved["facts"] if facts is None else facts,
            "status": status if "status" in payload else saved["status"],
            "updated_at": _now(),
        }
        atomic_write_text(path, json.dumps(record, ensure_ascii=False, indent=1) + "\n")
    return {"campaign_id": campaign_id, "section": section_id, "saved": len(records),
            "records": len(record["records"]), "facts": record["facts"], "status": record["status"]}


def _stages(steps, counts: Counter) -> list[dict]:
    return [{"id": step.id, "label": step.label, "count": counts[step.id], "owner": step.owner} for step in steps]


def _aside(steps, counts: Counter) -> list[dict]:
    return [{"id": step.id, "label": step.label, "count": counts[step.id]} for step in steps]


PROBLEM_STAGES = (Step("found", "Found"), Step("proposed", "Fix ready, waits for you", True),
                  Step("applied", "Done, OMA checks it"), Step("live", "Works on your site"),
                  Step("confirmed", "Google confirmed"))
PROBLEM_ASIDE = (Step("accepted", "Left as you chose"),)
FIXED = ("applied", "live", "confirmed")


def _rank(issue: dict) -> float:
    rank = issue.get("rank")
    return rank if isinstance(rank, (int, float)) and not isinstance(rank, bool) and math.isfinite(rank) else 0


def _problem(issue: dict) -> dict:
    pages = site_issues.pages(issue)
    detail = [*(["Urgent"] if issue.get("priority") == "P0" else []),
              *([scope] if (scope := _plain(site_issues.text(issue, "scope"), 120)) else []),
              f"{pages} page" + ("" if pages == 1 else "s")]
    # The first sentence names the problem; the rest explains it, and a row has room only for the name.
    what = re.split(r"(?<=[.!?])\s", " ".join(site_issues.text(issue, "what").split()), maxsplit=1)[0]
    return {"title": progress_excerpt(what, TITLE) or "A site problem",
            "detail": " · ".join(detail)[:DETAIL], "stage": issue["state"],
            "at": site_issues.reached(issue, issue["state"]), "effect": None}


def _problems(directory: Path) -> dict | None:
    data = site_issues.load(directory)
    if data is None:
        return None
    issues = data["issues"]
    urgent = [issue for issue in issues if issue.get("priority") == "P0" and issue["state"] in site_issues.OPEN]
    picked = {issue["id"] for issue in urgent}
    fixed = sorted((issue for issue in issues if issue["state"] in FIXED and issue["id"] not in picked),
                   key=lambda issue: site_issues.reached(issue, issue["state"]) or "", reverse=True)
    waiting = sorted((issue for issue in issues if issue["state"] in ("found", "proposed") and issue["id"] not in picked),
                     key=lambda issue: ({"P0": 0, "P1": 1}.get(issue.get("priority"), 2), -_rank(issue)))
    ordered = [*sorted(urgent, key=lambda issue: -_rank(issue)), *fixed, *waiting]
    runs = data["runs"]
    checks = (("Last check", runs), ("Full check", [run for run in runs if run.get("mode") == "full"]))
    facts = [{"label": label, "at": max(site_issues.moment(run["at"]) for run in chosen)} for label, chosen in checks
             if chosen]
    counts = Counter(issue["state"] for issue in issues)
    return {"id": "problems", "title": "Problems on your site", "stages": _stages(PROBLEM_STAGES, counts),
            "aside": _aside(PROBLEM_ASIDE, counts),
            "status": {"tone": "bad", "text": f"{len(urgent)} urgent problem" + ("" if len(urgent) == 1 else "s")}
            if urgent else {"tone": "good", "text": "No urgent problems"},
            "facts": facts, "records": [_problem(issue) for issue in ordered[:SHOWN]]}


PUBLICATION_STAGES = (Step("draft", "Drafts"), Step("pending_approval", "Waiting for your yes", True),
                      Step("approved", "Approved"), Step("published", "Published"))
PUBLICATION_ASIDE = (Step("failed", "Failed"),)


def _publications(directory: Path) -> dict | None:
    with connect_campaign_data(directory) as conn:
        if not conn or not conn.execute(
                "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='publications'").fetchone():
            return None
        counts = Counter(dict(conn.execute("SELECT status, COUNT(*) FROM publications GROUP BY status").fetchall()))
    if not sum(counts.values()):
        return None
    # A publication being sent out is approved and not yet published.
    counts["approved"] += counts.pop("publishing", 0)
    return {"id": "publications", "title": "What OMA published", "stages": _stages(PUBLICATION_STAGES, counts),
            "aside": _aside(PUBLICATION_ASIDE, counts), "status": None, "facts": [], "records": []}


def _shown_tone(value, tones: tuple[str, ...], limit: int) -> dict | None:
    """A saved status or effect, read again: the file may have been changed by hand since it was saved."""
    text = _plain(value.get("text"), limit) if isinstance(value, dict) else ""
    return {"tone": value["tone"], "text": text} if text and value.get("tone") in tones else None


def _declared(directory: Path, section: Section) -> dict | None:
    try:
        saved = _stored(_member(_member(directory, FOLDER), f"{section.id}.json"))
    except ValueError:  # A symlinked work folder is not the campaign's own.
        return None
    if saved is None:
        return None
    places = section.places
    records = [item for item in saved["records"] if item.get("stage") in places and _plain(item.get("title"), TITLE)]
    counts = Counter(item["stage"] for item in records)
    return {
        "id": section.id, "title": section.title, "stages": _stages(section.stages, counts),
        "aside": _aside(section.aside, counts),
        "status": _shown_tone(saved["status"], STATUS_TONES, STATUS),
        "facts": [{"label": fact.label, "value": value, "unit": fact.unit} for fact in section.facts
                  if not isinstance(value := saved["facts"].get(fact.id), bool) and isinstance(value, (int, float))
                  and math.isfinite(value)],
        "records": [{"title": _plain(item["title"], TITLE), "detail": _plain(item.get("detail"), DETAIL),
                     "stage": item["stage"], "at": site_issues.moment(item.get("at")),
                     "effect": _shown_tone(item.get("effect"), EFFECT_TONES, EFFECT)} for item in records[:SHOWN]],
    }


def work_view(home: Path, campaign_id: str) -> dict:
    """The Results tab's "What OMA did": OMA's own sections first, then the play's, each only once it has work."""
    try:
        directory = campaign_dir(home, campaign_id)
    except AnalyticsError as error:
        raise WorkError(str(error), error.status) from None
    sections = [section for section in (_problems(directory), _publications(directory)) if section]
    try:
        config = read_mapping(_member(directory, "config.yaml"))
    except (OSError, ValueError):
        config = None
    if config is not None:
        sections += [view for section in declared(home, campaign_id, config).values()
                     if (view := _declared(directory, section))]
    return {"sections": sections, "updatedAt": _now()}
