# oma-captcha

OMA's CAPTCHA solver. When a campaign agent meets a human check on a page it is working in (a directory sign-up, a
launch form), it runs `oma-captcha solve` from its terminal. The solver finds every check on that page in OMA's own
browser (Camofox) and clears it there, then tells the agent what to do next. Nothing leaves the machine except
picture questions to the model the agent already uses. There is no paid solving service and no token farm.

```
oma-captcha scan  [--tab ID | --url TEXT]                      what checks the page shows, and their state
oma-captcha solve [--tab ID | --url TEXT] [--timeout 150] [--kind K]...
oma-captcha doctor [--fetch-models]                            browser, plugin, model, OCR and speech in place?
```

`solve` prints a JSON report: `status` (`solved`, `no_captcha`, `score_only`, `unsolved`), what it found, what each
solver did, the evidence folder (one picture per round) and `next`, a plain instruction for the agent ("Submit the
form now: a solved check expires in about two minutes"). Exit code 0 means cleared or nothing to clear, 2 not cleared,
1 could not run.

## What it covers

| Check | How it is cleared |
|---|---|
| Cloudflare Turnstile and the full-page "Just a moment" check | Waited out first (managed checks pass alone in a trusted browser), then a humanized click on the checkbox inside the widget, up to three times |
| Google reCAPTCHA v2 (checkbox, and the invisible badge once it opens a puzzle) | Tick → audio challenge transcribed offline with faster-whisper → picture grid classified tile by tile by the vision model, including the "until none are left" grids that refill |
| reCAPTCHA v3 / Enterprise (score only) | Reported: there is no puzzle. The page scores the browser when the form is sent |
| hCaptcha | Tick → picture grids classified tile by tile; area-select, drag-and-drop and multiple-choice rounds through the vision loop |
| GeeTest v3/v4 sliders | The piece is matched against the background offline (ddddocr), or the hole is found from its shadow, then dragged along a hand-like path (ease-out, small overshoot, wobble). Icon and word-order variants use the vision loop |
| Text CAPTCHAs (distorted characters next to a field) | Offline OCR (ddddocr), with the vision model as a second reading; the answer is typed and the form's own submit checks it |
| HUMAN / PerimeterX press-and-hold | A trusted press held 10–15 s |
| Friendly Captcha, ALTCHA, Cap (proof of work) | Started when needed, then waited for |
| Arkose/FunCaptcha, AWS WAF, DataDome, Yandex SmartCaptcha, Tencent, Lemin, Procaptcha, MTCaptcha, generic sliders and unknown widgets | The vision loop: the puzzle is shown to the model with 0–1000 rulers, its pointer actions (clicks, drags, typing, the confirm button) are carried out, and the page is checked again, for up to six rounds |

## How it works

```
agent terminal ── oma-captcha solve ──► Camofox core API (screenshot, click, type, drag)
                          │
                          └──────────► oma-captcha Camofox plugin (inside the browser server):
                                       every frame's facts, eval/locate/click inside cross-origin frames,
                                       trusted mouse sequences, in-frame downloads, challenge media
```

* **Camofox plugin** (`camofox-plugin/oma-captcha`). The core API reads only a tab's main page, but checks live in
  cross-origin frames. The plugin runs inside the browser server, so it can reach every frame. It probes each one for
  raw facts: widgets and sitekeys, response tokens, checkbox state, open puzzles, prompts, tiles, audio sources,
  slider images, and the CAPTCHA images and fields of the page itself. It acts with trusted native mouse events, which
  Camoufox humanizes. It is enabled with `OMA_CAPTCHA_PLUGIN=1` and sits behind Camofox's API key.
* **Detection** (`detect.py`) turns those facts into challenges: the kind (by frame address, widget class or page
  facts), the frame to act in, the box on screen, and the state (`checkbox`, `open`, `waiting`, `score`, `solved`). A
  filled response token counts as solved.
* **Engine** (`engine.py`) works the most blocking unsolved check first (page-wide checks, then open puzzles, then
  checkboxes, then widgets), runs its solver, scans again, and stops when everything is clear or the time is spent.
  Each kind is tried at most two or three times in one run.
* **Readers**: faster-whisper `base.en` (CPU, int8) for audio, ddddocr for text and slider gaps, and the calling
  role's own model for pictures (`vision.py`, OpenAI-compatible or Anthropic). Settings come from the role's
  `HERMES_HOME`: `CAMOFOX_URL`, `CAMOFOX_API_KEY` and the model in `.env`/`config.yaml`, and the session in
  `browser.camofox.user_id`. Each can be overridden with `OMA_CAPTCHA_*` variables.

## Limits

No solver clears every check on its own, and this one says so in its report rather than guessing:

* **Score-based checks** (reCAPTCHA v3/Enterprise, Turnstile's invisible mode) have no puzzle. They pass when the
  browser looks trustworthy, which is why OMA keeps each role's sign-ins on the `camofox-profiles` volume and never
  rushes repeated attempts.
* **"Try again later"** from reCAPTCHA means Google stopped serving this browser puzzles for a while. The agent holds
  the task and a later run passes.
* **Picture sets change.** The vision loop adapts to new layouts, but a model can misread a puzzle or decline to
  answer. Then the report says `unsolved`, and the agent follows the CAPTCHA steps' fallback: hold and retry, then
  the person's live browser in Approvals.

## Developing

```
cd oma-captcha
uv sync                                   # Python 3.12 environment with ddddocr, faster-whisper, onnxruntime
uv run pytest -q                          # detection, readers, engine (simulated browser)
node --test camofox-plugin/oma-captcha    # the plugin
uv run oma-captcha doctor --fetch-models  # from a role's terminal: everything in place, speech model fetched
```

## Credits

Methods follow the open-source solvers that work today. Their code is not copied.

* [Playwright-reCAPTCHA](https://github.com/Xewdy444/Playwright-reCAPTCHA) (MIT): reCAPTCHA v2 through the audio
  challenge; v3 tokens come from the page's own script.
* [hcaptcha-challenger](https://github.com/QIN2DIM/hcaptcha-challenger) (GPL-3.0, method only): hCaptcha challenge
  types worked by a multimodal model.
* [ddddocr](https://github.com/sml2h3/ddddocr) (MIT, a dependency): offline OCR and slider matching.
* [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (MIT, a dependency): offline speech-to-text.
* [Buster](https://github.com/dessant/buster) (GPL-3.0, method only): solving reCAPTCHA by its audio challenge.
