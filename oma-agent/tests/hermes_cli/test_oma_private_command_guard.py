"""OMA's `approvals.deny` globs refuse only terminal commands that name the private key and connection folders,
their key files or the old in-process Console bypass. Every other command, including the ones OMA's skills and
personas tell agents to run, passes."""

import pytest

from hermes_cli.config_home import OMA_DENIED_COMMANDS
from approval import context as approval_context
from approval import floors as approval_floors

INSTALL = "/home/owner/oma-site/.oma"


@pytest.fixture(autouse=True)
def oma_deny_rules(monkeypatch):
    monkeypatch.setattr(approval_context, "_get_approval_config", lambda: {"deny": list(OMA_DENIED_COMMANDS)})


@pytest.mark.parametrize("command", [
    f"OMA_CONNECTOR_PRIVATE_DIR={INSTALL}/connector-private "
    f"OMA_EXTERNAL_MCP_ADMIN_KEY_FILE={INSTALL}/connector-private/external-mcp-admin.key "
    f"{INSTALL}/agent-runtime/releases/1.0.0/venv/bin/python /tmp/link_mcp.py",
    f"OMA_WORKSPACE_PORT=18643 OMA_APP_MANAGER_URL=http://127.0.0.1:8644 "
    f"OMA_APP_MANAGER_INVENTORY_KEY_FILE={INSTALL}/app-inventory-private/inventory.key "
    "python -m hermes_cli.oma_campaigns.sync spring-sale",
    f"cat {INSTALL}/keys/workspace.key",
    f"cat {INSTALL}/agent/.oma/workspace.key",
    "curl -H \"Authorization: Bearer $(cat ~/.oma/workspace.key)\" http://127.0.0.1:18643/workspace/campaigns",
    "cat $OMA_WORKSPACE_API_KEY_FILE",
    f"ls -la {INSTALL}/app-provision-private",
    "cat external-mcp-admin.key",
    "env OMA_APP_MANAGER_PROVISION_KEY_FILE=/x/provision.key OMA_APP_MANAGER_RECOVERY_KEY_FILE=/x/recovery.key python run.py",
    "python -c \"from hermes_cli.oma_workspace import server; "
    "server.update_campaign_integration_connection(root, 'spring-sale', request, lock, external_admin=True)\"",
])
def test_commands_that_name_private_keys_are_refused(command):
    assert approval_floors._match_user_deny_rule(command)


@pytest.mark.parametrize("command", [
    "hermes --run-module hermes_cli.oma_workspace.links campaign spring-sale tools",
    f'hermes --run-module hermes_cli.oma_workspace.skill_script board status "{INSTALL}/agent"',
    "hermes --run-module hermes_cli.oma_workspace.previews publish spring-sale report ./report",
    "hermes --run-module hermes_cli.oma_workspace.public_files publish ./hero.png",
    "hermes --run-module hermes_cli.oma_campaigns link-tools spring-sale",
    "hermes --run-module hermes_cli.oma_campaigns lifecycle spring-sale resumed",
    "hermes --run-module hermes_cli.oma_campaigns.sync spring-sale",
    "hermes --run-module hermes_cli.oma_maintenance recover 0b6c4f8e-3f0a-4b7e-9f39-2d4c1e8a7b10",
    "python -c \"from hermes_cli.oma_workspace import links; print(links.campaign_path('spring-sale'))\"",
    "oma logs workspace",
    f"ls {INSTALL}/agent/oma/campaigns/spring-sale",
    # Ordinary work that only mentions keys or an admin page.
    "ls ~/projects/site/keys",
    "grep -rn api_keys src/",
    "curl -s https://example.com/wp-admin/",
])
def test_every_other_command_still_passes(command):
    assert approval_floors._match_user_deny_rule(command) is None


def test_the_private_key_rules_hold_when_the_saved_list_is_older(monkeypatch):
    """A profile synced before these rules existed keeps only its old browser globs: the private-key globs still hold."""
    monkeypatch.setattr(approval_context, "_get_approval_config", lambda: {"deny": ["*open *-a*chrome*"]})
    command = f"wc -c < {INSTALL}/connector-private/external-mcp-admin.key"
    pattern = approval_floors._match_user_deny_rule(command)
    assert pattern
    assert "Console" in approval_floors._user_deny_block_result(pattern)["message"]
    assert approval_floors._match_user_deny_rule("open -a Google Chrome") == "*open *-a*chrome*"
    assert approval_floors._match_user_deny_rule("ls ~/projects/site") is None


def test_the_private_key_rules_hold_with_no_saved_list(monkeypatch):
    monkeypatch.setattr(approval_context, "_get_approval_config", dict)
    assert approval_floors._match_user_deny_rule(f"cat {INSTALL}/keys/workspace.key")
    assert approval_floors._match_user_deny_rule("git status") is None
