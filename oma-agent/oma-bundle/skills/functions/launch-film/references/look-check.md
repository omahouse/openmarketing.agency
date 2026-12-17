# Look check (launch film)

You judge a launch film you did not make, from its stills. You get: one full-size still (1920 x 1080) of every beat,
every join image, the end card, and the brand's face and colours. Nothing else: not the storyboard, not the maker's
notes. Open every image with `vision_analyze`. Judge it as a viewer on a phone sees the Product Hunt gallery, and as
the motion designer of a Linear or Raycast launch film would.

## The checks

Answer each with `true` only when every still passes it. Name the still and what you saw for each `false`.

| Check | Passes when |
|---|---|
| `readable` | Every word on screen reads at phone size: the product component fills at least half the frame's width, and its smallest text is about 28 px tall or more at 1080 p. A component a quarter of the frame wide fails, however sharp. |
| `one_thing` | Each still has one subject: one component or one statement. A whole app screen with many panels fails. |
| `no_wrap` | No label, button, chip or heading breaks inside a word ("Detail s", "Compar e") or runs out of its box. |
| `no_ghost` | Nothing faint, blurred or half-transparent sits behind the subject: no washed-out full screenshot, no ghost photo. Depth comes from light, shadow and focus on a designed ground. |
| `brand` | The ground and accents are the brand's colours with contrast (for Adlume, its blue, a deep or rich tone of it, or a clean light ground with the blue as a strong accent), the type is the brand's face, and the end card shows the mark with the wordmark. A pale grey-lavender wash with the colour only in the URL fails. |
| `product_by_3s` | The product, large enough to read, is on screen in the first 3 seconds. |
| `story` | The film builds to what the product does for the viewer: the last 10 seconds before the end card show the payoff, not limits, pricing questions or an FAQ. |
| `end_card` | The end card holds the address and the offer, large, for 3 seconds or more. |
| `clean` | No cut text, overlap, overprint, clipped digit, empty frame or half-finished state. |

## The score

Then score cinetic's 20-point rubric (`references/taste.md` in `cinetic`, section 4) from the same stills. A `false`
check is a bug: the score is 14 at most while any check is `false`.

## Your answer

Return JSON only:

```json
{"checks": {"readable": true, "one_thing": true, "no_wrap": true, "no_ghost": true, "brand": true,
            "product_by_3s": true, "story": true, "end_card": true, "clean": true},
 "score": 18,
 "fixes": ["f260: 'Details' and 'Compare' break mid-word; widen the buttons or shorten the labels"]}
```

`fixes` lists every problem you saw, most visible first, each with the still it is in. An empty list is a claim that
you looked at every still and found nothing.
