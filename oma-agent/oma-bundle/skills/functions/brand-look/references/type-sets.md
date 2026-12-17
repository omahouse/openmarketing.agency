# Type sets

Tutorials use one of four type sets, not the brand's own fonts. A brand's display font is made for a web page. At video sizes, in motion and in captions it often reads badly: wide or quirky shapes, thin strokes, numbers that look alike. The set changes only the fonts. Colours, logo and backdrop stay the brand's.

Use the brand's own fonts only when the owner asked for them in so many words, in chat or in the campaign. Then set `"set": "brand"` and write in `why` what the owner said and where. The font files must be in the brand folder, with a license for commercial use. If they are not, tell the owner and use a set.

## The sets

| Set | Use it for | Titles | Captions | UI text | URLs, keys, code |
|---|---|---|---|---|---|
| `clean` (default) | B2B SaaS, productivity, docs and help-centre films, settings and admin walkthroughs, and any brand you are not sure about | Inter Tight 800 | Inter Tight 800 | Inter 600 | JetBrains Mono |
| `friendly` | Consumer, creator, education and health apps; onboarding for people who are not technical; a casual, warm brand voice; Shorts-first channels | Plus Jakarta Sans 800 | Plus Jakarta Sans 800 | Plus Jakarta Sans 600 | JetBrains Mono |
| `technical` | Developer tools, APIs, CLIs, infrastructure, data and AI-model tools; screens with code, terminals, config or keys | Geist 800 | Geist 800 | Geist 600 | Geist Mono |
| `editorial` | Finance, legal, research, publishing and premium brands; story-led launch films | Source Serif 4 700 | Inter Tight 800 | Inter 600 | JetBrains Mono |

- Titles: the intro title, the step-rail title, the end card, the carousel headings and the logo set as text.
- Captions: the kinetic and big captions. Pill captions (a sentence on a dark pill) use the UI font at 700.
- UI text: the step chip, the step list, the kicker, badges and links.
- URLs, keys, code: the URL bar, the speed counter, keys, code and typed values.

All fonts are OFL and install with the kit (`@fontsource-variable/*`), so a render needs no download.

## Pick the set (in this order)
1. The owner named fonts: `brand`.
2. The buyers are developers, or the screens show code, terminals or keys: `technical`.
3. Finance, legal, research, publishing, a premium brand, or a story-led launch: `editorial`.
4. A consumer, creator, education or health app, or a casual brand voice: `friendly`.
5. Anything else, or two sets fit: `clean`.

One set per brand. Every video and every motion film uses it, so a channel looks like one series. Change it only when the owner asks; the old videos then do not match.

## In a video
- Never mix sets. Never use a font outside the set.
- Serif only for titles. Captions and UI text are always sans.
- Never set video text lighter than 500.

## In look.json
`"type": { "set": "clean", "why": "AI presentation app for teams, not developers; the owner named no fonts" }`. Keep `fonts` as a record of the brand's own fonts; the kit uses them only with `brand`.

Check the choice: `node fonts.mjs show looks/<brand>` names the font of each role. `node fonts.mjs specimen looks/<brand> scratch/type.html` makes a page that shows the set at video sizes.

## Made-up examples
- Tallyloop, expense tracking for small teams: `clean`.
- Pgshelf, managed Postgres: `technical`.
- Nestegg, a budgeting app for families: `friendly`.
- Ardent Wealth, a private wealth manager: `editorial`.
- Inkwell, whose owner wrote "use our Fraunces font in the videos": `brand`, with that sentence in `why`.
