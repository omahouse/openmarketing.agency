---
name: screen-tutorial
version: 3
description: Make a branded, narrated screen tutorial for any web app (one task) in a chosen format, landscape or vertical, with no person in the loop. Explore off camera, plan, rehearse, record one clean take, style it with the brand look and a format, check, fix.
---

# screen-tutorial

You make one tutorial video that teaches one task in a web app, in the brand's look. One clean take can become several formats (a 16:9 film and a 9:16 short). A person sees only the finished videos and the report.

## Setup
Paths in this file are relative to the kit's work folder unless they start with `scripts/` or `references/` (those are in this skill's folder).
- Once per campaign, and again after an OMA upgrade: `bash scripts/setup.sh <campaign work folder>/tutorial-kit`. It copies the kit there, installs its packages into that folder, and keeps the work files (plans, looks, videos, voice). Add `--motion` when the campaign also makes motion films.
- Setup uses OMA's own node, npm, ffmpeg and uv first, and starts the browser once. It writes the tool paths it found to `kit.env.json`; every kit command uses that file, so you do not set `PATH`, `LD_LIBRARY_PATH` or `TMPDIR` yourself. Never run `npm install` or `npx` in the kit: if a command says a package is not installed, run setup again.
- Run every kit command from that work folder.
- If setup prints a line that starts with `MISSING`, stop: mark the job blocked with that line. The machine that runs OMA needs Node.js 22+, ffmpeg 6+ with ffprobe, Python 3.10–3.13 (or uv) and the NSS libraries that Chromium needs. Never install system software yourself.
- Memory: a render needs about 2 GB free. Setup warns below 12 GB. On a small machine, render one format at a time. The kit runs ffmpeg with 2 threads (`TUT_FFMPEG_THREADS`); do not raise it on a machine under 16 GB.
- The first take downloads the speech models once (about 560 MB).

## Input
- `url`, `topic` (a job: "Make a flowchart"), optional `login` (the app needs a sign-in; see Sign in).
- The address bar and end card never show a local or private address (such as `127.0.0.1` or `localhost`): they show the product's public host from the plan's `site`, the look's `site` or its CTA URL, or no address when none is known.
- `look`: a folder with `look.json` made by `brand-look` (palette, type set, logo, backdrop, voice, name spellings, CTA). The kit sets all text in the look's type set (`lib/type.mjs`; rules in the `brand-look` skill, `references/type-sets.md`). `node fonts.mjs show <look>` names the fonts.
- `channel`: one or more of `youtube`, `help`, `linkedin`, `x`, `shorts`.
- `recent`: the formats and hooks of this brand's last 5 videos (may be empty).

## Sign in
The owner saves one test account for the app in OMA. You use it without seeing the password:
- `hermes --run-module hermes_cli.oma_campaigns app-login list` shows the saved accounts and whether they work. If there is none for this app, or its check failed, mark the job blocked with that reason. Never ask for a password, and never type one.
- Run each kit command that opens the app (`explore.mjs`, `rehearse.mjs`, `make.mjs`) through OMA, which sets `APP_EMAIL`, `APP_USERNAME` and `APP_PASSWORD` for that command only and masks the password in its output:
  `hermes --run-module hermes_cli.oma_campaigns app-login run <app url> -- node explore.mjs <url> <id>-signin.json --out <id>-0`
- In the plan's `setup` (off camera), fill the form by name: `{"do": "fill", "target": {"label": "Email"}, "secret": "APP_EMAIL"}`, then the same with `"secret": "APP_PASSWORD"`. Never write the value in a plan, a file or a report.

## Output
- One MP4 per format: `videos/<id>.<format>.mp4`, and its `renders/<id>/<format>/camera.json`.
- One preview per MP4 for the approval card, under 10 MB: `node preview.mjs videos/<id>.<format>.mp4`.
- One frame sheet per MP4 for the approval card: `videos/<id>.<format>.frames.jpg` (`qa.py` makes it).
- `videos/<id>.report.md`: topic, formats chosen and why, steps, setup done off camera, checks, problems fixed, anything not fixed.

## Pick the format
Pick from measurements, not taste. After the clean take (step 4), run:

`node pick.mjs plans/<id>.json --channels <youtube,shorts,linkedin,x,tiktok,instagram,docs,email> --intent <teach|reference|onboard|launch|release> --look looks/<brand> --recent <the formats in recent>`

It measures the take and ranks the formats. The measures are: the view each step needs, read text size, target size, cursor jumps, steps, length, typing, waits, address changes and UI brightness. Each score has its reasons. It also picks the backdrop and writes `videos/<id>.pick.json`. Rules and the 22 worked cases: `references/format-fit.md`.

- Render the top built format for each shape. A format marked "not built" tells you what to fix in the plan.
- If the take has a real app wait of 3 s or more (the picker says so), run `node speed.mjs plans/<id>.json` first and render every format, the slides too, from `plans/<id>-fast.json`. The wait plays fast under a badge that counts real seconds. Any format shows the badge; `speed-demo` (V11) is the vertical made for it.
- `studio.mjs` and `carousel.mjs` stop (`STOP: the take waits …`) when the plan has a wait of 4 s or more and no speed pass. Add `--allow-waits` only when `speed.mjs` found no wait it could speed up.
- Two rules no score may break:
  - A step must fit in the view. If a format cuts off the cause or the effect of a step, do not use it.
  - Read text must reach about 15 px in 16:9 and about 22 px in 9:16. If not, add zoom actions to the plan.
- Do not use the same format and the same hook as the brand's last video (`recent`).
- You may overrule the pick only with a written reason in the report.

## Steps
1. **Explore off camera** with `node explore.mjs <url> --out <id>-0` (add `--each` for a screenshot per action). Do the whole task in explore first. Prefer `testid`, then `role`+`name`, `label`, `placeholder`, `text`, `css`; `x,y` only on a canvas. Use the control's full visible name; add `"exact": true` when a longer name also matches ("E-mail" vs "E-mail or name"). The kit takes an exact match first, then the first match that is on top at its centre, so a field behind a dialog does not win. A link without an `href` has no `link` role: use `css` such as `a:has-text("Lists")`. Use `select` with `option` for a `<select>`. The page is **1600×900** CSS pixels for styled formats; all `x,y` and `area` values use that page.
2. **Write the plan** `plans/<id>.json`:
   - 4–8 scenes. The first scene is `intro`, with no actions. The last scene shows the result.
   - Each scene is one step. Its `chip` reads "Step N · <verb phrase>" (or "Tip · …" or "Done · …").
   - `say` is 8–25 words: plain, second person, in the order things happen. Name each control as the app labels it.
   - `hook` (for vertical) is 3–6 words that promise the result ("Make a flowchart in 4 steps"). Every claim must be true in the video.
   - Add a `zoom` action (`target` or `area`, `scale` 1.5–2.0) on the main control of a step. Clicks without a zoom get an automatic zoom of 1.6–2.2. Each step opens on the full view first.
   - The actions of a scene must fit inside its line plus 2 s. If they do not, split the scene.
   - A `zoom` does not pause the take: the next action runs at once. When the voice talks about something before the next click ("Check the previews. Then select Generate"), add a `wait` after the zoom, so the click comes when the voice names it.
   - Use made-up, neutral data. Add spellings for the voice to `say` as `{"written": "spoken"}`. Captions always show the written form. The transcript check accepts the written word, the respelling or a close spelling of either, so never change a respelling only to pass the check: change it when the voice says the name wrong.
3. **Rehearse.** Run `node rehearse.mjs plans/<id>.json` and look at every screenshot. OK only means that no action threw an error.
   - Explore and rehearse change the app (a list made twice, a user added twice). Reset the app or its test data before the clean take.
   - Wait for the app with `waitFor` on the result, not a fixed `wait`. The kit measures `waitFor` time; that is how it finds real waits. A `waitFor` gives up after 15 s; for a slow app step, add `"timeoutMs": 120000`.
   - To give the app a file, use `{"do": "upload", "target": <the drop zone or button>, "file": "assets/<file>"}`. The cursor goes to the target, then the file goes in (no system file dialog shows). The file must be inside the kit work folder: make a small file with made-up, neutral content there. Add `"input": "<css>"` when the page has more than one file input.
3b. **Voice: the look's voice (`look.voice`, picked once by `brand-look`); fallback: Kokoro.** Never pick another voice for one video.
   - `node cloudvoice.mjs lines plans/<id>.json` prints the exact text of each line (respellings applied).
   - Use the brand's own ElevenLabs connection when it has one (any voice, its cloned voice). Otherwise make one clip per line with the Composio tool `ELEVENLABS_TEXT_TO_SPEECH` (`voice_id` from `look.voice`, `model_id` `eleven_multilingual_v2`, `seed` from `look.voice`). Save `voice/<run>/lines.json` as `[{scene, text, url}]` and run `node cloudvoice.mjs map plans/<id>.json voice/<run>` at once (the links expire in 1 hour). It sets one even pace (about 155 wpm) for the whole video.
   - Record step 4 with `TUT_VOICE=<run> TUT_AUDIO_MAP=$PWD/voice/<run>/audio-map.json` added.
   - If Composio or ElevenLabs is not available, or a call fails twice, skip this step: step 4 then uses Kokoro, with `TUT_VOICE` and `TUT_SPEED` set from `look.voice.fallback`. Say which voice you used in the report.
   - Cost: $0.08 per 1,000 characters (about $0.05 for a 40 s video). Names the voice says wrong get a respelling in `say`; captions keep the written form.
4. **Record the clean take.** Run `TUT_CLEAN=1 node make.mjs plans/<id>.json`. It takes 1–2 min and records with no frame, zoom or cursor ring, plus a log of every move, click, zoom and typing span.
5. **Pick and style.** Run `node pick.mjs …` (see Pick the format). Then run `node studio.mjs plans/<id>.json --format <format> --look <look> [--backdrop <name>]` once for each format (about 45–60 s each). `--backdrop` picks one of `look.backdrops` (for example `mesh`, `flat-light`, `flat-dark`). For slides, run `node carousel.mjs plans/<id>.json --look <look>`: each card plays its step from the take, with captions under the card (`--stills` makes still cards for slide exports).
6. **Machine gate.** Run `.venv/bin/python -I qa.py videos/<id>.<format>.mp4 plans/<id>.json`. It checks loudness (−16 LUFS), true peak, black frames, stills longer than 4 s, transcript vs script (≥ 0.95) and wpm (≤ 170), and it runs the frame check (step 7). On host videos it also checks that a face shows in every scene where the host is on screen. The face check finds a missing or badly broken face, not a subtly wrong one.
7. **Frame check.** `qa.py` runs `frames.py`, so you do not need to see images. It reads the take log, the word times and the camera of the render, looks at the frames, and prints one `FAIL` line per problem, with the time and the fix:
   - The voice says a step after the click already happened (`voice_after_action_s` over 0.5 s).
   - The thing the voice talks about is covered (a dialog, an overlay) or out of the picture while the voice says it.
   - A zoom holds on a target that another click has covered.
   - A caption covers the control in use, or the action happens outside the picture.
   - On 9:16: the app (with a caption band beside it) fills less than 70 % of the safe box (x 65–888, y 288–1248), or a band of the safe box shows only the backdrop. On every format: text is cut at an edge of the app view (left, right, top or bottom) for 1 s or more; it is a `FAIL` on 9:16 and a `warn` on 16:9.
   - The step chip sits on the app's own text (a heading under a chip reads as doubled).
   - The intro: the app card covers the title while the title still shows.
   - Colours: a kind of text is fainter than its contrast floor on its background (captions 4.5:1, titles and kickers 3:1). `studio.mjs` keeps the look's colours and makes them lighter or darker only as far as the floor needs; it writes the values to `camera.json`.
   - The chip, intro and colour fails come from renders made before this kit version: render again. Since this version, `studio.mjs` hides the chip while a zoom covers its spot, lets the title leave before the card rises, and fits a long hook above the card.
   - Fix each `FAIL` line in the plan (timing, waits, zoom, wording) or change the format. Read the `warn` lines and fix them when the fix is cheap.
   - Put the frame sheet `videos/<id>.<format>.frames.jpg` on the approval card, next to the preview. It shows the start and the end of each step's line; a red frame failed. The owner looks at it; never write that you looked at frames you could not see.
   - A carousel has no camera: only the voice check runs on it.
8. **Fix and repeat** at most 3 rounds. Change the plan for timing, framing and wording. Change the format only if the layout itself fails.

## Host tier (Higgsfield, only when the brand asks for it)
Use this tier only when all of these are true:
- The brand has a Higgsfield connection.
- The brand set a credit budget for the run.
- The video is a demo, or the client expects premium quality.
Every other video uses the kit alone. Formats H1–H19, prices and budget rules: `references/host-tier.md`.

1. **Budget.** Set a hard cap for the run. Before every paid call, get a quote and write it in the run's ledger, `hf/<run>/ledger.md`. Stop and report at 90 % of the cap. Never use free gens or unlimited mode unless the brand asks. Retake only on a hard fail: wrong words, a broken face or the wrong voice.
2. **Cast.**
   - Make 2 host stills with `soul_2` and pick one. The host is a made-up person.
   - Test 2 voices with `seed_audio`, using a line that has the brand name. Keep the voice that says the name right.
3. **Takes.** The default model is `seedance_2_5` (`mode: omni_reference`, `generate_audio: true`, 9:16). Use `wan3_0_prime` only when the brand picks the low-cost option. Make one take per scene.
   - References: the host still as `image_references`, the voice sample as `audio_references`.
   - Length: the line plus 1 s (4 s minimum).
   - The prompt ends with `Character says: "<line>"`. Respell hard names in the prompt only.
   - Scenes with `host: split` or `off` use a "medium close-up, locked-off" shot. Scenes with `host: full` use a "medium shot, slow push-in" shot.
   - Resolution per scene:
     - `full` scenes: 1080p. Make a 480p `draft` first, check it (`hostkit.mjs prep`), then finish only the good drafts with `draft_job_id`.
     - `split` scenes: 720p (the host card is at most 540 px wide).
     - `off` scenes: a 480p draft only. The face is never shown; only the voice is used.
4. Add `host: full | split | off` to each scene of the plan. Use `full` for the hook and the CTA. Use `off` for at least a third of the steps.
5. Run `node hostkit.mjs prep plans/<id>.json hf/<run>`. Every line must print `ok` (Whisper match ≥ 0.9).
6. Record the clean take with the host's voice: `TUT_CLEAN=1 TUT_VOICE=hf-<run> TUT_AUDIO_MAP=$PWD/hf/<run>/audio-map.json node make.mjs plans/<id>.json`.
7. Make the host track with `node hostkit.mjs track plans/<id>.json hf/<run>`. Make the music with `node hostkit.mjs music hf/<run> <bed.mp3>`.
8. Run `node studio.mjs plans/<id>.json --format host-split|host-studio --look <look> --host hf/<run>`. Then do steps 6–8 above.
   - The "AI presenter" label must show in every frame.
   - The frame check also fails a caption over the mouth, a cut-off head in the host card, and a chip over a full-frame host.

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
