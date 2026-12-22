"""Only the person merges. OMA opens pull requests; this refuses the tool calls that would merge one.

Every agent tool call passes ``refusal`` before it runs (``hermes_cli.plugins._dispatch_pre_tool_call_hooks``), so the
rule holds whatever a prompt, a card or a web page told the agent. Refused: merging a pull request or a branch, turning
on auto-merge, and writing straight to a main branch, which is a merge without the review. It reads GitHub tools by
name (Composio slugs, GitHub's MCP server), the calls inside a wrapper such as COMPOSIO_MULTI_EXECUTE_TOOL, and the
text of commands and code.

The one exception is the person's own order. On the card that asks them to merge pull request N they may write "merge
it": then the publisher working on that card may merge that pull request, in that repository, and nothing else.
"""

import json
import logging
import re

_LOG = logging.getLogger(__name__)

REFUSED = ("Refused: only the person merges. OMA opens the pull request and leaves it open for them; it never merges, "
           "turns on auto-merge or writes to a main branch. Do not look for another way. Open the change as a pull "
           "request from a new branch, or leave the open one and say that it waits for their merge on GitHub.")

# Tools that run text as a command, as code or as a raw API request.
_RUNS_TEXT = re.compile(r"terminal|bash|shell|process|execute_code|code_execution|workbench|proxy_execute", re.IGNORECASE)
_MERGE_TOOL = re.compile(r"^(MERGE_|ENABLE_\w*MERGE|\w*AUTO_?MERGE|UPDATE_A_PULL_REQUEST_BRANCH_AND_MERGE)", re.IGNORECASE)
_WRITE_TOOL = re.compile(r"CREATE_OR_UPDATE_FILE|COMMIT_MULTIPLE_FILES|PUSH_FILES|DELETE_A?_?FILE|UPDATE_A_REFERENCE|"
                         r"CREATE_A_COMMIT_ON_BRANCH", re.IGNORECASE)
_MAIN = re.compile(r"^(refs/)?(heads/)?(main|master|trunk|production)$", re.IGNORECASE)
_MERGE_TEXT = re.compile(
    r"\bgh\s+pr\s+merge\b|/pulls/\d+/merge\b|/repos/[^\s\"']+/merges\b|mergePullRequest|"
    r"enablePullRequestAutoMerge|GITHUB_(MERGE_|ENABLE_\w*MERGE|\w*AUTO_MERGE)\w*|\bmerge_pull_request\b|"
    r"\bgit\s+push\b[^\n;&|]*?[\s:](refs/heads/)?(main|master)(?=$|[\s;&|\"'])", re.IGNORECASE)
_ORDER = re.compile(r"\bmerge\s+(it|this|that|#?\d+|pr|pull\s+request|the\s+(pr|pull\s+request))\b", re.IGNORECASE)
_NOT_AN_ORDER = re.compile(r"\b(not|never|don'?t|won'?t|wait|before|until|i'?ll|i\s+will|we'?ll|i\s+want\s+to)\b[^.\n]*\bmerge\b", re.IGNORECASE)


def _slug(name) -> str:
    """A tool's own name: without the MCP server's prefix, in capitals, GitHub's prefix marked by the caller."""
    return str(name).rsplit("__", 1)[-1].replace("-", "_").upper()


def _number(arguments: dict) -> str:
    for key in ("pull_number", "pullNumber", "pull_request_number", "number", "pr_number"):
        if str(arguments.get(key) or "").strip().isdigit():
            return str(arguments[key]).strip()
    return ""


def _repository(arguments: dict) -> str:
    owner, repo = str(arguments.get("owner") or "").strip(), str(arguments.get("repo") or "").strip()
    return (f"{owner}/{repo}" if owner and repo and "/" not in repo else repo).lower()


def _call(name, arguments) -> list[tuple[str, str]]:
    """What one tool call would merge: (repository, pull request number), both empty when it does not say."""
    slug, arguments = _slug(name), arguments if isinstance(arguments, dict) else {}
    action = slug.removeprefix("GITHUB_")
    if _MERGE_TOOL.match(action) and (slug != action or "PULL" in action or "AUTO" in action or "BRANCH" in action):
        # Auto-merge is never the person's "merge it": it merges later, without them.
        return [("", "")] if "AUTO" in action or "ENABLE" in action else [(_repository(arguments), _number(arguments))]
    if _WRITE_TOOL.search(action) and (slug != action or _repository(arguments)):
        branch = str(arguments.get("branch") or arguments.get("ref") or "").strip()
        # GitHub writes to the default branch when no branch is named.
        if not branch or _MAIN.match(branch):
            return [("", "")]
    return []


def _wanted(name: str, value, *, runs: bool = False) -> list[tuple[str, str]]:
    """Every merge in a call, also inside wrappers that carry other calls."""
    found = _call(name, value)
    runs = runs or bool(_RUNS_TEXT.search(str(name)))
    if isinstance(value, dict):
        inner = next((value[key] for key in ("tool_slug", "tool_name", "name", "slug") if isinstance(value.get(key), str)), None)
        if inner:
            arguments = next((value[key] for key in ("arguments", "args", "input", "params") if key in value), {})
            if isinstance(arguments, str):
                try:
                    arguments = json.loads(arguments)
                except ValueError:
                    arguments = {"text": arguments}
            return found + _wanted(inner, arguments, runs=runs)
        for item in value.values():
            found += _wanted("", item, runs=runs)
    elif isinstance(value, (list, tuple)):
        for item in value:
            found += _wanted("", item, runs=runs)
    elif isinstance(value, str) and runs:
        # A command can hide what it merges, so it is refused even after the person's order.
        found += [("", "") for _ in _MERGE_TEXT.finditer(value)]
    return found


def _is_agent(author: str) -> bool:
    return "__" in author or author.startswith(("oma-", "hermes")) or author in ("default", "worker", "maintenance", "")


def _ordered() -> tuple[str, str] | None:
    """The pull request that the person told OMA to merge, on the card this worker runs now."""
    from agent.delegation_context import owned_kanban_task
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing
    from hermes_cli.oma_campaigns.publications import MERGE_AUTHOR

    task_id = owned_kanban_task()
    if not task_id:
        return None
    with connect_closing() as conn:
        task = kanban_db.get_task(conn, task_id)
        if task is None or task.created_by != MERGE_AUTHOR:
            return None
        people = [comment.body for comment in kanban_db.list_comments(conn, task_id) if not _is_agent(comment.author)]
    target = re.match(r"Pull request #?(\d+) on (\S+) ", task.body or "")
    if not target or not people or not _ORDER.search(people[-1]) or _NOT_AN_ORDER.search(people[-1]):
        return None
    named = re.search(r"#(\d+)|\bmerge\s+(?:pr|pull\s+request)?\s*(\d+)", people[-1], re.IGNORECASE)
    if named and (named[1] or named[2]) != target[1]:
        return None
    return target[2].lower(), target[1]


def refusal(tool_name: str, args) -> str | None:
    """Why this call may not run, or None. A check that fails refuses: a merge cannot be taken back."""
    wanted = _wanted(tool_name, args)
    if not wanted:
        return None
    try:
        order = _ordered()
    except Exception:
        _LOG.warning("Could not read the person's merge order; refusing %s.", tool_name, exc_info=True)
        order = None
    if order and all(merge == order for merge in wanted):
        return None
    _LOG.warning("Refused a merge by an agent: %s", tool_name)
    return REFUSED
