# The launch film's structure

What featured Product Hunt launch films do, and how this function directs one. Read it before writing the
storyboard. The direction comes from `cinetic-studio` (`references/launch.md` and `references/effects.md`); the
render is built with `cinetic`'s Remotion kit.

## What the films that won do

Studied frame by frame (one frame a second): Perplexity's *Automations in Perplexity Computer* (#3 of the day, 92 s),
Call Arc (#1, 31 s), Screen Studio 3.0 (#1, 49 s), Dia (#2, 78 s), Clueso (#1 twice), Lucky Carrot (2,500+ upvotes,
made by a motion studio), Motion (a motion-design agent's own launch film), tl;dv (Product Hunt's best demo video
award), Cal.com Agents (#5), Linear's *Project Updates* (68 s) and *Releases* (30 s); and published timings of about
thirty more.

- **Length.** Designed films with no voice run short (Linear's median is 34 s). This function's film tells the
  whole story, so it runs 40 to 75 seconds, and 45 to 65 is the target.
- **The product early.** Most show the product within 8 seconds (Perplexity at 6, Screen Studio at 2).
- **Words carry it on mute.** One short line at a time, never a caption file.
- **One story.** One workflow on one project and its result, or two or three consequences of the same change. None
  tours the app.
- **A designed product film:** no people, the real interface staged and moving. OMA makes this kind.

## The numbers

From animatiQ's breakdowns of 341 recent launch films and 25 films measured here:

| | Median | Middle half |
|---|---|---|
| Length | 40 s (31 s for films with music and no voice) | 24 to 65 s |
| Product revealed at | 7 s (5 s with music and no voice) | 4 to 15 s |
| Features shown | 1 to 2 | 1 to 2 |
| Closing call to action held | 7 s | 4 to 15 s |

## Not a slideshow

The look to avoid is the one OMA's early films had: a headline alone on an empty ground, then a screenshot card
centred small on a coloured field, then the next headline, the same framing every time. Each piece can be clean and
the film still reads as slides. What makes it a film instead:

- **Open in action.** The first two seconds show the product's own material changing (an ad's hook being highlighted,
  a competitor list filling), not a setup sentence on a bare field.
- **The product leads, the words sit with it.** A line of copy sits above the product on the same stage, one centred
  line, while the product acts below it. A line alone on the ground is the exception (the payoff, the claim), not a
  beat of its own between every product shot.
- **One project carried through.** Follow one real item from input to result: the same competitor, the same ad, the
  same hook that becomes the test. The viewer recognises it in every shot.
- **One visual rule, developed.** Pick one relationship from the product (the highlighted hook, the tag colour, the
  A/B pair) and show it once clearly, then again under a new condition, then as the payoff (`cinetic-studio`
  `references/launch.md` § Develop one visual rule).
- **Internal rhythm.** Under one readable line the picture changes two or three times: an arrival within 0.25 s, a
  variation 0.25 to 0.55 s later, a new composition within 0.8 to 1.4 s, then one longer hold on the result
  (`references/effects.md` § Cut for momentum). No three-second screen where only a cursor or a slow zoom moves.
- **Vary the size of the change.** Alternate a close-up on one control, the whole result, and a quick run of
  alternatives. Never four shots in a row at the same scale and angle.

## The storyboard, beat by beat

The spec's `beats[]` still name a job each (`problem`, `product`, `feature`, `proof`, `offer`, `cta`); the gates
read them. A film of 45 to 65 seconds:

| Beat | Seconds | On screen |
|---|---|---|
| **Open** (`product`) | 0 to 3 | The product mid-action on the project's own material, with the promise as one line above it. The product is on screen by 2 s. |
| **Feature** × 4 to 6 | 5 to 9 each | One capability acting on the same project: the input, the action (typing, a selection, a list streaming in), and the visible consequence. The line above it says what the viewer gets. The camera goes to where the change happens and holds while it reads. |
| **Proof** | 3 to 5 | The result big: the decoded hook, the A/B pair, the test ready to run, with its main words 120 px or more. |
| **Range** (optional) | 2 to 4 | A quick run of real alternatives passing a fixed line (other ads, other hooks), one every 5 to 12 frames. |
| **End** (`cta`) | 4 to 6 | The mark and wordmark on a clean ground, the address and the offer, together and held; the lockup arrives in 2.5 s or less from the last object on screen. |

## How it looks

- **Type.** The brand's typeface, or a neutral sans; regular or medium weight, sentence case, one centred line,
  ink about 5 to 8 % of the frame's height. No serif or italic accent word, no giant stacked slogans, no extruded or
  coloured-punctuation tricks (`cinetic-studio` § Direct the words; `cinetic` `references/type.md`).
- **The product at final size.** Rebuild each component the film shows in the kit at its final on-screen size, from
  the capture's measured layout, real strings and states (normal, selected, result), so the smallest UI text is 30 px
  or more. Show the real capture at least once. Never scale a full screenshot into a small card.
- **Depth inside the action.** One light direction, soft layered shadows, focus on the active control; a surface can
  tilt 12° or less. Not a flat card on a flat colour for the whole film.
- **Ground.** The brand's colour as a clean field or a light neutral with the colour as the accent; change it only
  when the story changes.
- **Sound.** One licensed track cut to its phrases; small dry contacts on real actions; a clean ending.

## What to take from the brand

The features named in the input, in the order the launch page tells them; the product's own words for the results;
the captures that show each feature working (states before and after, or a clip). Rebuild a component faithfully from
the capture (same labels, data and layout) and animate its states; never invent a screen, a number or a result the
product does not show. Every value shown is one a real customer would see: no empty cells, "—", "No matches",
"unverified", or sample, mock, demo or made-up wording.
