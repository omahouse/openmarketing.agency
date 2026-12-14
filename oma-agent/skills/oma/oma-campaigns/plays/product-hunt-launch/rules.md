# Product Hunt Launch: rules

## What good looks like
The product launches on a day the team chose, with a complete page from the moment it is scheduled, and about 50 genuine supporters, mostly established Product Hunt members, try it and comment in the first four hours. Every comment gets a fast, personal answer from the maker. The plan is as short as the maker's account and the brand's reach allow, and short never means skipped work. Product Hunt's rules are in [the channel file](../../channels/product_hunt.md); read it first.

## The week plan
The researcher measures these in the first two days, and the orchestrator sets the plan from them. A shorter plan runs the same work in parallel; it never drops a step.

| Measured | Where | What it changes |
|---|---|---|
| The maker's account: exists, age, real name and photo | `get_my_account`, `get_launch_context` eligibility | Under 7 days old: it ages during week 1, no extra week. No account: the maker opens one on day 1 (the profile kit says how) |
| The maker's activity and followers on Product Hunt | The maker's public profile in Camofox | Low activity: the daily Product Hunt habit starts on day 2. It adds time only through the reach estimate |
| Earlier launches of this product | `get_launch_context` (existing product), `search_launches` | Launched in the last six months with no real update since: no-go, and the review says what update would qualify |
| Reach: people likely to show up in the first four launch hours | Each connected account's median engagements over its last 10 posts, the brand's own community members active in the last 30 days, and the maker's Product Hunt followers | Sets the length, below |
| The product can be tried now; signup works | The researcher walks the signup in Camofox | Broken: fixed first; the launch waits, no weeks are planned around it |
| Existing assets (brand kit, screens, video) | Brand record, site | None: the designer starts on day 2 and still finishes in week 1 |
| Connected tools | Campaign tools | No YouTube: launch without the film, noted once. Never a delay |

**Length.** Count engaged people (the reach sum) and estimate supporters as half of them. Half is a starting assumption: after the launch, replace it in `learnings.md` with the share that really showed up.
- About 50 or more estimated supporters: 2 weeks before launch, then 1 week after.
- 25 to 49: 3 weeks before launch (one build-up week).
- Under 25: 4 weeks before launch (two build-up weeks), the most this play allows. After 4 weeks, launch with the lower target stated in the plan rather than keep delaying.
- At the end of each build-up week, count the reach again; when it reaches the target, move into launch week early.

**The launch day.** Scheduled at most 30 days ahead. Read 8 weeks of daily leaderboards (`get_leaderboard` per day) and note the votes at the top and at eighth place for each weekday; pick the weekday where the estimated supporters come closest to the top places, avoiding days with a big launch in the product's topics (`search_launches`). Weekends are quieter and smaller. The maker must be free for the first four hours after 12:01 a.m. Pacific in their own time zone, and for answering comments through the day. Confirm the day is open with `get_launch_context` and `launch_date`.

## Week by week
Every plan has week 1, launch week and the follow-up week; build-up weeks sit between week 1 and launch week only when the reach is short.

**Week 1: research, assets, page (in parallel)**
- Researcher, days 1–2: account and eligibility check, rules pack, reach estimate; then the past-launch study (15 to 20 launches in the product's topics from the last 12 months, through `search_launches`, `get_leaderboard`, `get_product_profile` and `find_alternatives`). For each: tagline, gallery order (screenshots taken in Camofox), film length and style, first comment's shape, offer, weekday, votes, comments and whether it was featured. Day 4: the day comparison.
- Orchestrator, day 2: the week plan, launch day and readiness checklist; it queues the posts and assets.
- Writer: the maker's kits on day 2; the launch copy on days 4–5 from the study (tagline, description, topics looked up with `get_launch_context` `topic=`, pricing, offer); the first build-in-public posts.
- Designer: from day 2, the live product's screens in Camofox; days 4–6 the thumbnail and gallery in the order the study found works; days 5–7 the launch film, then its 9:16 cut.
- End of week 1: the draft, assets and film approved; the film on YouTube; the launch submitted for its day (`launch-submit`), complete. Product Hunt can review a scheduled page early, so never schedule a page that is still missing parts.

**Build-up weeks (only when the reach is short)**
- Three posts a week per connected account, each with its own new Reel, carousel or image: progress, decisions, behind the scenes, sneak peeks. Ask people to follow the maker on Product Hunt (followers are emailed at launch), never to vote.
- The maker's daily Product Hunt habit; posts in communities the brand already takes part in, under their rules.

**Launch week**
- Countdown posts 7, 3 and 1 day before (plus 21 and 14 days before in longer plans), each with new media and at least one teaser Reel.
- The site: the Product Hunt badge and a launch banner with one clear call to action and the offer, as a pull request (the badge comes from the launch's ID in `launch-status`; check that the embed renders before saving). In-app banner text for the brand to switch on, when the product has one.
- Every launch-day post written, approved and scheduled before the day; the Forums thread notes for the maker; prepared answers to the likely questions (pricing, privacy, integrations, what's next), kept for the reply notes.
- The day before: a run sheet with each wave's time in the maker's time zone and the maker's hours online.

**Launch day (24 hours, Pacific time)**

| Wave | When (Pacific) | Who it reaches | What goes out |
|---|---|---|---|
| 1 | 12:01–12:30 a.m. | Europe and Asia | The launch with the maker's first comment; "we're live" posts on every connected account with a new Reel or image |
| 2 | 6–7 a.m. | US East mornings | Posts with a new clip or carousel; LinkedIn |
| 3 | 11 a.m.–noon | Everyone | A progress post with something learned from the comments so far, new media |
| 4 | 5–6 p.m. | US evenings | Thank-you post; still live for a few more hours |

Move the waves to where the audience actually lives (the reach estimate says where). Every 30 minutes the orchestrator queues a researcher task that reads the launch page in Camofox, logged out: new comments become reply notes on that task's card for the maker; the upvotes, rank and featuring go into the task's result, and the orchestrator posts them on the campaign every hour.

**Follow-up week**
- Days 1–3: reply notes for late comments; the results and thank-you post (new image); the award badge on the site when Product Hunt sends one.
- Days 3–5: posts and an in-app note asking happy users for a Product Hunt review; the feedback digest (every comment worth acting on).
- Day 7: the recap and `learnings.md`: what the reach estimate predicted against who came, which waves and posts brought people, and what would qualify a relaunch.

## Launch strategy
- **Featuring first.** It is editorial and only a few percent of launches get it. What decides it is in the page: a product people can try now, a clear tagline, a gallery that shows the product working, a film, and a maker who answers. A complete page at scheduling time matters more than any push.
- **The first four hours.** Featured launches are reported to get a head start of about 50 points and extra visibility in the first four hours, and points count established members far more than new accounts. So the work before launch day goes into people who already use Product Hunt and already know the brand: the maker's followers, the brand's engaged followers, its own community.
- **What every post asks.** Try it and say what you think, with the one thing the maker wants feedback on: "We're live on Product Hunt today. Try it and tell us what confused you in the first minute." Never "upvote", "support us with a vote", "help us get to #1" or any wording that means it.
- **Comments raise the launch.** Specific questions in posts bring specific comments; every comment answered fast keeps the conversation going.
- **Fallback.** Not featured four hours after launch: stop talking about the rank. Posts keep pointing people to the product and the offer, the maker keeps answering, and the goal becomes signups and a lasting product page. The recap says so plainly.

## Assets
| Asset | Spec | Made |
|---|---|---|
| Thumbnail | 240 × 240; an animated GIF works | Designer, from the brand logo or a product moment |
| Gallery | 1270 × 760, up to 8: the value in one look, 3 or 4 real feature screens, how it works, proof, the offer | Designer, from real screens, in the order the past-launch study found works |
| Launch film | 1920 × 1080, 20–60 seconds, with `CREDITS.md`: the problem, the product doing the job, the call to action; uploaded to YouTube at least 12 hours before launch | Designer with `cinetic`; the writer saves the YouTube post ([launch film](../../references/product-launches.md#product-hunt-launch-film)) |
| Copy | Name ≤40, tagline ≤60, description ≤500, 1–3 topics read from Product Hunt, pricing, offer | Writer |
| Reels, Shorts, TikTok | 9:16, 15–30 seconds, a new hook each time, captions on screen | Designer, cut from the film plus new screens |
| Carousels | 4:5: the problem, the product, the features, "live today" | Designer |
| Countdown, maker-story, "we're live" and results cards | Each platform's size | Designer |
| Site badge and banner | A pull request | Writer, shipped by the publisher |

Real screens of the live product and brand assets only; nothing on the roadmap shown as shipped. Check every file's size and format with `platform-specs-and-validation` before the writer uses it.

## Posts and media
- Every post gets its own new image or video ([one asset, one post](../../references/social-publishing.md#one-asset-one-post)); mix the formats, with about one Instagram post in three a Reel ([Reels](../../references/social-publishing.md#reels-and-short-video)).
- Each platform gets its own format and length; nothing is pasted across. AI-made media follows [the disclosure rule](../../references/social-publishing.md#ai-made-images-and-video) and is never a reason to hold a post.
- Posts go through Approvals as `post` publications; launch-day posts are approved in launch week and scheduled for their wave.

## What the maker does, and the kits that make it a minute
OMA writes nothing that is posted on Product Hunt. The maker writes the first comment, every reply and the Forums thread in their own words, from notes OMA prepares. Each is a campaign preview with a `kit.json` (the [profile kit format](../../channels/README.md#the-profile-kit) with a `title`, and a `url` per item pointing at the exact place), linked from one blocked card (`kind: needs_input`) whose first line is the action. Approvals shows the kit on the card and the person is told in chat.

| Kit (preview name) | `title` | Each item | When |
|---|---|---|---|
| `profile-kit` | none (a profile kit) | Product Hunt: headline, about, links; the maker's own photo | Day 2 |
| `ph-first-comment-notes` | First comment notes | Who it's for, why it was built, what's new, the offer, the feedback wanted, with facts and links | Week 1. The maker replies on the card with the comment; the writer puts it in the draft unchanged. Without it by the day before launch, the launch goes without one and wave 1 reminds the maker to post it |
| `ph-forum-notes` | Forums thread notes | What's coming, the day, the feedback wanted; `url` the pre-launch dashboard | Launch week |
| `ph-daily-picks` | Today's launches to comment on | One launch each: why it fits, an angle; `url` the launch | A new version every day from the `maker-picks` job. The first picks task stays blocked as the one standing card, linking the preview without a version so it always shows the day's picks. The orchestrator closes it on launch day |
| `ph-reply-notes` | Reply notes | One comment each: `account` the commenter, `url` the comment, fields `Comment`, `Points to answer`, `Facts and links` | Every read with new comments, on launch day and after |

Reply notes: at most 20 comments a card, questions first, then critiques, then the rest. Points are short bullets the maker can say in their own words, with the facts from the brand record and the prepared answers; never a finished reply to paste. A comment already in an open reply-notes card, or already answered by the maker (the page shows the maker's reply under it), is left out of the next kit; a read with no new comments finishes its task with the numbers only. When every comment on a card is answered, the orchestrator settles it: it comments that they are answered and unblocks the card so its agent closes it.

## Readiness checklist (go/no-go, the day before scheduling and the day before launch)
- The maker's account is eligible (`get_launch_context`), with a real name and photo.
- The product can be tried now and signup works.
- The draft, gallery, thumbnail and film are approved; the film is on YouTube at least 12 hours before launch.
- Launch-day posts for every wave are approved and scheduled; the site badge pull request is ready.
- The maker is free for the first four hours and has the run sheet.

## Definition of done
- One launch, scheduled for the chosen day with a complete page, live with its page recorded and sent to the person.
- Every launch comment had reply notes on a card within 30 minutes of the read that found it.
- Launch-day posts went out in every wave on every connected account, each with its own media.
- The recap names first-four-hour supporters and comments, featuring, rank, visits and signups, against the reach estimate, and `learnings.md` holds the measured share.

## Non-negotiables
- Never ask for upvotes, in any wording, and never tie a giveaway or contest to votes. Ask people to try it and say what they think.
- OMA never writes text that is posted on Product Hunt (comments, replies, the first comment, Forums posts); it writes notes the maker works from. Never pass that text through a humanizer to get around Product Hunt's rule.
- No DMs, no mass messages, no scraped lists, no launch link in a community the brand has never taken part in.
- No paid hunters, vote groups, extra accounts, boosts or ads.
- One launch per product; schedule only a complete page.
- The plan's length comes from the measurements; a short plan does the same work in parallel and never skips a step.
- Channel rules: `channels/product_hunt.md`, and each social platform's file in `channels/`.

## Measuring
- Leading: maker followers, the reach estimate against the target, supporters and comments in the first four hours, featuring, time to answer comments.
- Lagging: signups and visits from Product Hunt (links tagged `ref=producthunt`), Product Hunt reviews.

## Failure modes
- Scheduling a half-finished page because the date felt urgent.
- Asking for votes, or posts that read as a call to vote.
- The maker away during the first four hours.
- Posting the same media everywhere, or the same text on every platform.
- Treating rank as the only goal; an unfeatured launch can still bring users.
