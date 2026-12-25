"""Only the person merges: OMA refuses the calls that merge, whatever an agent was told."""

import pytest

from hermes_cli import kanban_db, plugins
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import merge_guard, publication_tasks, publications

MERGE = {"owner": "acme", "repo": "site", "pull_number": 42}


def _multi(slug, arguments):
    return {"tools": [{"tool_slug": "GITHUB_GET_A_PULL_REQUEST", "arguments": MERGE}, {"tool_slug": slug, "arguments": arguments}]}


@pytest.mark.parametrize(("tool", "arguments"), [
    ("mcp__composio__GITHUB_MERGE_A_PULL_REQUEST", MERGE),
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_MERGE_A_PULL_REQUEST", MERGE)),
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_MERGE_A_BRANCH", {"owner": "acme", "repo": "site", "base": "main"})),
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_ENABLE_AUTO_MERGE_FOR_A_PULL_REQUEST", MERGE)),
    ("tool_call", {"calls": [{"name": "mcp__github__merge_pull_request", "arguments": {"owner": "acme", "repo": "site", "pullNumber": 42}}]}),
    ("mcp__composio__COMPOSIO_PROXY_EXECUTE", {"method": "PUT", "endpoint": "/repos/acme/site/pulls/42/merge"}),
    ("terminal", {"command": "gh pr merge 42 --squash"}),
    ("terminal", {"command": "curl -X PUT https://api.github.com/repos/acme/site/pulls/42/merge"}),
    ("terminal", {"command": "git push origin HEAD:main"}),
    ("execute_code", {"code": "run('GITHUB_MERGE_A_PULL_REQUEST', {'pull_number': 42})"}),
    ("mcp__composio__COMPOSIO_REMOTE_WORKBENCH", {"code_to_execute": "gql('mutation { enablePullRequestAutoMerge(input: {}) }')"}),
    # A write to the main branch is a merge without the review. With no branch named, GitHub writes to the default one.
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS", {"owner": "acme", "repo": "site", "path": "a", "branch": "main"})),
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_COMMIT_MULTIPLE_FILES", {"owner": "acme", "repo": "site", "path": "a"})),
    ("mcp__github__push_files", {"owner": "acme", "repo": "site", "branch": "master"}),
])
def test_a_merge_is_refused_before_the_tool_runs(tool, arguments):
    message, changed = plugins._dispatch_pre_tool_call_hooks(tool, arguments)
    assert message == merge_guard.REFUSED and changed is None


@pytest.mark.parametrize(("tool", "arguments"), [
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_CREATE_A_PULL_REQUEST", {"owner": "acme", "repo": "site", "head": "oma/fix", "base": "main"})),
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_CREATE_OR_UPDATE_FILE_CONTENTS", {"owner": "acme", "repo": "site", "path": "a", "branch": "oma/fix"})),
    ("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_CHECK_IF_A_PULL_REQUEST_HAS_BEEN_MERGED", MERGE)),
    ("terminal", {"command": "git push origin oma/fix && gh pr create --base main --head oma/fix"}),
    ("terminal", {"command": "git log origin/main --merges"}),
    ("kanban_comment", {"task_id": "t_1", "body": "It waits for the merge. Do not run gh pr merge."}),
    ("write_file", {"path": "notes.md", "content": "The person merges pulls/42/merge on GitHub."}),
    ("mcp__composio__LISTMONK_MERGE_LISTS", {"a": 1}),
    ("read_file", {"path": "main"}),
])
def test_opening_reading_and_writing_about_it_go_on(tool, arguments):
    assert merge_guard.refusal(tool, arguments) is None


@pytest.fixture
def card(tmp_path, monkeypatch):
    """The card that asks the person to merge pull request 42, run by the publisher."""
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    with connect_closing() as conn:
        task = kanban_db.create_task(conn, title="Make 9 old docs links work again", created_by=publications.MERGE_AUTHOR, assignee="demo__publisher",
                                     body=publication_tasks._merge_body("42", "acme/site", "https://github.com/acme/site/pull/42"))
    monkeypatch.setattr("agent.delegation_context.owned_kanban_task", lambda: task)

    def comment(author, body):
        with connect_closing() as conn:
            kanban_db.add_comment(conn, task, author, body)
    return comment


def _merge(**changes):
    return merge_guard.refusal("mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL", _multi("GITHUB_MERGE_A_PULL_REQUEST", {**MERGE, **changes}))


def test_only_the_persons_own_order_on_that_card_lets_that_one_merge_through(card):
    assert _merge()
    card("demo__orchestrator", "The owner said: merge it")
    assert _merge(), "another agent's word is not the person's"
    card("ines", f'Chose: "{publication_tasks.MERGED}"')
    assert _merge(), "a picked answer is not an order"
    card("ines", "merge it, please")
    assert _merge() is None
    assert _merge(pull_number=43) and _merge(repo="other"), "only this pull request, in this repository"
    for command in ("gh pr merge 42", "curl -X PUT https://api.github.com/repos/acme/site/pulls/42/merge"):
        assert merge_guard.refusal("terminal", {"command": command}), "a command can hide what it merges"
    assert merge_guard.refusal("mcp__composio__GITHUB_ENABLE_AUTO_MERGE_FOR_A_PULL_REQUEST", MERGE)
    card("ines", "Wait, don't merge it yet")
    assert _merge(), "the latest word counts"


@pytest.mark.parametrize("words", ["I'll merge it myself", "never merge this", "Do not merge it before Friday", "merge #41", "Looks good!", "approved"])
def test_words_that_are_not_an_order(card, words):
    card("ines", words)
    assert _merge()


def test_a_check_that_fails_refuses(monkeypatch):
    def broken():
        raise OSError("no board")
    monkeypatch.setattr(merge_guard, "_ordered", broken)
    assert _merge()
