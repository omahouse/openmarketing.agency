---
name: screen-tutorial
version: 3
description: Make a branded, narrated screen tutorial for any web app (one task) in a chosen format, landscape or vertical, with no person in the loop. Explore off camera, plan, rehearse, record one clean take, style it with the brand look and a format, check, fix.
---

# screen-tutorial

You make one tutorial video that teaches one task in a web app, in the brand's look. One clean take can become several formats (a 16:9 film and a 9:16 Short). A person sees only the finished videos and the report.

## Work cheaply
Every model call sends again all that you have read in this job, so a big read costs many times.
- The kit's interface is this file plus `--help` on each command (`node studio.mjs --help`). Never read the kit's source (`*.mjs`, `*.ts`, `*.py`, `setup.sh`). An error line and `--help` say what to do; if they do not, mark the job blocked with the error line.
- Read this file and each reference once per job. Read `references/format-fit.md` only to overrule `pick.mjs`.
- Never print a big file or raw JSON (API answers, logs, the take log). Use `grep`, `jq '<the fields you need>'` or `head -c 600`. `explore.mjs` prints a short list of controls; grep its `scratch/<name>.controls.txt` and `scratch/<name>.aria.yml` for more.
- Read product notes and the campaign config by section (`grep -n '^#' <file>`, then the part you need), not whole.
- Never turn screenshots into text (ASCII art, OCR dumps). The frame check looks at the frames for you.

## Setup
Paths in this file are relative to the kit's work folder unless they start with `scripts/` or `references/` (those are in this skill's folder).
- Once per campaign, and again after an OMA upgrade: `bash scripts/setup.sh <campaign work folder>/tutorial-kit` (add `--motion` when the campaign also makes motion films). It copies the kit there, installs its packages, keeps the work files (plans, looks, videos, voice) and writes the tool paths it found to `kit.env.json`. Never run `npm install` or `npx` in the kit, and never set `PATH`, `LD_LIBRARY_PATH` or `TMPDIR`: if a command says a package is not installed, run setup again.
- Run every kit command from that work folder.
- A setup line that starts with `MISSING`: stop and mark the job blocked with that line. Never install system software yourself.
- Memory: a render needs about 2 GB free; setup warns below 12 GB. On a small machine, render one format at a time and never raise `TUT_FFMPEG_THREADS`.
- The first take downloads the speech models once (about 560 MB).

## Input
- `url`, `topic` (a job: "Make a flowchart"), optional `login` (the app needs a sign-in: follow `references/sign-in.md`; never ask for a password, never type one).
- `look`: a folder with `look.json` made by `brand-look` (palette, type set, logo, backdrop, voice, name spellings, CTA). All text is set in the look's type set (`node fonts.mjs show <look>` names the fonts).
- `channel`: one or more of `youtube`, `help`, `linkedin`, `x`, `shorts`.
- `recent`: the formats and hooks of this brand's last 5 videos (may be empty).
- The address bar and end card never show a local or private address (`127.0.0.1`, `localhost`): they show the product's public host from the plan's `site`, the look's `site` or its CTA URL, or no address.

## Output
- One MP4 per format: `videos/<id>.<format>.mp4`, and its `renders/<id>/<format>/camera.json`.
- A file that fits a campaign preview (100 MB), for the approval card and the post: `node preview.mjs videos/<id>.<format>.mp4`. It prints `no copy needed` when the MP4 itself fits, or makes `<name>.preview.mp4`.
- One frame sheet per MP4 for the approval card: `videos/<id>.<format>.frames.jpg` (`qa.py` makes it).
- The tutorial's style: `videos/<tutorial>.style.json` (see Style).
- `videos/<id>.report.md`: topic, formats and style and why, steps, setup done off camera, checks, problems fixed, anything not fixed.

## Pick the format
Pick from measurements, not taste. After the clean take (step 4), run:

`node pick.mjs plans/<id>.json --channels <youtube,shorts,linkedin,x,tiktok,instagram,docs,email> --intent <teach|reference|onboard|launch|release> --look looks/<brand> --recent <the formats in recent>`

It measures the take (the view each step needs, read text size, target size, cursor jumps, steps, length, typing, waits, address changes, UI brightness), ranks the formats with reasons, picks the backdrop and writes `videos/<id>.pick.json`.
- Render the top built format for each shape. A format marked "not built" tells you what to fix in the plan.
- A real app wait of 3 s or more (the picker says so): run `node speed.mjs plans/<id>.json` first and render every format from `plans/<id>-fast.json`. The wait plays fast under a badge that counts real seconds; `speed-demo` is the vertical made for it. `studio.mjs` stops (`STOP: the take waits …`) on a wait of 4 s or more with no speed pass; add `--allow-waits` only when `speed.mjs` found no wait it could speed up.
- Two rules no score may break:
  - A step must fit in the view. A format that cuts off the cause or the effect of a step is out.
  - Read text must reach about 15 px in 16:9 and about 22 px in 9:16.
- Do not use the same format and the same hook as the brand's last video (`recent`).
- You may overrule the pick only with a written reason in the report.

## 9:16 from a wide app
A desktop page shown whole in a 9:16 frame reads at 9–15 px, and the frame check fails it ("the app's text shows at 15 px"). Zoom alone then cuts the page's sides.
- When the app reflows to a narrow page (`node explore.mjs <url> --view 600x850 --out narrow` shows the same controls, with no side scroll): copy the plan to `plans/<id>-narrow.json` with `"view": {"w": 600, "h": 850}` (any width from 360 to 900 that the app lays out well), rehearse it, record its own clean take, and render the 9:16 formats from it with `vertical-follow`. The 16:9 formats stay on the wide take. Both takes use the same lines and the same voice.
- The take log keeps the page size; `studio.mjs`, `pick.mjs` and the frame check read it there. Never set `TUT_VW` or `TUT_VH` yourself.
- An app that does not reflow (a canvas, a wide table): use `vertical-follow` on the wide take with a zoom action on each step. If it still fails, make no 9:16 video for this task and say why in the report. Do not ask the owner to pick a format: a format that cuts a step is out.

## Style
A channel must not look made by a machine. The look (colours, type set, logo, voice) stays the same in every video; the style changes from one tutorial to the next: how the app card comes in, how the title comes in, how the word being said is lit, the step chip, the click mark, where the backdrop's light sits, and how the end card comes in.
- `studio.mjs` picks the style on the tutorial's first render and writes `videos/<tutorial>.style.json`: seeded by the tutorial, never an option the same as in the last video, never close to any of the last 5. The film and its Short (also the `-fast` and `-narrow` takes) share it. `node lib/style.mjs plans/<id>.json` shows it.
- Keep the pick. Fix an option in the plan (`"style": {"caption": "box"}`) only when a check fails because of it, and write why in the report. Never pick a style for taste, and never delete a style file to get another pick.
- Every style keeps the format's boxes (app view, captions, chip), so the checks are the same for all of them.

## Steps
1. **Explore off camera** with `node explore.mjs <url> --out <id>-0` (`--each`: a screenshot per action; `--view 600x850`: a narrow page). Do the whole task in explore first. Prefer `testid`, then `role`+`name`, `label`, `placeholder`, `text`, `css`; `x,y` only on a canvas. The control list prints the target to use; it adds "add nth or exact" when two controls match. Use the control's full visible name; add `"exact": true` when a longer name also matches ("E-mail" vs "E-mail or name"). A link without an `href` has no `link` role: use `css` such as `a:has-text("Lists")`. Use `select` with `option` for a `<select>`. The page is **1600×900** CSS pixels unless the plan sets `view`; all `x,y` and `area` values use that page.
2. **Write the plan** `plans/<id>.json`:
   - 4–8 scenes. The first scene is `intro`, with no actions. The last scene shows the result.
   - Each scene is one step. Its `chip` reads "Step N · <verb phrase>" (or "Tip · …" or "Done · …").
   - `say` is 8–25 words: plain, second person, in the order things happen. Name each control as the app labels it.
   - `hook` (for vertical) is 3–6 words that promise the result ("Make a flowchart in 4 steps"). Every claim must be true in the video.
   - Add a `zoom` action (`target` or `area`, `scale` 1.5–2.0) on the main control of a step. Clicks without a zoom get an automatic zoom of 1.6–2.2. Each step opens on the full view first.
   - The actions of a scene must fit inside its line plus 2 s. If they do not, split the scene.
   - A `zoom` does not pause the take: the next action runs at once. When the voice talks about something before the next click ("Check the previews. Then select Generate"), add a `wait` after the zoom, so the click comes when the voice names it.
   - Use made-up, neutral data. Add spellings for the voice to `say` as `{"written": "spoken"}`. Captions always show the written form. Change a respelling only when the voice says the name wrong, never only to pass the transcript check.
3. **Rehearse.** Run `node rehearse.mjs plans/<id>.json` and look at every screenshot. OK only means that no action threw an error.
   - Explore and rehearse change the app (a list made twice, a user added twice). Reset the app or its test data before the clean take.
   - Wait for the app with `waitFor` on the result, not a fixed `wait`: the kit measures `waitFor` time to find real waits. A `waitFor` gives up after 15 s; for a slow app step, add `"timeoutMs": 120000`.
   - To give the app a file: `{"do": "upload", "target": <the drop zone or button>, "file": "assets/<file>"}` (no system file dialog shows). The file must be inside the kit work folder, with made-up, neutral content. Add `"input": "<css>"` when the page has more than one file input.
3b. **Voice: the look's voice (`look.voice`, picked once by `brand-look`); fallback: Kokoro.** Never pick another voice for one video.
   - `node cloudvoice.mjs lines plans/<id>.json --look looks/<brand>` prints one Composio call per line (`ELEVENLABS_TEXT_TO_SPEECH` and its arguments). Send them as printed; use the brand's own ElevenLabs connection when it has one. Save `voice/<run>/lines.json` as `[{scene, text, url}]` and run `node cloudvoice.mjs map plans/<id>.json voice/<run>` at once (the links expire in 1 hour). It sets one even pace (about 155 wpm) and prints the `make.mjs` line to run.
   - If Composio or ElevenLabs is not available, or a call fails twice, skip this step: step 4 then uses Kokoro, with `TUT_VOICE` and `TUT_SPEED` from `look.voice.fallback`. Say which voice you used in the report.
   - Cost: $0.08 per 1,000 characters (about $0.05 for a 40 s video).
4. **Record the clean take.** Run `TUT_CLEAN=1 node make.mjs plans/<id>.json` (add the voice line from 3b). It takes 1–2 min and records with no frame, zoom or cursor ring, at the plan's view, plus a log of every move, click, zoom and typing span.
5. **Pick and style.** Run `node pick.mjs …` (see Pick the format). Then run `node studio.mjs plans/<id>.json --format <format> --look <look> [--backdrop <name>]` once for each format (about 45–60 s each). `--backdrop` picks one of `look.backdrops` (for example `mesh`, `flat-light`, `flat-dark`). For slides, run `node carousel.mjs plans/<id>.json --look <look>` (`--stills` makes still cards for slide exports).
6. **Machine gate.** Run `.venv/bin/python -I qa.py videos/<id>.<format>.mp4 plans/<id>.json`. It checks loudness (−16 LUFS), true peak, black frames, stills longer than 4 s, transcript vs script (≥ 0.95) and wpm (≤ 170), and runs the frame check. On host videos it also checks for a face in every scene where the host is on screen.
7. **Frame check** (`frames.py`, run by `qa.py`; you do not need to see images). It reads the take log, the word times and the render's camera, looks at the frames, and prints one `FAIL` or `warn` line per problem, with the time and the fix. It checks: the voice names a step before the click; what the voice talks about stays in view and uncovered; a zoom never holds on a covered target; no caption covers the control in use; on 9:16 the app fills the safe box (x 65–888, y 288–1248); no text is cut at an edge of the app view (`FAIL` on 9:16, `warn` on 16:9); the app's read text reaches about 22 px (9:16) or 15 px (16:9) (a 9:16 video fails when it is 2 px or more under for a third of the steps; 1–2 px under is a warn); the step chip is off the app's text; the intro title leaves before the card reaches it; text colours reach their contrast.
   - Fix each `FAIL` line in the plan (timing, waits, zoom, wording), with a narrow take (9:16 from a wide app), or with another format. Fix `warn` lines when the fix is cheap.
   - Put the frame sheet `videos/<id>.<format>.frames.jpg` on the approval card, next to the preview: it shows the start and the end of each step's line; a red frame is a `FAIL` line, an amber frame a `warn` line. Never write that you looked at frames you could not see.
   - A chip, intro or colour `FAIL` on a render made before this kit version: render again. A carousel has no camera: only the voice check runs on it.
8. **Fix and repeat** at most 3 rounds. Change the plan for timing, framing and wording. Change the format only if the layout itself fails.

## Host tier (Higgsfield)
Only when the brand has a Higgsfield connection and a credit budget for the run, and the video is a demo or the client expects premium quality: follow `references/host-tier.md` (budget and ledger, cast, takes, host track, render). Every other video uses the kit alone.

## Never
- Never show or type the account values. Never invent UI, data, customers or numbers.
- Never use another brand's colours or logo, or a font outside the look's type set. Never stretch or recolour the logo.
- Never add music or sound that is not in the kit's licensed set.
- Never post or send the video. The approval card goes to OMA's approval settings.

## Plan shape (made-up example)
```json
{ "id": "notely-tag-notes", "kicker": "Notely tutorial", "title": "Tag your notes", "subtitle": "3 steps",
  "hook": "Find any note in 3 steps", "url": "https://app.notely.example", "say": { "Notely": "Note-lee" },
  "setup": [{ "do": "fill", "target": { "label": "Password" }, "secret": "APP_PASSWORD" }],
  "scenes": [
    { "scene": "intro", "say": "Here is how to tag notes in Notely, so you can find them later." },
    { "scene": "open-note", "chip": "Step 1 · Open a note", "say": "Open any note from the list on the left.",
      "actions": [{ "do": "click", "target": { "role": "link", "name": "Trip ideas" } }] },
    { "scene": "add-tag", "chip": "Step 2 · Add a tag", "say": "Click Add tag, type travel, and press Enter.",
      "actions": [{ "do": "zoom", "target": { "role": "button", "name": "Add tag" }, "scale": 1.8, "holdMs": 4000 },
                  { "do": "click", "target": { "role": "button", "name": "Add tag" } },
                  { "do": "type", "text": "travel" }, { "do": "press", "key": "Enter" }] },
    { "scene": "filter", "chip": "Step 3 · Filter by tag", "say": "Now pick travel in the sidebar. Only tagged notes stay.",
      "actions": [{ "do": "click", "target": { "text": "travel", "nth": 1 } }] },
    { "scene": "outro", "chip": "Done · Tags work everywhere", "say": "That's it. Tags also work in search." }
  ] }
```
The narrow copy of this plan for a Short: the same, with `"id": "notely-tag-notes-narrow"` and `"view": {"w": 600, "h": 850}`.
