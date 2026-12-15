# Example: Pingorca

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Pingorca is uptime and cron monitoring for small SaaS teams: free for 10 monitors, $19 a month for 50 monitors with 60-second checks. Alerts by email, Slack and SMS; a status page on every plan. It does no tracing or log search. Its co-founder, Ana, posts on Hacker News, Reddit and X from her own accounts.

## Why this idea
Ideas 2 and 99 (answer people who ask). People ask for uptime tools by need ("how do I know my app is down before users do?") and by name ("alternative to <big tool>, too expensive for 3 apps"). These threads get their best answers in the first hours.

## Campaign
```yaml
id: buying-intent-listening
name: Answer people who ask for uptime monitoring
description: Answers to young buyer threads on Hacker News, Reddit and X, on cards that Ana posts from her own accounts.
orchestrator: buying-intent-listening__orchestrator
agents: [buying-intent-listening__orchestrator, buying-intent-listening__scout, buying-intent-listening__writer, buying-intent-listening__publisher]
integrations: [reddit, hackernews, x]
integration_categories: ["social media accounts", "social & creator data"]
goals:
  - Buyers who ask on Hacker News, Reddit and X for uptime or cron monitoring get a useful answer from Ana while the thread is young; count the answers posted, the replies and the signups whose form names a community.
plans:
  - "Owner: Ana Costa, co-founder; HN ana_pg, Reddit u/ana_pg, X @ana_pg. Ana posts every answer from her own accounts; OMA posts nothing."
  - "Posting hours: 08:00 to 22:00, Europe/Lisbon."
  - 'Queries: uptime monitoring; status page; cron job failed silently; alternative to <big monitoring tool>; know when my site is down.'
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| buying-intent-listening__orchestrator | Setup from the site and Ana's past posts; the daily review and the weekly learn step | file, web, skills, memory, session_search, kanban, integrations | customer-research |
| buying-intent-listening__scout | Every new thread logged with its intent check and decide.py's action, mode and reason; an answer task for each "answer" | file, web, skills, memory, kanban, integrations | intent-check |
| buying-intent-listening__writer | Each assigned thread with one card for Ana, or a skip with its reason | file, web, skills, memory, kanban | answer-write |
| buying-intent-listening__publisher | Each card Ana answered closed, with her reply's link in the answers log; a 48-hour check for removals. Posts nothing | file, web, skills, memory, kanban, integrations | – |

## A day
- 08:00 to 22:00, each hour: the scout reads 31 new threads over the day. intent-check marks 4 as buyers.
- decide.py: Ask HN (2-person team, under $30) → product mode. r/webdev (how to know a client site is down) → help mode, because r/webdev removes product mentions. X (13 hours old) → skip: too old.
- The writer skips 1 more (they need tracing; Pingorca does none) and writes 2 answers. Both pass the gates. Ana gets 2 cards, at 09:52 and 10:20.
- Ana posts the first at 09:58 and taps "I posted it". The publisher finds her reply and saves the link. She skips the second: no time. The scout logs it.
- The Ask HN asker replies at 10:30 with a question about SMS alerts; Ana gets a card with the answer at 11:02.

## The card for Ask HN
Title: Answer on Hacker News: uptime checks and a status page for a 2-person team, under $30 a month

```
1. Open the thread: https://news.ycombinator.com/item?id=41000000
2. Post this as your reply. Change anything you like:

At your size you don't need a full observability suite. Uptime checks, alerts and a status page cover it. I built Pingorca for exactly this: Pro is $19 a month for 50 monitors at 60-second checks, and the status page is on every plan, the free one too. It won't do tracing or logs, so if you need those later you'll want something bigger.

3. Tap "I posted it". OMA finds your reply and tracks what happens.
```
Answers to tap: I posted it · Skip: not a good fit · Skip: no time

## The answer on r/webdev (help mode)
```
Put the check on the page that matters to the client, like their contact form or checkout, not just the home page, and send the alert to whoever can fix it, not to a shared inbox nobody reads.
```

## Week one learn step
- 14 cards: Ana posted 11 (4 product, 7 help), skipped 2 and let 1 expire. 5 askers replied. 0 removed. 2 visits from the one answer with a link; 1 signup form answer names Hacker News.
- learnings.md: "2026-12-21. r/sysadmin threads about monitoring are mostly from people who self-host. Evidence: 3 of 3 threads there were partly fits. Confidence: low. Test: keep r/sysadmin for 2 more weeks; success = 1 asker reply."
