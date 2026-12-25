"""A publisher card that delivers no listing (reading a form behind a sign-in) stops on a mail OMA can't trust: OMA
writes the owner's question itself, always with a yes, and only the owner's own click lets the mail be read."""

from base64 import urlsafe_b64encode
import json
from time import time

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli.config import atomic_config_replace
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import directory_web as web, waiting
from hermes_cli.oma_campaigns.block_triage import TRIAGE_AUTHOR
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace.blocked_tasks import blocker
from hermes_cli.oma_workspace.server import update_workspace_task
from plugins.kanban.dashboard.plugin_api import _compact_task_detail
from tests import oma_campaign_fixtures
import tools.kanban_tools  # registers the kanban tools
from tools.registry import registry

bundle = oma_campaign_fixtures.bundle
BOARD, PUBLISHER = "campaign-demo", "demo__publisher"
DIRECTORY, EMAIL = "saasaitools-com", "listings@demo.example"
MAIL = {"directory_id": DIRECTORY, "email": EMAIL}
ANSWERS = ["Yes, open it", "No, skip SaaS AI Tools", "I confirmed it myself"]


class Gmail:
    def __init__(self, *messages):
        self.messages = messages

    def mailbox(self, address, account_id=None):
        return "ca-pinned"

    def fetch_messages(self, account_id, address, query, *, limit=10):
        return list(self.messages)


def _code_mail(code, at, *, dmarc="pass"):
    """A sign-in code for SaaS AI Tools that comes from another company's address."""
    return {"messageId": f"m{at}", "internalDate": str(at * 1000), "payload": {"mimeType": "text/plain", "headers": [
        {"name": "From", "value": "Sam <sam@maker.example>"}, {"name": "To", "value": EMAIL},
        {"name": "Subject", "value": "Your SaaS AI Tools sign-in"}, {"name": "Message-ID", "value": f"<m{at}@maker.example>"},
        {"name": "Authentication-Results", "value": f"mx.google.com; dmarc={dmarc} header.from=maker.example"},
    ], "body": {"data": urlsafe_b64encode(f"Your sign-in code is {code}".encode()).decode().rstrip("=")}}}


@pytest.fixture
def card(bundle, monkeypatch):
    """Start the publisher on a form read; returns the campaign's home and a function that starts such a card."""
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_replace(path, {**read_mapping(path), "model": "provider/test-model"})
    assert main(["install", "demo"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    monkeypatch.setenv("HERMES_PROFILE", PUBLISHER)
    monkeypatch.setenv("HERMES_KANBAN_BOARD", BOARD)

    def start():
        with connect_closing(board=BOARD) as conn:
            task_id = kb.create_task(conn, title="Read the SaaS AI Tools form signed in", assignee=PUBLISHER)
            claim = kb.claim_task(conn, task_id, expect_assignee=PUBLISHER)
        monkeypatch.setenv("HERMES_KANBAN_TASK", task_id)
        monkeypatch.setenv("HERMES_KANBAN_RUN_ID", str(claim.current_run_id))
        return task_id

    return home, start


def _block(**extra):
    return json.loads(registry.dispatch("kanban_block", {
        "reason": "Drop SaaS AI Tools or try once more?", "user_summary": "The code came from sam@maker.example.",
        "kind": "needs_input", "mail": MAIL, **extra}))


def _shown(task_id):
    with connect_closing(board=BOARD) as conn:
        detail = _compact_task_detail(conn, kb.get_task(conn, task_id))
        return blocker(detail["task"], detail), kb.list_comments(conn, task_id)


def _choose(task_id, option):
    return update_workspace_task(BOARD, task_id, {"action": "choose", "author": "me@x.com", "option": option,
                                                  "blockEvent": _shown(task_id)[0]["block"]["event"]})


def test_the_owners_yes_on_a_form_read_lets_oma_sign_in_with_a_new_code(card):
    home, start = card
    task_id, asked_at = start(), int(time()) - 5 * 3600
    inbox = lambda since, *mails: web.directory_inbox(home, DIRECTORY, EMAIL, since, gmail=Gmail(*mails))
    old = _code_mail("551122", asked_at)
    refused = inbox(asked_at - 60, old)
    assert refused["mismatch"] and "551122" not in str(refused)
    assert "`kanban_block`" in refused["hint"] and json.dumps(MAIL) in refused["hint"], "a form read has no listing to finish"

    assert "error" not in _block()
    shown, comments = _shown(task_id)
    assert shown["block"]["options"] == ANSWERS
    question = shown["blockReason"]
    assert question.startswith("Is this mail really from SaaS AI Tools?") and "sam@maker.example" in question
    # The owner can look at the mail before they answer.
    assert question.endswith(f"\n\n[See this mail in Gmail](https://mail.google.com/mail/?authuser=listings%40demo.example"
                             f"#search/in%3Aanywhere+rfc822msgid%3Am{asked_at}%40maker.example)")
    assert "try once more" not in question and comments[-1].user_summary == question, "OMA's words, not the agent's"
    with connect_closing(board=BOARD) as conn:
        assert not [task for task in kb.list_tasks(conn) if task.created_by == TRIAGE_AUTHOR], "it is the owner's to say"

    assert _choose(task_id, 0)["status"] == "ready"
    assert "sam@maker.example is real" in _shown(task_id)[1][-1].body
    # The code died while the card waited: OMA asks the site for a new one instead of typing it, and asks nobody again.
    stale = inbox(asked_at - 60, old)
    assert not stale["found"] and "mismatch" not in stale and "new code" in stale["hint"]
    now = int(time())
    fresh = inbox(now - 30, old, _code_mail("908172", now))
    assert fresh["owner_approved"] and fresh["code"] == "908172"
    # A mail that only claims the sender's address is still refused.
    assert not inbox(now - 30, old, _code_mail("666666", now, dmarc="fail")).get("code")


def test_only_the_owners_click_opens_the_mail(card):
    home, start = card
    at = int(time()) - 60
    read = lambda *mails: web.directory_inbox(home, DIRECTORY, EMAIL, at - 60, gmail=Gmail(*mails))
    task_id = start()
    assert "nothing to ask" in _block()["error"]
    assert read(_code_mail("551122", at))["mismatch"]
    assert "leave out options" in _block(options=["Yes"])["error"]
    assert "error" not in _block()
    event = _shown(task_id)[0]["block"]["event"]
    with pytest.raises(ValueError, match="owner's own click"):
        waiting.answer(home, "demo", task_id, event, "Yes, open it", "OMA")
    assert _choose(task_id, 1)["status"] == "ready"
    assert "directory-existing skip saasaitools-com" in _shown(task_id)[1][-1].body
    assert read(_code_mail("551122", at))["mismatch"], "a no leaves it closed"

    with connect_closing(board=BOARD) as conn:
        assert kb.complete_task(conn, task_id, summary="Skipped.")
    # A listing's own card asks through its publication, and a fake is never offered to open.
    fake = start()
    with connect_closing(board=BOARD) as conn:
        conn.execute("UPDATE tasks SET created_by = 'oma-publications' WHERE id = ?", (fake,))
        conn.commit()
    assert "sender_mismatch" in _block()["error"]
    with connect_closing(board=BOARD) as conn:
        conn.execute("UPDATE tasks SET created_by = 'orchestrator' WHERE id = ?", (fake,))
        conn.commit()
    assert read(_code_mail("551122", at, dmarc="fail"))["mismatch"][0]["why"] == web.FAKE
    assert "error" not in _block()
    assert _shown(fake)[0]["block"]["options"] == [ANSWERS[1], ANSWERS[2]]
