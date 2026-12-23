# Example: Tallyloop

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Tallyloop is shared expense tracking for small teams: $8 per user a month after a 14-day trial. Its app runs at app.tallyloop.example, with a staging copy at staging.tallyloop.example. The help center has 40 articles and no videos. Support gets the same three questions every week: how to split a bill unevenly, how to export to CSV, and how to invite a teammate. YouTube and the docs repository are connected. The owner added a test account with sample data when the campaign asked for it, before the first start.

## Why this idea
Ideas 26 (docs that rank), 86 (search-first tutorials) and 92 (product walkthrough series). People already ask how to do the tasks, the app works in a browser, and a test account exists.

## Campaign
```yaml
id: tutorials
name: Tutorials
description: Short narrated tutorials of the real Tallyloop app for the tasks people ask about most, each as a YouTube film, a Short and a docs guide, recorded again when the screens change.
orchestrator: tutorials__orchestrator
agents: [tutorials__orchestrator, tutorials__researcher, tutorials__producer, tutorials__writer, tutorials__publisher]
integrations: [youtube, github, google-analytics]
integration_categories: ["video & audio", "developer tools", analytics]
app_login: {url: "https://staging.tallyloop.example", why: "The tutorials record your app."}
goals:
  - Team admins learn the three most-asked tasks from tutorials and start a trial; track signups from tutorial links and the "split unevenly" activation event, with targets after a 4-week baseline.
plans:
  - "Pace: up to 2 tutorials a week, each with a 16:9 film, a 9:16 Short and a docs guide."
  - "Record on staging with the saved test account and its sample data only."
  - "No host tier: the slot says no."
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| orchestrator | one tutorial job card, or the review note | file, web, skills, memory, session_search, kanban, integrations | analytics-and-reporting |
| researcher | new or changed tasks with sources and counts | file, web, browser, skills, memory, kanban | – |
| producer | the files of one job, a re-record, or the screen-check list | file, terminal, browser, skills, memory, kanban, integrations | brand-look, screen-tutorial, motion-explainer |
| writer | titles, descriptions, chapters, captions, the guide | file, skills, memory, kanban | – |
| publisher | each approved publication with its URL | file, web, skills, memory, kanban, integrations | – |

## First job (made-up output)
- **Task:** "Split a bill unevenly" (asked 11 times in 30 days; docs page exists; no video).
- **Pick:** `pick.mjs` measured 5 steps, a 9 s wait for the export, targets 28 px, read text 14 px. Landscape: `step-rail` (the step list helps a 5-step task). Vertical: `vertical-stack` (the split dialog needs the whole width). The wait plays fast in both, under a badge that counts the real seconds (`speed.mjs`).
- **Files:** `split-unevenly.step-rail.mp4` (1:12), `split-unevenly.vertical-stack.mp4` (0:41), each published as a preview at full quality (31 MB and 18 MB); the guide as a pull request with 5 screenshots.
- **Card:** the videos, `qa.py` PASS (−16 LUFS, script match 0.97, 148 wpm), the frame sheet, the title "How to split a bill unevenly in Tallyloop", chapters from the step times.
