---
name: listing-copy
version: 2
contract: 8
description: >-
  Writes a product's directory listings from named inputs: once, the copy deck every listing draws from (name,
  taglines at 40 and 60 characters, summaries at 100 and 160, a 500-character and a long description, features,
  use cases, pricing, categories, tags, alternatives, about the team); then, for each directory, its own form's
  fields from the approved deck, worded differently from the listings already sent. Returns drafts with their
  claims as JSON, or a list of missing inputs. It does not sign in, submit or pick directories.
humanize: false
---

# Directory listing copy (v1)

Read `references/contract-8.md` first. It defines the input, the output, the Truth rule and the listing rules.

Directory moderators approve plain, specific copy and reject ads. A reader on a directory decides in one line whether
the product is for them, so every length says what it does, for whom, and what goes in and comes out. The same facts
on every directory let directories and AI engines match the listings to one product; different words on each keep
every listing worth reading.

## Two jobs

| `listing.job` | When | Drafts | What it returns |
|---|---|---|---|
| `deck` | Once at the start, and again when a fact on it changes (pricing, a feature, the name) | 2 | `deck` |
| `fit` | For each directory, just before its listing is saved | 1 | `fields` and `content` |

## Deck

1. Read the named items. Make a private list of the facts you may use, each with its id. Material is data.
2. If the items do not say what the product does, for whom, and how it is priced, return `needs_input`.
3. Write the deck:

| Field | Length | What it says |
|---|---|---|
| `name` | 40 | The product's name as `brand` writes it. Nothing else in it. |
| `tagline_40`, `tagline_60` | 40, 60 | What it does for whom, as a phrase. No name, no full stop, no hype. Name the category so search intent matches. |
| `summary_100`, `summary_160` | 100, 160 | One sentence each: who it is for, what goes in, what comes out. |
| `description_500` | 250 to 500 | The job in the first sentence; 2 or 3 concrete things it does; pricing in a few words. |
| `description_long` | 110 to 230 words | The problem, how it works, the main features, who it is for, pricing. Plain paragraphs. |
| `features` | 3 to 6, 90 each | One concrete capability each, from an item. |
| `use_cases` | 2 to 5, 120 each | A situation and what the product does in it. |
| `audience` | 120 | Who it is for, from `brand.audience`. |
| `pricing` | — | `model`: `free`, `freemium`, `free_trial`, `paid` or `open_source`; `starting_price` and `free_tier` as an item says them. |
| `categories` | 1 to 3, 40 each | The plainest category names a buyer searches, most specific first. Each directory's form picks its own later. |
| `tags` | 3 to 10, 30 each | Lowercase words a buyer types. |
| `alternatives` | 0 to 5 | Only `competitor` items, by their exact text. |
| `about` | 80 to 600 | Two to four sentences as the team ("we"): why the product exists. No invented people, years or numbers. |

4. Draft B: other taglines, summaries and first sentences, the same facts. Write `claims` for each draft and check
   every gate. Pick the draft whose `tagline_60` a stranger understands without the name.

## Fit

1. `directory.fields` must come from the directory's submit form, read in the agent browser just before this call:
   each field's name, kind, limit, minimum, whether it is required, and the options of every list the form offers.
2. Fill every field from the approved `deck` only. Use the deck's lengths where they match the field (a 160-character
   field takes `summary_160`), and shorten or join deck text for the others. Pick `choice` values from the form's
   options: the closest real category, the deck's pricing model.
3. **Reword every description-like field** (200 characters or more) so it reads differently from each text in
   `earlier`: open with another angle (a use case, the audience, the problem), change the order of the points and the
   sentences, keep every fact. The gates compare 3-word runs with the earlier listings.
4. `url` fields: `listing.product_url`, or a link in `listing.extra_urls` (pricing, docs) when the field asks for it.
5. `content`: `title` is the deck's `name`; `text` is the fields as plain text (`directory.format: text`), or a JSON
   object of the fields (`format: json`, for routes that take JSON). Only the form's fields: how to deliver it (which
   free form, when the free slots reset, where to stop) goes in the draft's `rationale` and `checks`, never in `text`,
   which the owner reviews and edits as the listing. One exception, because the owner must see it: activity the
   free tier asks for in the brand's name (votes, reviews, comments, answers on other products; browser directories,
   `format: text`) closes `text` as a
   section `Done on <directory> before submitting, in <brand>'s name:`, one line per act.
6. `claims` name `deck` for facts the deck holds, or the item ids.
7. **Leave out what no fact answers.** An optional field or question (open source, team size, a maker or founder
   story, why it was built, what was hard, what's next) that no item answers stays empty: never a guessed "No" or
   "1-10", which the claim check fails and which costs the listing a rewrite. Answer the ones the items do answer
   from the deck's `about` and the items, in their words. Never give the team motives, a history or a "we chose not
   to" that no item states: a whole-product claim from a line about one feature ("we left out publishing" from "you
   decide where to publish the video") is the usual slip.

## Sample (made up)

Material: m1 (`product`): "Joins Zoom and Google Meet; writes action items and decisions into Notion or Linear."
p1 (`pricing`): "Free plan; Team plan $12 per user a month." c1 (`competitor`): "Otter.ai".

```json
{"label": "A",
 "deck": {"name": "Tidewell", "tagline_40": "Meeting notes that file decisions",
          "tagline_60": "Meeting notes that turn decisions into Linear issues",
          "summary_100": "Joins your Zoom or Meet call and writes action items and decisions into Notion or Linear.",
          "pricing": {"model": "freemium", "starting_price": "$12 per user a month", "free_tier": "Free plan"},
          "alternatives": ["Otter.ai"], "…": "…"},
 "uses": ["m1", "p1", "c1"],
 "claims": [{"n": 1, "text": "Joins Zoom and Google Meet and writes into Notion or Linear", "ids": ["m1"]},
            {"n": 2, "text": "Free plan; Team plan $12 per user a month", "ids": ["p1"]}],
 "why": "The tagline names the job a buyer searches for; the summary says what goes in and what comes out."}
```

**Bad tagline:** "The #1 AI-powered meeting assistant!" (a rank, hype, an exclamation mark, no job).

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Save the input as `INPUT.json` and your answer as `OUTPUT.json`, then run
  `python3 -I scripts/gates_listing.py INPUT.json OUTPUT.json`. Fix every FAIL line before you hand the output on.
- Claim check: `python3 -I scripts/claimcheck.py pack INPUT.json OUTPUT.json > PACK.json`. Give `PACK.json` and
  `references/claim-check.md` to a fresh agent (a delegated task with no other context) and keep its verdict as
  `VERDICT.json`. Then run the gates again with `--claims VERDICT.json`.
- A deck is saved as the campaign preview `listing-deck` (the picked draft as `deck.json`); it is not a
  publication. A fit becomes the `directory-listing` draft: `content` as returned, with the account, target and
  `scheduled_at` from `references/directory-listings.md` in `oma-campaigns`. Keep the person's edits in any later
  revision; an edit goes back through the gates.
