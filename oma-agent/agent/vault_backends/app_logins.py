"""The brand's app logins as a login backend: saved once in the OMA Console, used by every OMA agent.

A normal vault belongs to one profile, so a campaign role's is empty. The owner saves a test account for the product
in the Console once; it lives in one encrypted store under the workspace's root home and each profile under that home
fills it by handle, on its own origin only, without seeing the password.
"""

from __future__ import annotations

from contextlib import suppress
import os
from pathlib import Path
from typing import Optional

from agent.vault_backends.base import LoginBackend
from agent.vault_store import VaultItemMeta, VaultStore

#: Inside the root home's ``vault/``, which every credential guard already closes to the agents' file tools.
_FOLDER = ("vault", "app-logins")


def store_dir(home: Path | str | None = None) -> Path:
    """Where the workspace keeps its app logins, for a root home or any profile under it."""
    from hermes_constants import get_default_hermes_root, get_hermes_home
    return get_default_hermes_root(home=home or get_hermes_home()).joinpath(*_FOLDER)


def has_store(home: Path | str | None = None) -> bool:
    """Whether a login was ever saved. Reading the vault creates its folder, so a workspace without one is left alone."""
    return (store_dir(home) / "vault.json.enc").is_file()


def private_dir(home: Path | str | None = None) -> Path:
    """Make the store's folder and the root's ``vault/`` above it owner-only before anything is written there.

    ``VaultStore`` secures only its own folder; created through it, the ``vault/`` above would keep the default mode.
    """
    from hermes_dir_acl import make_user_dir

    folder = store_dir(home)
    for path in (folder.parent, folder):
        make_user_dir(path, mode=0o700, parents=True, exist_ok=True)
        try:
            from hermes_cli.config import _secure_dir
            _secure_dir(path)
        except Exception:  # the same fallback VaultStore uses
            with suppress(OSError):
                os.chmod(path, 0o700)
    return folder


def store(home: Path | str | None = None) -> VaultStore:
    return VaultStore(store_dir(home))


class AppLoginBackend(LoginBackend):
    name = "oma_app"
    display_name = "OMA app sign-ins"
    prefix = "oma_app_"

    def _item(self, handle: str) -> str:
        return handle[len(self.prefix):]

    def _meta(self, meta: VaultItemMeta) -> VaultItemMeta:
        from dataclasses import replace
        return replace(meta, id=self.prefix + meta.id)

    def list_items(self) -> list[VaultItemMeta]:
        return [self._meta(meta) for meta in store().list_items()] if has_store() else []

    def get_meta(self, handle: str) -> Optional[VaultItemMeta]:
        meta = store().get_meta(self._item(handle)) if has_store() else None
        return self._meta(meta) if meta else None

    def resolve_password(self, handle: str) -> str:
        return str(store().resolve_secret(self._item(handle)).get("password") or "")

    def resolve_secret(self, handle: str) -> dict[str, str]:
        return {key: str(value) for key, value in store().resolve_secret(self._item(handle)).items()}
