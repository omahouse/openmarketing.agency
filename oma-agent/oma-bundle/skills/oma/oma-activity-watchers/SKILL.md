---
name: oma-activity-watchers
description: Add, fix, retune, skip or remove the activity watchers that bring people's messages, comments and mentions on a campaign's connected tools to its team lead within minutes.
version: 0.1.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, campaigns, activity, watchers]
    related_skills: [oma-campaign-analytics, oma-campaign-learning]
---

# OMA Activity Watchers Skill

An activity watcher is a small Python function, `check(ctx)`, that you write once per connected tool. OMA runs it
every few minutes without a model and puts new activity from people (DMs, comments, mentions, replies, emails, form
entries) on one card for you. You can manage watchers whenever you see a need, not only when OMA queues a
"Set up the activity watcher" or "Repair the campaign's activity watchers" card. This skill doesn't cover analytics
(`oma-campaign-analytics`). It also doesn't cover answering the activity itself: that is the card's job.

## When to Use

- A tool was connected or its connection changed, and `activity-watchers` shows it `missing` or `stale`.
- A watcher is `failing`, or stays `untested` after a save.
- A watcher misses activity it should report, reports the brand's own messages, or reports items twice.
- A tool hits rate limits, or needs checking more or less often.
- A tool turns out to carry nothing people send (skip it), or a skipped tool now does (write a watcher for it).

Don't use for: replying to the activity a watcher found, or measuring results (`oma-campaign-analytics`).

## Prerequisites

Run every command in `terminal` with the prefix `hermes --run-module hermes_cli.oma_campaigns`. Only the campaign's
team lead (`<campaign_id>__orchestrator`) may run them. `<id>` is your campaign id, your profile name before
`__orchestrator`, and `<tool-id>` is a tool id as `activity-watchers` lists it.

## Quick Reference

| Command | What it does |
| --- | --- |
| `activity-watchers <id>` | Each tool's `state`, `every`, `last_run_at`, `error`, `skipped`, `tested_at` and `waiting`, plus `missing`: tools in state `missing`, `stale` or `untested`. |
| `activity-watcher-save <id> <tool-id> [--every MINUTES] < watcher.py` | Saves the code (at most 20,000 characters). `--every` is 5 to 60 minutes, default 10; left out, it keeps the previous value. New code is `untested` and doesn't run until it passes a test. |
| `activity-watcher-test <id> <tool-id>` | Replays the last 24 hours of real activity, then makes two quiet runs and a renamed-field run that must raise. Answers `passed` plus `replayed_items`, `sample` and `quiet_provider_calls`, or `passed: false` with `error`. |
| `activity-watcher-skip <id> <tool-id> --reason "..."` | Records that the tool carries nothing people send (analytics, publish-only, storage) and deletes its code. |
| `activity-watcher-wait <id> <tool-id> --until <ISO 8601 UTC> --reason "..."` | Records that the provider is out until its reset (at most 48 hours ahead), such as a used-up daily quota. The watcher next runs at that time, and its failures before then open no repair card. A failure after it does; a passing run or test ends the wait. |
| `activity-watcher-remove <id> <tool-id>` | Deletes the watcher and its record. The tool shows as `missing` again. |
| `activity-check <id>` | Runs every tested watcher now. New items go on a card for you. |

| State | Meaning |
| --- | --- |
| `missing` | Connected, with no watcher and no skip recorded. |
| `stale` | The connection changed since the watcher was tested or the tool was skipped. |
| `untested` | The saved code hasn't passed a test yet. |
| `skipped` | Recorded as having nothing to watch. `skipped` holds the reason. |
| `running` | Tested. It runs on schedule. |
| `failing` | Its last scheduled run raised. `error` says why. |
| `waiting` | Its last run raised during an outage recorded with `activity-watcher-wait`. `waiting` holds the reset time and reason. |
| `disconnected` | The tool is no longer connected. OMA retires its watcher by itself. |

## Procedure

1. **Check the state** with `activity-watchers <id>`, and decide what the tool needs.
2. **Decide whether to watch the tool at all.** If it carries nothing people send to the campaign, skip it with a
   plain reason and stop. A tool whose connection can't read anything people send is skipped too, with that reason.
   A used-up quota or rate limit is not missing access, and until it resets the platform's other errors can be
   the same limit in other words ("forbidden", "check your permissions"). Then don't skip: park the card with
   `kanban_schedule` and `SCHEDULED_UNTIL=<the reset time, ISO 8601 UTC>` in the reason, and go on when it wakes.
3. **Explore the tool read-only with your own tools.** Find its read tools for incoming activity and call them. Look
   at real responses: field names, timestamp format, pagination, how it reports errors, and how to tell the
   brand's own messages apart. Never send, reply or change anything.
4. **Write `def check(ctx):`** following the contract and rules below, in a file you create with `write_file`.
5. **Save** it with `activity-watcher-save <id> <tool-id> [--every MINUTES] < watcher.py`. Choose a longer
   interval for tools with tight rate limits.
6. **Test** it with `activity-watcher-test <id> <tool-id>`. When it fails, fix what `error` names, save again
   and test again. Repeat until it passes. If the answer carries a `note` that the last day had no activity, also
   check your code by hand on made-up responses: one new item, a burst of 80 across many threads, two items with
   the same timestamp, the brand's own message and an item with no text.
7. **Reply on the card** (or in your run's reply) with what the watcher covers and what the connection can't see.

Done when `activity-watchers` shows the tool `running` or `skipped`.

On a repair card, first find the cause with one more read call. When it is a used-up quota that the error hides
("Access forbidden"), the code is fine: run `activity-watcher-wait` with the reset time (YouTube's daily quota resets
at midnight Pacific time) and reply with that. Don't rewrite the watcher for it, and don't skip the tool.

**To retune how often it runs,** save the same code again with a new `--every` and test it again. The save stops
it until the test passes.
**To repair a `failing` watcher,** read its `error` first. If the account is disconnected, expired or unauthorized,
that is a connection problem: Campaign → Tools already shows it to the person, so note it once and leave the
code alone. Otherwise, find the cause with your own tools (a changed tool, argument or response shape). Then fix
the code, save it and test it.

## The Contract

- `ctx.tool(server, tool_name, arguments)` calls one of your MCP routes and returns the decoded JSON. `ctx.servers`
  lists the routes. It is the only way out of the sandbox: no files and no network. Call Composio tools through
  `COMPOSIO_MULTI_EXECUTE_TOOL` with `{"tools": [{"tool_slug": ..., "arguments": {...}}]}`, as you did while
  exploring. Each tool's data comes back at `["data"]["results"][i]["response"]["data"]`. OMA adds the account the
  owner chose for the app in Campaign → Tools, so leave `account` out.
- Imports allowed: json, math, statistics, re, datetime, collections, itertools, functools, decimal, urllib.parse,
  zoneinfo.
- `ctx.checkpoint` is what your last run returned, or None. When it is None, report activity newer than `ctx.since`
  (a UTC datetime). `ctx.now` is the current UTC time.
- Return `{"items": [...], "checkpoint": <JSON>}`, with the checkpoint at most 16 KB. Each item needs an `id`
  (stable, unique, at most 300 characters), a `kind` (message, comment, mention, reply, review, order, form, email or
  other) and a `summary` (what the person said; OMA keeps 500 characters). It may also have `url`, `author` and `at`.
  Report only other people's activity, never the brand's own messages or replies.
- Limits per run: 50 items, 20 `ctx.tool` calls and 50 provider calls. Each tool inside
  `COMPOSIO_MULTI_EXECUTE_TOOL` counts as one provider call, so batch reads into one call. OMA refuses any tool
  whose name has a write verb (send, reply, post, create, update, delete, mark, archive and so on).

Rules a watcher must never break:

1. **Never skip activity.** Late is fine; lost is not. Handle the oldest first. When there is more than one run can
   return, return the oldest 50 and set the checkpoint just after the last one. The next run continues from there.
2. **Strict about structure, lenient about content.** Read lists, IDs, timestamps and pagination fields strictly
   (`data["items"]`, not `data.get("items") or []`). Raise when a call fails, when the provider reports an error
   (some put one inside a successful response) or when a structural field is missing. OMA treats an exception as
   broken and an empty list as nothing new. Text and names may be empty: give those a placeholder summary such as
   `"(photo or attachment, no text)"` and never raise over content. Sort with an explicit key, because two items
   can share a timestamp.
3. **Cheap when nothing happens.** Keep the checkpoint a position in time (the newest provider timestamp handled,
   or the provider's cursor) plus the few IDs that share it. Never keep a list of everything seen. Read
   newest-first lists only until you pass the checkpoint, and use provider filters (such as Gmail's `after:`). A
   run with nothing new may make at most 10 provider calls.

This example only shows the shape. The server, tool, fields and pagination are made up, so take the real ones from
your exploration:

```python
from datetime import datetime

OWN_ID = "1234567"  # the brand's own account id, found while exploring

def check(ctx):
    cp = ctx.checkpoint or {"at": ctx.since.isoformat(), "ids": []}
    since, found, cursor = datetime.fromisoformat(cp["at"]), [], None
    while True:  # newest first, until a page reaches the checkpoint
        page = ctx.tool("SERVER", "list_comments", {"limit": 50, **({"cursor": cursor} if cursor else {})})
        if page.get("error"):
            raise RuntimeError(f"provider error: {page['error']}")
        rows = page["comments"]
        for row in rows:
            at = datetime.fromisoformat(row["created_at"])
            if (at > since or (at == since and row["id"] not in cp["ids"])) and row["author_id"] != OWN_ID:
                found.append((at, row["id"], row))
        cursor = page["next_cursor"]
        if not rows or cursor is None or datetime.fromisoformat(rows[-1]["created_at"]) < since:
            break
    found = sorted(found, key=lambda entry: (entry[0], entry[1]))[:50]
    if not found:
        return {"items": [], "checkpoint": cp}
    last = found[-1][0]
    return {
        "items": [{"id": rid, "kind": "comment", "at": at.isoformat(), "author": row.get("author_name") or "",
                   "summary": row.get("text") or "(photo or attachment, no text)"} for at, rid, row in found],
        "checkpoint": {"at": last.isoformat(),
                       "ids": [rid for at, rid, _ in found if at == last] + (cp["ids"] if last == since else [])},
    }
```

## Pitfalls

- Never ask the owner to reconnect a tool or grant more access (write, post or private-message scopes) for a
  watcher. Many campaigns only read a platform, so their connections must stay read-only. Watch what the
  connection can read now, and name what it can't see.
- The test treats the replayed day as history. Scheduled runs start where it stopped, so nothing it replayed ever
  reaches a card. Before you re-save a `running` watcher, run `activity-check <id>` so new activity reaches a card
  first. After a fix to a `failing` or `missing` watcher, check the tool with your own tools for activity since its
  `last_run_at`, and handle what nobody saw.
- A failed test stops a watcher that was running until a test passes. Don't re-test working code just to check it.
- Don't rewrite code to work around a disconnected or expired account: Campaign → Tools already shows it.
- `--every` exists only on save, and a save always needs a new test.
- Don't skip a tool to silence a failing watcher. Fix it, or skip it only when the tool truly carries nothing
  people send.
- A watcher that failed on a used-up quota or rate limit is not broken: its next run tries again. Don't rewrite or
  skip it; a longer `--every` helps only when it keeps happening.
- In Control mode, OMA doesn't run watchers on schedule. `activity-check <id>` runs them on demand.

## Verification

- `activity-watchers <id>` shows the tool `running` with a `tested_at`, or `skipped` with your reason, and the
  tool is not in `missing`.
- For a repaired watcher, `last_run_at` moves forward after its next scheduled run, and `error` stays empty.
