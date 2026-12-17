---
name: brand-look
version: 1
description: Turn a brand's OMA files (config.yaml, design/DESIGN.md, fonts, logos, backgrounds) into one look.json that every video format reads, so each brand's videos look like that brand and not like a template.
---

# brand-look

## Input
- `brand_dir`: the OMA brand folder `oma/brand/` (`config.yaml`, `design/DESIGN.md`, `design/assets.md` and the files it lists: fonts, logos, backgrounds, screenshots).
- `out_dir`: where to write `look.json` and copies of the files it names: `looks/<brand>/` in the tutorial kit's work folder (see the `screen-tutorial` skill, Setup).

## Output
`out_dir/look.json` with: `brand`, `site`, `mode` (light|dark, from what the brand uses most), `palette` (ground, surface, ink, ink_strong, primary, brand, accent, gradient[2], dark_ground, border), `type` (the type set and why: [type sets](references/type-sets.md)), `fonts.display` and `fonts.body` (the brand's own fonts, family, file, weight: a record; the kit uses them only when `type.set` is `brand`), `logo` (on_light, on_dark, mark_on_dark), `backgrounds` (1–3 brand images or textures), `eyebrow` style, `voice` (one voice per brand, picked as in [pick the voice](references/voice.md): `engine`, `via`, `voice_id`, `model`, `seed`, `wpm` about 155, `why`, and a `fallback` from the local engine), `say` (written → spoken for the brand and product names), `cta` (text, url), `source` (which files each value came from). Copy every file named into `out_dir`.

## Rules
- Take colours, logos and backgrounds only from the brand files. If a role is missing, derive it from the nearest role and say so in `source`.
- Fonts: pick a [type set](references/type-sets.md). Use the brand's own fonts only when the owner asked for them in so many words; their files must allow commercial use.
- Voice: read the voice descriptions, then check samples, as in [pick the voice](references/voice.md). Never keep a voice only because it comes first in a list.
- Check contrast: ink on ground and white on primary must be at least 4.5:1; if not, pick the next palette pair and note it.
- Do not invent a logo. If the files have none, use the brand name set in the display font.

## Made-up example
`{ "brand": "Inkwell", "mode": "dark", "palette": { "ground": "#0E0F13", "primary": "#F5B83D", … }, "type": { "set": "editorial", "why": "a newsletter tool with a literary brand voice; the owner named no fonts" }, "fonts": { "display": { "family": "Fraunces", "file": "fraunces.woff2", "weight": 700 }, … }, "voice": { "engine": "elevenlabs", "via": "composio", "voice_id": "<the voice that won the sample check>", "model": "eleven_multilingual_v2", "seed": 42, "wpm": 155, "why": "British, made for e-learning, clear and warm; test line match 1.0, 158 wpm", "fallback": { "engine": "kokoro", "voice": "bf_emma", "speed": 0.92, "why": "same gender and accent, best grade" } }, "say": { "Inkwell": "Ink-well" } }`
