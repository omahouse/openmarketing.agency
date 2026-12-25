# Contract 7, shared by the launch asset functions

Five functions use this contract: `product-capture`, `ph-gallery`, `social-visual`, `short-video`, `launch-film`.
Each one makes one kind of image or video for a launch from named inputs. The model writes a spec (JSON); a program
renders it; programs measure the files; a fresh agent checks the words on screen. Nothing is posted.
A function names its contract in its frontmatter (`contract: 7`) and in its spec (`"contract": 7`).

## The rule every asset keeps

**Everything shown is real.** Screens come from the live product, captured by `product-capture` into a captures
manifest. Gallery slides, social cards, short videos and the film show those captures and nothing else of the
product: no mock-up of a screen, no feature from the roadmap, no made-up numbers in a screenshot. A spec names its
captures by id, and the gates refuse an id that is not in the manifest.

## Input (named fields)

```json
{
  "brand":    {"name": "Tidewell", "url": "https://tidewell.example", "conversion": "start the free plan",
               "style": {"background": "#F6F4EF", "text": "#16181D", "accent": "#3B5BDB", "logo": "brand/logo.png"}},
  "launch":   {"board": "product-hunt", "day": "2027-01-12", "live": false, "offer": "Team plan free for 3 months"},
  "captures": "captures/manifest.json",
  "brief":    {"kind": "gallery", "platform": null, "moment": null, "material_ids": ["m1", "m2"], "study": "m9"},
  "material": [{"id": "m1", "kind": "product", "text": "…", "source": "changelog", "permission": true}]
}
```

- `brand.style`: colours from the brand record; `logo` is a file path (PNG or SVG). Without a style the renderer uses a
  plain light layout.
- `captures`: the manifest `product-capture` wrote (`{"site", "shots": [{"id", "url", "file", "width", "height",
  "kind": "screen" | "part" | "clip", "source", "pii_checked"}]}`). A `part` is one thing of a page by itself.
- `brief.material_ids`: the facts the words on screen may use. Words follow contract 6's Truth rule and launch rules
  (no vote ask, no rank, nothing roadmap said as live).

## The spec (what the model writes)

```json
{"function": "ph-gallery", "version": 1, "contract": 7, "status": "ok", "needs": [],
 "style": {"background": "#F6F4EF", "text": "#16181D", "accent": "#3B5BDB", "logo": "brand/logo.png", "name": "Tidewell"},
 "captures": "captures/manifest.json",
 "…function fields…": "slides, cards, beats or shots",
 "uses": ["m1"],
 "claims": [{"n": 1, "text": "Each decision becomes a Linear issue", "ids": ["m1"]}]}
```

`status: needs_input` with a `needs` list when the captures or the material cannot carry the asset (no screen of
the new feature, no logo for a logo thumbnail).

## The capture spec

`capture` takes the brand's own public pages as a visitor sees them: the cookie banner closed, the shot's steps done, the
screen whole and, when asked, the things on it one by one.

```json
{"site": "https://tidewell.example", "shots": [
 {"id": "ask", "url": "https://tidewell.example/demo", "what": "where a decision is written down",
  "do": [{"scroll_to": "New decision"}],
  "parts": {"field": {"take": "What was decided?", "blank": true}, "save": "Save decision"}},
 {"id": "saved", "url": "https://tidewell.example/demo", "what": "the decision and the issue it became",
  "do": [{"scroll_to": "New decision"}, {"type": "Ship it Tuesday", "into": "What was decided?"}, {"click": "Save decision"}, {"wait_for": "TID-214"}],
  "parts": {"decision": "Ship it Tuesday", "issue": "TID-214"}}]}
```

| In `do`, in order | Does |
|---|---|
| `{"scroll_to": "Decided this week"}` | Brings the thing that says this to the top; a number is a place in pixels |
| `{"click": "Yearly"}` | Presses the button, tab or link that says this; the page stays where it is when that can be seen |
| `{"type": "Ship it Tuesday", "into": "What was decided?"}` | Writes in the field with this label or placeholder, in place of what stands there; in a drop-down list, picks the line that says this |
| `{"wait_for": "TID-214"}` | Waits until the page says this, up to a minute: a result that takes its time |
| `{"wait_ms": 4000}` | Waits this long: for an animation to end |

A thing is named by the words on it. One without words goes by its tip (`title`) or its picture's description (`alt`).

- One page in several states (empty, filled in, done) is several shots, each with the same first `scroll_to` and then the steps that
  lead to it, as above: a film turns one into the next while the viewer looks, and refuses two between which the page has moved.
- `parts`: a name for each thing, and the words that stand on it. What is taken is the box round those words (a card, a
  field, a button, a picture), on a clear ground, at up to four times its size on the page. `css=…` names a thing without
  words, there and in `do`.
- `{"take": …, "blank": true}` takes the words out of its field, and the manifest notes their place and lettering, so a film
  can write there. `"blank": "128 decisions"` takes out just those words: a number a film counts up.
- `parts SPEC.json SHOT_ID` lists what can be taken on that shot's page, with the words that name each.
- A shot also takes `viewport` (default `[1280, 800]`), `wait_ms`, and `"dark": true` for the page's dark look.
- Never sign up, buy or send anything this way. What can't be taken (a page that wants a sign-in, words nobody finds) is named
  at the end with its reason and the rest is kept, so run again with only that.

## The programs

All in `scripts/launch_assets.py`, run with `python3 -I`. They use OMA's own Chromium (`CHROME_PATH`, which OMA sets
for every agent command) and `ffmpeg`; never an installed browser.

| Command | Does |
|---|---|
| `capture SPEC.json OUTDIR` | Pictures of the brand's own pages at twice the display scale, whole and in parts, and the manifest |
| `parts SPEC.json SHOT_ID` | What can be taken by itself on that shot's page |
| `render SPEC.json OUTDIR` | Gallery slides and thumbnail, or social cards, as PNG; refuses text that does not fit |
| `assemble SPEC.json OUT.mp4` | A 9:16 short video from cards and clips, H.264, 30 fps, with `cover.jpg` |
| `vertical FILM.mp4 OUT.mp4` | The 9:16 cut of a 16:9 film |
| `cover FILM.mp4 OUT.jpg --at SECONDS` | A film's cover, one of its own frames: 1280 x 720, the size of a YouTube thumbnail |
| `begin SPEC.json FOLDER [--input INPUT.json]` | `launch-film` only: reads the film's lines back in order, names what its story lacks and, once it stands, puts the stage in the film project's folder |
| `measure FILE…` | Size, duration, codec, frame rate and fingerprint of each file, as JSON |
| `check SPEC.json OUTDIR [--input INPUT.json] [--seen SEEN.json] [--claims VERDICT.json]` | The gates |
| `pack SPEC.json INPUT.json` | The claim check's pack for the words on screen |
| `seen SEEN.json FILE… --used-in ID` | Records approved assets, so the next ones are new |

## The gates

| Gate | Fails when |
|---|---|
| Real | A capture id not in the manifest; a capture of another site; a blank or near-blank screen or part; a capture not checked for personal data (`pii_checked`); a slide or beat with no capture where the function needs one |
| Fits the place | Wrong pixel size, count, duration, codec, frame rate or file size for the place it goes; text that runs out of its box |
| New | A file whose fingerprint matches an asset the campaign already used (`--seen`), or another file of the same set |
| Its own | `launch-film` only: no `direction` (form, why, idea, look), a look without the brand's accent, a film its idea does not run through, or one without a story (`story.before`, `case`, `after`, `lines`) or whose first line names the product |
| Seen | `launch-film` only: a cover that isn't the film's own frame, comes from the opening or the end card, or shows nothing large |
| Honest | Words on screen with a vote ask, a rank promise or "live" before launch; audio without a licence |
| True | A claim the claim check marks `unsupported` |

A spec that fails goes back to the function once, with the FAIL lines.
