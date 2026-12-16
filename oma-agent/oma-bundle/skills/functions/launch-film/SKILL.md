---
name: launch-film
version: 1
contract: 7
description: >-
  Makes a Product Hunt launch film (20 to 60 seconds, 1920 x 1080, with a 9:16 cut and CREDITS.md) of the
  real product: the model writes the storyboard (beats with their job, captures and words), the cinetic
  skill renders it, and a program measures both files and checks the credits. Returns the spec and the
  files, or missing inputs. It does not upload or show the roadmap as shipped.
humanize: false
---

# Launch film (v1)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Product Hunt shows the video first in the gallery, and featured launches nearly always have one. The film shows the
problem in a few seconds, then the product doing the job on real screens, then the call to action. Its craft (motion,
type, sound) comes from the `cinetic` skill; this function fixes the storyboard's contract and checks what ships.

## The storyboard (spec)

| Field | Rule |
|---|---|
| `beats[].job` | `problem`, `product`, `feature`, `proof`, `offer`, `cta`. At least one `product` or `feature` beat |
| `beats[].captures` | Capture ids shown in the beat; required for `product` and `feature` beats |
| `beats[].words` | The words on screen, from the named items; read by the claim check |
| `beats[].seconds` | All beats together: 20 to 60 seconds; about 30 to 45 is usual |
| `music` | `{"source", "license"}` from cinetic's licensed shortlist, or `{"source": "none"}` |

## Steps

1. Read the input: the captures manifest (screens and clips), the named items, the past-launch study (film length and
   style of featured launches in these topics).
2. Write the storyboard. If the captures cannot show the product doing its main job, return `needs_input`.
3. Build it with `cinetic`: load the skill with `skill_view`, scaffold a project (`new-film.mjs`), put the captures in
   its `public/` folder and follow its loop (sheet, stills of every beat with words, preview, joins, final). The
   product beats show the captures themselves (cinetic's product UI pieces may frame them, never redraw them).
4. Copy the final to `OUT/film.mp4` and cinetic's credits to `OUT/CREDITS.md` (music, sound, logos, pictures, with their
   licences). Make the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`.
5. Gates, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film that is not 1920 x 1080 H.264, outside 20 to 60 seconds, without `CREDITS.md`, with sound the credits don't
  name, without the 9:16 cut, or with a product beat that shows no capture.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- The film goes up as a YouTube `post` publication at least 12 hours before the launch, and its link goes into the
  launch draft as `video_url` (`references/product-launches.md` § Product Hunt launch film in `oma-campaigns`). The
  9:16 cut is a Short or a Reel of its own, saved with `short-video`'s publishing steps.
- One render at a time: cinetic's rendering guide says why. A long render runs in the background.
