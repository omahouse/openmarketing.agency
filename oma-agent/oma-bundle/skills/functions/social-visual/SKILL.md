---
name: social-visual
version: 1
contract: 7
description: >-
  Makes one launch post's image or carousel for X, LinkedIn, Instagram, Threads, Facebook or Reddit, sized
  for the platform, from real captures of the product and a few true words: the model writes the cards,
  a program renders and measures them, and checks they differ from every image the campaign used. Returns
  the spec and files, or missing inputs. It does not post.
humanize: false
---

# Launch post visual (v1)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Every launch post gets its own new image or video: the same picture twice reads as a repost and the platforms show it
less. This function makes the still ones: one card, or a carousel of cards, each with a few words and a real screen.
Reels, Shorts and TikTok videos come from `short-video`; LinkedIn document carousels from `linkedin-carousel`.

## Sizes

| `platform` | Size | Cards |
|---|---|---|
| `x` | 1600 x 900 | 1 to 4 |
| `linkedin` | 1080 x 1350 | 1 (a document carousel is `linkedin-carousel`) |
| `instagram`, `threads`, `facebook` | 1080 x 1350 | 1 to 10 |
| `reddit` | 1600 x 900 | 1 to 20 |
| `youtube-community` | 1080 x 1080 | 1 to 5 |

## What a card says, by moment

`build-up`: one thing from the work (a screen, a decision). `countdown`: what is coming and the day; never "live".
`live`: what it does and the offer. `progress`: one thing learned from today's comments. `thanks`, `results`: what
happened, numbers only from items. Headline 12 words at most; one sub line or none. No vote ask, no rank.

## Steps

1. Read the input: the post's caption brief (`brief.moment`, `brief.platform`), the captures manifest, the named items.
2. Choose captures the campaign has not shown on this platform yet. If none fits, return `needs_input` (a new
   capture to take).
3. Write the spec: `platform`, `moment`, `cards` (`n`, `capture`, `headline`, `sub`), `uses`, `claims`.
4. Render, look at each card with `vision_analyze`, then the gates with `--seen <saves>/assets-seen.json` and the claim
   check. A card that looks the same as one already used fails: choose another capture or another crop.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py render SPEC.json OUT`, then
  `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` again
  with `--claims VERDICT.json`.
- Publish the cards as a campaign preview and attach them to the post's publication (one media item per card).
  After approval: `python3 -I scripts/launch_assets.py seen <saves>/assets-seen.json OUT/*.png --used-in <publication id>`.
