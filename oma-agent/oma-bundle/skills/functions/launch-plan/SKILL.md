---
name: launch-plan
version: 3
description: >-
  Sizes a Product Hunt launch and decides go or no-go with two programs: plan.py turns the maker's account,
  the brand's measured reach and 8 weeks of leaderboards into the plan's length (2 to 4 weeks before
  launch), the launch day and the launch-day waves; ready.py checks the page, assets, the social hand-off and the
  maker before scheduling and the day before. The model gathers the inputs; the programs decide.
humanize: false
---

# Launch plan (v3)

Two decisions shape a launch: how long the build-up is, and whether everything is ready. Both are rules, so programs
make them; the team lead gathers the facts and acts on the answer. Nobody shortens a plan or schedules a half-done
page because a date feels urgent.

## plan.py: length, day and waves

Gather the input (its fields are in the script's docstring):

| Field | Where it comes from |
|---|---|
| `account` | Product Hunt MCP `get_my_account` and `get_launch_context` (eligibility, earlier launches); the maker's public profile in Camofox for followers |
| `reach.channels` | Each running social campaign's answer to the launch's first ask: its accounts' median engagements over their last 10 posts (the launch campaign has no tool for them) |
| `reach.community_active` | Members of the brand's own community (Discord, Slack, forum) active in the last 30 days |
| `reach.email_optins` | The opted-in list's size, when the campaign has a launch email |
| `leaderboard` | `get_leaderboard` for each day of the last 8 weeks: votes at the top and at eighth place |
| `busy_days` | `search_launches` in the product's topics for scheduled big launches, and public holidays in the audience's main countries |
| `share` | 0.5 for a first launch; the measured share from `learnings.md` after one |
| `launch_day`, `started` | The saved plan's launch day and the first day of its week 1. Leave both out only on the first run |

Run `python3 -I scripts/plan.py PLAN_INPUT.json --out PLAN.json`. It answers:
- **Length**: estimated supporters = engaged people x share. At or over the target (50): 2 weeks before launch.
  Half the target or more: 3 weeks (one build-up week). Less: 4 weeks, the most; then launch with the lower target
  stated. A short plan does the same work in parallel; it never drops a step.
- **Day**: the earliest day after the plan's length, on the weekday whose median eighth place is lowest, on a day the
  maker can do the first four hours, avoiding big launches in the topics. A `launch_day` from an earlier run stays.
  It moves only when it has passed or the maker can't do its weekday (`maker_days`); `day_changed` then says from
  which day and why.
- **Waves**: four launch-day waves (12:01, 6:00, 11:00 and 17:00 Pacific) in Pacific, UTC and the maker's time.
- **No-go**: a product launched in the last six months with no real update since (exit 1, with the reason).

At the end of each build-up week, count reach again and run it again with the saved `launch_day` and `started`, so
the day people were told stays. When the reach now allows a launch a week or more sooner, `earlier_day` names it: move
into launch week early only while the launch isn't submitted yet, by running once more with `launch_day` set to it, and
tell everyone who has the old day.

## ready.py: go or no-go

Run `python3 -I scripts/ready.py READY_INPUT.json` twice:
- `stage: schedule`, before the launch is submitted: the page complete and within Product Hunt's limits, topics
  read from Product Hunt, gallery (4 or more), thumbnail, film on YouTube 12 hours before launch with its own cover, all approved,
  signup working, the day within 30 days. Product Hunt's editors can read a scheduled page early: never schedule
  a page with missing parts.
- `stage: launch`, the day before: also the maker's yes to the first four hours (asked once, on the profile kit's
  card, and kept in the plan) and the drafted first comment. It warns, never
  fails, when no campaign posts on the brand's social accounts or that campaign hasn't said what it posts on launch
  day: those posts are the social campaign's, and the launch never waits on them.

A no-go lists what to finish (exit 1). It never moves the launch day; the team lead does, with the person.
