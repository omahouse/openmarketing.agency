"""Expire saved model lists for an explicit refresh without losing the last good ones.

A refresh used to delete every list first, so a provider that was down at that moment fell back to
the built-in catalog. An expired list is fetched live again by the next read, and stays on disk to
answer when that fetch fails.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Collection
from typing import Any

from hermes_cli import models
from hermes_cli.models_cache_lock import write_under_cache_lock

_EXPIRED_FROM = "expired_from"  # the row's real write time while ``at`` is 0


def _update_rows(change: Callable[[str, dict[str, Any]], None]) -> None:
    path = models._provider_models_cache_path()

    def write() -> None:
        cache = models._load_provider_models_cache()
        for key, row in cache.items():
            if isinstance(row, dict):
                change(key, row)
        models._save_provider_models_cache(cache)

    if path.exists():
        write_under_cache_lock(path, write)


def expire_saved_models() -> None:
    """Make every saved list too old to serve, so the next read asks the provider."""
    models.reset_catalog_memos()

    def expire(_key: str, row: dict[str, Any]) -> None:
        row.setdefault(_EXPIRED_FROM, row.get("at"))
        row["at"] = 0

    _update_rows(expire)
    snapshot = models._openrouter_catalog_disk_path()
    if saved := models._read_json_cache(snapshot):
        models._write_json_cache(snapshot, {**saved, "manifest_at": -1})  # matches no manifest


def restore_unrefreshed(providers: Collection[str] | None = None) -> None:
    """Give lists whose fetch failed their age back, at least one TTL: they are served as stale and
    retried in the background, instead of being probed again by every read. ``None`` means all."""
    newest = time.time() - models._PROVIDER_MODELS_CACHE_TTL
    keys = None if providers is None else {models._normalized_cache_slug(slug) for slug in providers}

    def restore(key: str, row: dict[str, Any]) -> None:
        if _EXPIRED_FROM in row and (keys is None or key in keys):
            written = row.pop(_EXPIRED_FROM)
            row["at"] = min(written, newest) if isinstance(written, (int, float)) else 0

    _update_rows(restore)
