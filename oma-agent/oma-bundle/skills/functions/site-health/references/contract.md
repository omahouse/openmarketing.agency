# Site health: files

All files of a campaign are in one folder: `SITE.json`, `HOSTS.json`, `ISSUES.json`, and `snapshots/<date>-<mode>.json`.

## SITE.json (you write it)
```json
{
  "main": "www.rotafox.com",
  "hosts": [
    {"host": "docs.rotafox.com", "role": "docs"},
    {"host": "rotafox.com", "role": "redirect"},
    {"host": "rotafox-web.vercel.app", "role": "copy", "note": "Vercel's production address", "paths": ["https://www.rotafox.com/pricing"]}
  ],
  "key_pages": [{"url": "https://www.rotafox.com/pricing", "why": "pricing"}],
  "sitemaps": ["https://www.rotafox.com/sitemap.xml"],
  "accepted": [{"check": "ai-search-blocked", "scope": "www.rotafox.com PerplexityBot", "reason": "The owner's choice, 3 March 2026"},
               {"check": "text-not-in-html", "page": "https://www.rotafox.com/status", "reason": "Short in the browser too"}],
  "limits": {"max_urls": 600, "watch_urls": 80, "max_links": 800, "inspect_sample": 50},
  "bot_test": true
}
```
- `role`: `main`, `app`, `blog` and `docs` serve pages for search. `redirect` only sends visitors on. `copy` shows the same pages and must not be in search. `closed` asks for a password. `other` is anything else, such as an API.
- `paths` of a copy: pages of the main site that the copy also has. Leave it out and the script uses the sitemap.
- `sitemaps`: only those that robots.txt does not name.
- `accepted`: `scope` accepts the whole issue, `page` accepts one page and keeps the issue open for all others. Use `page` when only that page is right as it is.
- `inspect_sample`: how many pages `inspect-list` adds to the key pages and the pages that wait for Google: 4 or 5 of each kind of page. Google answers 2,000 a day for one property.
- `max_links`: how many internal links a full crawl tests besides the pages it reads. `facts.links` in the snapshot says how many there were.
- `bot_test`: requests with the names of search and AI bots. Only for a site that the owner runs.

## ROWS.json for `--search` and `--inspect`
```json
[{"page": "https://www.rotafox.com/pricing", "clicks": 120, "impressions": 2400}]
[{"url": "https://www.rotafox.com/pricing", "verdict": "PASS", "coverageState": "Submitted and indexed", "userCanonical": "…", "googleCanonical": "…", "lastCrawlTime": "2026-03-02T09:10:00Z"}]
```

## ISSUES.json (the script writes it)
Each issue: `id` (`<check>:<scope>`), `priority` (`P0` alert at once, `P1` weekly list, `digest`), `what`, `count` of `checked` pages, `kinds` (how many of each page kind), `examples`, `rank`, `route` (who can fix it: `code`, `cms`, `cms-or-code`, `hosting`, `content`, `decision`, `cause`), `state`, `first_seen`, `last_seen`, `times_back`, `history`.

In `examples`, `clicks_before` is the visits that a page had when it was found, when it has fewer now: a page that left search has no visits, and that is not a fix. `seen_on` names the pages that link to an address, or that compete with it, so that a crawl can read them again. `empty_for` names the AI bots that get no text when another one does.

The count is of the pages that were read. When `checked` is smaller than the number of pages of that kind, say "78 of the 209 pages read".

## Commands
```
site_health.py discover SITE.json --out HOSTS.json
site_health.py crawl SITE.json --mode watch|full --out snapshots/2026-03-02-full.json --issues ISSUES.json [--search ROWS.json] [--inspect ROWS.json]
site_health.py inspect-list SITE.json --issues ISSUES.json
site_health.py merge snapshots/2026-03-02-full.json ISSUES.json
site_health.py report ISSUES.json [--json]
site_health.py show snapshots/2026-03-02-full.json
site_health.py show ISSUES.json "canonical-redirects:www.rotafox.com"
site_health.py check SITE.json ISSUES.json "canonical-redirects:www.rotafox.com"
site_health.py mark ISSUES.json "canonical-redirects:www.rotafox.com" proposed --note "pull request 41"
```
`settled` in a snapshot lists the open issues that the crawl tested again with all the answers it needs. `merge` closes only those, and only when the crawl did not find them. `unproven` lists the pages of the other issues that gave no full answer. They stay on their issue, and the pages that are proven good leave it, so `count` can get smaller before the issue closes. A refusal (401 or 403) is a full answer only when search engines are refused too: a firewall can refuse only this script. With `bot_test` off nobody can see that, so a 403 is no answer, and only a 401 (a login) is one.

`check` ends with code 0 when the issue is gone and 1 when it is still there.
