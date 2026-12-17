"""Links into the OMA Console, so a message or an agent can send someone to the exact screen they need.

The paths match oma-console/lib/console-links.ts: change both together. The Console's address is
``OMA_CONSOLE_URL`` or ``gateway.oma_notifications.console_url`` in the root profile's config.yaml. Without
one the links stay relative, which still works inside the Console's own chat.

Agents print a link with ``hermes --run-module hermes_cli.oma_workspace.links <kind> <ids…>``.
"""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import quote, urlencode, urlsplit

from hermes_constants import get_default_hermes_root, get_hermes_home


def _part(value: str) -> str:
    return quote(value, safe="")


def approval_path(campaign_id: str, publication_id: str) -> str:
    """One approval, open for review."""
    return f"/approvals/{_part(campaign_id)}/{_part(publication_id)}"


def approvals_path(campaign_id: str | None = None) -> str:
    """A campaign's approvals queue, or every campaign's."""
    return "/approvals?" + urlencode({"campaign": campaign_id}) if campaign_id else "/approvals"


def task_path(board: str, task_id: str) -> str:
    """One Kanban card, open in the task board."""
    return "/tasks?" + urlencode({"task": f"{board}/{task_id}"}) + "#task-detail"


def blocked_task_path(board: str, task_id: str) -> str:
    """One blocked Kanban card, open in Approvals where a person answers it."""
    return "/approvals?" + urlencode({"task": f"{board}/{task_id}"})


def task_run_path(board: str, task_id: str, run_id: int | str) -> str:
    """One run of a Kanban card: what the agent thought and did."""
    return f"/tasks/{_part(board)}/{_part(task_id)}/runs/{_part(str(run_id))}"


def campaign_path(campaign_id: str, view: str | None = None) -> str:
    """A campaign, on one of its tabs: progress, overview (its plan), analytics, agents, tools or settings."""
    return f"/campaigns/{_part(campaign_id)}" + ("?" + urlencode({"view": view}) if view else "")


def chat_path(chat_id: str) -> str:
    """One chat conversation."""
    return "/chat?" + urlencode({"chat": chat_id})


def preview_path(campaign_id: str, name: str, version: int | str | None = None) -> str:
    """A published preview, such as a newsletter template, at its newest version or the one given."""
    return f"/previews/{_part(campaign_id)}/{_part(name)}" + ("?" + urlencode({"version": version}) if version else "")


def valid_console_url(value: object) -> str:
    """The Console's address without a trailing slash, or "" unless it is a plain HTTPS (or local HTTP) origin."""
    if not isinstance(value, str) or len(value) > 300 or any(ch.isspace() or ch in '\\<>"' for ch in value):
        return ""
    try:
        url = urlsplit(value)
        url.port  # Reject invalid ports rather than emitting an unusable link.
    except ValueError:
        return ""
    supported = url.scheme == "https" or (url.scheme == "http" and url.hostname in {"127.0.0.1", "localhost", "::1"})
    if supported and url.hostname and url.username is None and url.path in {"", "/"} and not url.query and not url.fragment:
        return value.rstrip("/")
    return ""


def console_base(home: Path | None = None) -> str:
    """The configured Console address, or "" when none is set or it isn't usable."""
    if configured := os.environ.get("OMA_CONSOLE_URL"):
        return valid_console_url(configured)
    from hermes_cli.oma_campaigns.source import read_mapping

    root = get_default_hermes_root(home=home or get_hermes_home())
    try:
        gateway = read_mapping(root / "config.yaml").get("gateway")
    except (OSError, ValueError):
        return ""
    notifications = gateway.get("oma_notifications") if isinstance(gateway, dict) else None
    return valid_console_url(notifications.get("console_url")) if isinstance(notifications, dict) else ""


def link(path: str, home: Path | None = None) -> str:
    """A full link to a Console path when the Console's address is known, else the path itself."""
    return console_base(home) + path


_URL = re.compile(r"https?://([^\s/?#<>\"'()\[\]@:]+)", re.IGNORECASE)


def _edit_distance(a: str, b: str, limit: int) -> int:
    """Levenshtein distance between a and b, or limit + 1 once it is sure to be more than limit."""
    previous = list(range(len(b) + 1))
    for i, ch in enumerate(a, 1):
        current = [i]
        for j, other in enumerate(b, 1):
            current.append(min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ch != other)))
        if min(current) > limit:
            return limit + 1
        previous = current
    return previous[-1]


def repair_console_links(text: str, console_url: str | None = None) -> str:
    """Put the Console's own host back into links whose host the model mistyped.

    A model that re-types a link from this module can drop or swap a letter in the host
    (``oma-fp7-3jzp7f87jj`` becomes ``oma-fp7-3jz7f87jj``), which breaks the link. A host on the
    Console's domain (such as ``agent37.app``) that is at most two edits away from the Console's
    host gets the Console's host; the path, query and fragment stay. Other links stay as they are.
    Without a configured Console address the text is unchanged. Never raises.
    """
    try:
        if not isinstance(text, str) or "://" not in text:
            return text
        base = valid_console_url(console_url) if console_url is not None else console_base()
        host = (urlsplit(base).hostname or "").lower() if base else ""
        labels = host.split(".")
        if len(labels) < 3 or host.replace(".", "").isdigit():
            return text
        suffix = "." + ".".join(labels[-2:])

        def fix(match: re.Match) -> str:
            found = match.group(1)
            lowered = found.lower()
            if (lowered == host or not lowered.endswith(suffix) or abs(len(lowered) - len(host)) > 2
                    or _edit_distance(lowered, host, 2) > 2):
                return match.group(0)
            return match.group(0)[: match.start(1) - match.start(0)] + host

        return _URL.sub(fix, text)
    except Exception:
        return text


_KINDS = {
    "approval": (approval_path, ("campaign", "publication")),
    "approvals": (approvals_path, ("campaign",)),
    "task": (task_path, ("board", "task")),
    "blocked": (blocked_task_path, ("board", "task")),
    "run": (task_run_path, ("board", "task", "run")),
    "campaign": (campaign_path, ("campaign", "view")),
    "chat": (chat_path, ("chat",)),
    "preview": (preview_path, ("campaign", "name", "version")),
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Print a link to a screen in the OMA Console.")
    kinds = parser.add_subparsers(dest="kind", required=True)
    for kind, (build, names) in _KINDS.items():
        sub = kinds.add_parser(kind, help=(build.__doc__ or "").strip())
        for name in names:
            optional = kind == "approvals" or name in {"view", "version"}
            sub.add_argument(name, nargs="?" if optional else None)
    args = parser.parse_args(argv)
    build, names = _KINDS[args.kind]
    values = [getattr(args, name) for name in names]
    if any(value is not None and not (isinstance(value, str) and 0 < len(value) <= 200 and value.isprintable())
           for value in values):
        print("OMA links: each ID must be a short, printable value.", file=sys.stderr)
        return 2
    print(json.dumps({"url": link(build(*values))}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
