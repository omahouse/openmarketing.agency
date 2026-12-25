# Example: Rotafox

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Rotafox makes staff rotas for small cafés from the till data: £29 a month for each café after a 14-day trial. Its founder, Ines, ran a café for six years before she built it. She has 2,400 followers on LinkedIn and 1,800 on X (no X subscription). Café owners read LinkedIn in the evening and follow other founders on X. Rotafox ships something most weeks and has 112 cafés on paid plans.

## Why this idea
Ideas 51 (founder daily posts), 43 (build in public) and 52 (document carousels). Ines has first-hand material every week: what shipped, rota numbers from the product, and calls with café owners. A company page with no person behind it would get few readers.

## Campaign
```yaml
id: founder-posts
name: Founder posts
description: Ines's posts on LinkedIn and X, made from her weekly intake and Rotafox's product data, approved by Ines and published through the connected accounts.
orchestrator: founder-posts__orchestrator
agents: [founder-posts__orchestrator, founder-posts__writer, founder-posts__designer, founder-posts__publisher]
integrations: [linkedin, x, google-analytics]
integration_categories: [analytics, "social media accounts"]
goals:
  - Café owners know Ines and Rotafox from her posts on LinkedIn and X and start a 14-day trial; track each post's ratio to Ines's median, comments, saves and profile-link trials, with targets after four weeks.
plans:
  - "Standard tier: LinkedIn on Tuesday, Wednesday and Thursday at 19:00 UK time; X on weekdays at 08:30 (and 13:00 on launch days); one thread and one carousel every two weeks."
  - "Monday: the four intake questions to Ines (voice note); every day: a few minutes to approve the next day's posts."
  - Every number comes from the Rotafox admin or billing export, with Ines's yes to publish it.
  - The company page posts only launches and features.
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| founder-posts__orchestrator | The next 3 days' posts reserved and the next day's planned (account, function, job, angle, material, time), or the review with each post's ratio to the median | file, web, skills, memory, session_search, kanban, integrations | content-pillars, content-calendar, analytics-and-reporting, voice-builder |
| founder-posts__writer | Each post saved as a publication from its function, with the second draft attached | file, web, skills, memory, kanban | x-post, x-thread, linkedin-post, humanizer |
| founder-posts__designer | The carousel PDF, and the screenshots or clips for launch and feature posts | file, web, skills, memory, kanban | linkedin-carousel, design-and-templates |
| founder-posts__publisher | Approved posts delivered at their time, URLs recorded | file, web, skills, memory, kanban, integrations | scheduling-and-queue, platform-specs-and-validation |

## First week
- Intake: shift swaps shipped; the median time to build a rota is 4 minutes (Ines said yes to publish); Joel's 6am call last October; Ines's opinion that free plans cost more than they bring.
- LinkedIn: Tuesday, the story of Joel's call (`story`, `event-first`); Wednesday, the free-plan lesson (`lesson`, `claim-and-receipt`); Thursday, the 4-minute rota (`numbers`, `then-vs-now`).
- X: Monday, the shift-swap feature with a 10-second clip (`feature`, `long-asked-fix`); Tuesday, the 4-minute number (`numbers`, `then-vs-now`, written again for X); Wednesday, the free-plan claim; Thursday, a setup tip (`how-to`, `one-setting`); Friday, a short form of Joel's story.
- Ines approved eight posts and changed two lines. The writer had both changes before the next draft, and the Monday review kept the one that came back as a line in `voice.md`.
