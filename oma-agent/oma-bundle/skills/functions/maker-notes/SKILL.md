---
name: maker-notes
version: 2
contract: 6
description: >-
  Writes what a Product Hunt maker needs to take part on Product Hunt: notes for the first comment and the
  Forums thread, a finished reply for each new launch comment and each new reply in the maker's Forums thread,
  and the day's launches worth commenting on, each with a finished comment. The maker reads each one, adjusts
  it if they like, and posts it themselves.
  Returns the notes as JSON. It does not post.
humanize: false
---

# Maker notes (v2)

Read `references/contract-6.md` first. It defines the input, the output and the Truth rule.

OMA never posts on Product Hunt: the maker posts every comment, reply and Forums post from their own account.
Product Hunt's commenting guidelines ask for person-to-person conversation, and flagged comments can cost the
maker commenting access. So each comment is drafted the way a thoughtful maker would write it themselves:
about that one launch or that one comment, short, specific, honest, and in the maker's voice. The maker
reads it, changes what they'd say differently, and posts it. A comment that could sit under any launch is a
failure, never a draft.

## Kinds (`brief.moment`)

| Kind | Notes | Each note |
|---|---|---|
| `first-comment` | 1 | Notes for the writer, who drafts the first comment: who it is for, why the maker built it (the maker's story item when there is one; else the buyer's problem from the items), what is new, the biggest worry and its answer, the offer and how to get it, one question a stranger can answer |
| `forum` | 1 | Notes for the writer, who drafts the Forums thread: what is coming, the day, the feedback wanted |
| `reply` | one per new comment on the launch or new reply in the maker's Forums thread, 20 at most, questions first, then critiques, then the rest | `url` of the comment or Forums reply, `asked` (what it asks or says, in a few words), the finished `comment` (the reply), facts, links |
| `daily-pick` | 3 to 5 | `url` of a launch in the product's topics today, `what` it does in one line, `why` it is worth the maker's comment, the finished `comment`, facts |

## Input additions

- For `reply`, the comments (on the launch, or replies in the maker's Forums thread) are `launch` items in
  `material`: `{"id": "c7", "kind": "launch", "text": "<comment>", "source": "<comment URL>", "author": "<name>"}`.
  The facts for the answers come from `brand`, `product` items and the
  campaign's prepared answers (pricing, privacy, integrations, what's next) as items.
- For `daily-pick`, each candidate launch is a `context` item with its URL, tagline, description and, when read,
  its first comment. The maker's own work (the brand and product items) is what the comment draws on.

## Rules for a comment (`reply`, `daily-pick`)

- **About them.** A pick's comment is about that launch: a specific reaction to what it does, a real question
  its makers can answer, or what the maker would use it for, from the maker's own work. Two to four sentences,
  15 to 90 words. Never name the maker's product, never link, never mention the maker's own launch, never ask
  for anything.
- **Specific from the first word.** No opening on praise that fits any launch ("Congrats on the launch!",
  "Great product", "Love this"). A thank-you belongs in a reply, after the answer, if at all.
- **Answer first.** A reply answers what was asked in its first sentence, with the facts the items hold, then
  adds what helps (a link to the brand's site or the launch page only). 5 to 150 words. A critique gets an
  honest answer, never a defence the items don't hold.
- **Complete.** No brackets, no "ask the maker", nothing to fill in. What only the maker knows is said plainly
  and honestly ("Jira isn't on the roadmap I can share yet, but tell me how your team uses it"), never invented.
- **Varied.** Each comment is written for its own launch or comment: different openings, lengths and shapes.
  A set that reads like a template is a failure.
- **The maker's voice:** first person, plain words, the brand's tone. No hashtags, no emoji strings, no
  marketing phrases.
- Each fact names the item that holds it (`ids`). A number in a comment comes from an item.

## Rules for a note (`first-comment`, `forum`)

- Points are fragments, 15 words at most, one per line: "why built: our own notes never reached Linear". The
  writer turns them into the text.
- No greeting, no thanks, no sign-off, no "I" or "we" sentence in a point.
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
            "comment": "Not yet: today Tidewell writes action items into Notion or Linear. Jira isn't on the roadmap I can share yet, but I'd love to hear how your team runs decisions in it.",
            "facts": [{"text": "Writes action items into Notion or Linear", "ids": ["m2"]}],
            "links": ["https://tidewell.example/integrations"]}],
 "uses": ["m2", "c7"],
 "claims": [{"n": 1, "text": "Writes action items into Notion or Linear", "ids": ["m2"]},
            {"n": 2, "text": "The comment asks about Jira", "ids": ["c7"]}],
 "why": "One reply per comment, the facts from m2."}
```

`claims` may be left out: each fact in `facts` is then a claim. List a comment's id in `uses` and in a claim.

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder.
- Save the input as `INPUT.json` and your answer as `OUTPUT.json`, then run
  `python3 -I scripts/gates_launch.py INPUT.json OUTPUT.json`. Fix every FAIL line before you hand the notes on.
- Claim check: `python3 -I scripts/claimcheck.py pack INPUT.json OUTPUT.json > PACK.json`, a fresh agent with
  `references/claim-check.md`, then the gates again with `--claims VERDICT.json`.
- Publish replies and picks as a campaign preview with a `kit.json` in the profile-kit format: `title` ("Reply
  notes" or "Today's launches to comment on"), one item per note with its `url`, `platform` the launch's name or
  the commenter, and `fields` with the comment first so it has its own Copy button: `{"Your comment": "...",
  "What it does": "...", "Why this one": "..."}` for a pick, `{"Your reply": "...", "They asked": "..."}` for a
  reply. Link it from one blocked card (`kind: needs_input`) whose first line is the maker's action ("Comment on
  5 of today's launches" or "Reply to 6 new comments on the launch") and whose body says: read each, change what
  you'd say differently, and post it from your account.
