---
name: oma-campaign-state
description: Update a campaign's state.yaml (done, doing, next) when a run moved its work and state-status says an update is due.
version: 0.3.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, campaigns, state]
    related_skills: [oma-campaign-learning, oma-campaign-comms]
---

# OMA Campaign State Skill

A campaign's `state.yaml` is a glance at what it did, is doing and will do next. The Console shows it on the Overview,
and other team leads check its `doing` and `next` for clashes. It is not a log or a copy of the plan. OMA allows one
update an hour (any time while the file is missing or invalid) and records when each one was made.

## When to Use

- Your run queued, finished, blocked, dropped or rescheduled work, or changed the goals or plan, and
  `state-status` says `state_update_due: true`. Your SOUL tells you to check that first; when it isn't due, don't
  load this skill.

Don't use for: what the campaign learned (`oma-campaign-learning`) or another campaign's state (`oma-campaign-comms`).

## Procedure

Run each command in `terminal` with the prefix `hermes --run-module hermes_cli.oma_campaigns`.

1. **Read** the current state with `campaign-state <your campaign id>` (your profile name before
   `__orchestrator`). Fix anything `state_error` names.
2. **Write** the whole new state to a file with `write_file`:

```yaml
done:   # 1–2 most important things finished recently, newest first
  - Notion comparison page went live on the blog.
doing:  # 1–2 main things in progress
  - "X @acme: one link post per new page."
next:   # 1–2 things coming next, dates at the end when known
  - Coda comparison page goes live Dec 22.
```

3. **Save** it with `state-save < <file>`. OMA validates it, writes `state.yaml` and records the time. Never edit
   `state.yaml` directly.

Rules OMA validates: exactly `done`, `doing` and `next`, each a list (`[]` when empty) of at most 2 strings of up to
120 characters. One short sentence per item (what, where, when), with no links, IDs or log detail. Move items
Next → Doing → Done. Quote an item containing `: ` or starting with a YAML special character.

Done when `state-save` answers with your `state` and `state_updated_at`.

## Pitfalls

- `state-save` refusing with "update it again after …" means an update was made within the hour: stop, and leave
  the change to a later run.
- Everyone in the workspace reads it: never write secrets, credentials or personal data.
- Don't copy goals, plan, tools, mode or lifecycle into it; OMA shows those live, and a copy goes stale.

## Verification

- `state-status` shows the new `state_updated_at` and `state_update_due: false`.
