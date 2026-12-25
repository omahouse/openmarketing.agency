"""Console signs in with Claude through ``claude setup-token``; the token never leaves the agent."""

import json
from pathlib import Path
import sys
import textwrap

import pytest

from agent import anthropic_adapter
from hermes_cli.config import atomic_config_replace
from hermes_cli.oma_workspace import claude_sign_in, model_catalog, server
from hermes_cli.oma_workspace.errors import WorkspaceError
from tests.waiting import wait_until

TOKEN = model_catalog.CLAUDE_TOKEN_PREFIX + "01-" + "aB3_x-" * 15 + "end"
CALLBACK = "https://claude.com/cai/oauth/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A5000%2Fcallback&state=s"
MANUAL = "https://claude.ai/oauth/authorize?Iabc"

# Like the real CLI: needs a terminal, opens BROWSER, then repaints only the cells that changed.
CLI = """
import os, subprocess, sys, termios, tty
assert sys.argv[1:] == ["setup-token"] and sys.stdin.isatty() and sys.stdout.isatty()
assert "ANTHROPIC_API_KEY" not in os.environ
tty.setraw(0)
def out(text): os.write(1, text.encode())
out("\\x1b[?25l\\x1b[38;5;231m\u273b\\x1b[39m Opening browser\\r\\n")
subprocess.run([os.environ["BROWSER"], {callback!r}], check=True)
out("\\x1b]8;id=1;{manual}\\x07{manual}\\x1b]8;;\\x07\\r\\n\\x1b[2GPaste\\x1b[8Gcode\\r\\n")
typed = b""
while not typed.endswith(b"\\r"):
    typed += os.read(0, 100)
token = {token!r}
if typed != b"good-code#state\\r":
    out("\\x1b[2J\\x1b[HOAuth error: no\\r\\nPress Enter to retry")
    os.read(0, 1)
# The row already shows some of the token's characters in place, so those cells are skipped, not sent again.
out("\\x1b[2J\\x1b[1;1H" + "".join(c if i % 7 == 0 else "." for i, c in enumerate(token)) + "\\r")
for i, c in enumerate(token):
    if i % 7: out("\\x1b[%dG%s" % (i + 1, c))
out("\\r\\n\\r\\nStore this token securely.\\r\\n")
"""


@pytest.fixture
def claude(monkeypatch, tmp_path):
    cli = tmp_path / "claude"
    source = CLI.replace("{callback!r}", repr(CALLBACK)).replace("{manual}", MANUAL).replace("{token!r}", repr(TOKEN))
    cli.write_text(f"#!{sys.executable}\n{textwrap.dedent(source)}", encoding="utf-8")
    cli.chmod(0o700)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "other")
    monkeypatch.setattr(anthropic_adapter, "find_claude_code_cli", lambda name: str(cli))
    yield cli
    for session in list(claude_sign_in._sessions.values()):
        session.cancelled.set()
    claude_sign_in._sessions.clear()


def call(action, **fields):
    return claude_sign_in.update(None, {"action": action, **fields})


def until(session, *statuses):
    wait_until(lambda: call("poll", sessionId=session)["status"] in statuses, timeout=30)
    return call("poll", sessionId=session)


@pytest.mark.platforms("posix")
def test_a_pasted_code_ends_in_a_reference_only_the_agent_can_read(claude):
    session = call("start")["sessionId"]
    waiting = until(session, "waiting")
    assert (waiting["callbackUrl"], waiting["codeUrl"]) == (CALLBACK, MANUAL)
    call("submit", sessionId=session, code=" good-code#state ")
    approved = until(session, "approved", "error")
    assert approved["status"] == "approved" and TOKEN not in str(approved)
    assert claude_sign_in.resolve(claude_sign_in.REFERENCE + session) == TOKEN
    with pytest.raises(WorkspaceError):  # a finished sign-in takes no second code
        call("submit", sessionId=session, code="good-code#state")


@pytest.mark.platforms("posix")
def test_a_refused_code_ends_the_sign_in_with_a_message_for_the_owner(claude):
    session = call("start")["sessionId"]
    until(session, "waiting")
    call("submit", sessionId=session, code="wrong-code")
    failed = until(session, "approved", "error")
    assert failed["status"] == "error" and "code" in failed["message"] and "OAuth" not in failed["message"]
    with pytest.raises(WorkspaceError):
        claude_sign_in.resolve(claude_sign_in.REFERENCE + session)


@pytest.mark.platforms("posix")
def test_a_missing_claude_code_is_installed_first(claude, monkeypatch, tmp_path):
    installed = tmp_path / "installed"
    monkeypatch.setattr(anthropic_adapter, "find_claude_code_cli", lambda name: str(claude) if installed.exists() else None)
    monkeypatch.setattr(claude_sign_in, "INSTALL", f"touch '{installed}'")
    until(call("start")["sessionId"], "waiting")
    installed.unlink()
    monkeypatch.setattr(claude_sign_in, "INSTALL", "echo no space; exit 1")
    failed = until(call("start")["sessionId"], "waiting", "error")
    assert failed["status"] == "error" and "install Claude Code" in failed["message"]


@pytest.mark.platforms("posix")
def test_a_new_sign_in_replaces_a_waiting_one_and_cancel_stops_it(claude):
    first = claude_sign_in._start(None)
    second = claude_sign_in._start(None)
    wait_until(lambda: first.status == "cancelled", timeout=30)
    until(second.id, "waiting")
    assert call("cancel", sessionId=second.id)["status"] == "cancelled"
    with pytest.raises(WorkspaceError) as ended:
        call("poll", sessionId=second.id)
    assert ended.value.status == 404


def test_only_anthropic_links_are_offered():
    assert claude_sign_in._link(f"open {MANUAL} now") == MANUAL
    assert claude_sign_in._link("https://claude.ai.evil.example/oauth http://claude.ai/oauth") == ""


def test_resolve_leaves_typed_keys_alone_and_refuses_an_expired_sign_in(monkeypatch):
    assert claude_sign_in.resolve("typed-key") == "typed-key"
    session = claude_sign_in._Session("s" * 22, status="approved", token=TOKEN, token_expires=0.0)
    monkeypatch.setitem(claude_sign_in._sessions, session.id, session)
    with pytest.raises(WorkspaceError) as expired:
        claude_sign_in.resolve(claude_sign_in.REFERENCE + session.id)
    assert expired.value.status == 422


def test_saving_the_reference_gives_the_agent_the_token(monkeypatch, tmp_path):
    from hermes_cli.oma_campaigns.standalone import seed_standalone_agents

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    for path in (tmp_path, tmp_path / "profiles" / "maintenance"):
        path.mkdir(parents=True, exist_ok=True)
        atomic_config_replace(path / "config.yaml", {"model": {"default": "m", "provider": "openrouter"}})
        (path / "SOUL.md").write_text("Persona", encoding="utf-8")
    seed_standalone_agents(tmp_path, install_dir=Path(__file__).resolve().parents[2])
    root, sent = tmp_path / "oma", []
    monkeypatch.setattr(server, "run_campaign_command", lambda *args, payload=None: sent.append(json.loads(payload)))
    session = claude_sign_in._Session("s" * 22, status="approved", token=TOKEN, token_expires=float("inf"))
    monkeypatch.setitem(claude_sign_in._sessions, session.id, session)
    saved = server.update_standalone_model(root, {
        "revision": server.load_standalone_models(root)["revision"], "provider": "anthropic",
        "modelId": "claude-sonnet-4-6", "baseUrl": "", "setModelKey": True})
    for agent_id, revision in saved["revisions"].items():
        server.sync_agent_configuration(root, agent_id, {
            "revision": revision, "env": {model_catalog.MODEL_KEY: claude_sign_in.REFERENCE + session.id}})
    assert sent == [{model_catalog.credential_env("anthropic"): TOKEN}] * 2


@pytest.mark.parametrize("request_body", [
    None, {"action": "nope"}, {"action": "start", "provider": "anthropic"}, {"action": "poll"},
    {"action": "poll", "sessionId": "../../x"},
])
def test_rejects_malformed_requests(request_body):
    with pytest.raises(WorkspaceError) as caught:
        claude_sign_in.update(None, request_body)
    assert caught.value.status == 422
