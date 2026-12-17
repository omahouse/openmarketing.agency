---
name: listing-kit
version: 1
contract: 8
description: >-
  Makes the images a product's directory listings upload, from the brand's own logo and real captures of the
  live product: square logos (1024, 512, 256, transparent and on the brand background), a 64 px icon, a 1200 x 630
  cover with the approved tagline, and 2 to 6 screenshots at 1920 x 1080, 1280 x 800 and 1270 x 760, each with a
  JPEG copy under 1 MB. The model writes a short spec; a program renders and measures. It does not upload,
  submit or invent a screen.
humanize: false
---

# Directory listing kit (v1)

Read `references/contract-8.md` first. It defines the listing rules the kit follows.

Most directory forms ask for the same few images at slightly different sizes and caps: a square logo, a small icon,
a cover and a few screenshots. Made once, measured, and kept in one folder, the kit answers every form without a
person resizing anything. Every screenshot is a real capture of the live product from `product-capture`, shown whole
on the brand's background (never cropped from a corner); the only words are the deck's name and tagline on the cover.

## Steps

1. Read the input: the captures manifest (from `product-capture`, every capture checked for personal data), the
   brand's logo files in `oma/brand/logos/` (a square mark, when the brand has one, goes in `style.mark`), and the
   approved deck (`listing-copy`).
2. If no capture shows the product doing its main job, return `needs_input` ("a capture of <the screen>").
3. Write the spec (below): `style` with the brand's colours and logo, `cover` (a capture and the deck's
   `tagline_60`, or `tagline_40` when it reads better), and `screens` in order: the main result first, then the
   features, then setup or pricing. A `focus` ([x, y, w, h] as fractions) fills a screen with one part of a capture.
4. `python3 -I scripts/listing_kit.py render SPEC.json OUT`. A headline that does not fit stops the render (exit 2):
   use `tagline_40`.
5. Look at every image (`vision_analyze`): is the screen readable, is anything private visible, is the logo whole?
   Fix the spec and render again.
6. Gates: `python3 -I scripts/listing_kit.py check SPEC.json OUT --input INPUT.json`. Fix every FAIL line.

## Spec sample (made up)

```json
{"function": "listing-kit", "version": 1, "contract": 8, "status": "ok", "needs": [],
 "style": {"background": "#F6F4EF", "text": "#16181D", "accent": "#3B5BDB", "logo": "brand/logo.svg",
           "mark": "brand/mark.png", "name": "Tidewell"},
 "captures": "captures/manifest.json",
 "cover": {"capture": "s1", "headline": "Meeting notes that turn decisions into Linear issues"},
 "screens": [{"n": 1, "capture": "s1"}, {"n": 2, "capture": "s2"}, {"n": 3, "capture": "s4", "focus": [0, 0, 0.6, 0.7]}]}
```

## What the kit holds

| File | Size | For |
|---|---|---|
| `logo-1024.png`, `logo-512.png`, `logo-256.png` | square, transparent | Logo fields |
| `logo-512-bg.png` | 512 x 512 on the brand background | Forms that refuse transparency |
| `icon-64.png` | 64 x 64, transparent | Icon and favicon fields |
| `cover-1200x630.png` and `.jpg` | 1200 x 630 | Cover, banner and social-image fields |
| `screen-NN-1920x1080.png`, `-1280x800`, `-1270x760`, each with `.jpg` | as named | Screenshot and gallery fields |
| `kit.json` | — | Every file with its use, size and bytes, for the publisher |

The gates refuse a file of the wrong size, a PNG over 5 MB, a JPEG over 1 MB, a blank image, a screen whose capture
is not in the manifest, not checked for personal data or not from the brand's own site, and a cover headline that is
not the approved deck's tagline word for word.

## Running in OMA

Paths are relative to this skill's folder. Work in the job's work folder, next to the captures folder. Renders use
OMA's own Chromium (`CHROME_PATH`, set for every agent command), never an installed browser.
- Publish `OUT` as the campaign preview `listing-kit` (with `kit.json`), so the publisher uploads from it and
  Approvals shows each listing's images.
- When a form wants public image links instead of files, use the images the product site already serves (its
  `og:image`, logo and screenshots); only when it serves none does the play's one brand-images pull request put the
  kit on the site.
