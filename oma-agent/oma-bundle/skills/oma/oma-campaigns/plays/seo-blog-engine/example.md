# Example: Rotafox

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Rotafox makes staff rotas for small cafés from the till data: £29 a month for each café after a 14-day trial. Its founder, Ines Duarte, ran a café for six years. The blog runs on OMA's WordPress app, and Search Console and GA4 are connected. The blog has 6 articles, all from last year, and no comparison pages. Café owners on sales calls name Shiftly and Clockwise as the tools they use now.

## Why this idea
Ideas 8 (SEO blog engine), 11, 15 and 18. Buyers search for alternatives to the tools they know, and Ines has first-hand material: how Rotafox builds a rota from till data, and what owners said when they moved.

## Campaign
```yaml
id: seo-blog-engine
name: Blog
description: Articles that café owners find when they search for a rota tool, picked one at a time from Search Console and sales calls, written from Rotafox's own docs and posts, Ines's answers and dated competitor facts, and kept true when prices change.
orchestrator: seo-blog-engine__orchestrator
agents: [seo-blog-engine__orchestrator, seo-blog-engine__researcher, seo-blog-engine__writer, seo-blog-engine__publisher]
integrations: [wordpress, google-search-console, google-analytics]
integration_categories: ["website builders", "seo & ai visibility", analytics]
goals:
  - Café owners find Rotafox through non-brand search and start a 14-day trial; track non-brand clicks and trials that start on blog pages, with targets after a 4-week baseline.
plans:
  - "Pace: up to 2 new pages a week, up to 2 comparison pages a month, refreshes when a fact changes or a page loses clicks; one job in progress."
  - "OMA looks for each fact first; Monday: up to 3 questions to Ines, only for facts it could not find."
  - Every competitor price comes from the competitor's own pricing page, with the date it was read.
  - "Brand terms: rotafox, rota fox, rotafx."
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| seo-blog-engine__orchestrator | The next job from topic-pick as one card, or the review with its verdicts | file, web, skills, memory, session_search, kanban, integrations | topic-pick, analytics-and-reporting |
| seo-blog-engine__researcher | Dated items from competitor pages; the weekly re-read | file, web, browser, skills, memory, kanban | competitors |
| seo-blog-engine__writer | The article or the refresh from its pinned function, gated and claim-checked | file, skills, memory, kanban | article-write, article-refresh |
| seo-blog-engine__publisher | Approved pages published or updated, read back, URLs recorded | file, web, skills, memory, kanban, integrations | schema, seo-page |

## First two weeks
- Kickoff: the site record lists the 6 articles; the baseline holds 3 months of Search Console rows. The researcher saves Shiftly's and Clockwise's pricing pages as items, dated, and 9 items from Rotafox's docs, changelog and Ines's posts. The author, the voice samples and the brand terms come from the blog, with no question to Ines.
- topic-pick, day 1: new `vs` page "rotafox vs shiftly" (3 sales-call notes name Shiftly; usable items for both products; Ines's note on till data). Skipped: "what is a rota" (a broad question with no buyer behind it), "clockwise vs shiftly" (two other products), and 20 town pages from an old agency note.
- The vs page needed 3 facts. OMA found 2: the rota steps and a screenshot, both in Rotafox's docs. The third was in no source, so Ines got one question on Monday: "How many cafés moved from Shiftly last quarter?" Ines answered in one line.
- The writer's first output failed one gate (a "Pick Shiftly if" reason with only one side held). The retry passed the gates and the claim check. Ines approved it on day 3, and it went live with its URL and schema recorded.
- topic-pick, day 3: new how-to "how to plan café staff for the morning rush", from the steps in Rotafox's docs and Ines's post about morning shifts.
- Week 2: the item watch found that Shiftly's Starter price rose from $3 to $4. topic-pick picked a refresh of the vs page before any new page. article-refresh changed the price table, the cost sums and one comparison that flipped, and the changelog line said so. The page's URL stayed the same.
- Day 14: both new pages indexed. The weekly review: too early for verdicts; the gap list says the signup form has no "How did you hear about us?" question.
