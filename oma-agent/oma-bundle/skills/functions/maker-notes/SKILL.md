---
name: maker-notes
version: 1
contract: 6
description: >-
  Writes the notes a Product Hunt maker answers from in their own words: the first comment, the Forums
  thread, one note for each new launch comment, and the day's launches worth a real comment. Each note
  says what was asked, the points to cover, and the facts and links. Returns the notes as JSON. It never
  writes text to paste, and does not post.
humanize: false
---

# Maker notes (v1)

Read `references/contract-6.md` first. It defines the input, the output and the Truth rule.

Product Hunt's commenting guidelines ask for person-to-person conversation and "no LLMs", and flagged comments cost
the maker commenting access. So OMA never writes text that is posted on Product Hunt. The maker writes every
comment, reply and Forums post. These notes make that take a minute: what was asked, the points worth making, the
facts with their sources, the links. They are notes, not sentences: the gates refuse a note the maker could paste.

## Kinds (`brief.moment`)

| Kind | Notes | Each note |
|---|---|---|
| `first-comment` | 1 | Who it is for, why the maker built it (the maker's story item when there is one; else the buyer's problem from the items), what is new, the biggest worry and its answer, the offer and how to get it, one question a stranger can answer |
| `forum` | 1 | What is coming, the day, the feedback wanted (the maker posts it in the launch's Forums thread) |
| `reply` | one per new comment, 20 at most, questions first, then critiques, then the rest | `url` of the comment, `asked` (what the comment asks or says, in a few words), points, facts, links |
| `daily-pick` | 3 to 5 | `url` of a launch in the product's topics today, `why` it fits, an `angle` for a real comment the maker writes |

## Input additions

- For `reply`, the comments are `launch` items in `material`: `{"id": "c7", "kind": "launch", "text": "<comment>",
  "source": "<comment URL>", "author": "<name>"}`. The facts for the answers come from `brand`, `product` items and the
  campaign's prepared answers (pricing, privacy, integrations, what's next) as items.
- For `daily-pick`, each candidate launch is a `context` item with its URL.

## Rules for a note

- Points are fragments, 15 words at most, one per line: "why built: our own notes never reached Linear".
- No greeting, no thanks, no sign-off, no "I" or "we" sentence: the maker says those in their own words.
- 6 points at most, 80 words at most per note.
- Each fact names the item that holds it (`ids`). A fact the items do not hold is left out, and the point says what
  the maker must answer from their own knowledge ("ask the maker: roadmap for Jira").
- A critique gets the honest points, never a defence the items do not hold.

## Output additions

One draft, `label` `A`, with `notes`:

```json
{"label": "A",
 "notes": [{"id": "c7", "url": "https://www.producthunt.com/posts/tidewell?comment=123",
            "asked": "Does it work with Jira?",
            "points": ["not today: Notion and Linear only", "ask the maker: is Jira planned"],
            "facts": [{"text": "Writes action items into Notion or Linear", "ids": ["m2"]}],
            "links": ["https://tidewell.example/integrations"]}],
 "uses": ["m2", "c7"],
 "claims": [{"n": 1, "text": "Writes action items into Notion or Linear", "ids": ["m2"]},
            {"n": 2, "text": "The comment asks about Jira", "ids": ["c7"]}],
 "why": "One note per comment, the facts from m2."}
```

`claims` may be left out: each fact in `facts` is then a claim. List a comment's id in `uses` and in a claim.

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Save the input as `INPUT.json` and your answer as `OUTPUT.json`, then run
  `python3 -I scripts/gates_launch.py INPUT.json OUTPUT.json`. Fix every FAIL line before you hand the notes on.
- Claim check: `python3 -I scripts/claimcheck.py pack INPUT.json OUTPUT.json > PACK.json`, a fresh agent with
  `references/claim-check.md`, then the gates again with `--claims VERDICT.json`.
- Publish the notes as a campaign preview with a `kit.json` in the profile-kit format (`title` such as "Reply notes",
  one item per note with its `url`), and link it from one blocked card (`kind: needs_input`) whose first line is the
  maker's action ("Answer 6 new comments on the launch").
