# Tuning rubric (testing only)

Not part of a campaign run: the launch film is never judged or scored when OMA makes it. This rubric is for tuning
the generation in test runs. A tester looks at a finished film, scores it, and turns each lost point into a change in
the generation rules (SKILL.md, `references/structure.md`, cinetic), until films score 20 of 20 the first time.

Look at the film the way a viewer sees it in the Product Hunt gallery on a phone, and as the motion designer of a
Linear or Raycast launch film would. Judge what is on screen, not what was meant: one full-size still (1920 x 1080) of
every beat at its settled moment, every join image, and the end card.

## The checks

Answer each with `true` only when every still passes it. For each `false`, name the still and what you saw.

| Check | Passes when |
|---|---|
| `readable` | Every word on screen reads at phone size: the product component fills at least half the frame's width, and its smallest text (labels, captions and footnotes included) is about 28 px tall or more at 1080 p. A whole page or page section in a window fails, however sharp: push in to the one component. |
| `one_thing` | Each beat has one subject: one component or one statement. A whole app screen with many panels fails. Two beats in a row never share the same framing. |
| `no_wrap` | No label, button, chip or heading breaks inside a word ("Detail s", "Compar e") or runs out of its box. |
| `no_ghost` | Nothing faint, blurred or half-transparent sits behind the subject: no washed-out full screenshot, no ghost photo. Depth comes from light, shadow and focus on a designed ground. |
| `brand` | The ground and accents are the brand's own colours with contrast (its main colour, a deep tone of it, or a clean light ground with the colour as a strong accent), the type is the brand's typeface from its design system, and the end card shows the mark with the wordmark. A pale grey wash with the colour only in the address fails. |
| `product_early` | The product, large enough to read, is on screen by 6 seconds. Opening on the promise as one line alone is fine; a logo sting longer than 2 seconds is not. |
| `story` | The film builds to what the product does for the viewer: the last 10 seconds before the end card show the payoff at its best, not limits, pricing questions or an FAQ. |
| `end_card` | The address and the offer land with the mark and wordmark (not after them) and all of it holds, large, for 4 seconds or more. |
| `clean` | No headline covered by the product, even partly, once a move has settled; no cut text, overlap, overprint or clipped digit; no blank or half-drawn frame while content swaps (keep the outgoing or incoming content sharp on the switch frame); no empty tile waiting to become something; no settled component touching or running past the frame's edge (keep 120 px of margin; only a moving camera may carry one across it). |

## Craft that separates a launch film from a slideshow

Not checks, but score them on the rubric (`references/structure.md` is the shape they come from):
- **Statement, then the product doing it:** each feature is a short statement (alone, or beside the product in its
  own half), the one component at work, then its result. A statement laid over the product, or a product beat that
  only zooms a still, scores low.
- **Pace:** a statement holds 2 to 3 seconds, the product at work 5 to 10 seconds of continuous action, a result 2
  to 4 seconds. Faster cuts are for the range montage near the end, not for a feature you want understood.
- **Vary the joins:** the same transition at most twice in a film. Carry the subject across a join (the component
  grows into the next one, a hard cut on a music beat, the result becoming the next ground) rather than repeating
  one move.
- **Show a result big once:** at least one moment where the product's key output (the score, the finished item, the
  winning variant) fills the frame, with its main number or word 120 px or more.
- **Grounds from the brand's palette:** the brand's colour as the main ground, at most two others from its palette,
  changed only between sections with a wipe or a cut on the beat.

## The score

Look at the beats at full size (or at least a 640 px still): on a contact sheet every component looks smaller than it
is, so measure text there, not on the sheet.
Score cinetic's 20-point rubric (`references/taste.md` in `cinetic`, section 4) from the same stills, reading its pace
item as above; a statement alone on the ground is this film's structure, not an empty frame. A `false` check is a
bug: the score is 14 at most while any check is `false`.

## The tester's record

Keep this with the test run's notes (never in the spec):

```json
{"checks": {"readable": true, "one_thing": true, "no_wrap": true, "no_ghost": true, "brand": true,
            "product_early": true, "story": true, "end_card": true, "clean": true},
 "score": 18,
 "fixes": ["f260: 'Details' and 'Compare' break mid-word; widen the buttons or shorten the labels"]}
```

`fixes` lists every problem seen, most visible first, each with the still it is in, and the generation rule that
would have prevented it.
