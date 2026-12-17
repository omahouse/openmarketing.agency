---
name: product-capture
version: 1
contract: 7
description: >-
  Captures real screens and short clips of the brand's live product, at twice the display scale, into a
  captures manifest that every launch image and video draws from: the model lists the shots, a program
  takes them in OMA's own Chromium. Returns the manifest, or a list of missing inputs. It never shows
  another site, a mock-up or personal data.
humanize: false
---

# Product capture (v1)

Read `references/contract-7.md` first. It defines the input, the programs and the gates.

Every launch image and video shows the product as it is today. This function is where those screens come from: one
manifest of captures, each with its URL, file, size, when it was taken and whether a person's data could show.
The gallery, social cards, short videos and the film may show only what is in it.

## Two ways to capture

1. **Public pages** (the site, pricing, docs, a public demo): list the shots in a spec and run
   `python3 -I scripts/launch_assets.py capture SPEC.json captures`. It opens each URL headless in OMA's own Chromium
   at the viewport you give (default 1280 x 800) and twice the scale, and writes `captures/<id>.png` and
   `captures/manifest.json`. Only pages on the spec's `site` (and its subdomains) are allowed.
2. **Screens behind a sign-in** (the app itself): open the app in your Camofox browser with the brand's demo account,
   set the screen up (sample data, no banners, no notifications), take the screenshot with the browser tool, save it
   in `captures/`, and add it to the manifest yourself with `"source": "camofox"`. Short clips of a flow (2 to 10
   seconds, H.264) are `"kind": "clip"`; the `openscreen-capture` skill's headless recipe makes them for public pages.

## Set the screen up

- A demo account and believable sample data: five to ten rows, real-looking names that are not real people, no
  customer data, no tokens, no e-mail addresses that belong to someone.
- Nothing but the product: no cookie banner, chat bubble, notification, browser chrome or local path.
- The state that proves the point: the result on screen, not an empty page.

## Steps

1. Read the input: the brand, the features the launch is about (the named items), the past-launch study.
2. List the shots: one for each screen the gallery, posts and film will need (the main result first, then each
   feature, the setup, the offer page). If a feature has no screen anyone can reach, return `needs_input`
   ("a demo account with sample data", "the URL of the decision log").
3. Capture (above). Look at every capture with `vision_analyze`: readable, the right state, nothing private. Then set
   `"pii_checked": true` on each one you checked. A capture with anything private is retaken, never blurred by hand.
4. Run the gates: `python3 -I scripts/launch_assets.py check SPEC.json captures`. It fails a blank page, a capture of
   another site, a screen narrower than 2,000 px, a short or non-H.264 clip, and any capture not checked.

## Spec sample

```json
{"function": "product-capture", "version": 1, "contract": 7, "status": "ok", "needs": [],
 "site": "https://tidewell.example", "captures": "captures/manifest.json",
 "shots": [{"id": "s1", "url": "https://tidewell.example/demo/decisions", "viewport": [1280, 800], "wait_ms": 3000,
            "what": "today's decisions with their Linear issues"},
           {"id": "s2", "url": "https://tidewell.example/pricing", "viewport": [1280, 800], "what": "pricing"}]}
```

Keep the manifest in the campaign's saves (`<saves>/captures/`), so every later asset draws from the same screens.
Retake a capture when the product's screen changes; an old capture of a changed screen is no longer real.
