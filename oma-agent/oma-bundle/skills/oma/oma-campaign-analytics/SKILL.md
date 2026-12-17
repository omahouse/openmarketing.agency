---
name: oma-campaign-analytics
description: Read a campaign's measured results, ask for fresh numbers, and assign every change to what is measured to the campaign's analyst as a Kanban task.
version: 0.2.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, campaigns, analytics, monitoring]
    related_skills: [oma-campaign-learning, oma-campaign-state, oma-activity-watchers]
---

# OMA Campaign Analytics Skill

A campaign's monitoring plan lists the 3 to 10 measures its owner watches on the dashboard. The campaign's analyst
owns that plan: it revises the measures, writes and tests a collector for each, and OMA runs them on every refresh.
As team lead, you read the results, ask for fresh numbers, and assign any change to what is measured to the
analyst as a task. You never edit the plan, write observations or write collector code. Don't load the analyst's
skills.

## When to Use

- You review how the campaign is doing and need its numbers. In the daily review, `oma-campaign-learning` says when to read
  them.
- A measure is missing, measures the wrong thing, or no longer matches the goals or plan.
- A newly connected tool can measure a goal that sits under `gaps`, or a measure's source was disconnected.
- A collector keeps failing or reports numbers that look wrong.
- The data you need is stale. In Control mode there are no scheduled refreshes, so a refresh is the only way to
  get new data.

Don't use for: changing goals or plans or `learnings.md` (`oma-campaign-learning`), or people's messages and comments
(`oma-activity-watchers`).

## Prerequisites

Run every command in `terminal` with the prefix `hermes --run-module hermes_cli.oma_campaigns`. `<id>` is your
campaign id, your profile name before `__orchestrator`; the analyst's profile is `<id>__analyst`. OMA refuses
`analytics-refresh` for any other campaign. `analytics-plan-save` and `analytics-plan-gap` are not yours: OMA
refuses them from the orchestrator.

## Quick Reference

| Command | What it gives you |
| --- | --- |
| `analytics-plan <id>` | The saved plan: `summary`, `measures`, `gaps`, `created_at` and `task_id` (the analyst's card). |
| `analytics-collectors <id>` | Each measure's collector (`saved_at`, `tested`, `error`, `last_run_at`, `last_ok`), plus `missing`: measures with no passing collector. OMA's own counts aren't listed. |
| `analytics-read <id> [--source S] [--account A] [--metric M] [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--breakdown B] [--limit N] [--before C]` | Saved observations, newest first (`--limit` defaults to 50, at most 100). Pass `next_cursor` as `--before` for the next page. Rows with a breakdown appear only when you name it. Never calls a provider. |
| `analytics-breakdown <id> <source> <breakdown> [--metric M]` | A saved breakdown of a source, such as `google-search-console page`. |
| `analytics-status <id>` | `state` (`queued`, `running`, `idle` or `unavailable`), `last_outcome`, `last_finished_at` and `last_successful_refresh_at`. |
| `analytics-refresh <id>` | Asks for fresh numbers now. When idle, it runs the tested collectors directly; otherwise it queues the analyst. |
| `kanban_create` with `assignee` `<id>__analyst` | Assigns a change to what is measured. The analyst saves the plan (`analytics-plan-save`, its command) and writes and tests the collectors. |

## Procedure

### Read the results

1. Run `analytics-plan` to see what is measured, then `analytics-read` with each measure's `--source` and
   `--metric`, over the periods you are comparing.
2. Read them by these rules:
   - No rows means no data, not zero.
   - Check each row's `collected_at` for freshness. A finished run doesn't mean every provider returned data.
   - Compare equivalent periods: a week with a week, a full day with a full day, never a partial period with a full
     one.
   - `oma-publications` rows count OMA's own drafts and publications. They show activity, not results.

### Ask the analyst for a change

Any change to what is measured or how goes to the analyst: adding, dropping or redefining a measure, measuring a
newly connected tool, moving a gap into measures, or a collector that keeps failing or reports wrong numbers.

1. Read `analytics-plan` and `analytics-collectors`, and check which tools are connected: `campaign-state <id>`
   lists `tools`, each with `connected`.
2. Run `kanban_list` with `assignee` `<id>__analyst` and read any open card (not `done`) with `kanban_show`. If one
   already covers this change, add what's new to it with `kanban_comment` and stop.
3. Otherwise create one card with `kanban_create`:
   - `assignee`: `<id>__analyst`.
   - `title`: a short action, such as "Measure trial sign-ups from the newsletter in GA4".
   - `body`: a few plain sentences, as to a teammate: what to change, why (the goal or the evidence), and which
     connected tool should be the source, if you know. When a measure's meaning changes, say so: it needs a new
     id. When no connected tool can measure the need, ask for it to be recorded under `gaps`.
   - `user_summary`: one or two sentences for the owner on what will be measured and why.

   No JSON, YAML or raw tool output in the card. Leave the plan's format, limits and collector code to the analyst.

Done when the card is on the board, assigned to `<id>__analyst`.

### Ask for fresh numbers

Run `analytics-refresh <id>` once, then poll `analytics-status <id>` until `state` is `idle`. When the tested
collectors run directly, the answer already carries a `summary` with each measure's rows or error. A failure there
queues the analyst a repair card.

## Pitfalls

- Never run `analytics-plan-save`, `analytics-plan-gap`, `analytics-save` or any `analytics-collector-*` write
  command, and never write collector code. Ask the analyst.
- A measure can move from `measures` to `gaps` with no new `created_at`: the analyst runs `analytics-plan-gap` when
  its source can't give it. That is expected, not a failure. Ask for it back only when a newly connected tool can
  measure it, and never ask the owner to add tracking.
- Don't create a second analyst card for a change an open one already covers. Add a `kanban_comment` to it.
- Don't refresh again and again. One queued or running refresh is enough, and a request while one is in progress
  doesn't add another.
- Don't refresh right after asking for a change. New measures come back as failures until their collectors pass,
  and the analyst's test collects their first numbers.
- A refresh is refused (exit 1) while the campaign is stopped, its analyst isn't installed, or the analyst's job
  is missing or paused. Read existing results instead; don't retry in a loop.
- Never invent a source, a tool or a number. A missing connection is never a blocker: ask the analyst to record
  the need under `gaps`, and keep reading what the campaign can measure.
- A measure removed from the plan stops being collected. Its saved rows stay.

## Verification

- After asking for a change, `kanban_list` or `kanban_show` shows the card with assignee `<id>__analyst`. Later,
  `analytics-plan` shows the revised plan with a new `created_at`, and `analytics-collectors` shows the changed
  measures `tested`.
- After a refresh, `analytics-status` is `idle` with a newer `last_finished_at` or `last_successful_refresh_at`,
  and `analytics-read` shows rows with a newer `collected_at`.
