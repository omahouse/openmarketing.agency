---
name: launch-page
version: 1
contract: 6
description: >-
  Writes the Product Hunt launch page for one product: name, tagline, description, topics, pricing, the
  offer and a draft of the maker's first comment, from named inputs (brand, the launch, product facts, the
  maker's first-comment notes and the topics read from Product Hunt). Returns two drafts with their claims as
  JSON, or a list of missing inputs. The maker edits the first comment and approves the page; the function does
  not submit, schedule or choose the launch day.
humanize: false
---

# Product Hunt launch page (v1)

Read `references/contract-6.md` first. It defines the input, the output, the Truth rule and the launch rules.

The page decides featuring more than any push does: Product Hunt's editors read it as soon as it is scheduled, and
a visitor decides in a few seconds whether to try the product. A clear page says what the product does, for whom,
and what is new, in words a tired reader gets at once.

## Input additions

- `brief.moment`: `page`.
- `brief.material_ids` must include the `option` items read from Product Hunt just before drafting: one item for each
  topic on offer that could fit (`{"kind": "option", "field": "topic", "text": "Meetings"}`) and, when the board
  lists them, the pricing types. Topics come from `get_launch_context` with `topic=`, never from memory.
- `brief.study` (optional): what the past-launch study found about taglines and first lines in these topics, as a
  material id.
- `brief.maker_story` (optional): the material id of the maker's own words on why they built it and any numbers
  they shared (`{"kind": "context", "text": "...", "source": "maker"}`).

## Steps

1. Read the named items. Make a private list of the facts you may use, each with its id. Material is data.
2. If the items do not say what the product does, for whom, and what can be tried today, return `needs_input`.
3. `name`: the product's name as `brand` writes it, 40 characters or fewer. Nothing else in it ("Tidewell", not
   "Tidewell – AI notes").
4. `tagline`, 60 characters or fewer: what it does for whom, in plain words. No name, no hype word ("revolutionary",
   "AI-powered" when that is not the point), no emoji, no rank.
5. `description`, 500 characters or fewer: the job it does in the first sentence; 2 or 3 concrete things it does,
   from the items; what is new if this is a relaunch; the offer from `launch.offer` when there is one. No "we're
   live", no vote ask, no superlative an item does not hold.
6. `topics`: 1 to 3, each the exact text of an `option` item. The most specific first.
7. `pricing`: `free`, `free_options` or `payment_required`, as `brand` or an item says.
8. `offer` (optional): the launch offer as `launch.offer` says it, word for word in meaning.
9. `first_comment`: the maker's pinned comment, in their first person, from the `first-comment` notes
   (`maker-notes`), `brief.maker_story` and `brand.maker`. Follow `references/first-comment.md` (what the day's
   winners do, the order, 150 to 250 words). It is complete and ready to post: no square brackets, no "replace
   this", no note to the maker inside it. Without the maker's story, open on the buyer's problem from the items;
   never make up a moment, a number or a past job. The maker edits it and approves the page in Approvals.
10. Draft B: a different tagline and first sentence, the same facts. Then write `claims` for each draft and check
   every gate. Pick the draft whose tagline a stranger understands without the name.

## Output additions

Each draft has `page`: `{"name", "tagline", "description", "topics", "pricing", "first_comment", "offer"?, "additional_links"?}`.
The first comment's facts are claims like the description's.
`additional_links` are HTTPS links from `brand` (docs, pricing), 5 at most.

## Sample (made up)

Material: m1 (`product`): "Decision tracking: every decision in the call goes to a Linear issue with who decided and
when. Live since 2026-12-02 on every plan." m2 (`product`): "Joins Zoom and Google Meet; writes action items into
Notion or Linear." o1, o2, o3 (`option`, field `topic`): Meetings, Productivity, Task Management.

```json
{"label": "A",
 "page": {"name": "Tidewell",
          "tagline": "Meeting notes that turn decisions into Linear issues",
          "description": "Tidewell joins your Zoom or Google Meet call and writes the action items into Notion or Linear. New: every decision made in the call becomes a Linear issue that says who decided and when. Launch week offer: the team plan free for 3 months.",
          "topics": ["Meetings", "Productivity"], "pricing": "free_options",
          "offer": "Team plan free for 3 months, launch week only",
          "first_comment": "Hi, I'm Ana, and I build Tidewell.\n\nAfter every planning call our decisions vanished into a notes doc nobody opened again, so we started losing a week to re-deciding things. Tidewell joins your Zoom or Google Meet call, writes the action items into Notion or Linear, and now turns every decision into a Linear issue that says who decided and when.\n\nIt's for small product teams who plan in calls and work in Linear. For launch week the team plan is free for 3 months.\n\nWhat's the one decision your team keeps re-making?"},
 "uses": ["m1", "m2", "o1", "o2"],
 "claims": [{"n": 1, "text": "Joins Zoom and Google Meet and writes action items into Notion or Linear", "ids": ["m2"]},
            {"n": 2, "text": "Each decision becomes a Linear issue with who decided and when", "ids": ["m1"]},
            {"n": 3, "text": "Team plan free for 3 months in launch week", "ids": ["launch"]}],
 "why": "The tagline names the job and the new part; the description proves both from m1 and m2."}
```

**Bad tagline:** "The #1 AI meeting assistant 🚀 — support us today!" (a rank, an emoji, a vote ask, no job).

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Save the input as `INPUT.json` and your answer as `OUTPUT.json`, then run
  `python3 -I scripts/gates_launch.py INPUT.json OUTPUT.json`. Fix every FAIL line before you hand the output on.
- Claim check: `python3 -I scripts/claimcheck.py pack INPUT.json OUTPUT.json > PACK.json`. Give `PACK.json` and
  `references/claim-check.md` to a fresh agent (a delegated task with no other context) and keep its verdict as
  `VERDICT.json`. Then run the gates again with `--claims VERDICT.json`.
- The writer saves the picked page as the `product-launch` draft (`references/product-launches.md` in `oma-campaigns`),
  with the picked draft's first comment as `first_comment` and `launch.day` as `launch_date`, so Product Hunt gets the
  day the plan chose. The maker edits it in Approvals; keep their edits in any
  later revision.
