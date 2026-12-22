"""Product analytics from the agent side of an OMA installation: a few anonymous usage events for OMA's PostHog.

The installation's choice is the host setting ``.oma/analytics.json`` (``{"enabled", "installId"}``) that the OMA CLI
writes beside this agent's home (``<installation>/.oma/agent``); ``oma analytics`` and Console Settings → Privacy switch
it, and it is read on every event, so a change applies at once. Plain Hermes has no such file and never sends;
``DO_NOT_TRACK=1`` or ``OMA_ANALYTICS=0`` stop it as well. Events carry kinds, counts and outcomes, never content
(no brand text, drafts, URLs, account names or errors), and use the installation ID as the PostHog distinct ID, so
the CLI, Console and agent events of one installation belong to one person. ``oma_surface`` says which side sent it.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from functools import lru_cache
from importlib.resources import files
import json
import logging
import os
from pathlib import Path
import re
import threading
import urllib.request

logger = logging.getLogger(__name__)

# OMA's PostHog project (US cloud). A project key is public by design: it can only send events.
POSTHOG_PROJECT_KEY = "phc_mStGGo5LsqutNuPZs27hAE6HBd3rxxL85Ne3gBhDUvBm"
POSTHOG_HOST = "https://us.i.posthog.com"
SETTING_FILE = "analytics.json"

_INSTALL_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
_OPT_OUT = {"DO_NOT_TRACK": {"1", "true", "yes"}, "OMA_ANALYTICS": {"0", "false", "no", "off"}}
_BUNDLED_PLAYS = Path("oma-bundle") / "skills" / "oma" / "oma-campaigns" / "plays"
# The roles OMA's plays and its own setup use. A custom campaign can name a role after the brand.
ROLES = frozenset({"analyst", "auditor", "default", "designer", "engineer", "maintenance", "orchestrator", "producer",
                   "publisher", "researcher", "scout", "video-maker", "writer"})
OTHER = "other"
# Places to publish that OMA has no connector or rules for.
_PLACES = frozenset({"blog", "bluesky", "dev-to", "email", "hacker-news", "mastodon", "medium", "newsletter", "producthunt",
                     "substack", "twitter"})


def _opted_out() -> bool:
    return any(os.environ.get(name, "").strip().lower() in values for name, values in _OPT_OUT.items())


def install_id(home: Path) -> str | None:
    """The installation's anonymous ID when it lets OMA count usage, else None. ``home`` is the agent's HERMES_HOME."""
    if _opted_out() or home.parent.name != ".oma":
        return None
    path = home.parent / SETTING_FILE
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 1024:
            return None
        setting = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    if not isinstance(setting, dict) or setting.get("enabled") is not True:
        return None
    found = setting.get("installId")
    return found if isinstance(found, str) and _INSTALL_ID.fullmatch(found) else None


def _release() -> tuple[str, str]:
    """This agent's release version and environment: ``.oma/agent-runtime/releases/<version>/oma-agent/...``."""
    for parent in Path(__file__).resolve().parents:
        if parent.parent.name == "releases":
            return parent.name, "development" if parent.name.startswith("dev") else "production"
    return "source", "development"


def _target() -> str:
    host = os.environ.get("OMA_POSTHOG_HOST", "").strip().rstrip("/") or POSTHOG_HOST
    return (host if host.startswith("https://") else POSTHOG_HOST) + "/batch/"


def _post(url: str, body: dict) -> None:
    request = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), method="POST",
                                     headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=3) as response:
            response.read(1024)
    except Exception as exc:  # analytics must never fail or slow the work it counts
        logger.debug("Product analytics event not sent: %s", type(exc).__name__)


def capture(home: Path, event: str, properties: dict | None = None) -> threading.Thread | None:
    """Send one event for this installation in the background. Returns the sending thread, or None when not sent.

    The thread is not a daemon, so a short-lived command still delivers its event (it waits at most 3 s at exit)."""
    return capture_all(home, [(event, properties or {}, None)])


def capture_all(home: Path, events: Sequence[tuple[str, dict, datetime | None]]) -> threading.Thread | None:
    """Send several events in one request, each with the time it happened (None: now)."""
    distinct = install_id(home) if events else None
    if distinct is None:
        return None
    version, environment = _release()
    common = {"oma_surface": "agent", "install_id": distinct, "oma_version": version, "oma_environment": environment,
              "$lib": "oma-agent"}
    body = {
        "api_key": os.environ.get("OMA_POSTHOG_KEY", "").strip() or POSTHOG_PROJECT_KEY,
        "batch": [{"event": event, "distinct_id": distinct, "timestamp": (at or datetime.now(UTC)).isoformat(),
                   "properties": {**properties, **common}} for event, properties, at in events],
    }
    thread = threading.Thread(target=_post, args=(_target(), body), name="oma-product-analytics")
    thread.start()
    return thread


def bundled_play(home: Path, config: dict) -> str | None:
    """The OMA play a campaign came from, only when it is one OMA ships: an owner's own play id could name the brand."""
    from hermes_cli.oma_campaigns.kickoff import campaign_play

    play = campaign_play(home, config)
    return play if play and (home / _BUNDLED_PLAYS / play / "play.yaml").is_file() else None


def campaign_created(home: Path, config: dict) -> None:
    capture(home, "campaign_created", {
        "play": bundled_play(home, config), "mode": str(config.get("mode") or "default"),
        "roles": len(config.get("agents") or []), "tools": len(config.get("integrations") or []),
    })


def role_of(profile: object) -> str | None:
    """The role in an agent profile's name (``<campaign>__<role>``): one OMA knows, else ``other``."""
    if not isinstance(profile, str) or not profile:
        return None
    role = profile.rsplit("__", 1)[-1]
    return role if role in ROLES else OTHER


@lru_cache(maxsize=1)
def _platforms() -> frozenset[str]:
    schemas = files("hermes_cli.oma_campaigns").joinpath("schemas")

    def read(name: str) -> dict:
        return json.loads(schemas.joinpath(name).read_text(encoding="utf-8-sig"))

    return _PLACES.union(read("integrations.json"), read("platform-rules.json")["platforms"],
                         (item["id"] for item in read("directory-catalog.json")["directories"]),
                         (item["id"] for item in read("launch-catalog.json")["launches"]))


def platform_of(value: object) -> str | None:
    """Where a post goes: a platform, directory or launch site on OMA's lists, else ``other``. A campaign and the owner can
    write any name there, so it could be the brand's own blog."""
    if not isinstance(value, str) or not value:
        return None
    return value if value in _platforms() else OTHER


def provider_and_model(provider: object, model: object) -> dict:
    """The AI provider and model as public names. A provider Hermes doesn't ship is ``custom``; a model that isn't in the
    public lists (a fine-tune, an own deployment) is ``other``, because either name could be the company's."""
    from agent.models_dev import list_provider_models
    from hermes_cli.auth import PROVIDER_REGISTRY
    from hermes_cli.models import static_catalog

    provider = provider.strip().lower() if isinstance(provider, str) else ""
    model = model.strip() if isinstance(model, str) else ""
    if not provider:
        return {"provider": None, "model": None if not model else OTHER}
    if provider == "custom" or (provider != "openrouter" and provider not in PROVIDER_REGISTRY):
        return {"provider": "custom", "model": OTHER if model else None}
    if not model:
        return {"provider": provider, "model": None}
    known: set[str] = set()
    for read in (lambda: static_catalog(provider), lambda: list_provider_models(provider, allow_network=False)):
        try:
            known.update(item for item in read() if isinstance(item, str))
        except Exception as exc:  # an unreadable list only means the name isn't sent
            logger.debug("No model list for product analytics: %s", type(exc).__name__)
    return {"provider": provider, "model": model if model in known else OTHER}


def hours_since(value: object, until: datetime | None = None) -> float | None:
    """Hours from an ISO time to now (or ``until``), to one decimal."""
    try:
        at = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    if at.tzinfo is None:
        at = at.replace(tzinfo=UTC)
    return round(max(0.0, ((until or datetime.now(UTC)) - at).total_seconds()) / 3600, 1)


def publication_saved(home: Path, view: dict, *, planned: bool = False) -> dict:
    """Counts a draft an agent saved, or saved again (``revision``). ``status`` is ``approved`` when the campaign's
    mode sent it on without asking the owner; ``planned`` when it took a planned post's place on the calendar."""
    capture(home, "publication_drafted", {
        "kind": view.get("kind"), "platform": platform_of(view.get("platform")), "status": view.get("status"),
        "revision": view.get("revision"), "remake": bool(view.get("remake_of")), "planned": planned,
        "role": role_of(view.get("author"))})
    return view


def publication_approved(home: Path, record: dict, approver: str) -> dict:
    """Counts an approval as it is recorded; a repeated approval of the same revision is not counted again."""
    approval = record.get("approval") or {}
    try:
        fresh = (datetime.now(UTC) - datetime.fromisoformat(str(approval.get("at") or ""))).total_seconds() < 10
    except (TypeError, ValueError):
        fresh = False
    if record.get("status") == "approved" and approval.get("by") == approver and fresh:
        capture(home, "publication_approved", {
            "kind": record.get("kind"), "platform": platform_of(record.get("platform")), "revision": record.get("revision"),
            "remake": bool(record.get("remake_of")), "hours_since_draft": hours_since(record.get("created_at"))})
    return record


def publication_finished(home: Path, view: dict) -> dict:
    """Counts a publisher's result: published, held for the owner (an error they can act on) or failed."""
    outcome = {"published": "published", "failed": "failed"}.get(str(view.get("status")), "held")
    capture(home, "publication_finished", {
        "kind": view.get("kind"), "platform": platform_of(view.get("platform")), "outcome": outcome,
        "hours_since_draft": hours_since(view.get("created_at"))})
    return view
