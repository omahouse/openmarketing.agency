# Reference plays

Each folder is a play: one or a few ideas from `ideas/catalog.yaml` worked out for a made-up business. Each calls pinned functions from `oma-bundle/skills/functions` (see its `functions.lock.yaml`). `play.yaml` has the team and what it ships, with a `per_run` output for every role; `rules.md` has the craft, definition of done and non-negotiables; `example.md` shows the play running, from the business to the first week. `catalog.yaml` indexes them and `vocab.yaml` holds the shared vocabulary. Platform rules live in `../channels/`.

Plays are only examples. Campaigns start by picking ideas from the catalog for the business in front of them, then use the play that fits as a reference. Never copy an example's business, names or numbers. Plays designed for a business are saved in `oma/plays/<play-id>/` under the default Hermes home, never here.

| Play | Example business | Shows |
|---|---|---|
| `seo-blog-engine` | Rotafox, staff rotas for cafés | One blog job at a time from search data and buyer questions: new articles, fair comparisons, refreshes and title fixes, every fact dated |
| `technical-seo-sweep` | Rotafox, its app, blog and docs on three systems | Every host read the way search engines read it, one issue for each cause, one fix at a time in the site's own code or settings, and a fix counted only when the live page and Google agree |
| `founder-posts` | Rotafox, its founder Ines on LinkedIn and X | The founder's weekly material as posts in their voice, comment replies and a weekly review |
| `buying-intent-listening` | Pingorca, uptime monitoring | Young buyer threads found on Hacker News, Reddit, X and other communities, answered in drafts for approval; OMA posts them where a connection allows it, and the owner posts the rest |
| `tutorials` | Tallyloop, shared expenses for small teams | Narrated tutorials of the real web app for the tasks people ask about: one clean take styled as a YouTube film, a Short, slides and a docs guide, recorded again when the screens change |
| `clips` | Kilnwright, booking for pottery studios, with webinars and a podcast | Long recordings that the brand owns cut into vertical clips: moments with a turn, a view for every camera shot, captions in the speaker's language, real pictures when a name is said, and numbers handed back to the maker of the recording |
| `product-hunt-launch` | Tidewell, a meeting-notes app | A Product Hunt launch as its own campaign, aimed at being featured: a plan sized by the maker's account and reach, the page, gallery and film from real captures, new media in every post, four launch-day waves, and notes the maker answers every comment from |
| `directory-listings` | Quillmark, invoice reminders for freelancers | The product on every free public directory that fits, highest Domain Rating first: one checked copy deck and each directory's form in its own words, a measured image kit, OMA's own accounts, mail and CAPTCHAs, five listings then three a day, and a weekly check that each is live and linking; the owner only approves |
| `product-social` | Hobblestow, waxed canvas bags | What a brand sells on Instagram, YouTube and, when it can be connected, TikTok: Reels, Shorts, TikToks, 16:9 videos, carousels and images. One function for each kind makes the videos (`physical-product-video`, `digital-product-video`, `service-video`) in changing types, from the brand's photos, files, screens and clips and from generated pictures, each compared with the originals before approval, and the mix changed by what people watch and save |

Channel rules were checked on 2026-11-24. Re-check them every quarter.

Maintainers: after editing a bundled play, run `python3 scripts/plays.py validate` and `python3 scripts/plays.py catalog --write` from the skill folder.
