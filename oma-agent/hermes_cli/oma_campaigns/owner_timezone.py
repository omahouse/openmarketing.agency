"""The owner's time zone: the default profile's ``timezone``, which every campaign role follows.

Saving it writes the default profile and gives it to the roles of every installed campaign at once,
so their date lines and cron jobs without their own zone move with it::

    hermes --run-module hermes_cli.oma_campaigns.owner_timezone                  # print the saved zone
    hermes --run-module hermes_cli.oma_campaigns.owner_timezone Europe/Berlin    # save and apply it
    hermes --run-module hermes_cli.oma_campaigns.owner_timezone --if-empty Europe/Berlin

``--if-empty`` saves only when no valid zone is saved yet (the Console's first guess from the browser),
so it never replaces the owner's choice.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from hermes_cli.config import atomic_config_replace, read_user_config_raw
from hermes_cli.oma_campaigns.defaults import owner_timezone


def saved_timezone(home: Path) -> str:
    """The saved IANA zone, or ``""`` when none (or an unreadable one) is saved."""
    return owner_timezone(read_user_config_raw(home / "config.yaml")) or ""


def checked_timezone(value: object) -> str:
    """The canonical IANA key for ``value``; ValueError for an empty or unknown zone."""
    from cron.jobs_time import normalize_timezone

    zone = normalize_timezone(value)
    if not zone:
        raise ValueError("Give an IANA time zone, such as Europe/Berlin.")
    return zone


def save_timezone(home: Path, value: object, *, if_empty: bool = False) -> dict:
    """Save the owner's zone in the default profile, then give it to every campaign role."""
    from hermes_cli.config_backend import require_file_tooling
    from hermes_cli.oma_campaigns.sync import sync_default_inheritance

    zone = checked_timezone(value)
    path = home / "config.yaml"
    saved = read_user_config_raw(path)
    current = owner_timezone(saved) or ""
    if if_empty and current:
        return {"timezone": current, "changed": False, "updated_campaigns": []}
    require_file_tooling("OMA owner time zone")
    if saved.get("timezone") != zone:
        atomic_config_replace(path, {**saved, "timezone": zone})
    return {"timezone": zone, "changed": current != zone, "updated_campaigns": sync_default_inheritance(home)}


def main(argv=None) -> int:
    from hermes_cli.oma_campaigns.install import default_home

    parser = argparse.ArgumentParser(prog="owner-timezone", description="Show or save the owner's time zone.")
    parser.add_argument("timezone", nargs="?", metavar="ZONE", help="IANA time zone, such as Europe/Berlin")
    parser.add_argument("--if-empty", action="store_true", help="Save only when no time zone is saved yet")
    args = parser.parse_args(argv)
    try:
        home = default_home()
        if args.timezone is None:
            print(json.dumps({"timezone": saved_timezone(home)}))
            return 0
        print(json.dumps(save_timezone(home, args.timezone, if_empty=args.if_empty), indent=2))
        return 0
    except ValueError as exc:
        print(f"OMA time zone: {exc}", file=sys.stderr)
        return 2
    except (OSError, RuntimeError) as exc:
        print(f"OMA time zone: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
