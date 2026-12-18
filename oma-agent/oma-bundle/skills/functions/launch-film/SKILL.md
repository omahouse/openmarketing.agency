---
name: launch-film
version: 14
contract: 7
description: >-
  Makes a Product Hunt launch film (40 to 75 seconds, 1920 x 1080, with a 9:16 cut and CREDITS.md) of the
  real product: directed by cinetic-studio's launch treatment, built with cinetic's Remotion kit, and checked
  by programs for the files and the credits. Returns the spec and the files, or missing inputs. It does not
  upload or show the roadmap as shipped.
humanize: false
---

# Launch film (v14)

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
| `beats[].seconds` | All beats together: 40 to 75 seconds; 45 to 65 is the target |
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
   `src/films/main/stage.tsx`. This function's length (40 to 75 seconds) and story rules take precedence over cinetic's
   general film lengths. Read `templates/Film.example.tsx` for how the pieces fit (never its words or data), then
   write `src/films/main/Film.tsx` from the stage's blocks only:
   - `<Stage brand={BRAND} product="Name">` as the root, around the whole launch story, so a viewer who has never
     heard of the product leaves knowing what it is, who it is for, what it does and what it costs:
     1. the problem in the viewer's words (a `<Run>` of what they are up against, or a `<Line>`, with `role="problem"`);
     2. what it is, named within 8 seconds, over the product working, and who it is for (a line with `role="who"`);
     3. how it works in 3 plain steps (`<Steps>`);
     4. 4 to 6 features from the brand's own feature list, in the order a user meets them, each a
        `<Feature n name line detail>` (what it does for the viewer, then one line of how) over its own screen in use,
        held 3.5 seconds or more, `place="top"` over STAGE or `place="left"` beside STAGE_RIGHT;
     5. the outcome big (`<Result>`);
     6. the offer from the brand's own pricing (a line with `role="offer"`), then `<Lockup>`.
     The render stops and names what is missing, and when a film runs under 40 or over 75 seconds. In every 2.5
     seconds something happens (a click, typing, a row arriving, the camera moving on); the render names a longer hold.
   - Craft the render checks: the problem holds 3.5 seconds or more; nothing wraps a block (no drift, roll or scale
     layer of the film's own: every block already drifts, pushes and rolls through its holds, as a hand-held camera
     does, so the film never sits still); a `<Cursor>` travels from a start point to the control it uses; the result
     says the finding in words with its number inside ("A shared opening across 7 ads"), 120 px or more, never a bare
     count ("7 of 20 ads").
   - No held view of a `<Screen>` slices a word or a control: the stage reads the capture's own pixels and names the
     edge and the box value that frames the line whole (or leaves it out). Apply it as given and render again.
   - A close-up frames the product's data, never an empty state: rows reading "No … collected", "—", "0 results" or a
     blank chart tell the viewer the product is empty. On a capture with full and empty rows, frame the full ones;
     look at each close-up's still and name the data it shows in BEATS.md.
   - `<Screen>` for the product's real screens, the first choice whenever a 2x capture shows the moment: the capture
     itself, sharp, never upscaled, the camera moving between `focus` boxes measured on the capture (read each box's
     edges off a crop of the capture; an edge runs between elements). Mark a move down the page `scroll`. Every
     readable view fills 70% of the stage: frame boxes of the stage's own wide shape (about 1395 x 630 capture px on
     STAGE), widening the box around the same content rather than framing a narrow box on a wide empty ground.
   - `<Product>` for every product shot no capture shows sharp enough: rebuild the component from the capture at its own measured size with its real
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
   - Someone uses the product, inside its shot, in the shot's own px: `<Cursor>` travels to the real control and clicks
     it (the product reacts 3 to 5 frames after the press), `<Type>` writes the real text into the real field (cover the
     field's captured text with its own background and match its size, weight and left edge), `<Count>` counts a real
     number up. At least one click or typed field per film; the render stops without one.
   - `<Score>` last inside `<Stage>`: the music bed (`sfx.mjs shortlist`, `sfx.mjs music <id> --as bed`, `sfx.mjs fit`
     for `startFrom`) and every sound the blocks place: the click on each press, a key per character, scroll notches,
     a tick per counted step or passing tile, a whoosh as a shot leaves, a riser into one low hit on the reveal, the
     end card's hit. Write the sound files first: `python3 -I scripts/ui_sounds.py public/sfx` (made from code, no
     credit needed). Add a sound by hand only for an event no block covers (`useCue(frame, 'pop' | 'success')`).
   Load the brand's typeface with `useBrandFont` and put its mark and the captures in `public/`. 1920 x 1080 at 30 fps.
   Take extra moves from cinetic's library only inside a component (a typed field, a streaming list, a press).
5. Measure, then fix what the measurements report: `frames.mjs check`, `motion` and `joins` (cinetic), and
   `tempo.py` on a proxy (`cinetic-studio` `references/effects.md` § Review the weak seconds): tighten the weakest
   passage, cut a held screen where nothing new happens. These are measurements, not a score: this function has no
   judge and no score, and skips cinetic's rubric score and polish-loop scoring.
   Then look at the film beside the example. `references/example/` holds a finished film made on this stage for a
   made-up brand: `example-sheet.jpg` (one frame a second) and a full-size still of each beat (`01-problem.jpg` …
   `08-end-card.jpg`). Make the same sheet of your preview (`fps=1,scale=480:-1,tile=9x5`) and, with the vision tool,
   set each of your beats beside the example's: how much of the frame the product fills, how big its words read, one
   subject per beat, the framing changing from beat to beat, the result filling the frame, the end card. Fix every
   beat where yours falls short, and render again. Match the craft, never its words, colours or data.
6. Render the final and publish it with its stills as the `launch-film` preview.
7. Copy the final to `OUT/film.mp4` and the credits to `OUT/CREDITS.md` (music, sound, logos, pictures, with their
   licences). Make the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`.
8. Gates, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film that is not 1920 x 1080 H.264, outside 40 to 75 seconds, without `CREDITS.md`, with sound the credits don't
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
