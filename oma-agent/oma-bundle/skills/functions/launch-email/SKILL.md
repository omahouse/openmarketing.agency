---
name: launch-email
version: 1
contract: 6
description: >-
  Writes one email about a Product Hunt launch to the brand's own opted-in list (a countdown note, the
  launch-day email, a thank-you, results or a review ask), from named inputs. Returns two drafts with
  subject, preheader and text plus their claims as JSON, or a list of missing inputs. It does not send,
  and refuses a list that did not opt in.
humanize: false
---

# Launch email (v1)

Read `references/contract-6.md` first. It defines the input, the output, the Truth rule and the launch rules.

The brand's own users and subscribers are the people most likely to try the launch on its first hours, and many of
them already use Product Hunt. One short email on launch day, sent to people who agreed to hear from the brand,
does more than any number of posts to strangers. It asks them to try what is new and say what they think, never to
vote.

## Input additions

- `audience`: `{"list": "Product updates", "opted_in": true, "count": 1840}`. `opted_in` must be `true`: the list is
  people who agreed to emails from the brand. Without it the gates fail, and the writer does not draft.
- `brief.moment`: `countdown`, `live`, `thanks`, `results` or `review-ask`.

## Steps

1. Read the named items and `launch`. If the items cannot carry the moment, return `needs_input`.
2. `subject`, 60 characters or fewer: what is new, in the reader's words. No "🚀", no "We need your help".
3. `preheader`, 100 characters or fewer: the next thing the reader learns; never a repeat of the subject.
4. `text`, 250 words or fewer, plain: what is new and why it matters to this reader (from the items), the offer from
   `launch.offer`, the ask from `brief.ask`, one link (the launch page when `launch.live`, else the brand's site),
   then `{{unsubscribe}}` on its own line.
5. Draft B: another subject and first line, the same facts. Write `claims`, run the gates, pick.

## Sample (made up)

```
Subject: Your decisions now land in Linear on their own
Preheader: Tidewell's new decision tracking is out today, and the team plan is free for 3 months.

Hi,

Every decision made in a Tidewell call now becomes a Linear issue that says who decided and when.

We launched it on Product Hunt today. Try it on your next call and tell us what confused you in the first minute:
https://www.producthunt.com/posts/tidewell

Launch week only: the team plan is free for 3 months.

Ana

{{unsubscribe}}
```

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Save the input as `INPUT.json` and your answer as `OUTPUT.json`, then run
  `python3 -I scripts/gates_launch.py INPUT.json OUTPUT.json`. Fix every FAIL line before you hand it on.
- Claim check: `python3 -I scripts/claimcheck.py pack INPUT.json OUTPUT.json > PACK.json`, a fresh agent with
  `references/claim-check.md`, then the gates again with `--claims VERDICT.json`.
- Save the pick as an OMA `post` publication on the connected newsletter or email platform (Listmonk, Ghost or the
  brand's own), timed for its wave. `channels/email.md` and `channels/newsletter.md` (consent, sender, footer,
  unsubscribe tag, a test send first) apply; use the platform's own unsubscribe tag in place of `{{unsubscribe}}`.
