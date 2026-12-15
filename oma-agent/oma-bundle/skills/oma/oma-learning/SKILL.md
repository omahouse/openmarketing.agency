---
name: oma-learning
description: Learn from a campaign's results at the end of every team-lead run, keep its learnings.md and state.md current, and revise its goals and plan with plan-save.
version: 0.1.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, campaigns, learning, memory]
    related_skills: [oma-campaign-comms, oma-campaigns, oma-agents]
---

# OMA Learning Skill

A campaign's team lead owns its goals and plan and keeps them true to what the campaign finds out. This is the
learn step that ends every team-lead run: read what is new, keep what the campaign knows in `learnings.md` and what
it is doing now in `state.md`, and change the goals or plan only when the evidence calls for it. It does not design
or provision campaigns (`oma-campaigns`) or read and message other campaigns (`oma-campaign-comms`).

## When to Use

- A card or scheduled run asks you to follow the Learn and Adapt steps. OMA ends every team-lead card (a
  teammate's finished work, a blocked card, changed tools) and every scheduled team-lead run with that request.
  There is no separate review schedule, and saving results queues no card: this step is where results are read.
- The default agent is asked to revise an installed campaign's goals or plan from its results.

Don't use for: drafting a new campaign or editing one that isn't installed (`oma-campaigns`). Workers, publishers,
analysts and `maintenance` can't load this skill, and OMA refuses `plan-tools` and `plan-save` from them.

## Prerequisites

- Run every command in `terminal` with the prefix `hermes --run-module hermes_cli.oma_campaigns`.
- A team lead (`<campaign_id>__orchestrator`) may leave out `<id>` in `plan-tools` and `plan-save`; OMA uses its
  own campaign and refuses any other. The default agent must name the campaign. `analytics-read` always takes it.
- Edit `learnings.md` and `state.md` at the `learnings_path` and `state_path` that `plan-tools` returns.

## Quick Reference

| Command | What it gives you |
| --- | --- |
| `plan-tools [<id>]` | `goals`, `plans`, `flow`, `tools` and their `changes`, `learnings` and `learnings_path`, `state` and `state_path`, `recent_changes` (the last five revisions and their reasons), `tools_digest`, `plans_revision`, `results_through` (latest saved results day) and `results_learned_through` (day last learned from). |
| `analytics-read <id> [--source S] [--account A] [--metric M] [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--limit N] [--before C]` | Saved results, newest first, `--limit` rows (default 50, at most 100). When `next_cursor` is set, pass it as `--before` for the next page. Never calls a provider. |
| `plan-save [<id>] --reviewed <tools_digest> --revision <plans_revision> [--reason "..."] [--results-through <date>] < <file>` | Saves the revised goals, plans and flow from the JSON file (step 5). Answers with `changed_items`, `flow_cleared` and `results_learned_through`. |

## Learn and Adapt

Work through the steps in order. Many runs teach nothing new: then you edit no file, save only if step 5 says
so, and say in step 6 that nothing needed to change.

### 1. Read what you already know

Run `plan-tools`. Its `learnings`, `state`, `goals`, `plans` and `recent_changes` are what the campaign already
knows and does; check this run's result against them before deciding anything.

**New results:** read them only when `results_through` is set and `results_learned_through` is empty or earlier.
Run `analytics-read <campaign_id> --start <the day after results_learned_through>` (no `--start` when it is empty)
and page with `--before` until you have every new day. To judge them, also read the equivalent earlier period:
compare a week with a week and a full day with a full day, never a partial day with a full one. Otherwise skip
`analytics-read`: nothing has been saved since the last read.

**Other campaigns:** when a decision touches another campaign's ground (the same account, audience, topic, launch
or venue), load `oma-campaign-comms` with `skill_view` and read what that campaign is doing and knows first; ask
its team lead when its files don't answer what you need.

Done when you can say what this run taught (from the card's result, new results, or a person's answer), or that
it taught nothing.

### 2. Keep the campaign's memory

`learnings.md` is what the campaign knows, not a diary of what happened. Edit it at `learnings_path` with `patch`
(or `write_file` when it doesn't exist yet) only when the run showed something that should shape later work:

```markdown
## Audience
- Comparison pages convert best: they bring 3 of 4 organic trial sign-ups (GA4, last 30 days).

## Channels
- r/selfhosted removes launch posts; answering setup questions there is welcome (2 posts removed, 5 answers kept).

## Access
- X posting works through the connected @acme account.
```

- **One standing fact per line**, under a short topic heading (for example Audience, Messaging, Channels, Content,
  Access, Constraints): the claim, then brief evidence in parentheses (metric and period, or the card or artifact).
- **Write what is true now.** Don't start lines with dates. Keep a date only when the fact depends on it
  (`free listing until 2027-01-31`).
- **Learn from outcomes, not activity:** what moved a goal's measure, what a venue or audience rejected or
  rewarded, what turned out impossible, what a person told the team. "Posted 3 articles" is activity; leave it out.
- **Verified facts live here, not in the plan:** an account or access check that passed, a watcher that works, and
  the IDs that prove them.
- **Update in place.** A finding that confirms a fact refreshes its evidence; one that refines or contradicts it
  rewrites that line. Remove facts that no longer hold, or that the plan absorbed and nothing else depends on.
- **Keep it to about 60 lines** so it can be read every run.
- **Rewrite an old dated log** into this form the next time you edit the file: `- 2026-12-02: 3 comparison pages
  live, 2 sign-ups` becomes a fact under Audience with its evidence, or goes if it taught nothing.
- **Nothing learned?** Leave the file as it is.

Done when every line is a standing fact with evidence and the file fits in about 60 lines.

### 3. Keep the campaign's state current

`state.md` at `state_path` tells the default agent and the other team leads what this campaign is doing now, so
they can avoid clashing with it or build on it. OMA already shows them its lifecycle, mode, goals, plan and tools,
so don't copy those. When any of this changed, rewrite the whole file with `write_file`; otherwise leave it alone:

```markdown
## Focus
- Comparison pages for the three main competitors; first one goes live Dec 18.

## In flight
- Product Hunt launch drafts waiting for approval; launch day Jan 6.

## Accounts and audiences in use
- X @acme: two posts a day, 9:00 and 16:00 UTC. r/selfhosted: answers only.
```

Done when the file says, in about 40 lines, what another team would need to know to stay out of your way.

### 4. Decide whether the goals or plan should change

Change them when a finding is strong or keeps repeating, not on one noisy data point:

- **Plan:** move effort to what works (topics, formats, channels, cadence), drop a step that keeps failing or
  turned out impossible, add a step a finding calls for, or add a time-boxed test:
  `Test: <what>, until <date>; success = <measure and threshold>`. When a test's date passes, keep, change or drop
  it from its result.
- **Goals:** retarget a goal that is met, out of reach, or measuring the wrong thing, and add one the evidence
  shows matters. Keep each goal measurable and say how it is measured.
- **Give a step time to work:** judge it only after a period comparable to the one it is compared with, and don't
  undo your own recent change (see `recent_changes`) without new evidence.
- **Stay inside what the campaign has:** its connected tools, its roster and its approval mode. A change that
  needs a new tool, account or teammate goes to the person as a Blocked card instead (follow "When only a person
  can unblock the work" in `channels/README.md`, which you load with `skill_view` in `oma-campaigns`). The default
  agent tells the person directly.
- **A fact or a finished step is not a plan change.** Change the plan only when what the team does next changes.
  Remove a finished one-off step, or replace it with the next one, instead of rewriting it as a record.
- **Keep the plan to what the team makes, for whom, when and on which channel.** Don't restate how OMA saves,
  routes, approves or delivers work: OMA enforces that itself, and a restated copy goes stale when OMA changes.
  Keep dates, IDs and evidence out of plan text unless a teammate needs them to act; they live in `learnings.md`.

Done when you can name each item you will change and the evidence for it, or have decided nothing changes.

### 5. Save the change

Save when the goals or plan change, when you read new results in step 1, or when the card asks for a save.
Otherwise skip to step 6.

Write the JSON to a file with `write_file`, then run it in `terminal`:

```bash
hermes --run-module hermes_cli.oma_campaigns plan-save <campaign_id> \
  --reviewed <tools_digest> --revision <plans_revision> \
  --reason "Moved two articles a month to comparison pages: they bring 3 of 4 trial sign-ups (GA4, last 30 days)." \
  --results-through <results_through> \
  < revised.json
```

- **Payload:** `{"goals": [...], "plans": [...], "flow": {...}}` with the full revised lists, not a diff. Leave
  out `goals` or `plans` when they don't change. Copy every item your reason doesn't cover word for word from
  `plan-tools`; a reworded item counts as a change.
- **Flow:** rewrite it in the same save whenever goals or plans change; a save without one clears the old flow
  (`flow_cleared: true`). Its format is in `references/plan-flow.md`, which you load with `skill_view` in
  `oma-campaigns` ([plan flow](../oma-campaigns/references/plan-flow.md)).
- **Reason:** changed goals or plans need `--reason` with the finding and its evidence, under 1000 characters. The
  Console shows it to the person with a way to restore what it replaced.
- **Results:** if you read new results in step 1, add `--results-through` with `results_through` exactly as
  `plan-tools` gave it, so the next run doesn't read them again. When they changed nothing, save `{}` with just
  that flag; no `--reason` is needed.
- **Limits:** at most 32 goals and 32 plan items, each up to 2000 characters.

Check the answer:

| `plan-save` says | Do this |
| --- | --- |
| The campaign's tools changed, or the plan changed, since `plan-tools` | Run `plan-tools` again, reapply your change to the fresh lists, and save with the new `tools_digest` and `plans_revision`. |
| `changed_items` names an item your reason doesn't cover | Restore that item word for word from your earlier `plan-tools` output, run `plan-tools` again for the new `plans_revision`, and save again. Items are matched by name (the text before ` — `), so rewording a name shows as removed plus added. |
| `flow_cleared: true` | Write the flow now and save `{"flow": {...}}`. |
| A flow field is invalid | Fix the field it names and save again. |
| No results are saved through that day | Use `results_through` from `plan-tools`, not a later day. |

Done when `plan-save` exits cleanly and `changed_items` lists only what your reason covers.

### 6. Bring the board in line

Close or supersede open cards the change made pointless, and queue only work the new goals and plan make due and
that open cards don't already cover.

Say in the card's completion what you learned and what you changed (files, goals, plan), or that nothing needed to
change.

### 7. Pass on what other campaigns need

When this run taught, decided or changed something another campaign needs to know (a finding about a shared
audience or channel, a schedule, an account, a launch date, a plan change that affects them), load
`oma-campaign-comms` with `skill_view` and send that campaign's team lead a `share`, or an `ask` when you need
their answer: write the body with `write_file`, then run
`message <their_campaign_id> --kind share|ask --title "..." < <file>` as that skill describes.

Writing it in `learnings.md` or `state.md` is not enough: other teams read those only when they choose to; a
message puts it on their board. Skip this step when nothing of theirs is touched.

Name the campaigns you messaged in the card's completion.

Done when every campaign this run affects has been sent a share or an ask, or none is affected.

## Pitfalls

- `learnings.md` and `state.md` are read by the default agent and every other team lead. Never put secrets,
  credentials or personal data in them.
- A dated run log grows every run and buries what matters. Keep standing facts and rewrite them in place.
- Copying goals, plan, tools, mode or lifecycle into `state.md` creates a second copy that goes stale; OMA already
  shows those live.
- `oma-publications` rows in `analytics-read` are OMA's own publication counts: activity, not results. They don't
  move `results_through`.
- If a person edits the goals or plan in the Console between your `plan-tools` and `plan-save`, the save fails
  with "the plan changed". Rerun `plan-tools` and build on their edit, never on your earlier copy.

## Verification

- `plan-tools` shows the `learnings` and `state` you wrote.
- After reading results, `results_learned_through` equals the `results_through` you read up to.
- After a plan change, `changed_items` names only the items your reason covers and `flow_cleared` is false.
- The card completion states what was learned and changed, or that nothing changed, and names each campaign you
  messaged in step 7; `messages` lists a share or ask to every campaign this run affects.
