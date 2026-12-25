# Example: Tidewell

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Tidewell is a meeting-notes app for small product teams: it joins Zoom and Google Meet calls and writes the decisions
and action items into Notion or Linear. It has a free plan and a $12 team plan, about 900 weekly active users, an
opted-in product-updates list of 1,840 people, and has never launched on Product Hunt. The maker, Ana Ruiz, lives in
Madrid; her personal Product Hunt account is three years old, has commented twice and has 40 followers. GitHub (the
site's repository), Listmonk, Google Analytics and Tidewell's YouTube channel are connected, and Product Hunt MCP in
Campaign → Tools. Tidewell's X, LinkedIn and Instagram belong to its own social campaign, `tidewell-social`, which
already posts there.

## Why this play
Idea 109 (Product Hunt launch week). Decision tracking shipped on 2 December and anyone can try it on the free plan.
The account check found an eligible account with little activity. The reach inputs: X (median 24 engagements a post),
LinkedIn (31) and Instagram (9) from tidewell-social's answer to the first ask, Ana's 40 Product Hunt followers and
the opted-in list (1,840, counted at a tenth: 184).
`plan.py` counted 288 engaged people and, at the first launch's assumed share of 0.5, 144 estimated supporters: over
the target of 50, so 2 weeks before launch and 1 after, with Ana's daily picks from day 2.

## Campaign
```yaml
id: product-hunt-launch
name: Product Hunt launch
description: Launch Tidewell's decision tracking on Product Hunt for small product teams, aimed at being featured, with Ana answering every comment in her own words.
orchestrator: product-hunt-launch__orchestrator
agents: [product-hunt-launch__orchestrator, product-hunt-launch__researcher, product-hunt-launch__writer, product-hunt-launch__designer, product-hunt-launch__video-maker, product-hunt-launch__publisher]
integrations: [product-hunt-mcp, youtube, github, listmonk, google-analytics]
integration_categories: [analytics, "developer tools"]
goals:
  - Small product teams try Tidewell's decision tracking on its Product Hunt launch day, about 50 genuine supporters, mostly established Product Hunt members, show up in the first four hours so the launch has its best chance to be featured, and launch visitors start the free plan; track supporters, comments, featuring, visits and signups, with targets after the launch.
plans:
  - "Week 1: account check (eligible, 40 followers), reach (288 engaged, about 144 supporters: 2 weeks before launch), study of 18 past launches in Meetings and Productivity, captures of the decision log with the demo workspace; the page with Ana's drafted first comment, the gallery and the film made with the pinned functions; the film approved and uploaded to Tidewell's YouTube channel, and its link in the page; the page approved; the launch scheduled for Tuesday 12 January by day 8, then tidewell-social asked for its launch-day posts at the waves."
  - "Launch week: Ana's daily picks; the badge pull request; the launch email for wave 1; the Forums kit; tidewell-social's launch-day posts confirmed; ready.py the day before."
  - "Launch day: the launch at 12:01 a.m. Pacific (9:01 a.m. in Madrid); reply notes within 30 minutes of each read; desk.py every hour; what the comments teach shared with tidewell-social by wave 3; the fallback after four hours if not featured."
  - "Follow-up week: late-comment notes, review asks, the feedback digest, the results shared with tidewell-social, and recap.py."
  - Never ask for upvotes. Ana edits and approves her first comment and writes every reply herself, from the notes.
kickoff:
  - {owner: researcher, task: "Check Ana's Product Hunt account and eligibility, walk Tidewell's signup, and gather launch-plan's inputs (the Listmonk list size, Ana's followers, 8 weeks of leaderboards; the social accounts' reach comes from tidewell-social)."}
  - {owner: orchestrator, task: "Find the running social campaigns (tidewell-social: X, LinkedIn and Instagram connected) and send it the first ask: the launch day and times, what's coming, its accounts' median engagements, and whether it will post. Run plan.py on the inputs: the week plan, the launch day and the waves; save them into the plan with plan-save and queue week 1."}
  - {owner: designer, task: "Capture the decision log, the Linear issue it creates, setup and pricing with product-capture, using the demo workspace; check each capture for personal data."}
  - {owner: researcher, task: "Study 18 past launches in Meetings and Productivity, and write Ana's first-comment and Forums notes with maker-notes."}
  - {owner: writer, task: "Write Ana's Product Hunt profile kit, whose card asks if she can answer comments for the first four hours of the plan's launch day, then the launch page with launch-page from the study and the captures, with her first comment drafted for her to edit and the plan's day as launch_date. Read Tidewell's YouTube channel for the film's upload, and put what it still needs from Ana into the kit."}
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| product-hunt-launch__orchestrator | Week plan, day and waves from plan.py; ready.py; next 24 hours queued; the hand-off to tidewell-social; desk.py's hourly note | file, web, skills, memory, session_search, kanban, integrations | launch-plan, launch-desk, launch, oma-campaign-comms |
| product-hunt-launch__researcher | Account check, reach inputs, past-launch study; Ana's notes kits; launch-page reads | file, web, browser, skills, memory, kanban, integrations | maker-notes, launch, competitor-analysis |
| product-hunt-launch__writer | Launch page with the drafted first comment, the film's YouTube upload, launch email, profile kit, Forums kit, badge pull request | file, web, skills, memory, kanban, integrations | launch-page, launch-email |
| product-hunt-launch__designer | Captures; thumbnail and gallery | file, terminal, web, browser, vision, skills, memory, kanban | product-capture, ph-gallery, design-and-templates, platform-specs-and-validation |
| product-hunt-launch__video-maker | The 41-second film, its cover and 9:16 cut: a `run`, one sentence said in a meeting followed until the button ships | file, terminal, web, vision, skills, memory, kanban | launch-film, cinetic, openscreen-capture |
| product-hunt-launch__publisher | Film on YouTube; launch scheduled; email sent; badge shipped | file, web, skills, memory, kanban, integrations | scheduling-and-queue |

## First two weeks
- Day 2: Ana's profile kit on a card (headline, about, links, her own photo, and the logo and images to download),
  with one question: can she answer comments from 9:01 to 13:01 in Madrid on Tuesday 12 January? She said yes, and the
  orchestrator saved it in the plan. The kit had one more item: Tidewell's YouTube channel wasn't verified by phone, so
  Ana verified it, and the film could have its own cover.
  The orchestrator found `tidewell-social` running, with X, LinkedIn and Instagram connected, and sent it
  the first ask; its team lead replied with its accounts' engagement and moved a planned Instagram carousel so
  launch week isn't crowded.
- Day 4: the study found most featured launches in Meetings lead the gallery with the product working, not a logo,
  and keep the film under a minute; `ph-gallery` follows that order. The gates refused one slide whose headline said
  "the fastest notes app" (no item holds it); the writer's claim went back and came out as "decisions filed in Linear".
- Day 6: the film. The video maker passed over a tour of the app: one sentence, "let's ship the export button on Friday",
  opens it out loud and becomes the decision, the issue, the message and the shipped button, in Tidewell's own deep
  green. It passed the gates and the claim check. The writer saved its YouTube upload the same day: "Tidewell: Meeting
  notes that turn decisions into Linear issues", the page's own description, the link and the music's credit, with the
  decision landing in Linear as the cover.
- Day 7: the page has its gallery and `launch_date` 2027-01-12, and waits as a draft for the film's link. OMA asked Ana
  whether she likes the film; she played it in Approvals and said yes. The publisher uploaded it, set the cover and read
  it back: public, embeddable. OMA put its link into the page, which came to Approvals by itself.
- Day 8: Ana rewrote two lines of the first comment in her own words and approved the page.
  `ready.py` stage `schedule` passed, and the launch was scheduled for Tuesday of week 3. The orchestrator then sent
  tidewell-social the launch-day ask (the day, the waves in Pacific, UTC and Madrid time, the link, the media); it
  replied with an X thread and a LinkedIn post at wave 1 and an Instagram Reel of the 9:16 cut at wave 2.
- Launch day: 61 supporters and 38 comments in the first four hours, featured at 2:10 a.m. Pacific. Ana answered every
  comment from 9 reply-notes cards. `recap.py` measured 21% of engaged people showing up, which replaced the 50%
  assumption in `learnings.md`.
