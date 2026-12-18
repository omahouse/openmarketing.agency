---
name: ph-gallery
version: 2
contract: 7
description: >-
  Makes a Product Hunt launch's thumbnail (240 x 240) and gallery (up to 8 images, 1270 x 760) from real
  captures of the live product: the model writes the slides (role, capture, a few words), a program
  renders and measures them. Returns the spec and the rendered files, or a list of missing inputs. It
  does not upload, submit or invent a screen.
humanize: false
---

# Product Hunt gallery (v2)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Product Hunt's editors and visitors judge a launch by its first gallery image: the product doing its job, not a logo,
not a mood picture. The order the past-launch study found in the product's topics wins over taste. Every image shows
a real capture from `product-capture`; the words on it are a few, true, and big enough to read in the gallery strip.

Every image looks like a real customer's account: each cell, row and tag the slide shows holds a value a real customer
would see. Crop to the filled part of the capture; never show an empty column, "—", "No matches", "No ads collected",
"unverified", or any sample, mock, demo or made-up wording, and never label a brand as invented.

## Slides

| Role | What it shows | Capture |
|---|---|---|
| `product-working` | Slide 1, always: the product doing the main job, the result on screen | required |
| `feature` | One feature each: the screen where it happens | required |
| `how-it-works` | A step of the flow (connect, call, result) | required |
| `proof` | A real result an item holds (a number with permission, a customer quote) | optional |
| `offer` | The launch offer from `launch.offer`, with the logo | none |

4 to 6 slides is normal; 8 at most. Headline: 9 words at most, the point of the slide. Sub line: 110 characters at
most, or none. No "#1", no vote ask, nothing on the roadmap.

**Thumbnail** (`thumbnail.from`): `logo` (the brand's logo on its accent colour, the default) or `capture` (a crop of
one capture, for a product whose logo says little). An animated GIF thumbnail is allowed: make it from 2 to 4
renders with `ffmpeg` and save it as `thumbnail.gif`, 240 x 240, 3 MB at most.

## Steps

1. Read the input: the captures manifest, the named items, `launch`, and the study item when there is one.
2. If no capture shows the product doing its main job, return `needs_input` ("a capture of <the screen>").
3. Write the spec: `thumbnail`, `slides` (`n`, `role`, `capture`, `headline`, `sub`), `uses`, `claims` for every fact
   on screen.
4. `python3 -I scripts/launch_assets.py render SPEC.json OUT`. A slide whose words do not fit stops the render (exit 2):
   shorten them.
5. Look at every image (`vision_analyze`): is the screen readable, is anything private visible, does the words' claim
   match the screen? Fix the spec and render again.
6. Gates, then the claim check (below). Hand on the files with the spec.

## Spec sample (made up)

```json
{"function": "ph-gallery", "version": 1, "contract": 7, "status": "ok", "needs": [],
 "style": {"background": "#F6F4EF", "text": "#16181D", "accent": "#3B5BDB", "logo": "brand/logo.png", "name": "Tidewell"},
 "captures": "captures/manifest.json",
 "thumbnail": {"from": "logo"},
 "slides": [
   {"n": 1, "role": "product-working", "capture": "s1", "headline": "Every decision, filed in Linear",
    "sub": "Tidewell joins the call and writes who decided what, and when."},
   {"n": 2, "role": "feature", "capture": "s2", "headline": "A log of this week's decisions", "sub": "Each one links to its issue."},
   {"n": 3, "role": "how-it-works", "capture": "s3", "headline": "Connect Linear once", "sub": ""},
   {"n": 4, "role": "offer", "headline": "Team plan free for 3 months", "sub": "Launch week only."}],
 "uses": ["m1"],
 "claims": [{"n": 1, "text": "Tidewell writes each decision into Linear with who decided and when", "ids": ["m1"]},
            {"n": 2, "text": "Team plan free for 3 months in launch week", "ids": ["launch"]}]}
```

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder, next to the captures folder.
- Render: `python3 -I scripts/launch_assets.py render SPEC.json OUT`.
- Gates: `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`.
  Fix every FAIL line.
- Claim check: `python3 -I scripts/launch_assets.py pack SPEC.json INPUT.json > PACK.json`; a fresh agent with
  `references/claim-check.md` returns `VERDICT.json`; then the gates again with `--claims VERDICT.json`.
- Publish the images as a campaign preview for Approvals. After approval, record them:
  `python3 -I scripts/launch_assets.py seen <saves>/assets-seen.json OUT/*.png --used-in <publication id>`.
