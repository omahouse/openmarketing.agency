---
name: weekly-review
version: 4
description: >-
  Once a week, the team lead turns the campaign's saved results into the founder's three-line message and the
  tables. Reads only what the analyst's collectors saved, the plan rows and the comment desk log; calls no provider.
  Measures signups and leads first, reach second. The programs compute every number; no model writes a figure.
humanize: false
---

# Weekly review (v4)

The orchestrator (team lead) runs this every Monday morning, for the week that ended on Sunday.

## Where the numbers come from

OMA's way: the campaign's monitoring plan names the measures, the analyst's collectors save them as observations, and
the team lead only reads them. This review never reads LinkedIn, X or analytics itself.

| Metric (in the monitoring plan) | Source | Window and dimensions | What it is |
|---|---|---|---|
| `post_result` | the connected LinkedIn or X account | per-send, `{"issue": "<publication id>"}` | reactions + comments + reposts + saves of one post, at 24 hours and at 7 days |
| `post_visits` | web analytics | daily, `{"link": "<the link's name>"}` | sessions that started on one of the campaign's links |
| `post_signups` | web analytics | daily, `{"link": "<the link's name>"}` | signups in those sessions |
| `post_clicks` | Shlink, only when the campaign has it | daily, `{"short_link": "<the link's name>"}` | clicks without bots on each of the campaign's short links |
| `form_answers_posts` | where signups are kept | daily, `{}` | signup form answers to "How did you hear about us?" that name the founder, the product's posts, LinkedIn or X |

The comment desk log (a campaign file) gives the leads. The plan rows give each post's job.

## Run

1. Read the saved results: `hermes --run-module hermes_cli.oma_campaigns analytics-read <campaign_id> --start <28 days before week_start>`. Follow `next_cursor` with `--before` until it is null, and join the `observations` lists into one file.
2. Write `posts.json`: the plan rows of the founder-posts publications so far (id, platform, job, angle, published_at, first_line). When the post, its first comment or its first reply has a link, add `link`, as it was published. The program takes the name from it (`pricing-x` from `…?ref=pricing-x` or from the short link that ends with it) and gives the post the visits, signups and clicks of that name. For a LinkedIn post with a link, add `link_place`: `comment` or `post`. When the program lists links that no post has, add the missing `link` and build again.
3. Build and run:

```
python3 -I build_week.py <week_start> observations.json posts.json desk_log.json week.json
python3 -I review.py week.json out/
```

`review.py` writes `out/review.json` and `out/review.md`, and prints the three lines.

## Send

- Send the founder the three lines as printed, word for word, and `review.md` as the details. Add nothing with a number in it.
- Change next week's plan only by the `groups` verdicts:
  - `more`: one more post of that job on that platform, in place of a `keep` post.
  - `pause`: no post of that job on that platform for 2 weeks.
  - `keep` and `too early`: no change.
- `link_places` says where the link goes in the next LinkedIn posts:
  - `comment` or `post`: every LinkedIn post with a link puts it there, until the verdict changes.
  - `too early` and `no clear difference`: the two places go on taking turns.
  - `not measured`: the first comment.
- The founder can overrule any change with one word in reply.
- Write each `more` or `pause` verdict in `learnings.md` as a finding, with its numbers and period (learn-and-adapt step 2).
- Clicks are for information: they show in the tables, and in the first line only when signups are not measured. They change no verdict, and a campaign without short links has no gap for them.
- When `gaps` is not empty, take the first gap only, once a week: ask the founder (the form question, the LinkedIn export), or tell the analyst which measure has no rows.

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Build the week with `python3 -I scripts/build_week.py` and write the review with `python3 -I scripts/review.py <week.json> <out_dir>`, as the steps above say.
