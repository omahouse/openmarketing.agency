# Which screen format for which case

Scope: the screen-tutorial formats (L1–L4, L8, V1–V3, V7, V11, V4). Measured on 2026-12-15 from our own renders of public web apps and from open-source screen recorders.
Tool: `scripts/kit/pick.mjs` applies these rules to a recorded take and writes `videos/<id>.pick.json`.

## 1. Short answer

```
channel ─► shape          16:9 · 9:16 · slides
   │
intent ─► energy          teach · reference · onboard   vs   launch · release
   │
content ─► fit            measured from the take (§2): view a step needs, text size,
   │                      steps, length, typing, waits, address changes, UI brightness
   │
brand ─► backdrop         keep the brand ground unless it is too close to the UI
   │
recent ─► variety         not the same format as the brand's last videos
   ▼
format per shape + why lines + tuning hints
```

The two questions that decide most cases:
1. **Does every step fit in the view?** A step needs to show the cause and the effect, for example the drag start and the drop point. If a format cannot show that, it cuts off content. This rule removed V1 for Excalidraw.
2. **Can the viewer read what the step is about?** Read text must reach about 15 px in a 16:9 frame and about 22 px in a 9:16 frame. If not, the plan needs zoom actions, or a format with larger UI.

## 2. The signals (all measured, none guessed)

| Signal | How it is measured | Why it matters | Threshold used |
|---|---|---|---|
| View a step needs | Widest of: the plan's zoom box × 1.15, or the span of one step's action points (drag end included) + 160 px. Intro and outro are left out. | Cause and effect must be in one shot | Must be ≤ the format's widest view |
| Format's widest view | From `formats.mjs`: for follow formats, frame ÷ (fit × followZoom); card formats can show the whole page | V1 shows at most 744 px of a 1600 px page | — |
| Read text size | The recorder probe: font size of the clicked control's label and of the typed field (25th percentile). If none, the median visible text. Not the smallest text: hint text would fail every vertical format. | Legibility | output px ≥ 15 (16:9), ≥ 22 (9:16), 10 % margin |
| UI density | The recorder probe: number of visible controls, and the 10th percentile of the text sizes | Dense UIs need the largest view | ≥ 60 controls or text ≤ 11 px → L2 |
| Target size | Smallest side of the clicked controls and zoom boxes (25th percentile) | Small icons need a zoom action | < 32 px → zoom each icon click |
| Jumps | 90th percentile of the cursor jumps between actions in one step, as a share of the width | Follow cameras whip pan on big jumps | > 45 % → no V1 |
| Steps | Scenes whose chip starts with "Step" | Rail and carousel need 3–9 | 3–9 |
| Length | Narration length | Long videos tire frames, tilt and rails | ≥ 300 s long; ≤ 45 s short |
| Typing share | Typing time ÷ content time | Text is the content: zoom harder | > 20 % |
| Waits | Plan waits ≥ 1.5 s, plus `waitFor` actions | A spinner kills attention | ≥ 3 s → speed ramp or cut |
| Address changes | Distinct URLs at the step marks, or `goto` actions | The address helps viewers follow the flow | ≥ 2 → L3 |
| UI brightness | Mean luma of 3 frames of the take | A white UI on a white ground has no edge | separation ≥ 0.30 |
| Visible result | PSNR of the first frame and the last frame of the take | A visual result is the best hook | PSNR < 24 → open on the result |
| Flaky app | Flag from the rehearsal (retries, slow loads) | Stills are safe | flag |
| Mobile layout | Flag: the product has a real mobile view | Phone mockup only then | flag |

## 3. Each format: best case, failure case, never

| Fn | Best case | Breaks when | Never | Tuning |
|---|---|---|---|---|
| **L1 studio-card** | Default for 30 s–5 min on YouTube, LinkedIn, X. Any app. | Over 5 min: the frame costs 4 % of the pixels for many minutes. Text under 10 px. | — | Zoom ≥ 1.8 on icon clicks; typeZoom 2.2 for typing |
| **L3 browser-chrome** | Flows that change pages; onboarding; help centre. The address tells viewers where they are. | Single-page canvas apps: the address adds nothing. | Desktop (non-web) apps; a fake address that is not the product's own. | Chip on the right, so it does not cover the window buttons |
| **L8 step-rail** | How-tos with 3–9 steps for docs, help centre, onboarding email. Viewers jump to a step. | Dense UIs: the rail leaves 0.81 scale. Over 5 min. | Fewer than 3 steps; launches (it reads as a manual). | Rail labels = the written guide's headings |
| **L2 full-bleed** | 5–15 min courses; dense UIs (tables, dashboards, code). Largest UI (1.2 scale). | Short social clips: it looks plain next to framed formats. | — | A camera move every 3–6 s; chapters |
| **L4 cinematic** | Launch or release clips under 45 s; X and LinkedIn feeds; first 3–6 s of a longer video. | Instruction steps: tilted text is hard to read. | How-tos over 60 s. | No instruction text on tilted UI; captions carry it |
| **V2 vertical-stack** | Default 9:16. Wide content (canvas, two panels). Shows 1000 px of the page. | Very small text (< 12 px) without zooms. | — | Hook in the band for 3 s, then captions in the band |
| **V1 vertical-follow** | Work in one narrow area: a form, a sidebar, one panel, a chat box. Largest vertical UI (1.45–1.9 scale). | What must be seen together is wider than the 22 px text floor allows (about 1000 px for 20 px text): content is cut off. Jumps over 45 % of the width. | Side-by-side cause and effect wider than the floor. | The camera zooms out to fit the zoom box, the action now and the drawing so far, then holds on its centre (fixed 2026-12-15) |
| **V3 vertical-card** | Teasers under 45 s that show the whole app, then detail. | At rest, the UI is about 0.63 scale and cannot be read. Over 45 s. | How-tos with text to read. | Keep rest shots ≤ 1.5 s |
| **V7 step-carousel** | TikTok, Instagram, LinkedIn slides. Results that look good as stills. | Fewer than 3 steps. | YouTube Shorts alone (slideshow rule). | Each card plays its step from the take (follow camera + cursor); captions under the card; the Done card shows the drawn area (canvas) or the whole page (forms). `--stills` for slide exports |
| **V11 speed-demo** | AI or generation products, exports, builds: action → real wait → result. | Waits under 3 s: there is nothing to ramp. The voice talks through the whole wait (no room to cut). | A timer that is not the true time. | `speed.mjs` first: 0.4 s at real speed, the middle fast, 0.3 s at real speed; the badge counts real seconds and says "N× faster" only while fast |
| **V4 phone-mockup** *(spec only)* | Products with a real mobile web layout. | Desktop-only apps (they look broken). | — | Record at 390×844 |

## 4. Nuanced cases

| # | Case (example) | 16:9 | 9:16 | Why | Watch |
|---|---|---|---|---|---|
| 1 | Canvas or whiteboard; the result spreads across the canvas (Excalidraw, Miro, Figma) | L1 or L8 | **V2** | The result is wider than a 9:16 follow view: V1 cuts it | End on one full-view result shot |
| 2 | One-column form or settings page (sign-up, billing) | L3 | **V1** | All work sits in ~500 px: V1 gives the biggest text | V1 only while the view needed is ≤ ~600 px |
| 3 | Flow over several pages (dashboard → settings → API keys) | **L3** | V2 | The address shows where you are | Hide keys and personal data; chip off the address |
| 4 | Dense table or dashboard, 11–12 px text (analytics, CRM) | **L2** (long) or L1 with zoom ≥ 2 on each read | V2 with a zoom on each number, or V7 | 12 px × 1.25 = 15 px is below the 22 px vertical need | Loupe (L12) is the real fix, not built yet |
| 5 | Code editor or terminal, dark UI | L2 or L1 | V2 | Code lines are wide; V1 cuts lines | Backdrop must separate from the dark UI (light or mid brand ground) |
| 6 | AI generation: prompt → 10–60 s wait → result | L1 + speed ramp | **V11** (until built: V2 with the wait cut) | The wait kills attention; the result is the hook | The timer shows the true time |
| 7 | One toggle or one setting, under 20 s | L1 | **V1** | One small area; big text | No rail, no carousel (under 3 steps) |
| 8 | 3–9 step how-to for docs, help centre, onboarding email | **L8** | V2 (V7 for LinkedIn) | The rail repeats the written steps | Rail labels = the doc's headings |
| 9 | Main course, 8–15 min | **L2** + chapters | 2–3 V2 shorts, one task each | Frames, tilt and rails tire over minutes | A camera beat every 3–6 s |
| 10 | Feature launch, under 45 s, X or LinkedIn | **L4** | V3 or V2 | Energy first; whole-app teaser | Tilt only on overview shots |
| 11 | Release note for current users (what's new) | L1 with a 3–6 s L4 opening | V2 | Users want the exact place of the change | Before/after (L10) when an old state exists |
| 12 | App is flaky or slow on camera | L1 with cuts | **V7** | Stills are safe and fast | V7 is not for YouTube Shorts alone |
| 13 | Slide posts (TikTok, Instagram, LinkedIn document) | — | **V7** + PNG export | Slides travel there | At least 3 steps; result first |
| 14 | Mobile-first product with a real mobile layout | — | **V4** (until built: V1) | A desktop crop of a mobile app looks wrong | Record the mobile viewport |
| 15 | White UI and a light brand ground | any | any | No edge between card and ground | Picker switches to a dark or mesh backdrop (separation ≥ 0.30) |
| 16 | Typing-heavy (long prompt, long form) | L1, typeZoom 2.2 | V1 if the field is narrow, else V2 with typeGain 1.5 | The text is the content | Type at ×2 speed after 40 characters |
| 17 | Drag across the screen (Kanban card, file drop) | L1 | **V2** | Start and drop must both be in view | The needed view includes the drop point |
| 18 | Two panels act together (editor + live preview, form + result) | L1 at lower zoom, or L2 | **V2** or V7 | Cause and effect sit 800+ px apart | Never V1; show both panels in one shot |
| 19 | First run: sign up → first value | **L3** | V2 | Address and steps both matter | Sign-in off camera unless it is the topic |
| 20 | Calm, enterprise brand vs playful consumer brand | Calm: L1/L8, flat ground, calm spring. Playful: L4 opening, mesh, ripples | same split | Motion level is a brand trait | Add `motion: calm/lively` to `look.json` |
| 21 | One take for many channels (the usual case) | L1 (YouTube) + L8 (docs) | V2 (Shorts) + V7 (LinkedIn) | Each channel gets its own layout, not a crop | One take, many renders (≈ 1 min each) |
| 22 | The same format was used last time | Next best format | Next best format | Viewers notice a template (variety rule) | Or the same format with a new backdrop and hook |

## 5. One take → channel sets

| Goal | Renders from one take |
|---|---|
| Teach a task (weekly) | L1 or L8 for YouTube + V2 for Shorts + V7 for LinkedIn |
| Help centre article | L8 (or L3 for multi-page) + the step PNGs from V7 for the written guide |
| Launch | L4 for X/LinkedIn + V3 or V2 for Shorts/Reels + one L1 how-to for the launch blog |
| Release note | L1 with an L4 opening + V2 |
| Main course | L2 with chapters + 2–3 V2 cut-downs |

## 6. Backdrop rule

1. Start with the brand default (`look.backdrop`).
2. Measure the UI brightness of the take. If the difference between UI and ground is under 0.30 (on a 0–1 scale), take the brand backdrop with the most separation.
3. `mesh` only when the brand uses gradients; `image` only with the brand's own backgrounds.
4. Seen: Excalidraw's UI is almost white (luma 254). The brand mesh separates at 0.76, flat-dark at 0.88, and flat-light at only 0.05: the light render had a weak edge.

## 7. What we still do not know

- The score weights come from the research and from our frame review. Views have not tested them yet.
- The legibility needs (15 px and 22 px) are a rule of thumb. Check them once on a real phone.
- **Learning loop:** after each posted video, record the format, channel, views/subscriber, likes/view and average view % (this needs the owner's analytics). After 5 or more videos per format and channel, move a weight by ±1 when a format is ≥ 1.3× or ≤ 0.7× the brand median.

## 8. How the agent uses this

1. Record the clean take.
2. Run `node pick.mjs plans/<id>.json --channels <list> --intent <intent> --look looks/<brand> --recent <last formats>`.
3. Render the top built format for each shape (16:9, 9:16, slides) and use the backdrop pick. Use the second format when the brand needs two different looks.
4. Copy the "why" lines and hints into `videos/<id>.report.md`.
5. The agent may overrule the pick only with a written reason in the report, for example "the brand asked for a rail on every docs video".
