---
name: launch-film
version: 34
contract: 7
description: >-
  Makes a Product Hunt launch film (40 to 75 seconds, 1920 x 1080, with its cover, a 9:16 cut and CREDITS.md) whose form,
  look and idea come from this product and this brand: chosen by references/forms.md, built with cinetic's React
  kit on this function's stage, and checked by programs for the files, the facts and the credits. Returns the spec
  and the files, or missing inputs. It does not upload or show the roadmap as shipped.
humanize: false
---

# Launch film (v34)

Read `references/contract-7.md` (the input, the spec, the programs, the gates), then `references/forms.md` (what launch
films really do, the six forms, and how to choose). Product Hunt puts the film first in the gallery, as a small picture that a
click opens; everywhere else it plays small and on mute.

**No two brands get the same film.** The form comes from what the product does, the look from the brand's own site,
and one idea, found for this product, holds it together. The film to avoid is the one every tool makes: a headline over a
white card, a numbered feature, the next headline, the next card.

## The storyboard (spec)

| Field | Rule |
|---|---|
| `direction.form` | `work`, `turn`, `run`, `thread`, `flight` or `system` (`references/forms.md` § Choose the form) |
| `direction.why` | Why this product asks for it, and the form you passed over |
| `direction.idea` | The film's idea in one sentence: the one object that opens it, changes, and closes it |
| `direction.carried_by` | That object in a word or two ("the petal", "the receipt") |
| `direction.story` | `{"before", "case", "after", "lines"}`: the moment the film opens on, without the product; the one real thing it follows from there; that moment again, changed; and the film's own lines, in order, as a list (`references/forms.md` § Write the lines first) |
| `direction.look` | `{"grounds": [3 or 4 colours], "accent", "font", "display", "radius", "motion", "from": "<the pages it was read from>"}` |
| `beats[].job` | `problem`, `product`, `feature`, `proof`, `offer`, `cta`, in the order the form wants. The first `product` or `feature` beat starts by 6 s; the last beat is a `cta` of 4 s or more |
| `beats[].carries` | `true` on every beat where that object is on screen: the first, the last, and two or more between |
| `beats[].captures` | Capture ids the beat shows or was rebuilt from; required for `product` and `feature` beats |
| `beats[].words` | The words on screen, from the named items; read by the claim check |
| `beats[].seconds` | All beats together: 40 to 75 seconds |
| `cover` | `{"at": <second>}`: the moment that sells the film as a still picture, in a `product`, `feature` or `proof` beat |
| `music` | `{"source", "license"}` from cinetic's licensed shortlist, or `{"source": "none"}` |

## Steps

1. **Read** the input: the captures manifest, the named items, the past-launch study, the brand's design system. Open
   every capture and look at it: what the product handles (its patterns, orders, errors, ads) matters more than its panels. Note
   which screens are one page in several states, before the press and after it: the film turns one into the next. The captures of
   `kind: part` are the things on those pages by themselves.
2. **Write the lines, then direct.** First the film's words alone (`references/forms.md` § Write the lines first): the moment
   before, what it is, what happens to one real thing, the moment after, who it is for, what it costs. Mend them until they read
   as one story; only then think of pictures. Then, from the rest of that page: write one line for each of the two forms that
   could fit, take the one a competitor could not use, find the idea, and fill the look from the brand's own pages. All of it goes
   into `direction` in the spec before anything else. When something the film needs is missing (a page's next state, the emptied
   field, a result, the case one step further on), take it yourself from the brand's public pages (contract 7 § The capture spec)
   and add it to the manifest. Return `needs_input` only when no page shows the product doing its main job.
3. **Storyboard** the beats, 8 to 12 of them. Load `cinetic-studio` with `skill_view`, then its `references/launch.md`
   (§ Direct the hardest second: draw the five frames of the film's main change) and `references/effects.md` (rhythm).
   Read the storyboard once with a rival's name in it; if it still works, go back to step 2.
4. **Build** with `cinetic`: load it with `skill_view` and scaffold a new project (`new-film.mjs`; never reuse an earlier
   film's). Then `python3 -I scripts/launch_assets.py begin SPEC.json PROJECT/src/films/main --input INPUT.json`: it reads the
   film's lines back as a stranger hears them, names what the story still lacks and, once it stands, puts the stage (`stage.tsx`,
   `forms.tsx`) there. Read the head of each file for what its blocks do, then your form's worked film in `templates/films/` for how
   they fit together: take its craft, never its words, colours, shapes, order or timings. Write `src/films/main/Film.tsx`:
   - `<Stage look={LOOK} product="Name" grounds={[...]}>` is the root. It holds the look, the grounds the film moves
     through, and the checks.
   - The words are `<Say>` lines: any place, any size, one idea each. Say what it is between 2 and 8 seconds (`role="what"`), who
     it is for (`role="who"`) and the offer (`role="offer"`), wherever your form puts them.
   - The set pieces of your form are in `forms.tsx`: `<Ask>`, `<Flight>`, `<Talk>`, `<Rapid>`, `<Wall>`, `<Sheet>`, `<Lift>`, `<Wires>`.
   - The product is seen working, and looks like itself while it does. Its page is a `<Screen>`, or a plane of a `<Flight>`:
     `states` turn the page into its next capture (the menu open, the word typed, the results in) while the viewer looks, and
     `<InPage>` brings one part alive where it stands: words are typed in it (`<InPlace>`), it is pressed, its number counts. The
     camera is close to what changes, and a white page stands on a ground with a colour, or it has no edges. The main job is told
     this way from start to end: what goes in, the press, what comes out, what a hand changes, what it ends as. A camera over a
     page on which nothing changes shows a page.
   - `<Piece>` takes one thing out of its page and puts it large on the film's own ground, for a scene about that one thing, when
     there is enough in it to look at: a result, a picture, a card. Parts that belong together stay on one card: `around(page,
     [parts])` cuts out the region that holds them. A few bare words or thin strips on an empty ground read as loose text.
     `capturesOf(manifest)` gives every capture with its size and its place on its page.
   - `<Product>` is for what no capture has: a component rebuilt at its own size, from real strings.
   - Someone uses it: `<Cursor>` presses the real control and the product reacts 3 to 5 frames later, `<Type>` writes the
     real text into the real field, `<Count>` counts a real number.
   - Your own scenes go in `<Part from to>`, and there you may use anything: SVG you draw, the brand's own pictures, and any
     piece of cinetic's library (`frames.mjs library`). This is where the film's idea is made. Give it the most time. A
     `<Part>` drifts, rolls and pushes in by itself, as every shot, the end card and words alone on their ground do, so a hold
     in it is never dead; add `still` when its own camera moves, or when it must sit exactly on the shot under it.
   - The product's own motion (an icon, a loader, a switch, a menu that opens) plays in `<OwnMotion css={...}>`, from the site's own
     markup and rules, switches between two states included. Don't write it again: a hand that turns round the wrong point, or
     both states shown at once, is seen at a glance.
   - Give four or more shots, stops, messages or parts a `does="<what it does for the viewer>"`, each also said in words.
   - `<Lockup>` ends it, set the way the brand sets its own logo. `<Score>` is last: the music bed (`sfx.mjs shortlist`,
     `music <id> --as bed`, `fit` for `startFrom`), chosen for this brand's mood, and the sounds the blocks placed. Write
     the sound files first: `python3 -I scripts/ui_sounds.py public/sfx`.
   Load the brand's typeface with `useBrandFont`; put its mark in `public/`, and the whole captures folder with its manifest in
   `public/captures/`. 30 fps. A site that names only system
   fonts (`system-ui`, Helvetica, Arial) has no file to load: put its stack in the look as it is, and the kit's nearest typeface
   stands in. Your own scenes take their family from `useLook()`: a render stops on words set in a font the film has no file of.
   As soon as it compiles, draw one frame: `frames.mjs still --frame 0`. The checks on the whole film (its lines, its gaps, its
   sounds, its end card) run on any single frame, so they cost seconds there and a whole render later. A check that stops the
   render names the frame and the fix: make that fix and render again.
5. **Look** at it. `frames.mjs sheet` draws 36 frames of the film in one picture. It should not look like any worked film, and
   no two rows of it should look alike. Then `frames.mjs check`, `motion` and `joins` (cinetic): fix what they measure.
   These are measurements, not a score: this function has no judge and no score, and skips cinetic's scoring.
6. **Render** the master with `frames.mjs final` (picture and sound in one pass, loudness set).
7. **Finish** in `OUT`:
   - `film.mp4`, the final, and `CREDITS.md` (music, sound, logos, pictures, with their licences). Copy a credit the licence asks
     for word for word, with the licence's link: it goes in the film's description on YouTube.
   - `cover.jpg`: `python3 -I scripts/launch_assets.py cover OUT/film.mp4 OUT/cover.jpg --at <cover.at>`. Product Hunt's gallery
     shows it, small, until someone plays the film. Look at it 320 px wide: the whole line stands there, not half written; one large
     thing does what the line says; nothing is caught between two shots. Not the opening, and not the logo at the end.
   - `film-9x16.mp4`, the vertical cut: `python3 -I scripts/launch_assets.py vertical OUT/film.mp4 OUT/film-9x16.mp4`, and its own
     cover, the same moment: `cover OUT/film-9x16.mp4 OUT/cover-9x16.jpg --at <cover.at>`.
8. **Gates**, then the claim check on the words. Then publish `OUT` with the film's stills as the `launch-film` preview, the four
   files beside each other: the YouTube upload takes the film, its cover and its credits from there.

## Rules every film keeps, whatever its form

- **Real.** Every screen, name, sum and result is one the product shows or a customer would recognise. No "sample", "mock",
  "demo" or empty states; nothing from the roadmap. Rebuild faithfully from a capture; never invent a screen.
- **Readable small.** Interface text 30 px or more when the shot rests; statements 90 px or more; drawings in heavy lines.
- **Sharp.** A capture is never shown larger than 1.15 times its pixels, a picture never larger than its file.
- **Words clear of things.** A line stands on calm ground, never on the product, on another line or on a plate.
- **Something changes** at least every 2.5 seconds, and nothing is ever quite still.
- **Quiet sound.** Two or three clear sounds a second at most, each on something seen.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`. It fails
  a film without its `direction` or its story, one in colours that are not the brand's, one whose object does not open, run through and
  close it, one that is not 1920 x 1080 H.264 or is outside 40 to 75 seconds, without `CREDITS.md`, with sound the credits
  don't name, without its cover or the 9:16 cut, with a product beat that shows no capture, with the product later than 6 s, or without a
  4 s `cta` end.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- `cinetic-studio`'s Python tools need NumPy and OpenCV (`opencv-python-headless`); install them in a scratch virtual
  environment if missing, never into the system Python.
- Hand the film back on the task: the preview's name and version, and one line on the form and the idea you chose. This function
  never uploads. The campaign's writer saves the film's YouTube upload from that preview, the owner approves it, and OMA puts its
  link into the launch page (`references/product-launches.md` § Product Hunt launch film in `oma-campaigns`).
- One render at a time: cinetic's rendering guide says why. A long render runs in the background.
