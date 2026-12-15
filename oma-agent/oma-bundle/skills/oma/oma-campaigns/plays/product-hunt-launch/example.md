# Example: Tidewell

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Tidewell is a meeting-notes app for small product teams: it joins Zoom and Google Meet calls and writes the decisions and action items into Notion or Linear. It has a free plan and a $12 team plan, about 900 weekly active users, and has never launched on Product Hunt. The maker, Ana Ruiz, has a personal Product Hunt account that is three years old but has commented only twice and has 40 followers. X, LinkedIn and Instagram are connected, as are YouTube, GitHub (the site's repository) and Google Analytics. Product Hunt MCP is connected in Campaign → Tools.

## Why this idea
Idea 109 (Product Hunt launch week). Decision tracking shipped last week and anyone can try it on the free plan. The account check found an eligible account with little activity. The reach estimate added X (median 24 engagements a post), LinkedIn (31), Instagram (9) and Ana's 40 followers: about 104 engaged people, so about 52 estimated supporters. That puts the plan at 2 weeks before launch and 1 after, with Ana's daily Product Hunt habit starting on day 2.

## Campaign
```yaml
id: product-hunt
name: Product Hunt launch
description: Launch Tidewell's decision tracking on Product Hunt for small product teams, with Ana answering every comment.
orchestrator: product-hunt__orchestrator
agents: [product-hunt__orchestrator, product-hunt__researcher, product-hunt__launch-writer, product-hunt__designer, product-hunt__publisher]
integrations: [product-hunt-mcp, x, linkedin, instagram, youtube, github, google-analytics]
integration_categories: [analytics, "social media accounts", "developer tools"]
goals:
  - Small product teams try Tidewell's decision tracking on its Product Hunt launch day, about 50 genuine supporters show up in the first four hours, and launch visitors start the free plan; track supporters, comments, featuring, visits and signups, with targets after the launch.
plans:
  - "Week 1: account check (eligible, 40 followers), reach estimate (about 52 supporters, so 2 weeks before launch), study of 18 past launches in Meetings and Productivity, launch day Tuesday in week 3; the page, gallery and film approved and scheduled by day 7."
  - "Launch week: countdown posts 7, 3 and 1 day before with a new Reel, carousel or image each; Ana's daily picks; the badge and banner pull request; every wave's posts approved and scheduled."
  - "Launch day: four waves on X, LinkedIn and Instagram from 12:01 a.m. Pacific (1:01 p.m. Ana's time in Madrid is wave 1); reply notes every 30 minutes; the fallback after four hours if not featured."
  - "Follow-up week: late-comment notes, the results post, review asks, the feedback digest and the recap."
  - Never ask for upvotes. Ana writes every Product Hunt comment and reply herself, from the notes.
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| product-hunt__orchestrator | Week plan, launch day and readiness checklist; next 24 hours of posts queued; hourly launch-day numbers | file, web, skills, memory, session_search, kanban, integrations | launch, campaign-and-launch-planning, social-strategy, content-calendar, analytics |
| product-hunt__researcher | Account check, reach estimate, past-launch study, day comparison; daily picks; reply notes per launch-page read | file, web, browser, skills, memory, kanban, integrations | launch, competitor-analysis, audience-research, social-media-analytics, viral-reverse-engineering, community-management |
| product-hunt__launch-writer | Launch draft, posts with their media, badge pull request, notes kits for Ana | file, web, skills, memory, kanban | launch, copywriting, writing-style-and-tone, hook-writer, caption-writer, thread-writer, linkedin-post-writer, voice-builder, humanizer |
| product-hunt__designer | Thumbnail and gallery, the 45-second film and its 9:16 cut, a Reel, carousel or image per post | file, terminal, web, browser, skills, memory, kanban, integrations | design-and-templates, platform-specs-and-validation, thumbnail-design, carousel-writer, quote-cards-and-text-graphics, image-prompt, ai-image-editing, reels-script, cinetic, ai-video |
| product-hunt__publisher | Launch scheduled; posts delivered at their wave; film on YouTube; badge shipped | file, web, skills, memory, kanban, integrations | scheduling-and-queue, instagram-reels-publishing, platform-specs-and-validation |

## First two weeks
- Day 2: Ana's profile kit on a card (headline, about, links, her own photo) and the first build-in-public post on X with a 20-second Reel of decision tracking.
- Day 4: the study found most featured launches in Meetings lead the gallery with the product working, not a logo, and keep the film under a minute; the gallery follows that order.
- Day 7: the page, gallery and film approved, the film on YouTube, the launch scheduled for Tuesday of week 3. Ana sent her first comment on the card; it went into the draft unchanged.
- Launch day: 61 supporters and 38 comments in the first four hours, featured at 2:10 a.m. Pacific. Ana answered every comment from 9 reply-notes cards; the recap measured 41% of engaged people showing up, which replaced the 50% assumption in `learnings.md`.
