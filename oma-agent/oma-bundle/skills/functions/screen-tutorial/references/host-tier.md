# Host tier (Higgsfield): options and formats

Prices were quoted on 2026-12-15 with Higgsfield's free estimate tools. Quote again before every run: prices change.

## 1. When to use this tier

```
default ── self-hosted kit (0 credits): screen formats, motion films, carousel
   │
   └─► Higgsfield tier when ONE of these is true:
        · a demonstration video
        · the client has a high budget or high expectations, and has connected Higgsfield
        · the brand needs a face or a host persona
        · the video needs footage that cannot be recorded or drawn (cinematic b-roll, 3D, a cast)
```

What our research says about the value of a face (tutorial channels on YouTube, top videos on X):
- Facecam tutorials get more comments per view (0.126 % vs 0.079 %) but not more reach (views/sub 0.023 vs 0.037).
- On X, "presenter film with screen inserts" ranks 10th of 10 formats. Its risk is the uncanny AI face.
- **Rule:** the host speaks every line, so there is one voice and real lip sync. The host is **on screen only in some beats**: hook, some step starts, and the CTA. The real UI carries the rest.

Red lines:
- An "AI presenter" label shows from second 0.
- The host is never a customer and makes no "I saved 20 h" claims.
- Real UI only: no generated screens.

## 2. Options found (the parts we combine)

| Need | Option | Price (quoted 2026-12-15) | Notes |
|---|---|---|---|
| Host from text | `soul_2` (photoreal person) | quote 2 cr for 2; **charged 0.12 each** | A fictional person; check it does not look like a real person |
| Room or set | `soul_location` | quote 2 cr for 2; charged 0.12 each | Brand light colours in the prompt; no screens or logos |
| Voice timbre | `seed_audio` preset voices (40+ in `list_voices`) | 0.7 cr per line | One sample is used as the audio reference for every take, so all takes share one voice |
| Talking host, low-cost | `wan3_0_prime` (refs: image ×10, audio ×5, video ×5) | 1080p 55 cr / 10 s; 720p 27.5 / 10 s | The model speaks the line. Check the words with Whisper |
| Talking host, exact words | `intone` (1–2 characters, 1–6 voice files, 4–30 s; or re-lip-sync a source video) | Needs the audio to quote; web says 91 / 10 s (720p), 208 / 10 s (1080p) | Audio first: our TTS drives the face. For names that must be exact |
| **Talking host, default** | `seedance_2_5` omni-reference (refs: image ≤30, video ≤10, audio ≤10; 4–30 s; native speech) | 6 s take with refs: 1080p 96 (16/s), 720p 42 (7/s), 480p draft 18 (3/s). A draft can be finished at 1080p within 7 days | **Default:** people judge the tier on its first video. Wan stays as the low-cost option |
| Background cut-out | `remove_background` on a video | about 1 cr per take | Weak on dark hair |
| Music bed | `elevenlabs_music_v2_5` | 8.72 cr / 60 s | Mixed 16 LU under the voice |
| SFX | Epidemic library through Higgsfield | free | Our kit has its own click and whoosh |
| Cinematic b-roll | `veo3_1` 8 s, `cinematic_studio_video_4_0` | 32 / 8 s; 160 / 10 s | Screens turned away; the real UI is composited |
| Motion ad from screenshots | `marketing_studio_v2_video` `saas_motion` / `app_video` | 90.5 / 107 per 15 s at 720p | Cannot be edited, only made again |
| Dub | `seed_audio_1_5` video translation; `sync_so` lip sync | about 0.5 cr/s; about 3.6 cr/s | 30 languages; a glossary keeps the brand names |

Kit parts that stay ours (0 cr): the clean take, camera, brand look, formats, captions, `pick.mjs`, `qa.py`, HyperFrames render, loudness master.

## 3. Formats in this tier (each one is a function)

| Fn | Format | Shape | Higgsfield parts | Credits | Pick when |
|---|---|---|---|---|---|
| **H1** `host-split` (built) | Host full frame for the hook; in step beats a portrait host card (top left) and the step text (top right) sit above the real screen card; in "off" beats a step-number tile takes the host's place; host full frame for the CTA | 9:16, 30–60 s | Seedance takes for every line (Wan for low-cost), voice reference, host | Seedance mixed ≈ 245–355 / 45 s; Wan 1080p ≈ 250, 720p ≈ 125 | Shorts, Reels, TikTok how-tos with a brand host |
| **H2** `host-studio` (built) | Host portrait card beside the title; steps on the zooming screen card; a round talking bubble in the "split" beats only; host card and CTA at the end | 16:9, 30 s–5 min | **The same takes as H1** (one take set → two videos) | +0 after H1 | YouTube, LinkedIn, landing pages |
| H3 `host-cutout` | Creator look: host cut out in front of the brand ground, screen cards above, a glow behind the head | 9:16 | H1 + `remove_background` per take | H1 + about 1 cr per take | When the brand wants the creator look |
| H4 `host-bookends` | Host only in the hook and the CTA; steps are faceless with the same voice | both | Intone with TTS (exact words), or Wan for 2 lines | about 55–200 | Lowest-cost face; long tutorials |
| H5 `host-exact` | Like H1, but audio first: TTS script → Intone lip sync | both | `seed_audio` + `intone` | Intone price at run time | Hard product names, legal wording, other languages |
| H6 `host-chapters` | Long tutorial (3–10 min) on L2 with the host at chapter starts only | 16:9 | Wan, about 60 s of host | about 330 (1080p) | Main courses |
| H7 `launch-film-plus` | L4 cinematic with generated b-roll (hands, desk, city at night), the real UI composited on screens, music | 16:9 / 9:16 | `veo3_1` or Cinema Studio, music | 130–500 / 30 s | Launches |
| H8 `device-flythrough` | A 3D laptop or phone shows the real UI; the camera flies through | 16:9 | `/3d-jutsu` (free render) + optional Kling or Seedance | 0–115 per try | Launches, site hero |
| H9 `saas-motion` | Marketing Studio motion ad from up to 9 real screenshots | both | `saas_motion` | 90.5 / 15 s | Feature ads |
| H10 `app-phone-ad` | Real app screens on a phone, camera moves | 9:16 | `app_video` | 107 / 15 s | Mobile products |
| H11 `two-host-talk` | Two hosts discuss the task; screen inserts on key lines | both | `intone` with 2 characters | 550–1,250 / 60 s | Thought-leadership series |
| H12 `faq-shorts` | One question per short: H1 at 720p in a batch | 9:16 | Wan 720p | about 85 / 30 s | Support content at scale |
| H13 `dub` | Any video above in a new language | both | `seed_audio_1_5` + `sync_so` when the host is on screen | 30–280 / 60 s | Second markets |
| H14 `concept-explainer` | Faceless drawn explainer of the idea; the product only in the end card | both | `/faceless-video` | 220–250 / min | Top-of-funnel topics |
| H15 `honest-ugc-demo` | AI host, selfie style, shows how it works with real screen cards | 9:16 | `/ugc-video` or `ugc_v2` | 105–250 / 15 s | Paid social; never a fake customer |
| H16 `founder-edit` | The founder's own recording, cut Shorts-style with screen cards | 9:16 | `/katana` or `/shorts` own-recording | 10–40 | When a real person is willing |
| H17 `host-voice` | Any kit format (V1–V10, L1–L8) with the host's generated voice and no face; the take is timed to that voice | both | Wan takes (audio only used), or `seed_audio` lines | `seed_audio`: 0.7 per line (≈ 5 for a short) | A brand voice without a face; cheapest Higgsfield gain |
| H18 `host-pip` | Any kit format plus the host track as a round bubble in a corner for the whole film | both | H1 takes | +0 after H1 | Long walkthroughs where a face keeps attention |
| H19 `host-react` | Kit format; the host appears full frame only at the "result" beat (before → after) and the CTA | 9:16 | 2 Wan takes (≈ 12 s) | ≈ 66 at 1080p | Product with a visible result (`visibleResult` in `pick.mjs`) |
| add-on | Music bed, SFX, thumbnail (`nano_banana_pro`) | — | — | 1–9 | Any kit video |

## 4. Budget rules (no spend cap exists in the MCP, so OMA sets one)

1. Quote every paid call with the estimate tools first and write the quote in the ledger.
2. The budget per run is a hard cap; stop and report at 90 %.
3. The reserve for retakes is at least 15 % of the cap.
4. A retake only for a hard fail: wrong words, a broken face, or the wrong voice. "Could be nicer" is not a reason.
5. Make the expensive part once and reuse it: one take set feeds every shape (H1 + H2).
6. Pay for pixels only where they show (Seedance default):
   - `full` scenes: 720p. 1080p, made as a draft and then finished, only when the run's budget is 400 credits or more.
   - `split` scenes: 720p.
   - `off` scenes: a 480p draft, voice only.
   - Cost for a 45 s short with 12 s full, 17 s split and 14 s off: about 192 + 119 + 42 = 353 cr. All at 720p with off scenes as drafts: about 245 cr.
   - Cost formula: 16 cr/s full + 7 cr/s split + 3 cr/s off, plus about 12 for music, casting and voice.
   - Draft first for full scenes adds 3 cr/s, but then a bad take costs only 18 cr instead of 96. The price to finish a draft is not known yet; write it in the ledger on the first run.

## 5. Run steps (moved from SKILL.md; the kit commands are the same)
Use this tier only when all of these are true:
- The brand has a Higgsfield connection.
- The brand set a credit budget for the run.
- The video is a demo, or the client expects premium quality.
Every other video uses the kit alone. Formats H1–H19, prices and budget rules: sections 3 and 4 above.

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
8. Run `node studio.mjs plans/<id>.json --format host-split|host-studio --look <look> --host hf/<run>`. Then do steps 6–8 of SKILL.md (machine gate, frame check, fix).
   - The "AI presenter" label must show in every frame.
   - The frame check also fails a caption over the mouth, a cut-off head in the host card, and a chip over a full-frame host.
