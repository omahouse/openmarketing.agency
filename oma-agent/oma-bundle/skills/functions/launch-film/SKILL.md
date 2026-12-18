---
name: launch-film
version: 5
contract: 7
description: >-
  Makes a Product Hunt launch film (30 to 45 seconds, 1920 x 1080, with a 9:16 cut and CREDITS.md) of the
  real product: the model writes the storyboard, cinetic builds it as a designed film by the generation rules
  here, and a program checks the files and the credits. Returns the spec and the files, or missing inputs. It
  does not upload or show the roadmap as shipped.
humanize: false
---

# Launch film (v4)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Product Hunt plays the film first in the gallery. The bar is a launch film from Perplexity or Linear, not a
slideshow of screenshots: the product on screen within 6 seconds, statements that alternate with the product doing
what they say, each feature shown as one component large enough to read on a phone, a camera that moves with weight,
words that land with the music and read with the sound off, and the address and offer held at the end.
`references/structure.md` is what featured launch films do and the beat structure to follow. Its craft (story,
motion, type, sound) is `cinetic`'s; this function fixes the storyboard's contract and checks what ships.

## The storyboard (spec)

| Field | Rule |
|---|---|
| `beats[].job` | `problem`, `product`, `feature`, `proof`, `offer`, `cta`. The first `product` or `feature` beat starts by 6 s; the last beat is a `cta` of 4 s or more |
| `beats[].captures` | Capture ids shown in the beat; required for `product` and `feature` beats |
| `beats[].words` | The words on screen, from the named items; read by the claim check |
| `beats[].seconds` | All beats together: 20 to 60 seconds; 30 to 45 is the target |
| `music` | `{"source", "license"}` from cinetic's licensed shortlist, or `{"source": "none"}` |

## The product, large and real

A full screenshot shrunk into a window is unreadable at gallery size and is the slideshow look. For every product
and feature beat pick the one component the beat is about (the ad's tags, the idea card, the A/B result) and show it
large: at least half the frame's width, with its smallest text about 28 px tall or more at 1080 p. Either crop the
capture to that region and push in, or rebuild that component with cinetic's UI pieces from the capture, faithfully
(the same labels, data, colours, icons and layout; nothing invented). Show the real capture at least once, so the
viewer sees it is the real app. Move the camera to the next component instead of cutting to another screenshot.

What rounds of real films got wrong, so don't:
- **No ghosts.** Never put a faint, blurred or half-transparent screenshot or photo behind the subject. Depth comes
  from the designed ground, light and a soft shadow, not from a washed-out copy of the app.
- **No broken labels.** A rebuilt button, chip or tab keeps its label on one line (`white-space: nowrap`, and the box
  as wide as its label); "Detail s" is a bug.
- **Push in, not a page in a window.** A whole page section (hero, paragraph, fields, footer) in a window leaves its
  body text at 22 to 28 px: crop to the one component and push in until its smallest text is 28 px or more.
- **Words never covered.** A statement holds alone, or sits beside the product in its own half of the frame; once a
  move settles, nothing overlaps a line of words.
- **No blank swap frames.** When content changes inside a window, the switch frame shows the outgoing or incoming
  content sharp, never an empty or blurred box; a shape that becomes the mark carries content until it does.
- **The brand's colour, with contrast.** Set the ground in the brand's colour or a deep tone of it, or a clean light
  ground with the colour as a strong accent on the subject; a pale grey wash with the colour only in the address is
  off-brand. The brand's typeface (from its design system) everywhere; the mark with the wordmark on the end card.
- **End on the payoff.** The last 10 seconds before the end card show what the product does for the viewer at its
  best. Limits, pricing questions and FAQ answers belong on the launch page, not in the film's climax.
- **Land the end card at once.** The address and the offer arrive with the mark and wordmark and hold 4 to 7 seconds;
  text that fades in after the lockup leaves too little time to read it.
- **Pace for understanding.** A statement holds 2 to 3 seconds, the product at work 5 to 10 seconds of continuous
  action, a result 2 to 4 seconds; the same transition at most twice.
- **Data that looks real.** Every cell, row and tag shows a value a real customer would see: no "—", "No matches",
  "unverified", "sample", "mock", "demo" or "made-up" text, and no empty table. Crop to the part of the capture that is
  full, or rebuild that component from the capture's own filled rows.
- **UI text 30 px or more.** Push in until the component fills at least 60 % of the frame's width; a whole table or
  card centred small on the ground is the slideshow look. Size it by measuring a still, not by eye.
- **Vary the framing.** No two beats in a row share a composition, and the film uses at least four: a push-in on one
  component, a statement alone, the product beside a statement in its own half, the result in macro. The camera moves
  on the product's turn (a value appears, a card fills) and holds while the person acts.
- **Depth.** One light direction; the component sits on the ground with a soft layered shadow and a contact shadow, at
  12° or less of tilt; never a flat card on a flat colour for the whole film.
- **One line of words at a time.** A new headline enters only after the old one has left the frame; never type two
  statements in the same place at once.
- **Show the result big once.** The product's key output (the winning headline, the score, the finished test) fills the
  frame once, its main word or number 120 px or more.
- **A short, born ending.** The lockup grows out of an object on screen (the last card, the result) in 2.5 s or less;
  claim and lockup together take a fifth of the film or less, then the address and offer hold 4 s. The mark is the
  brand's own, not a glyph beside a wordmark with a small line under it.

## Steps

1. Read the input: the captures manifest (screens and clips), the named items, the past-launch study (film length and
   style of featured launches in these topics), and the brand's design system.
2. Write the storyboard in `references/structure.md`'s beats (open, then statement, product at work and result for
   each of two or three features, range, payoff, end). If the captures cannot show the product doing its main job,
   return `needs_input`.
3. Build it with `cinetic`: load the skill with `skill_view`, scaffold a project (`new-film.mjs`), put the captures in
   its `public/` folder and follow its default path in order (brief, story, concept, devices and beats, world, build).
   Take moves, turns, type and UI pieces from its library; do not hand-build what the library has. This function has
   no score and no judge: skip cinetic's rubric score and its polish loop's scoring, and make the film right the first
   time by the rules above. Run cinetic's programs that measure the film (`frames.mjs check`, `motion`, `joins`) and
   fix every bug they report.
4. Render the final and publish it with its stills as the `launch-film` preview.
5. Copy the final to `OUT/film.mp4` and cinetic's credits to `OUT/CREDITS.md` (music, sound, logos, pictures, with their
   licences). Make the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`.
6. Gates, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film that is not 1920 x 1080 H.264, outside 20 to 60 seconds, without `CREDITS.md`, with sound the credits don't
  name, without the 9:16 cut, with a product beat that shows no capture, with the product later than 6 s, or without a
  4 s `cta` end.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- Hand the film and its 9:16 cut back on the task; this function never uploads. A running social campaign with
  YouTube connected uploads the film at least 12 hours before the launch, or the maker does from a card, and its full
  watch link goes into the launch draft as `video_url` (`references/product-launches.md` § Product Hunt launch film
  in `oma-campaigns`).
- One render at a time: cinetic's rendering guide says why. A long render runs in the background.
