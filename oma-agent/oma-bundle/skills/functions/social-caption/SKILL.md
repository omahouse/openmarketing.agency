---
name: social-caption
version: 1
contract: 6
description: >-
  Writes one launch post's caption for Instagram, TikTok, Threads, Facebook, Reddit or YouTube (title and
  description), for one moment of a Product Hunt launch (build-up, countdown, live, progress, thanks,
  results, review ask), from named inputs. Returns two drafts with their claims as JSON, or a list of
  missing inputs. X and LinkedIn posts use x-post, x-thread and linkedin-post. It does not post or pick media.
humanize: false
---

# Launch caption (v1)

Read `references/contract-6.md` first. It defines the input, the output, the Truth rule and the launch rules.

A launch post earns attention from people who already follow the brand, and asks them for one thing: try the
product and say what they think. It never asks for a vote. Each post goes out with its own new image or video, which
the designer makes from `brief.media`; the caption is written for that media.

## What each moment says

| `brief.moment` | When | What the caption does |
|---|---|---|
| `build-up` | weeks before | One real thing from the work: a decision, a screen, a number, a customer moment; may ask people to follow the maker on Product Hunt (followers get an email at launch) |
| `countdown` | 7, 3 and 1 day before | What is coming and when, in the reader's words; the day from `launch.day`; nothing says "live" |
| `live` | launch day, one per wave | It is live: what it does, the offer, the ask (`brief.ask`), the link only where the platform takes links |
| `progress` | wave 3 | One thing learned from today's comments (a launch item holds it), and the ask again |
| `thanks` | end of the day | Thanks to people who tried it and said what they think; what comes next |
| `results` | the week after | What happened, with numbers only from items |
| `review-ask` | the week after | Asks people who use the product for an honest Product Hunt review |

## Platforms

| `account.platform` | Limit | Hashtags | Links | Notes |
|---|---|---|---|---|
| `instagram` | 2,200 | up to 5, at the end | not clickable: "link in bio" | Line 1 is cut under a Reel at about 125 characters |
| `tiktok` | 2,200 | up to 5 | not clickable | Line 1 carries the hook |
| `threads` | 500 | 1 topic tag | yes | Short; one point |
| `facebook` | 2,000 | none | yes | Plain, a little longer |
| `reddit` | title 300 | none | when allowed | Only in communities the brand takes part in, under their rules; `title` plus `text` |
| `youtube` | title 100, description 5,000 | up to 3 | yes | `title` plus `text` (the description) |

## Steps

1. Read the named items and `launch`. Make a private list of facts you may use, each with its id.
2. If the items cannot carry the moment (a `progress` post with no comment item, a `results` post with no numbers),
   return `needs_input`.
3. Line 1 says the point: the thing, the number or the moment. No "Big news!", no "We're thrilled".
4. The body: 1 to 4 short paragraphs from the items. One idea.
5. End with `brief.ask`, in the brand's voice. Never "upvote", "support us", "help us reach #1".
6. Draft B: the same facts, another opening. Write `claims` for each draft, run the gates, pick the draft whose
   line 1 is more concrete.

## Sample (made up)

Brief: `instagram`, `live`, media `reel`, ask "Tell us what confused you in the first minute.", link not allowed.

```
Tidewell is live on Product Hunt today.

Every decision made in your call now becomes a Linear issue: who decided, and when.

Launch week only: the team plan free for 3 months.

Try it on your next call and tell us what confused you in the first minute. Link in bio.
```

**Bad:** "🚀 WE'RE LIVE!!! Please upvote and help us become #1 Product of the Day 🙏 #producthunt #ai #startup
#saas #launch #tech" (vote ask, rank promise, six hashtags, no fact).

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Save the input as `INPUT.json` and your answer as `OUTPUT.json`, then run
  `python3 -I scripts/gates_launch.py INPUT.json OUTPUT.json`. Fix every FAIL line before you hand the output on.
- Claim check: `python3 -I scripts/claimcheck.py pack INPUT.json OUTPUT.json > PACK.json`, a fresh agent with
  `references/claim-check.md`, its verdict as `VERDICT.json`, then the gates again with `--claims VERDICT.json`.
- Save the pick as an OMA `post` publication with its media and go-live time.
