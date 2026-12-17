---
name: launch-film
version: 4
contract: 7
description: >-
  Makes a Product Hunt launch film (30 to 45 seconds, 1920 x 1080, with a 9:16 cut and CREDITS.md) of the
  real product: the model writes the storyboard, cinetic builds it as a designed film, the maker looks at
  stills of every beat against the look check and fixes what it sees until every check passes at 17 of 20,
  and a program checks the files, the look record and the credits. Returns the spec and the files, or
  missing inputs. It does not upload or show the roadmap as shipped.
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
| `review` | Your look at the last render (`references/look-check.md`): `checks` (every look check `true`), `score`, `fixes`, `open_bugs` (empty), `rounds` (each round's `{"score", "fixes"}`), `stills` (one full-size still per beat, paths in OUT) |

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

## Steps

1. Read the input: the captures manifest (screens and clips), the named items, the past-launch study (film length and
   style of featured launches in these topics), and the brand's design system.
2. Write the storyboard in `references/structure.md`'s beats (open, then statement, product at work and result for
   each of two or three features, range, payoff, end). If the captures cannot show the product doing its main job,
   return `needs_input`.
3. Build it with `cinetic`: load the skill with `skill_view`, scaffold a project (`new-film.mjs`), put the captures in
   its `public/` folder and follow its default path in order (brief, story, concept, devices and beats, world, build).
   Take moves, turns, type and UI pieces from its library; do not hand-build what the library has.
4. The look (required, after every render). Export a full-size still of every beat at its settled moment
   (`frames.mjs still --frame N --full`), every join (`frames.mjs joins`) and the end card. Open each with
   `vision_analyze` and go through `references/look-check.md` as a viewer would, judging what is on screen rather than
   what you meant to make. Record its checks, score and fixes, fix every `false` check and every fix, render again and
   look again. At most 3 rounds; the film is done when every check is `true` and it scores 17 or more. If not after
   3 rounds, return `needs_input` with the stills and your last look. After each round, publish the render and its
   stills as the `launch-film` preview (a new version each round), so the person can watch the film take shape. Copy
   the final round's stills to `OUT/review/` and put your last look in `review`, with the rounds and the stills.
5. Copy the final to `OUT/film.mp4` and cinetic's credits to `OUT/CREDITS.md` (music, sound, logos, pictures, with their
   licences). Make the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`,
   and look at it the same way.
6. Gates, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film that is not 1920 x 1080 H.264, outside 20 to 60 seconds, without `CREDITS.md`, with sound the credits don't
  name, without the 9:16 cut, with a product beat that shows no capture, with the product later than 6 s, without a
  4 s `cta` end, or without a `review` that passes every look check at 17 or more, with its stills.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- Hand the film and its 9:16 cut back on the task; this function never uploads. A running social campaign with
  YouTube connected uploads the film at least 12 hours before the launch, or the maker does from a card, and its full
  watch link goes into the launch draft as `video_url` (`references/product-launches.md` § Product Hunt launch film
  in `oma-campaigns`).
- One render at a time: cinetic's rendering guide says why. A long render runs in the background.
