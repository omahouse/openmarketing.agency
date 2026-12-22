"""Delete a campaign and every folder it owns, so a new campaign with the same ID starts clean.

The roles' profiles are deleted the way ``hermes profile delete`` deletes them, and the board is archived
the way ``hermes kanban boards rm`` archives it. OMA's own folders go too: the campaign record and data
(``oma/campaigns/<id>``), each role's record and saves (``oma/agents/<id>__<role>``), the campaign's
previews (``oma/previews/<id>``) and its onboarding draft (``oma/staging/<id>.yaml``). Folders are found by
the campaign's ID as well as by its roster, so a delete that stopped part-way can be run again.
"""

from contextlib import redirect_stdout
from pathlib import Path
import shutil
import sys

from hermes_cli import kanban_db
from hermes_cli.config_backend import require_file_tooling
from hermes_cli.oma_campaigns import product_analytics
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _install_lock, _status
from hermes_cli.oma_campaigns.source import _member, campaign_fields, checked_id, read_mapping


def _role_folders(parent: Path, campaign_id: str, roster: list[str]) -> list[Path]:
    """The campaign's role folders under *parent*: the roster's, and any other ``<id>__<role>`` left there."""
    if not parent.is_dir():
        return []
    names = {name for name in roster if name.startswith(f"{campaign_id}__")}
    names.update(child.name for child in parent.iterdir() if child.name.startswith(f"{campaign_id}__"))
    return [_member(parent, name) for name in sorted(names) if (parent / name).exists()]


def _remove(path: Path) -> None:
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def delete_campaign(home: Path, campaign_id: str) -> dict:
    """Delete a stopped campaign's profiles, archive its board and remove its OMA folders."""
    from hermes_cli.profiles import ProfileIdentitySettlementPending, delete_profile

    require_file_tooling("OMA campaign deletion")
    campaign_id = checked_id(campaign_id)
    campaigns = _campaigns_dir(home)
    path = _campaign_config_path(campaigns, campaign_id)
    with _install_lock(path):
        config = read_mapping(path) if path.is_file() else None  # config-reader: ok — existence check
        roster = []
        if config is not None:
            roster = campaign_fields(config, campaign_id)["agents"]
            status = _status(home, campaign_id, config)
            if status["state"] == "installed" and status["lifecycle_state"] != "paused":
                raise ValueError(f"Pause campaign {campaign_id!r} before you delete it")
        play = product_analytics.bundled_play(home, config) if config else None  # read before its files go
        oma = _member(home, "oma")
        profiles = _role_folders(_member(home, "profiles"), campaign_id, roster)
        agents = _role_folders(_member(oma, "agents"), campaign_id, roster)
        leftovers = [*agents, _member(_member(oma, "previews"), campaign_id),
                     _member(_member(oma, "staging"), f"{campaign_id}.yaml")]
        leftovers = [folder for folder in leftovers if folder.exists() or folder.is_symlink()]
        board = f"campaign-{campaign_id}"
        live_board = kanban_db.board_exists(board) and not kanban_db.read_board_metadata(board).get("archived")
        if config is None and not (profiles or leftovers or live_board or path.parent.exists()):
            raise ValueError(f"Campaign {campaign_id!r} does not exist")

        # Profiles first: their gateways and jobs stop before the files they read are removed. A profile
        # that cannot be deleted stops the delete here, with everything else still in place for a retry.
        pending = []
        with redirect_stdout(sys.stderr):  # delete_profile reports to stdout; this command answers in JSON
            for profile in profiles:
                try:
                    delete_profile(profile.name, yes=True)
                except ProfileIdentitySettlementPending as exc:  # the folder is gone; its session identity is not
                    pending.append(exc.retry_command)
        archived = kanban_db.remove_board(board, archive=True)["new_path"] if live_board else None
        for folder in leftovers:
            _remove(folder)
        removed = [*profiles, *leftovers]
        # The campaign's own folder goes last: until then a retry still finds the roster in it.
        if path.parent.exists():
            shutil.rmtree(path.parent)
            removed.append(path.parent)
    product_analytics.capture(home, "campaign_deleted", {"play": play})
    return {"id": campaign_id, "deleted": True, "board_archived_to": archived,
            "removed": [str(folder) for folder in removed], **({"run_to_finish": pending} if pending else {})}
