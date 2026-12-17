---
name: launch-film
version: 2
contract: 7
description: >-
  Makes a Product Hunt launch film (30 to 45 seconds, 1920 x 1080, with a 9:16 cut and CREDITS.md) of the
  real product: the model writes the storyboard, cinetic builds it as a designed film, the maker looks at
  every beat and fixes what it sees until the film scores 17 of 20, and a program checks the files, the
  look and the credits. Returns the spec and the files, or missing inputs. It does not upload or show the
  roadmap as shipped.
humanize: false
---

# Launch film (v2)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Product Hunt plays the film first in the gallery. The bar is a launch film from Linear, Raycast or Arc, not a
slideshow of screenshots: the product on screen within 3 seconds, one flow told as a story, each feature shown as
one component large enough to read on a phone, a camera that moves with weight, words that land with the music and
read with the sound off, and the address and offer held at the end. Its craft (story, motion, type, sound) is
`cinetic`'s; this function fixes the storyboard's contract and checks what ships.

## The storyboard (spec)

| Field | Rule |
|---|---|
| `beats[].job` | `problem`, `product`, `feature`, `proof`, `offer`, `cta`. The first `product` or `feature` beat starts by 3 s; the last beat is a `cta` of 3 s or more |
| `beats[].captures` | Capture ids shown in the beat; required for `product` and `feature` beats |
| `beats[].words` | The words on screen, from the named items; read by the claim check |
| `beats[].seconds` | All beats together: 20 to 60 seconds; 30 to 45 is the target |
| `music` | `{"source", "license"}` from cinetic's licensed shortlist, or `{"source": "none"}` |
| `review` | The look, after the last render: `rounds` (each `{"score", "fixes"}`), `score`, `open_bugs` (empty), `stills` (one full-size still per beat, paths in OUT) |

## The product, large and real

A full screenshot shrunk into a window is unreadable at gallery size and is the slideshow look. For every product
and feature beat pick the one component the beat is about (the ad's tags, the idea card, the A/B result) and show it
large: either the capture cropped to that region and pushed in until its text is at least 28 px tall in the 1080 p
frame, or that component rebuilt with cinetic's UI pieces from the capture, faithfully (the same labels, data,
colours, icons and layout as the capture; nothing invented). Show the real capture at least once, so the viewer sees
it is the real app. Blur or dim everything around the subject, set the UI on the brand's ground with depth (a tilted
plane, a soft shadow), and move the camera to the next component instead of cutting to another screenshot.

Use the brand's face and colours from `design/DESIGN.md` (for Adlume, DM Sans and its blue) and its wordmark with the
mark in the end card, never a system font.

## Steps

1. Read the input: the captures manifest (screens and clips), the named items, the past-launch study (film length and
   style of featured launches in these topics), and the brand's design system.
2. Write the storyboard. If the captures cannot show the product doing its main job, return `needs_input`.
3. Build it with `cinetic`: load the skill with `skill_view`, scaffold a project (`new-film.mjs`), put the captures in
   its `public/` folder and follow its default path in order (brief, story, concept, devices and beats, world, build).
   Take moves, turns, type and UI pieces from its library; do not hand-build what the library has.
4. The look (required, after every render). Export a full-size still of every beat (`frames.mjs still --frame N
   --full`) and every join (`frames.mjs joins`), open each with `vision_analyze`, and score cinetic's 20-point rubric
   (`references/taste.md`) from what you see: can every word be read at phone size, is anything cut, overlapping or
   off the brand, is the product on screen by 3 s, does the end hold the address. List each problem as a fix, fix
   it, render again. At most 3 rounds; at 17 or more with no open bug the film is done. If it still scores under 17
   after 3 rounds, return `needs_input` with the stills and what still fails. Copy the final round's stills to
   `OUT/review/` and record the rounds in `review`.
5. Copy the final to `OUT/film.mp4` and cinetic's credits to `OUT/CREDITS.md` (music, sound, logos, pictures, with their
   licences). Make the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`,
   and look at it the same way.
6. Gates, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film that is not 1920 x 1080 H.264, outside 20 to 60 seconds, without `CREDITS.md`, with sound the credits don't
  name, without the 9:16 cut, with a product beat that shows no capture, with the product later than 3 s, without a
  3 s `cta` end, or without a passing `review` and its stills.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- The film goes up as a YouTube `post` publication at least 12 hours before the launch, and its link goes into the
  launch draft as `video_url` (`references/product-launches.md` § Product Hunt launch film in `oma-campaigns`). The
  9:16 cut is a Short or a Reel of its own, saved with `short-video`'s publishing steps.
- One render at a time: cinetic's rendering guide says why. A long render runs in the background.
