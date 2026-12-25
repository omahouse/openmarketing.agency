---
name: product-capture
version: 5
contract: 7
description: >-
  Captures the brand's live product into a captures manifest that every launch image and video draws from: real screens,
  the things on them one by one (a field, a button, a result), and short clips. The model lists the shots, a program
  takes them in OMA's own Chromium. Returns the manifest, or a list of missing inputs. It never shows another site, a
  mock-up or personal data.
humanize: false
---

# Product capture (v5)

Read `references/contract-7.md` first. It defines the input, the capture spec, the programs and the gates.

Every launch image and video shows the product as it is today. This function is where those pictures come from: one
manifest of captures, each with its URL, file, size, when it was taken and whether a person's data could show.
The gallery, social cards, short videos and the film may show only what is in it.

## What to capture

A gallery slide shows a screen. A film shows the product **at work**: somebody writes in a field, presses a button, and the
result comes. For that it needs the page in every state it goes through, and the things on it by themselves: the field, the button,
the result. From one picture of each page, a film is a camera moving over pages on which nothing happens.

**One case, all the way through.** The film follows one real example from start to end: one brief, one order, one error, with its
own name and numbers. Choose it first, write it into the spec as `case`, and take everything on that same example: what goes in,
what comes out, and then each feature as it happens to it (changed, shared, sent, finished). Six features on six examples make a
list, and a film of a list tells nothing.

1. **The main job, in the order it happens.** The page after each thing a hand does (empty, the word typed, the line ticked, working,
   done), every one a shot of its own at the same size, and scrolled to the same place by the same first step: a film turns one into
   the next while the viewer looks. A page that has moved in between jumps, and a press nobody took makes a result that comes from
   nowhere. With them, the things on it by themselves (10 to 20 parts):
   - what goes in: the field, emptied (`blank`), and the file, choice or setting that goes with it;
   - the press: the button, and what shows while the product works;
   - what comes out: each result by itself (a slide, a row, a card, a picture), the best four to eight;
   - what a hand changes next: the control, and the result before and after;
   - what it ends as: the file, the message, the page other people see.
2. **Each other feature the launch is about**, happening to the case: its page before the hand and after it, and three to six parts.
3. **The screens**: the main result first, then setup and the offer page.

Look for the job on the public pages first: a playground, a live demo, a template gallery, the docs.
`launch_assets.py parts` lists what a page offers by itself.

## Two ways to capture

1. **Public pages** (the site, pricing, docs, a public demo): list the shots in a spec (contract 7 § The capture spec) and
   run `python3 -I scripts/launch_assets.py capture SPEC.json captures`. It opens each page in OMA's own Chromium, without
   a window, closes the cookie banner, does the shot's steps, and writes `captures/<id>.png` for the screen and for each
   part, and `captures/manifest.json`. Only pages on the spec's `site` (and its subdomains) are allowed.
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
2. List the shots (§ What to capture). If a feature has no screen anyone can reach, return `needs_input`
   ("a demo account with sample data", "the URL of the decision log").
3. Capture (above). Look at every capture with `vision_analyze`: readable, the right state, nothing private; a part whole,
   with nothing of the page left on it. Then set `"pii_checked": true` on each one you checked. A capture with anything
   private is retaken, never blurred by hand.
4. Run the gates: `python3 -I scripts/launch_assets.py check SPEC.json captures`. It fails a blank page or part, a capture
   of another site, a screen narrower than 2,000 px, a short or non-H.264 clip, and any capture not checked.

## Spec sample

```json
{"function": "product-capture", "version": 5, "contract": 7, "status": "ok", "needs": [],
 "site": "https://tidewell.example", "captures": "captures/manifest.json", "case": "\"Ship it Tuesday\", decided on Monday, now TID-214",
 "shots": [{"id": "ask", "url": "https://tidewell.example/demo", "what": "where a decision is written down",
            "do": [{"scroll_to": "New decision"}],
            "parts": {"field": {"take": "What was decided?", "blank": true}, "save": "Save decision"}},
           {"id": "saved", "url": "https://tidewell.example/demo", "what": "the decision and the issue it became",
            "do": [{"scroll_to": "New decision"}, {"type": "Ship it Tuesday", "into": "What was decided?"}, {"click": "Save decision"}, {"wait_for": "TID-214"}],
            "parts": {"decision": "Ship it Tuesday", "issue": "TID-214"}},
           {"id": "pricing", "url": "https://tidewell.example/pricing", "what": "pricing"}]}
```

Keep the manifest in the campaign's saves (`<saves>/captures/`), so every later asset draws from the same screens.
Retake a capture when the product's screen changes; an old capture of a changed screen is no longer real.
