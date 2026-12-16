---
name: short-video
version: 1
contract: 7
description: >-
  Makes one 9:16 launch video for Instagram Reels, YouTube Shorts or TikTok (15 to 30 seconds, H.264,
  under 10 MB, with a cover) from real captures and a few words per beat: the model writes the beats
  (hook first), a program assembles and measures the file. Returns the spec and the video, or missing
  inputs. It does not post or use unlicensed sound.
humanize: false
---

# Launch short video (v1)

Read `references/contract-7.md` first. It defines the input, the spec, the programs and the gates.

Short video is how a launch reaches people beyond the brand's followers, and the platforms decide in the first
seconds. So beat 1 is the hook: words on screen, 3 seconds or less, the problem or the result. Then the product
doing it (real captures and clips), then what to do. Captions are burned in: most people watch without sound.

## Beats

| Field | Rule |
|---|---|
| `kind` | `card` (a capture or the logo with words; slow zoom) or `clip` (a captured clip with a caption band) |
| `capture` | A capture id; `clip` beats need a `"kind": "clip"` capture |
| `focus` | On a `card`: the part of the capture the words are about, `[x, y, w, h]` as fractions of it (for example `[0.55, 0.1, 0.4, 0.6]`). Without it the whole capture is shown, small on a tall card |
| `text` or `headline` + `sub` | The words on screen: 8 words or fewer on a beat |
| `seconds` | Beat 1: 3 or less. The whole video: 15 to 30 |

`audio`: `{"file": null}` for a silent video (platforms don't let apps add their music library when posting, so it
goes out silent), or a file the brand owns or licences, with `license` naming it. Music from the `cinetic` skill's
licensed shortlist is fine.

## Steps

1. Read the input: the post's brief (`platform`, `moment`), the captures manifest, the named items.
2. Write the beats: hook, 2 to 4 product beats, the ask or the day. If no capture shows the point, return `needs_input`.
3. `python3 -I scripts/launch_assets.py assemble SPEC.json OUT/short.mp4`: renders the cards in OMA's Chromium,
   builds each beat with `ffmpeg`, joins them at 30 fps, re-encodes to fit 10 MB when needed, and writes
   `OUT/cover.jpg`.
4. Watch it: `vision_analyze` on the cover and on frames you take with `ffmpeg -ss <t> -frames:v 1`. Words readable,
   nothing private, the hook in the first frame.
5. Gates with `--seen`, then the claim check on the words.

## Running in OMA

Paths are relative to this skill's folder.
- `python3 -I scripts/launch_assets.py assemble SPEC.json OUT/short.mp4`, then
  `python3 -I scripts/launch_assets.py check SPEC.json OUT --input INPUT.json --seen <saves>/assets-seen.json`.
- Claim check: `pack SPEC.json INPUT.json > PACK.json`, a fresh agent with `references/claim-check.md`, then `check` with
  `--claims VERDICT.json`.
- Publish `short.mp4` with `cover.jpg` as a campaign preview and save the post with one `video` media item and one
  `image` media item with `role: cover` for `cover.jpg` (Instagram and YouTube show it; leave it out elsewhere; the
  social publishing guide's Reels steps). After approval, record it with `seen ... --used-in <publication id>`.
