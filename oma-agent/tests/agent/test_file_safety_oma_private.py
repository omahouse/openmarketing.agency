"""The agent's file tools stay out of OMA's private key and connection folders.

An OMA install keeps the Console's External MCP admin proof, connection credentials and app-manager keys in
``<install>/.oma/{connector,app-inventory,app-provision}-private`` and ``<install>/.oma/keys``, beside the agent's
home ``<install>/.oma/agent``. The guards refuse reads and writes there; the Workspace itself still reads them.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from agent.file_safety import get_read_block_error, get_write_denied_error

PRIVATE = (
    "connector-private/external-mcp-admin.key",
    "connector-private/external-mcp-endpoints.json",
    "app-inventory-private/inventory.key",
    "app-provision-private/provision.key",
    "keys/workspace.key",
    "agent/.oma/workspace.key",
)


@pytest.fixture()
def oma(tmp_path) -> Path:
    oma = tmp_path / "install" / ".oma"
    for name in (*PRIVATE, "agent/notes.md", "static/hero.png"):
        path = oma / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x", encoding="utf-8")
    return oma


@pytest.mark.parametrize("name", [*PRIVATE, *dict.fromkeys(name.split("/")[0] for name in PRIVATE[:-1])])
def test_private_files_and_folders_are_refused(oma, name):
    path = str(oma / name)
    assert "Console" in get_read_block_error(path)
    assert get_write_denied_error(path)


def test_a_link_with_an_innocent_name_is_refused(oma, tmp_path):
    link = tmp_path / "notes.txt"
    link.symlink_to(oma / "keys" / "workspace.key")
    assert get_read_block_error(str(link))
    assert get_write_denied_error(str(link))


@pytest.mark.parametrize("name", ["agent/notes.md", "static/hero.png"])
def test_the_agents_own_oma_folders_stay_open(oma, name):
    path = str(oma / name)
    assert get_read_block_error(path) is None
    assert get_write_denied_error(path) is None


def test_a_keys_folder_outside_oma_stays_open(tmp_path):
    path = tmp_path / "project" / "keys" / "README.md"
    path.parent.mkdir(parents=True)
    path.write_text("x", encoding="utf-8")
    assert get_read_block_error(str(path)) is None
    assert get_write_denied_error(str(path)) is None


def test_the_workspace_still_reads_its_admin_key(oma, monkeypatch):
    """The guards cover the agent's tools only: the Workspace's own reader is not one of them."""
    from hermes_cli.oma_workspace import external_mcp

    private = oma / "connector-private"
    os.chmod(private, 0o700)
    key = private / "external-mcp-admin.key"
    key.write_text("e" * 64, encoding="utf-8")
    key.chmod(0o400)
    monkeypatch.setenv("OMA_CONNECTOR_PRIVATE_DIR", str(private))
    monkeypatch.setenv(external_mcp.ADMIN_KEY_ENV, str(key))
    assert get_read_block_error(str(key))
    assert external_mcp.admin_allowed(oma / "agent", ["e" * 64])
