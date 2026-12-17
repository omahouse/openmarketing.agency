"""A Console link whose host the model mistyped gets the Console's real host back."""

from hermes_cli.oma_workspace.links import repair_console_links

CONSOLE = "https://oma-fp7-3jzp7f87jj.agent37.app"


def test_a_dropped_letter_in_the_host_is_put_back():
    text = "Open it here: https://oma-fp7-3jz7f87jj.agent37.app/campaigns/founder-posts?view=overview."
    assert repair_console_links(text, CONSOLE) == (
        "Open it here: https://oma-fp7-3jzp7f87jj.agent37.app/campaigns/founder-posts?view=overview."
    )


def test_the_exact_host_stays_the_same():
    text = f"See {CONSOLE}/approvals?campaign=x#top and [plan]({CONSOLE}/campaigns/x)."
    assert repair_console_links(text, CONSOLE) == text


def test_unrelated_hosts_stay_the_same():
    text = ("Deck: https://presenton.ai/p/1 post: https://x.com/a/status/2 code: https://github.com/o/r "
            "other app: https://someone-else-app.agent37.app/x")
    assert repair_console_links(text, CONSOLE) == text


def test_two_links_in_one_reply_are_both_fixed():
    text = ("Plan: https://oma-fp7-3jz7f87jj.agent37.app/campaigns/a\n"
            "Approvals: https://oma-fp7-3jzpp7f87jj.agent37.app/approvals#x")
    assert repair_console_links(text, CONSOLE) == (
        f"Plan: {CONSOLE}/campaigns/a\nApprovals: {CONSOLE}/approvals#x"
    )


def test_without_a_console_address_the_text_is_unchanged(monkeypatch, tmp_path):
    monkeypatch.delenv("OMA_CONSOLE_URL", raising=False)
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    text = "https://oma-fp7-3jz7f87jj.agent37.app/campaigns/a"
    assert repair_console_links(text, "") == text
    assert repair_console_links(text) == text


def test_a_host_three_edits_away_is_not_touched():
    text = "https://oma-fp7-3xyq7f87jj.agent37.app/campaigns/a https://oma-fp7-3jz7f8j.agent37.app/x"
    assert repair_console_links(text, CONSOLE) == text


def test_odd_input_never_raises():
    assert repair_console_links(None, CONSOLE) is None  # type: ignore[arg-type]
    assert repair_console_links("https://", CONSOLE) == "https://"


def test_the_reply_is_repaired_before_it_is_saved(monkeypatch):
    """apply_llm_output_transform runs before the assistant row is first saved, so a reload shows the fixed link."""
    from types import SimpleNamespace

    from agent.turn_finalizer import apply_llm_output_transform

    monkeypatch.setenv("OMA_CONSOLE_URL", CONSOLE)
    agent = SimpleNamespace(session_id="s1", model="m", platform="api_server")
    text = "Plan: https://oma-fp7-3jz7f87jj.agent37.app/campaigns/a"
    final, transformed, pre = apply_llm_output_transform(agent, text, turn_id="t1")
    assert final == f"Plan: {CONSOLE}/campaigns/a"
    assert (transformed, pre) == (False, None), "a link repair is not a plugin rewrite"
    again, _, _ = apply_llm_output_transform(agent, text, turn_id="t1")
    assert again == final, "later callers in the same turn get the repaired text too"
