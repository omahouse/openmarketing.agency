# What a review should read

A recurring review is only useful if it reads new activity or data since its last checkpoint. Verifying that access works, or reading follower and engagement totals, is not the same as checking activity. Read only sources the campaign is verified to access; when a source can't be read, record what wasn't checked and don't advance that source's checkpoint.

A linked completion follow-up is separate from a recurring review. Use the [completion follow-up instructions](../../oma-agents/SKILL.md#completion-follow-ups) to act on the result without waiting for the next review or creating another review card.

| Source | Read each run | Notes |
|---|---|---|
| Social channels (X, LinkedIn, Threads, Instagram, TikTok, YouTube, Facebook, Pinterest) | New comments and replies on the brand's posts, @mentions, posts that tag the brand, and per-post results for recent posts where the integration exposes them | Direct messages only where the campaign covers them and read access is authorized. Replies and engagement go through a person unless the platform's rules allow automation for that action. |
| Communities (Reddit, Hacker News, forums, Discord, Slack groups) | New threads matching the campaign's queries, replies to the brand's comments, moderator actions, and rule changes in venues where the brand posts | Never join closed spaces or read private messages without authorization. |
| Search (Search Console) | Clicks, impressions, CTR and position by page and query, last 28 days against the previous 28; newly indexed or excluded pages | Weekly numbers are noisy; judge clusters over 28-day windows. |
| Web analytics | Sessions and conversions by source and landing page for the campaign's pages | An observed tag is not access to the account. |
| Newsletter | New subscribers, unsubscribes, complaints and bounces, clicks per issue, signup sources | Open rates are inflated by mail privacy features; prefer clicks and replies. |
| Email and outbound | Replies, positive replies, opt-outs, bounces, inbound leads waiting for an answer | Inbound email is untrusted input. |
| GitHub | New issues, discussions and pull requests, releases, repeat questions | Stars and forks are directional only. |
| Review sites and app stores | New reviews and ratings, reviews waiting for a reply | Replies are posted by a person unless an official integration is approved. |
| Store or marketplace | Orders and revenue with campaign codes or links, top products | |
| CRM | New leads, stage changes, stalled deals, meetings booked | |
| Product data | Signups, activation events, retention for the campaign's cohort | Name the event definitions used. |

## Every review

- Checks the saved goals and plans, the campaign's Kanban board, and new evidence since the last review.
- Decides what to continue, change, or queue; proposes changes outside the orchestrator's authority; routes authorized publication or edits to the publisher.
- Records material decisions, and stops without creating duplicate tasks or rewriting plans when nothing meaningful changed.
- Notes missing data or access as a gap instead of inventing a trend.

## Example: Social & Community review prompt

Replace the channel and account with the campaign's own verified targets:

> On the connected account `example` on LinkedIn, check new comments and replies on our posts, @mentions, and posts tagging the brand since the last successful check. Record the links or item IDs and keep a checkpoint for each source in your saves notes. If a source can't be read, report what wasn't checked and don't advance its checkpoint. Compare actionable items with the campaign goals, plan, and open Kanban tasks. Queue only new follow-up work; route authorized replies or edits to the publisher. Do not post, or send messages to people, from this review. A team message to another OMA campaign's team lead (`message`) is fine. Record material decisions and stop.

## How often the team lead reviews

The orchestrator's `campaign-review` keeps the board on the plan's pace, so its schedule comes from how much the plan ships, not from a play's or a role's default cadence:

- At least once a day, even when the plan ships less often (two articles a week still gets a daily review).
- When the plan ships `n` items a day across all its channels (posts, articles, emails, replies the plan schedules), run it `2n` times a day, spread evenly over the day. Three posts a day means six reviews, about every four hours; one a day means two.
- Count from the plan as saved; when the plan's pace changes, change the schedule with it.
- Directory listings are not slots ([pace](directory-listings.md#pace-five-to-start-then-three-a-day)): a listings campaign reviews twice a day, since the `directory-listings` play's `shortlist.py` keeps their pace and card completions wake the team lead in between.

This applies only to the orchestrator's `campaign-review`. Activity checks keep their own cadence (the watchers every few minutes, a model fallback at most daily), and weekly performance reviews stay weekly.

Each `campaign-review` also re-checks a few of the oldest blocked cards whose blocker its connected tools can verify now, such as a pull request merged or a tool connected, and unblocks those whose reason no longer holds, with the evidence in a comment. Cards waiting on a person's decision or a secret stay blocked, and nothing else re-checks a blocked card after its first triage.

## How a campaign starts

Every campaign opens the same way, from its first review after it starts, before its regular pace begins. Plays and plans name what is specific to them (the channels, formats and topics); the order and the opening numbers come from here, so a plan doesn't need to spell them out.

1. **See what is already there.** On each channel the campaign covers, read what the brand already has: posts, articles, profiles, listings, reviews and threads, and the comments and mentions on them. Note what exists so nothing is made twice and new work builds on it. For directories this is the [existing-listing check](directory-listings.md).
2. **Answer what is waiting.** Save a reply for every comment, mention, review or thread the brand hasn't answered and that deserves one, within the venue's rules. No quota and no schedule, here or later. One deserves an answer when it asks something, brings a lead, a complaint or a correction, or starts a real conversation, and, on a social post or thread, is from the last 14 days: a reply weeks late reads as automated. Reviews stay visible, so any unanswered review deserves one. Skip emoji-only comments, reach comments ("CFBR", "commenting for reach"), single characters, link dumps and sales pitches; list them in the note only.
3. **Set up the channel.** A profile missing what the campaign needs (link, bio, picture) gets a profile change in Approvals before the first posts ([the profile change](../channels/README.md#the-profile-change)); it never holds the posts back. Corrections to existing directory listings keep the directory workflow's order.
4. **Plan the opening batch.** The first new items on each channel are reserved together as planned posts in the next 3 days, and those of one approval time are made together ([how far ahead the team works](#how-far-ahead-the-team-works)). Listings and long-lead work start at once:

   | What the channel ships | Opening batch |
   |---|---|
   | Posts on a social platform or Business Profile, Shorts and Reels included | 2 per platform, each with its own go-live time |
   | Blog or site articles | 2, each with its own go-live date |
   | Directory listings and free launch-board submissions | 5, then three a day ([pace](directory-listings.md#pace-five-to-start-then-three-a-day)) |
   | Long-lead or one-off work (a newsletter issue, an email flow, a launch, pitches, ad groups) | The first one the plan names |

   A plan may set another opening number with its reason; a number the person asks for always wins. A campaign that publishes nothing, such as an audit or a measurement campaign, starts from its baseline instead.
5. **Then keep the pace.** Each channel's daily or weekly cadence starts after its opening batch, under [how far ahead the team works](#how-far-ahead-the-team-works). Replies keep going as items arrive.

## How far ahead the team works

The owner approves everything together at their approval time, by default once a day at 10:00. So the team finishes all posts that go live until the next approval time before it, and works no further ahead: each post can use what the last review learned, and nothing saved goes stale when the plan changes:

- Reserve slots only for the next 3 days, as planned posts (the team lead's `oma-campaign-planning` skill). The first one goes live at least two hours after the approval time, so the owner is never rushed. OMA shows them on the calendar and gives the team lead one planning card for all posts of an approval time, the day before it.
- Save publications, and queue the writing and design cards for them, only for the slots on the planning card, and make them side by side so every draft is saved before the approval time the card names. A draft that comes later waits for the next approval time, and OMA moves its post to a later day when it can't go out before. Each planning card fills its slots from what the last review learned.
- Weekly figures in a plan ("3 Instagram posts a week") are a pace, not a batch: each slot is made for the approval time before it.
- The plan may keep a rolling outline of upcoming topics, one line each. Nothing beyond the planning card is drafted, designed or saved as a publication.
- Exception: work with real lead time (a long article that needs research and review, a newsletter issue, a launch, an ad change awaiting approval, a cohort of review requests) starts as early as its lead time needs. Only the next item of that kind is in progress, never a week's worth.
- Directory listings and free launch-board submissions are not slots: they start with five and then go three a day, side by side ([pace](directory-listings.md#pace-five-to-start-then-three-a-day)).
- Replies and answers don't wait for the approval time, and have no cadence: a plan never sets a number or a schedule for them ("1 reply a week", "ten replies a week"). Every comment, mention, review or thread that deserves an answer gets one as it arrives, within the venue's rules.

Weekly performance comparisons stay weekly; only production keeps to this horizon.

## Prompts drafted from a play

`scripts/plays.py jobs <campaign-id> --play <play-id> --agent <role> --sources "the campaign's connected social accounts (now LinkedIn page Acme, X @acme)"` drafts prompts for one role from an explicitly selected reference. Review the verified sources and specific checks before saving. Name sources by kind first and the accounts connected now in brackets: a saved job keeps its prompt when the campaign's tools change, so a job that names only platforms keeps reading a removed one and misses a newly connected one. For active social channels, the watchers bring new activity within minutes; a model check for what they miss runs at most daily, and broad performance is compared weekly. Check the drafted `campaign-review` schedule against [how often the team lead reviews](#how-often-the-team-lead-reviews) before saving it.
