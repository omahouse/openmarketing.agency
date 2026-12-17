# Example: Tidewell

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Tidewell is a meeting-notes app for small product teams: it joins Zoom and Google Meet calls and writes the decisions
and action items into Notion or Linear. It has a free plan and a $12 team plan, about 900 weekly active users, an
opted-in product-updates list of 1,840 people, and has never launched on Product Hunt. The maker, Ana Ruiz, lives in
Madrid; her personal Product Hunt account is three years old, has commented twice and has 40 followers. X, LinkedIn
and Instagram are connected, as are YouTube, GitHub (the site's repository), Listmonk and Google Analytics. Product
Hunt MCP is connected in Campaign → Tools.

## Why this play
Idea 109 (Product Hunt launch week). Decision tracking shipped on 2 December and anyone can try it on the free plan.
The account check found an eligible account with little activity. The reach inputs: X (median 24 engagements a post),
LinkedIn (31), Instagram (9), Ana's 40 Product Hunt followers and the opted-in list (1,840, counted at a tenth: 184).
`plan.py` counted 288 engaged people and, at the first launch's assumed share of 0.5, 144 estimated supporters: over
the target of 50, so 2 weeks before launch and 1 after, with Ana's daily picks from day 2.

## Campaign
```yaml
id: product-hunt-launch
name: Product Hunt launch
description: Launch Tidewell's decision tracking on Product Hunt for small product teams, aimed at being featured, with Ana answering every comment in her own words.
orchestrator: product-hunt-launch__orchestrator
agents: [product-hunt-launch__orchestrator, product-hunt-launch__researcher, product-hunt-launch__writer, product-hunt-launch__designer, product-hunt-launch__video-maker, product-hunt-launch__publisher]
integrations: [product-hunt-mcp, x, linkedin, instagram, youtube, github, listmonk, google-analytics]
integration_categories: [analytics, "social media accounts", "developer tools"]
goals:
  - Small product teams try Tidewell's decision tracking on its Product Hunt launch day, about 50 genuine supporters, mostly established Product Hunt members, show up in the first four hours so the launch has its best chance to be featured, and launch visitors start the free plan; track supporters, comments, featuring, visits and signups, with targets after the launch.
plans:
  - "Week 1: account check (eligible, 40 followers), reach (288 engaged, about 144 supporters: 2 weeks before launch), study of 18 past launches in Meetings and Productivity, captures of the decision log with the demo workspace; the page, gallery and film made with the pinned functions, approved, and the launch scheduled for Tuesday 12 January by day 7."
  - "Launch week: countdown posts 7, 3 and 1 day before with a new short, carousel or image each; Ana's daily picks; the badge pull request; the launch email for wave 1; every wave's posts approved and scheduled; ready.py the day before."
  - "Launch day: four waves on X, LinkedIn and Instagram from 12:01 a.m. Pacific (9:01 a.m. in Madrid for wave 1); reply notes within 30 minutes of each read; desk.py every hour; the fallback after four hours if not featured."
  - "Follow-up week: late-comment notes, the results post, review asks, the feedback digest and recap.py."
  - Never ask for upvotes. Ana writes every Product Hunt comment and reply herself, from the notes.
kickoff:
  - {owner: researcher, task: "Check Ana's Product Hunt account and eligibility, walk Tidewell's signup, and gather launch-plan's inputs (median engagements of the last 10 posts on X, LinkedIn and Instagram, the Listmonk list size, Ana's followers, 8 weeks of leaderboards). Read what each account already has and list the comments waiting for an answer."}
  - {owner: orchestrator, task: "Run plan.py on the researcher's inputs: the week plan, the launch day and the waves; write them into the plan and state.yaml and queue week 1."}
  - {owner: designer, task: "Capture the decision log, the Linear issue it creates, setup and pricing with product-capture, using the demo workspace; check each capture for personal data."}
  - {owner: researcher, task: "Study 18 past launches in Meetings and Productivity, and write Ana's first-comment and Forums notes with maker-notes."}
  - {owner: writer, task: "Write Ana's Product Hunt profile kit, then the launch page with launch-page from the study and the captures, then the first build-up posts."}
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| product-hunt-launch__orchestrator | Week plan, day and waves from plan.py; ready.py; next 24 hours queued; desk.py's hourly note | file, web, skills, memory, session_search, kanban, integrations | launch-plan, launch-desk, launch, content-calendar |
| product-hunt-launch__researcher | Account check, reach inputs, past-launch study; Ana's notes kits; launch-page reads | file, web, browser, skills, memory, kanban, integrations | maker-notes, launch, competitor-analysis, viral-reverse-engineering |
| product-hunt-launch__writer | Launch page, posts, launch email, profile kit, badge pull request; replies on the brand's posts | file, web, skills, memory, kanban, integrations | launch-page, social-caption, launch-email, x-post, x-thread, linkedin-post, comment-reply |
| product-hunt-launch__designer | Captures; thumbnail and gallery; a new image or carousel per post | file, terminal, web, browser, skills, memory, kanban | product-capture, ph-gallery, social-visual, linkedin-carousel, design-and-templates, platform-specs-and-validation |
| product-hunt-launch__video-maker | The 42-second film and its 9:16 cut; a short per launch moment | file, terminal, web, skills, memory, kanban | launch-film, short-video, cinetic, openscreen-capture, reels-script |
| product-hunt-launch__publisher | Launch scheduled; posts at their wave; film on YouTube; email sent; badge shipped | file, web, skills, memory, kanban, integrations | scheduling-and-queue, instagram-reels-publishing, platform-specs-and-validation |

## First two weeks
- Day 2: Ana's profile kit on a card (headline, about, links, her own photo) and the first build-in-public post on X,
  with a 20-second short of a decision landing in Linear.
- Day 4: the study found most featured launches in Meetings lead the gallery with the product working, not a logo,
  and keep the film under a minute; `ph-gallery` follows that order. The gates refused one slide whose headline said
  "the fastest notes app" (no item holds it); the writer's claim went back and came out as "decisions filed in Linear".
- Day 7: the page, gallery and film approved, the film on YouTube, `ready.py` stage `schedule` passed, the launch
  scheduled for Tuesday of week 3. The page came to Approvals with the writer's draft of Ana's first comment; she
  rewrote two lines in her own words and approved it.
- Launch day: 61 supporters and 38 comments in the first four hours, featured at 2:10 a.m. Pacific. Ana answered every
  comment from 9 reply-notes cards. `recap.py` measured 21% of engaged people showing up, which replaced the 50%
  assumption in `learnings.md`.
