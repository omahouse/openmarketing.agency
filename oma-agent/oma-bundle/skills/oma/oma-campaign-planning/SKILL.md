---
name: oma-campaign-planning
description: Reserve a campaign's posts for the next 3 days, plan them in time for the owner's approval, and move or remove them; use at campaign start, in the daily review and on planning cards.
version: 0.1.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, campaigns, planning, calendar]
    related_skills: [oma-campaign-comms, oma-campaign-learning, oma-campaigns]
---

# OMA Campaign Planning Skill

A campaign's team lead plans posts in two moves: it reserves places for the next 3 days, then, the day before the
owner approves them, chooses their topics and has all their content made at once. A planned post is such a place: a go-live time, a platform and
usually an account, with no content yet. The owner sees it on the Console calendar as "Planning". It isn't a draft,
isn't in Approvals and never goes out by itself. This skill doesn't set the cadence: the campaign's plan and play do.

## When to Use

- The daily review asks you to plan the next 3 days, or the campaign has just started.
- A planning card arrives: "Plan the posts for ..." (or "Plan the next ... posts" when they go live on several days).
- A planned post needs another time, platform, account, topic or planning time, or should go.
- `planned-posts` shows missed posts, posts the owner moved, or posts in `planning` with no draft.

Don't use for: replies, urgent posts, directory listings, product launches and drafts the owner asked to have made
again. They go the normal way, without a planned post.

## Prerequisites

- Run commands in `terminal` with the prefix `hermes --run-module hermes_cli.oma_campaigns`. Only the campaign's team
  lead (`<campaign_id>__orchestrator`) may run them; the default agent adds `--campaign <id>`.
- JSON goes in through stdin: write it to a file with `write_file` and redirect it with `< <file>`.
- Every time is in the owner's time zone (`timezone` in `planned-posts`), as ISO-8601 with a UTC offset.

## Quick Reference

| Command | What it does |
| --- | --- |
| `planned-posts` | `now`, `timezone`, `window` (`from`, `through`, `days`), `next_approval` (when the owner next approves; absent when they approve each draft as it comes), `revision`, `posts` (open ones, soonest first), `missed` (go-live passed in the last 7 days with no draft) and `removed` (still ahead, with `removed_reason`). Each post has `id`, `version`, `status`, `go_live_at`, `plan_at`, `platform`, `kind`, `account`, `deliverable`, `topic`, `note`, `owner_time`, `task_id` (its planning card) and `publication_id`. |
| `planned-posts-add --revision <revision> < posts.json` | Reserves a JSON array of 1 to 20 posts, all or none. Required: `go_live_at`, `platform`. Optional: `kind` (`post` by default, `pull-request` or `profile-update`), `account` (`id` and an optional `name`), `deliverable` (the play's id for it; required when the play sets a pace), `topic`, `note`, `plan_at`. |
| `planned-posts-update <id> --version <version> < change.json` | Changes only the fields in the JSON object; `null` clears an optional one. |
| `planned-posts-remove <id> --version <version> --reason "<why>"` | Takes the post off the calendar and cancels its planning. |
| `hermes --run-module hermes_cli.oma_campaigns.publications calendar --days 4` (whole command) | The calendar: saved publications with their times, and `planned_posts`. |
| `quota` | For a play with a pace: free slots per deliverable. It doesn't count planned posts. |

`status` is `planned` (waiting for its planning time), `planning` (its card is queued, no draft yet), `drafted` (a saved
publication took its place) or `missed`.

## When Planning Runs

The owner approves everything together at their approval time: by default every day at 10:00, or when they told OMA.
OMA plans around it:

- **One approval covers** the posts that go live from 2 hours after it until 2 hours after the next one. The 2 hours give
  the owner time to read, so OMA refuses a go-live time before `window.from`.
- **`plan_at` is a day before that approval**, right after the one before it (earlier when approvals are days apart). All
  its posts come on one card and are made side by side, with the whole day for it.
- **A draft that isn't saved by then waits for the next approval.** When its post would go live before that, OMA moves it
  to the same clock time on the account's next free day.

| With approvals at 10:00, a post on Wednesday at | Is approved | Planning runs |
| --- | --- | --- |
| 12:00 or later | Wednesday 10:00 | Tuesday 10:00 |
| 11:00 | Tuesday 10:00 | Monday 10:00 |

When the owner wants each draft as it comes, or the campaign is in Yolo, `plan_at` is 24 hours before `go_live_at`.

- **Give `plan_at` only to plan earlier**, for content that takes more than a day (a video). OMA refuses a later one.
- **OMA makes the planning card.** At `plan_at` it puts one card on your board for the due post and the others whose
  planning time falls on the same day. Never make that card, a cron job or a parked card for it yourself. A paused
  campaign queues nothing until it resumes.

Done when every open post's `plan_at` leaves enough time to make its content before its approval.

## Procedure

### 1. Fill the next 3 days

1. **Read** `planned-posts` and the calendar. Settle missed, moved and stuck posts first (step 5).
2. **Count against the cadence.** For each channel, take the number the plan calls for in the period (such as 5 X posts
   this week) and subtract what is published (the publisher's `done` cards on the board; a `blocked` one still counts),
   saved or scheduled, and planned. For a play with a pace, also run `quota` and subtract the open planned posts of that
   deliverable from its `free` yourself. Reserve only what is left and falls in the window, often one day's posts.
3. **Choose the times** from the plan and play, keeping their spacing from other posts on the account. When another
   campaign may post there, check it with `oma-campaign-comms`. OMA refuses two planned posts at the same time on the
   same platform and account. Skip anything in `removed` unless its reason no longer holds,
   and never put back one the owner removed (its reason starts with `The owner removed it`).
4. **Add them** in one `planned-posts-add` with the `revision` you read. Leave `topic` out unless the plan fixes it: you
   choose it from fresher material when planning is due. If OMA refuses because something changed, start again from 1:
   resending with only the new `revision` can reserve the same posts twice.

Done when `planned-posts` shows every post the cadence calls for through `window.through`, and no more. Don't write or
assign content yet.

**Example.** It is Monday 2027-01-11, 11:00 in Berlin, and approvals are at 10:00, so the window runs from Tuesday 12:00
through the end of Thursday the 14th. The plan says LinkedIn on Tuesday and Thursday at 12:30, X every weekday at 14:00
and one YouTube video a week, which takes two days to make. Nothing is planned after today, so six posts are missing
(Friday's X post is outside the window; Tuesday's review adds it). Two of the six objects:

```json
[{"go_live_at": "2027-01-12T12:30:00+01:00", "platform": "linkedin", "account": {"id": "urn:li:person:8d2"}},
 {"go_live_at": "2027-01-14T17:00:00+01:00", "platform": "youtube", "plan_at": "2027-01-12T10:00:00+01:00"}]
```

| Post | `go_live_at` | Approved | On the card of |
| --- | --- | --- | --- |
| LinkedIn | `2027-01-12T12:30:00+01:00` | Tuesday 10:00 | Monday, at once |
| X | `2027-01-12T14:00:00+01:00` | Tuesday 10:00 | Monday, at once |
| X | `2027-01-13T14:00:00+01:00` | Wednesday 10:00 | Tuesday 10:00 |
| YouTube | `2027-01-14T17:00:00+01:00` | Thursday 10:00 | Tuesday 10:00, given |
| LinkedIn | `2027-01-14T12:30:00+01:00` | Thursday 10:00 | Wednesday 10:00 |
| X | `2027-01-14T14:00:00+01:00` | Thursday 10:00 | Wednesday 10:00 |

### 2. Handle the planning card

1. **Read `planned-posts` again:** a post may have moved or gone since. Work on the card's posts still in `planning`, at
   the times shown now. If a post already has a content task on the board, don't make another.
2. **Choose each topic** from current material: new releases, results, `learnings.md`, the owner's answers and the plan's
   themes. Don't repeat what the account just posted. When nothing is worth posting, remove the post (step 4).
3. **Save the topic** on the planned post with `planned-posts-update`, so the owner sees it on the calendar.
4. **Assign all the content now** with `kanban_create`, so the posts are made side by side and every draft is saved before
   the approval time on the card: one task per post for the writer, with `idempotency_key`
   `content:<planned id>`. When the post needs a picture, create the designer's task first and put its id in the
   writer task's `parents`. When it needs a video, create three tasks, each with the one before in its `parents`: the
   writer's script (`idempotency_key` `script:<planned id>`), the video, then the content. For a paced deliverable,
   check `can_start` in `quota` first: when it is false, assign nothing, say so on the card, and let the next review
   pick the post up (step 5). The writer can't load this skill, so say it all:

   ```text
   Planned post <planned id>: goes live 2027-01-12T12:30:00+01:00 on LinkedIn, account urn:li:person:8d2, deliverable <id>.
   Deadline: save it before 2027-01-12T10:00:00+01:00, when the owner approves.
   Topic and angle: the new Notion import, told as the mistake we made in its first version.
   Material: the 2.4 release notes <link> and the owner's answer on <card link>.
   Save it with `hermes --run-module hermes_cli.oma_campaigns.publications save --planned <planned id> < draft.json`,
   with that go-live time as `scheduled_at`. If OMA refuses it with a new time, save again with the new time. If the
   planned post was removed, save nothing and complete this card saying so.
   ```
5. **Complete the card** with each post's topic and content task, or why it has none.

Done when every post on the card has a saved topic and one content task, was removed, or waits for quota. The saved
draft then takes the planned post's place on the calendar and goes through Approvals as always.

### 3. Update a planned post

1. Read its `status`, `version` and `owner_time`. A `drafted` post can't be changed here: its time is on the saved
   publication now.
2. Send only what changes with `planned-posts-update`:
   - **Time:** `{"go_live_at": "2027-01-13T16:00:00+01:00"}`, in the window, and never when `owner_time` is true. This
     sets `plan_at` again, so repeat an earlier `plan_at` if the post still needs one.
   - **Platform or account:** when the platform changes, send both; the old account belongs to the old platform.
   - **Topic or planning time:** `{"topic": "..."}` or `{"plan_at": "..."}`, on its own.
3. In `planning`, its work goes on and no second card comes: put the change on its content tasks with `kanban_comment`.

If OMA refuses the version, read the post again and check that the change still makes sense. Done when `planned-posts`
shows the new values and the post's open content tasks say the same.

### 4. Remove a planned post

1. Run `planned-posts-remove` with a reason the next review can judge: "Release 2.4 slipped to February", not "Not
   needed". A `drafted` post can't be removed here: it is a saved publication now.
2. If it was in `planning`, stop its content tasks: comment `Superseded: this planned post was removed. Complete this
   card without doing the work.` and `kanban_unblock` a blocked one. OMA refuses a writer's save for it.

Done when the post is in `removed` with its reason and no open task still makes its content.

### 5. Missed, moved and stuck posts

| What you see | What to do |
| --- | --- |
| `missed`, no content under way | Find out why (campaign paused, card not finished, task failed) and fix that. Leave the post: step 1 reserves a new one if the period still calls for it. Never squeeze in extra posts to catch up. |
| `missed`, content task still open | If it is still worth posting, move it to a free time in the window (step 3). If not, or if `owner_time` is true, stop the task (step 4.2). |
| In `removed` by the owner, content task still open | Stop the task (step 4.2). |
| `owner_time` is true | The owner planned this post or chose its time. Keep it, even past the window, and plan other posts around it. In `planning`, put the new time on its content tasks. |
| `planning`, no draft | Find its content task. None: do step 2 for it now. Blocked or failed: comment what to change and `kanban_unblock` it. Running or ready: leave it. If the content can't be made and approved in time, move the post (never with `owner_time`) or remove it. |

Done when no missed post has an open content task, and every post in `planning` has one that can finish in time.

## Pitfalls

- **The window rule wins.** When a play or an older plan says to plan or draft a whole week at once, keep its cadence and
  weekly themes, but reserve only the next 3 days and make only the content the planning card asks for.
- Work that needs more than 3 days (a researched article, a newsletter issue) starts as early as it needs to, as a normal
  task and one item at a time. Reserve its place when its day is in the window, and have its writer save with `--planned`.
- Don't reserve a place for its own sake. A day without posts is fine when the cadence doesn't call for one.

## Verification

- The period's published, saved and planned posts together don't exceed the cadence on any channel.
- After a planning card, each of its posts has a `topic` and one content task that names its id and go-live time.
