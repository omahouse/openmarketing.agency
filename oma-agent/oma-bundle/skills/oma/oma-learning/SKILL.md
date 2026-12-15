---
name: oma-learning
description: Learn from a campaign's results at the end of every team-lead run, keep its learnings.md and state.yaml current, and revise its goals and plan with plan-save.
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
it did, is doing and will do next in `state.yaml`, and change the goals or plan only when the evidence calls for it.
It does not design or provision campaigns (`oma-campaigns`) or read and message other campaigns
(`oma-campaign-comms`).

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
- Edit `learnings.md` and `state.yaml` at the `learnings_path` and `state_path` that `plan-tools` returns.

## Quick Reference

| Command | What it gives you |
| --- | --- |
| `plan-tools [<id>]` | `goals`, `plans`, `flow`, `tools` and their `changes`, `learnings` and `learnings_path`, `state` (`done`, `doing` and `next`, or `null` before the first write), `state_path`, `state_error` (only when the file doesn't validate), `recent_changes` (the last five revisions and their reasons), `tools_digest`, `plans_revision`, `results_through` (latest saved results day) and `results_learned_through` (day last learned from). |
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

`state.yaml` at `state_path` says what this campaign did, is doing and will do next. The Console shows it on the
campaign's Overview as Done, Doing and Next, and the default agent and other team leads check its `doing` and `next`
for clashes. OMA validates a fixed structure: exactly the keys `done`, `doing` and `next`, each a list (`[]` when
empty) of at most 2 non-empty strings of up to 120 characters. It is a glance, not a log: the task board and
`learnings.md` hold the detail.

```yaml
done:   # the 1–2 most important things finished recently, newest first
  - Notion comparison page went live on the blog.
doing:  # the 1–2 main things in progress now
  - Coda comparison draft waiting for approval.
  - "X @acme: one link post per new page, 12:00 UTC."
next:   # the 1–2 things coming next, with dates when known
  - Coda comparison page goes live Dec 22.
```

- **Rewrite the whole file** with `write_file` when something changed, or when `plan-tools` gave a `state_error`;
  otherwise leave it alone.
- **Move items along** Next → Doing → Done as work starts and finishes.
- **Keep only what matters most:** at most two items per list; merge related work into one item and drop the rest
  rather than listing every check or task.
- **Keep items to one short sentence:** what, where and when. No links, task URLs, IDs or verification details.
- **Say what is true now, not when it happened:** keep dates out of items unless they matter, and then put them at
  the end, as in:

  ```yaml
  done:
    - Pricing FAQ is live on the blog and linked from the pricing page and the onboarding emails.
    - "LinkedIn @acme: the customer-story carousel went out and is now pinned to the company page."
  doing:
    - Webinar recap article is waiting for approval, with the recording and slides embedded.
  next:
    - Spring newsletter goes to the full list on Mar 4, leading with the pricing FAQ and webinar recap.
  ```
- **Quote an item** that contains `: ` or starts with a YAML special character (`[`, `{`, `&`, `*`, `!`, `#`, `@`,
  `|`, `>`, `%` or a quote).
- **Don't copy goals, plan, tools, mode or lifecycle:** OMA shows those live. Never write secrets, credentials or
  personal data.

Done when the next `plan-tools` shows your `state` and no `state_error`.

### 4. Decide whether the goals or plan should change

Don't start from what to change. Observe how each goal is doing, judge whether its plan is still the way forward,
and change only what is not.

**Observe.** For each goal, note:

- where it stands against its own measure, from step 1's results and the card's outcome;
- which plan steps serve it and how long they have been running (`recent_changes` shows when they last changed);
- for a test (`Test: <what>, until <date>; success = <measure and threshold>`), whether its date has passed and
  what the result was.

No data is an observation too: record it as no data, don't guess.

**Judge** each goal and the steps that serve it as one of:

- **On track:** its measure is moving the right way.
- **Too early to tell:** its steps haven't yet run a period comparable to the one they are judged against.
- **Off track:** over a comparable period the measure isn't moving, or is moving the wrong way.
- **Blocked or impossible:** a step can't run with the campaign's tools, roster or approval mode, or keeps failing.
- **Met.**
- **Measuring the wrong thing** (mismeasured): its measure doesn't track what the goal is for.

**Decide. The default is to keep the plan.** On track or too early to tell: change nothing. Change only for:

- **Off track on strong or repeated evidence**, not one noisy data point: move effort to what works (topics,
  formats, channels, cadence).
- **A step that is impossible or keeps failing:** drop or replace it.
- **A test whose date passed:** keep, change or drop it from its result.
- **A goal that is met, out of reach or measuring the wrong thing:** retarget it. Keep each goal measurable and
  say how it is measured.
- **A finding that clearly calls for a new step or goal:** add it.

When unsure, add a time-boxed test instead of rewriting the plan. Don't undo your own recent change (see
`recent_changes`) without new evidence. Every change names the observation behind it; that observation and its
evidence become the `--reason` in step 5. A change you can't tie to an observation is not made.

Any change you make:

- **Stays inside what the campaign has:** its connected tools, its roster and its approval mode. A change that
  needs a new tool, account or teammate goes to the person as a Blocked card instead (follow "When only a person
  can unblock the work" in `channels/README.md`, which you load with `skill_view` in `oma-campaigns`). The default
  agent tells the person directly. A feature OMA itself lacks is neither: record the step or metric as unavailable
  in `learnings.md` and plan around it.
- **Changes what the team does next.** A fact or a finished step is not a plan change: remove a finished one-off
  step, or replace it with the next one, instead of rewriting it as a record.
- **Keeps the plan to what the team makes, for whom, when and on which channel.** Don't restate how OMA saves,
  routes, approves or delivers work: OMA enforces that itself, and a restated copy goes stale when OMA changes.
  Keep dates, IDs and evidence out of plan text unless a teammate needs them to act; they live in `learnings.md`.

Done when you have judged each goal as on track, too early, off track, blocked, met or mismeasured, and either
decided nothing changes or named each change with its observation and evidence.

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
- **Reason:** changed goals or plans need `--reason` with the step 4 observation behind each change and its
  evidence, under 1000 characters. The Console shows it to the person with a way to restore what it replaced.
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

Writing it in `learnings.md` or `state.yaml` is not enough: other teams read those only when they choose to; a
message puts it on their board. Skip this step when nothing of theirs is touched.

Name the campaigns you messaged in the card's completion.

Done when every campaign this run affects has been sent a share or an ask, or none is affected.

## Pitfalls

- `learnings.md` and `state.yaml` are read by the default agent and every other team lead. Never put secrets,
  credentials or personal data in them.
- A dated run log grows every run and buries what matters. Keep standing facts and rewrite them in place.
- Copying goals, plan, tools, mode or lifecycle into `state.yaml` creates a second copy that goes stale; OMA already
  shows those live.
- `oma-publications` rows in `analytics-read` are OMA's own publication counts: activity, not results. They don't
  move `results_through`.
- If a person edits the goals or plan in the Console between your `plan-tools` and `plan-save`, the save fails
  with "the plan changed". Rerun `plan-tools` and build on their edit, never on your earlier copy.

## Verification

- `plan-tools` shows the `learnings` and `state` you wrote, with no `state_error`.
- After reading results, `results_learned_through` equals the `results_through` you read up to.
- After a plan change, `changed_items` names only the items your reason covers and `flow_cleared` is false, and
  its reason in `recent_changes` names the observation and evidence behind each change.
- The card completion states what was learned and changed, or that nothing changed, and names each campaign you
  messaged in step 7; `messages` lists a share or ask to every campaign this run affects.
