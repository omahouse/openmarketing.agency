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
  "kind": "screen" | "clip", "source", "pii_checked"}]}`).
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

## The programs

All in `scripts/launch_assets.py`, run with `python3 -I`. They use OMA's own Chromium (`CHROME_PATH`, which OMA sets
for every agent command) and `ffmpeg`; never an installed browser.

| Command | Does |
|---|---|
| `capture SPEC.json OUTDIR` | Screenshots of the brand's own pages at twice the display scale, and the manifest |
| `render SPEC.json OUTDIR` | Gallery slides and thumbnail, or social cards, as PNG; refuses text that does not fit |
| `assemble SPEC.json OUT.mp4` | A 9:16 short video from cards and clips, H.264, 30 fps, with `cover.jpg` |
| `vertical FILM.mp4 OUT.mp4` | The 9:16 cut of a 16:9 film |
| `cover FILM.mp4 OUT.jpg --at SECONDS` | A film's cover, one of its own frames: 1280 x 720, the size of a YouTube thumbnail |
| `measure FILE…` | Size, duration, codec, frame rate and fingerprint of each file, as JSON |
| `check SPEC.json OUTDIR [--input INPUT.json] [--seen SEEN.json] [--claims VERDICT.json]` | The gates |
| `pack SPEC.json INPUT.json` | The claim check's pack for the words on screen |
| `seen SEEN.json FILE… --used-in ID` | Records approved assets, so the next ones are new |

## The gates

| Gate | Fails when |
|---|---|
| Real | A capture id not in the manifest; a capture of another site; a blank or near-blank screen; a capture not checked for personal data (`pii_checked`); a slide or beat with no capture where the function needs one |
| Fits the place | Wrong pixel size, count, duration, codec, frame rate or file size for the place it goes; text that runs out of its box |
| New | A file whose fingerprint matches an asset the campaign already used (`--seen`), or another file of the same set |
| Its own | `launch-film` only: no `direction` (form, why, idea, look), a look without the brand's accent, or a film whose object does not open it, run through it and close it, or does the same thing all through |
| Seen | `launch-film` only: a beat without its `big`, its `picture` or its `ground`, words beside a thing in more than a third of the beats, fewer than five different pictures (`thread`, `flight` and `system` hold one on purpose), controls or code in more than three of them, one ground held longer than the form allows, no words in the first 3 s, a list in one line, lines that don't say what is seen (`verb`), a finished film in which too little is large, or a cover that isn't the film's own frame, comes from the opening or the end card, or shows nothing large. `frame FILM.mp4 --form FORM` measures a preview the same way |
| Honest | Words on screen with a vote ask, a rank promise or "live" before launch; audio without a licence |
| True | A claim the claim check marks `unsupported` |

A spec that fails goes back to the function once, with the FAIL lines.
