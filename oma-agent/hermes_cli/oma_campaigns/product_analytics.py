"""Product analytics from the agent side of an OMA installation: a few anonymous usage events for OMA's PostHog.

The installation's choice is the host setting ``.oma/analytics.json`` (``{"enabled", "installId"}``) that the OMA CLI
writes beside this agent's home (``<installation>/.oma/agent``); ``oma analytics`` and Console Settings → Privacy switch
it, and it is read on every event, so a change applies at once. Plain Hermes has no such file and never sends;
``DO_NOT_TRACK=1`` or ``OMA_ANALYTICS=0`` stop it as well. Events carry kinds, counts and outcomes, never content
(no brand text, drafts, URLs, account names or errors), and use the installation ID as the PostHog distinct ID, so
the CLI, Console and agent events of one installation belong to one person. ``oma_surface`` says which side sent it.
"""

from __future__ import annotations

from datetime import UTC, datetime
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
    distinct = install_id(home)
    if distinct is None:
        return None
    version, environment = _release()
    body = {
        "api_key": os.environ.get("OMA_POSTHOG_KEY", "").strip() or POSTHOG_PROJECT_KEY,
        "batch": [{
            "event": event, "distinct_id": distinct, "timestamp": datetime.now(UTC).isoformat(),
            "properties": {**(properties or {}), "oma_surface": "agent", "install_id": distinct, "oma_version": version,
                           "oma_environment": environment, "$lib": "oma-agent"},
        }],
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


def publication_approved(home: Path, record: dict, approver: str) -> dict:
    """Counts an approval as it is recorded; a repeated approval of the same revision is not counted again."""
    approval = record.get("approval") or {}
    try:
        fresh = (datetime.now(UTC) - datetime.fromisoformat(str(approval.get("at") or ""))).total_seconds() < 10
    except (TypeError, ValueError):
        fresh = False
    if record.get("status") == "approved" and approval.get("by") == approver and fresh:
        capture(home, "publication_approved", {"kind": record.get("kind"), "platform": record.get("platform")})
    return record


def publication_finished(home: Path, view: dict) -> dict:
    """Counts a publisher's result: published, held for the owner (an error they can act on) or failed."""
    outcome = {"published": "published", "failed": "failed"}.get(str(view.get("status")), "held")
    capture(home, "publication_finished", {"kind": view.get("kind"), "platform": view.get("platform"), "outcome": outcome})
    return view
