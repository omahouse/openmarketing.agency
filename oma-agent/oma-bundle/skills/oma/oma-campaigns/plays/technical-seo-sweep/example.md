# Example: Rotafox

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Rotafox makes staff rotas for small cafés, £29 a month for each café. The app and the pricing page are a Next.js site on Vercel. The blog is WordPress at `www.rotafox.com/blog`, which the app loads from a hosting company. The docs are on `docs.rotafox.com`. GitHub and Search Console are connected. The hosting company is not.

## Why this idea
Idea 21. Three systems serve one site, the blog campaign publishes twice a week, and nobody looks at what search engines get.

## Campaign
```yaml
id: technical-seo
name: Site health
description: Café owners find every Rotafox page that matters in search, at one address, with faults found the next day and fixed in the site's own code.
orchestrator: technical-seo__orchestrator
agents: [technical-seo__orchestrator, technical-seo__auditor, technical-seo__engineer, technical-seo__publisher]
integrations: [github, google-search-console, wordpress, vercel]
integration_categories: ["developer tools", "seo & ai visibility", "website builders"]
goals:
  - Café owners and the search tools they use reach every Rotafox page that leads to a 14-day trial, at one address; track open urgent faults (goal none) and fixes that Google confirmed.
plans:
  - "Daily watch of the key pages, robots.txt, the sitemaps and the copies; full crawl on Mondays; one fix at a time."
  - "Key pages: home, /pricing, /signup, /features/till-import, /blog, docs.rotafox.com."
  - "Fixes: pull requests to rotafox/web; WordPress settings through the connected tool; exact steps for the hosting panel."
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| technical-seo__orchestrator | The next fix as one card, or the review with the counts by state | file, web, skills, memory, session_search, kanban, integrations | site-health, seo-google |
| technical-seo__auditor | The issue list after a watch or a crawl, with proven causes; pass or fail of a fix | file, terminal, web, skills, memory, kanban, integrations | site-health, seo-google, seo-technical |
| technical-seo__engineer | One fix with its proof, undo and test, saved for approval | file, terminal, web, skills, memory, kanban, integrations | site-fix, seo-technical, schema |
| technical-seo__publisher | Approved fixes applied, old values saved, the live result read back | file, web, skills, memory, kanban, integrations | seo-technical |

## First two weeks
- Day 1, site record: `discover` finds the docs host and says that a hosting company serves `/blog`. The address in the WordPress connection is `rotafox-7731.example-host.com`. It shows the same 64 articles, open to search engines. Role: `copy`.
- Day 1, first crawl: 142 pages read, 5 issues. One P0, the copy. The top P1: 64 of 142 pages name an address with a last slash that redirects, and the sitemap lists the same addresses. One cause: WordPress adds the slash, the app removes it.
- Day 1, the note to the owner, Ines: "A full copy of your blog is open on your hosting company's address, so Bing and AI search can show it in place of rotafox.com. The fix is ready below. Four smaller faults are in the list. Connect the hosting panel and I can make such changes myself."
- Day 1, fix 1, owner's steps: four lines for `.htaccess` that send visitors of the hosting address to the real page. They name only that host, and leave `/wp-json` open, because the blog's connection uses it. Ines pastes them and answers "Done". `check` passes, three real articles open, and the connection works.
- Day 2, fix 2: a small filter in the SEO plugin, for the blog's canonicals and sitemap only. It takes off the last slash, so both name the address that opens. No WordPress address setting changes, because the app loads the pages from WordPress. Ines answers "Do it". 64 pages and the sitemap pass.
- Day 4: two articles about the Monday rota have the same heading. That is a content issue: the team lead shares it with the blog campaign, with the visits of both. Content rewrites the stronger one and asks for a redirect of the other, which becomes fix 3.
- Day 9: the watch finds `noindex` on `/pricing`. A release took the staging value along. The alert goes out with the pull request. Ines merges it an hour later, before Google reads the page.
- Day 10: Google has read 5 of the 5 inspected articles after fix 2 and picked the declared address. Fix 2 is confirmed.
- Week 4, the proof note: 4 fixes live, 3 confirmed, 1 fault caught before Google saw it. Visits to the blog articles: no change from the address clean-up, as expected.
