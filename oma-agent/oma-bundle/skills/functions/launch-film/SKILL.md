---
name: launch-film
version: 7
contract: 7
description: >-
  Makes a Product Hunt launch film (25 to 40 seconds, 1920 x 1080, with a 9:16 cut and CREDITS.md) of the
  real product: directed by cinetic-studio's launch treatment, built with cinetic's Remotion kit, and checked
  by programs for the files and the credits. Returns the spec and the files, or missing inputs. It does not
  upload or show the roadmap as shipped.
humanize: false
---

# Launch film (v6)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Product Hunt plays the film first in the gallery. The bar is a launch film from Linear, Raycast or Perplexity: the
product acting on screen from the first seconds, one real project carried from input to result, a picture that keeps
changing under one readable line, and the address and offer held at the end. Not a slideshow: no headline alone on
an empty ground between screenshot cards, no screenshot scaled into a small card, no four shots at the same framing.
`references/structure.md` is the structure. The direction (story, words, effects, rhythm, sound) is `cinetic-studio`'s;
the build is `cinetic`'s kit; this function fixes the storyboard's contract and checks what ships.

## The storyboard (spec)

| Field | Rule |
|---|---|
| `beats[].job` | `problem`, `product`, `feature`, `proof`, `offer`, `cta`. The first `product` or `feature` beat starts by 6 s (aim for 2 s); the last beat is a `cta` of 4 s or more |
| `beats[].captures` | Capture ids shown in the beat; required for `product` and `feature` beats |
| `beats[].words` | The words on screen, from the named items; read by the claim check |
| `beats[].seconds` | All beats together: 20 to 60 seconds; 25 to 40 is the target |
| `music` | `{"source", "license"}` from cinetic's licensed shortlist, or `{"source": "none"}` |

## Rules the films so far broke

- **The product at final size, moving.** Rebuild each component in the kit at its on-screen size from the capture's
  measured layout and real strings, so its smallest text is 30 px or more and it fills most of the frame; animate its
  real states (typing, a selection, a list streaming in, the result appearing). Show the real capture at least once.
  A full screenshot shrunk into a card is unreadable at gallery size and is the slideshow look.
- **Words with the product, not between it.** One centred line of the brand's sans (regular or medium, sentence case,
  ink about 5 to 8 % of the frame's height) above the product while it acts. A line alone on the ground only for the
  claim at the end. No serif or italic accent word, no stacked or giant slogans.
- **One line at a time.** A new line arrives only once the old one has gone, or replaces it in place keeping the
  shared words still; two lines never overprint.
- **Data that looks real.** Every cell, row and tag shows a value a real customer would see: no "—", "No matches",
  "unverified", "sample", "mock", "demo" or "made-up" text, no empty field or table. Rebuild from the capture's own
  filled rows, or crop to them.
- **Vary the scale.** No two shots in a row at the same framing: a close-up on one control, the whole result, a run of
  alternatives. The camera goes where the change happens and holds while it reads.
- **Depth.** One light direction, soft layered shadows, focus on the active control; tilt 12° or less.
- **No ghosts, no broken labels.** Nothing faint or half-transparent behind the subject; a label stays on one line.
- **No blank swap frames.** The switch frame shows the outgoing or incoming content sharp.
- **End on the payoff, land the end card at once.** The last seconds before the end card show the result at its best;
  the mark, wordmark, address and offer arrive together in 2.5 s or less and hold 4 s.

## Steps

1. Read the input: the captures manifest (screens and clips), the named items, the past-launch study, and the brand's
   design system (typeface, colours, mark).
2. Load `cinetic-studio` with `skill_view`, then its `references/launch.md` and `references/effects.md`. Write the human
   sentence (who needs what, what changes, why it matters), the words people will see, and three different first two
   seconds; pick the most specific one. Pick one visual rule from the product and the one project the film follows.
3. Write the storyboard in `references/structure.md`'s beats. For the hardest second (the main transformation), draw
   the five frames `launch.md` § Direct the hardest second asks for. If the captures cannot show the product doing its
   main job, return `needs_input`.
4. Build it with `cinetic` on this function's stage: load `cinetic` with `skill_view`, scaffold a new project
   (`new-film.mjs`; never reuse an earlier film's project), and copy `templates/stage.tsx` into it as
   `src/films/main/stage.tsx`. Read `templates/Film.example.tsx` for how the pieces fit (never its words or data), then
   write `src/films/main/Film.tsx` from the stage's blocks only:
   - `<Product>` for every product shot: rebuild the component from the capture at its own measured size with its real
     strings, pass its smallest text as `minText`, and move the camera between `focus` boxes on the product's turns. Only
     the focused region shows, on a card, at the zoom that puts `minText` at 30 px on screen; do not scale a component
     down yourself or show a screenshot as a card. Frame whole elements: each box's edge runs between elements, never
     through a word. The render stops and names the fix when a box is too big for the stage, a text is set under
     `minText`, or a box cuts a text; make the fix it names (a smaller box, a larger text, a moved edge) and render again.
   - `<Line>` for the words: one line above the product, each cue replacing the last. For at least one feature, use
     the other composition: `stage={STAGE_RIGHT}` with the line beside it (`align="left"`, `LEFT_LINE`, `y={540}`).
   - `<Result>` for the output big, grown `from` the row it came from (`onScreen` gives the box).
   - `<Run>` for real alternatives passing one fixed line.
   - `<Lockup>` for the end card, flooding `from` the last object on screen.
   Load the brand's typeface with `useBrandFont` and put its mark and the captures in `public/`. 1920 x 1080 at 30 fps.
   Take extra moves from cinetic's library only inside a component (a typed field, a streaming list, a press).
5. Measure, then fix what the measurements report: `frames.mjs check`, `motion` and `joins` (cinetic), and
   `tempo.py` on a proxy (`cinetic-studio` `references/effects.md` § Review the weak seconds): tighten the weakest
   passage, cut a held screen where nothing new happens. These are measurements, not a score: this function has no
   judge and no score, and skips cinetic's rubric score and polish-loop scoring.
6. Render the final and publish it with its stills as the `launch-film` preview.
7. Copy the final to `OUT/film.mp4` and the credits to `OUT/CREDITS.md` (music, sound, logos, pictures, with their
   licences). Make the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`.
8. Gates, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film that is not 1920 x 1080 H.264, outside 20 to 60 seconds, without `CREDITS.md`, with sound the credits don't
  name, without the 9:16 cut, with a product beat that shows no capture, with the product later than 6 s, or without a
  4 s `cta` end.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- `cinetic-studio`'s Python tools need NumPy and OpenCV (`opencv-python-headless`); install them in a scratch virtual
  environment if missing, never into the system Python.
- Hand the film and its 9:16 cut back on the task; this function never uploads. A running social campaign with
  YouTube connected uploads the film at least 12 hours before the launch, or the maker does from a card, and its full
  watch link goes into the launch draft as `video_url` (`references/product-launches.md` § Product Hunt launch film
  in `oma-campaigns`).
- One render at a time: cinetic's rendering guide says why. A long render runs in the background.
