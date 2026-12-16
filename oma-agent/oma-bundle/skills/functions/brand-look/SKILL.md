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
`out_dir/look.json` with: `brand`, `site`, `mode` (light|dark, from what the brand uses most), `palette` (ground, surface, ink, ink_strong, primary, brand, accent, gradient[2], dark_ground, border), `fonts.display` and `fonts.body` (family, file, weight), `logo` (on_light, on_dark, mark_on_dark), `backgrounds` (1–3 brand images or textures), `eyebrow` style, `voice` (one fixed voice per brand: `engine` elevenlabs, `via` composio or the brand's own connection, `voice_id`, `model`, `seed`, `wpm` about 155, and a `fallback` with the Kokoro `voice` and `speed`), `say` (written → spoken for the brand and product names), `cta` (text, url), `source` (which files each value came from). Copy every file named into `out_dir`.

## Rules
- Take values only from the brand files. If a role is missing, derive it from the nearest role and say so in `source`.
- Font files must be the brand's own files or fonts with a license that allows commercial use.
- Check contrast: ink on ground and white on primary must be at least 4.5:1; if not, pick the next palette pair and note it.
- Do not invent a logo. If the files have none, use the brand name set in the display font.

## Made-up example
`{ "brand": "Inkwell", "mode": "dark", "palette": { "ground": "#0E0F13", "primary": "#F5B83D", … }, "fonts": { "display": { "family": "Fraunces", "file": "fraunces.woff2", "weight": 700 }, … }, "voice": { "engine": "elevenlabs", "via": "composio", "voice_id": "<one of the voices the connection offers>", "model": "eleven_multilingual_v2", "seed": 42, "wpm": 155, "fallback": { "engine": "kokoro", "voice": "am_michael", "speed": 0.92 } }, "say": { "Inkwell": "Ink-well" } }`
