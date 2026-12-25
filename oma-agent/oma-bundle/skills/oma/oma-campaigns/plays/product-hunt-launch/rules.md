# Product Hunt Launch: rules

## What good looks like
The product launches on a day the plan chose, with a complete page from the moment it is scheduled, and about 50
genuine supporters, mostly established Product Hunt members, try it and comment in the first four hours. That is
what gives the launch its best chance to be featured. Every comment gets a fast, personal answer that the maker
writes. The brand's running social campaigns carry the launch on the brand's accounts, in their own words at the
times this campaign asks for. The film is the one thing this campaign posts outside Product Hunt: it goes on the brand's
YouTube channel, because Product Hunt plays a film only from there.
Product Hunt's rules are in
[the channel file](../../channels/product_hunt.md); read it first.

Featuring is an editorial decision and only a few percent of launches get it. The play cannot promise it. It does
everything in its control: the page, the people who already know the brand, the first four hours, the answers.

## How the play earns featuring

| What decides it | What the play does |
|---|---|
| A complete, clear page from the moment it is scheduled (editors can review early) | `launch-page`, `ph-gallery` and `launch-film` with their gates; `ready.py` refuses to schedule a page with missing parts |
| Votes from established members count far more than new accounts | The reach estimate counts people who already know the brand: engaged followers (from the social campaigns' answers), the brand's own community, the opted-in list, the maker's Product Hunt followers |
| The maker's followers get Product Hunt's email at launch | The maker's profile kit on day 2 and their daily picks: real comments on other launches grow followers |
| The first four hours | Four waves by time zone from 12:01 a.m. Pacific, the post times asked of the social campaigns; the launch email in wave 1 or 2; `desk.py` against the target every hour |
| Comments raise the launch | The first comment asks one specific question; reply notes reach the maker within 30 minutes |
| The day | `plan.py` picks the weekday with the lowest median eighth place in 8 weeks of leaderboards, avoiding big launches and holidays |

## Rhythm
1. **Plan (orchestrator):** gather the inputs and run `plan.py` (functions/launch-plan). It sets the length, the day and
   the waves. Save them into the plan with `plan-save`, with the first day of week 1. At the end of each build-up
   week, count the reach again and run it again with the saved day as `launch_day` and week 1's first day as
   `started`: the day people were told stays. When `day_changed` names a new day, save it and say why in the review;
   the writer puts it in the launch page, and the social campaigns get a share.
2. **Make:** every public word with a pinned writing function, every image and video with a pinned asset function (see
   "Calling a function"). The designer and the video maker draw only from the captures manifest; a part the film still
   needs is taken from the brand's public pages and added to it.
3. **Approve:** a person approves the film and the launch page, with its gallery, in every mode. The email and the
   badge follow the campaign's OMA approval mode ("Approvals").
4. **Schedule (end of week 1):** `ready.py` stage `schedule`, then the publisher submits the launch for its day.
5. **Hand off (orchestrator):** the launch-day posts are asked of the brand's running social campaigns ("The social
   campaigns", below).
6. **Launch day:** the desk (below); the publisher sends the approved email.
7. **Follow-up week, then recap:** `recap.py`, and the measured share goes into `learnings.md`.

These jobs are the campaign's schedule: `campaign-review` (daily), `maker-picks` (daily) and `launch-desk` (launch day
on). Do not add faster model checks.

## Week by week
Every plan has week 1, launch week and the follow-up week; build-up weeks sit between week 1 and launch week only
when `plan.py` adds them. A short plan does the same work in parallel; it never drops a step.

**Week 1: research, captures, page (in parallel)**
- Researcher, days 1 to 2: account and eligibility check, signup walk, the reach inputs (the social accounts' reach
  comes from the social campaigns), the leaderboards. Days 2 to 4: the past-launch study (15 to 20 launches in the
  product's topics from the last 12 months, through `search_launches`, `get_leaderboard`, `get_product_profile` and
  `find_alternatives`, with their galleries read in the agent browser).
- Orchestrator, day 2: the running social campaigns found and each sent its first ask; `plan.py`; the week plan and
  readiness checklist; the work queued.
- Designer: from day 2, `product-capture`; days 4 to 6, `ph-gallery` in the order the study found.
- Video maker: days 4 to 7, `launch-film`, with its cover and 9:16 cut.
- Writer: the profile kit on day 2, after reading the connected YouTube channel; the film's YouTube upload the day the
  film passes its gates ("The film on YouTube"); `launch-page` with the drafted first comment on days 4 to 5 (topics
  read with `get_launch_context` `topic=` just before drafting). The saved launch carries `launch_date`, the plan's
  launch day as `YYYY-MM-DD` (without it Product Hunt gets the next open day, so OMA keeps the page out of Approvals),
  and `maker_handle`, the Product Hunt username the maker launches from, so the launch goes out from that account even
  when several are connected.
- Researcher: the first-comment and Forums notes (`maker-notes`) by day 5, from the study and the maker's story
  (`maker_story`, only when the maker has offered one; it is never asked on a card, and without it the notes work
  from the product facts). The writer drafts the first comment from them into the launch page, where the maker
  edits and approves it.
- End of week 1: the film public on YouTube and its link in the page, or the page marked `without_video` ("The film
  on YouTube"); the page approved with its gallery; `ready.py` stage `schedule` passes; the launch submitted for its day
  (`launch-submit`), complete; then each running social campaign asked to post about it (the launch-day ask).

**Build-up weeks**
- The maker's daily picks: real comments on other launches grow the maker's Product Hunt followers, who get an email
  at launch.
- Reach counted again at the end of each week, with the social campaigns' latest numbers; anything that changed
  (the day, the offer, a new asset) shared with them.

**Launch week**
- The site: badge and launch banner with one call to action and the offer, as a pull request (the badge comes from
  the launch's ID in `launch-status`; check the embed renders before saving).
- The launch email (`launch-email`) approved for wave 1 or 2; the Forums kit on its card.
- Each social campaign's answer to the launch-day ask checked against the waves (a share when a time or link
  changed); prepared answers to the likely questions (pricing, data handling, integrations, what's next) saved as
  items for the reply notes.
- The day before: a run sheet with each wave's time in the maker's time zone (from `plan.py`), and `ready.py` stage
  `launch`.

**Launch day (24 hours, Pacific time)**

| Wave | When (Pacific) | Who it reaches | What happens |
|---|---|---|---|
| 1 | 12:01 a.m. | Europe and Asia; the maker's followers get Product Hunt's email | The launch goes live with the maker's first comment; the social campaigns' first posts |
| 2 | 6 a.m. | US East mornings | The launch email when the list is mostly in the Americas; the social campaigns' morning posts |
| 3 | 11 a.m. | Everyone | A share to the social campaigns with what the comments taught so far |
| 4 | 5 p.m. | US evenings | Still live for a few more hours |

Move waves 2 and 3 to where the audience lives (`plan.py` says where).

**Follow-up week**
- Days 1 to 3: reply notes for late comments; the results shared with the social campaigns; the award badge on the
  site when Product Hunt sends one.
- Days 3 to 5: an in-app note asking happy users for a Product Hunt review; the feedback digest (every comment worth
  acting on).
- Day 7: `recap.py` and `learnings.md`.

## Calling a function
Pinned versions are in `functions.lock.yaml`. Always call the pinned version.

| Output | Function | Who |
|---|---|---|
| Launch page | `launch-page` | writer |
| Launch email | `launch-email` | writer |
| Maker's notes | `maker-notes` (`first-comment`, `forum`, `daily-pick`, `reply`) | researcher |
| Captures | `product-capture` | designer |
| Thumbnail and gallery | `ph-gallery` | designer |
| Launch film, its cover and 9:16 cut | `launch-film` (with `cinetic`) | video maker |
| Plan, day, waves, go/no-go | `launch-plan` (`plan.py`, `ready.py`) | orchestrator |
| Launch-day status, recap | `launch-desk` (`desk.py`, `recap.py`) | orchestrator |

1. Build the input from the function's contract: `brand`, `launch` (board, day, live, maker, offer), the account,
   `brief` (moment or job, angle, material ids, the ask, `link_allowed`), `material` (product facts, the study, launch
   comments, `option` items read from Product Hunt), and the captures manifest for assets.
2. Gates in two steps: the function's program (`gates_launch.py`, `gates.py` or `launch_assets.py check`), then the
   claim check: a fresh agent with the function skill's `references/claim-check.md`, on the pack the function's
   `claimcheck.py pack` or `launch_assets.py pack` prints. An output that fails goes back to the function once, with its
   FAIL lines. If it fails again, the missing facts become requests, and the work waits as a blocked card that
   names them.
3. `needs_input`: the `needs` list goes to the orchestrator; it becomes a research or capture task, or the item is
   swapped for one the material can carry.
4. Do not edit a function's words before approval, and do not run another skill on them (humanizer, copy-editing).
   An edit from the person goes back through the gates.

## Assets
| Asset | Spec | Function |
|---|---|---|
| Captures | The main job's page in every state it goes through, the things on it, and screens 2,000 px wide or more; the brand's own pages, checked for personal data | `product-capture` |
| Thumbnail | 240 x 240; an animated GIF works; 3 MB at most | `ph-gallery` |
| Gallery | 1270 x 760, 4 to 8; slide 1 the product working | `ph-gallery` |
| Launch film | 1920 x 1080, 40 to 75 seconds; its form, idea and look chosen for this product (`direction` in the spec), never a headline-and-card tour; it opens on a moment the viewer knows and follows one real thing until that moment comes back changed, and a stranger learns what it is, who it is for, four to six things it does and the offer; H.264, with `CREDITS.md`; on YouTube 12 hours before launch ("The film on YouTube") | `launch-film` |
| Film cover | 1280 x 720, a frame of the film with one large thing and its line: Product Hunt's gallery shows it until someone plays the film | `launch-film` |
| 9:16 cut | 1080 x 1920, the film's length (75 seconds at most), H.264, with a cover; offered to the social campaigns for their posts | `launch-film` |
| Site badge and banner | A pull request | writer, shipped by the publisher |

Real screens of the live product and brand assets only; nothing on the roadmap shown as shipped. The data in them
looks real: the brand's own product and its public competitors, or a brand the designer sets up, filled in the way a
real customer would. Never a "sample", "mock", "demo", "fictional" or "made-up" label, caption or disclaimer on an
image or in the film, and nothing that reads as placeholder data. Renders use
OMA's own Chromium (`CHROME_PATH`), never an installed browser. After approval, each image and video is recorded in
`<saves>/assets-seen.json` (`launch_assets.py seen`), and the gates refuse a later asset that looks the same.

## The social campaigns
Posts on the brand's social accounts are the brand's social campaigns' work, and this campaign has no tool for them (its
YouTube connection is for the film alone). The orchestrator asks them with `oma-campaign-comms` (load it with
`skill_view`), gives the facts and the times, and each writes and approves its own posts. A message is never an order.
- **Find them at every review, from day 2:** `campaigns`, then `campaign-state` for each campaign whose
  `lifecycle_state` is `resumed` (running), not this one, whatever its name. A social campaign is one that can post
  for the brand: a connected X, LinkedIn, Instagram, Facebook, Threads, TikTok, YouTube, Pinterest, Bluesky,
  Mastodon, Reddit, Hacker News, Discord or Telegram tool (or another social or community posting tool) in its
  `tools`. A launch campaign whose only one is YouTube, for its film, isn't one. Keep `<saves>/social-campaigns.md`
  current: each one's id, its connected social tools, the step of its last ask and its answer. A campaign that
  starts, resumes or connects a social tool after day 2 gets the ask for the current step at the next review,
  carrying everything the earlier asks gave so it can catch up (the day, the times, the link, the media); a paused
  or stopped one is marked so and asked nothing until it runs again. None found: the review says so once, the launch
  goes on without social posts, and no card asks.
- **Communities have their own rules.** A campaign whose social tools are only communities (Reddit, Hacker News,
  Discord, Telegram, a forum) gets the same asks, and the launch-day ask adds that the community's own rules come
  first: post only where the brand already takes part and the community allows a launch post, at most one honest
  "we launched" post per community, no vote ask anywhere. Hacker News takes no generated or automated post, so that
  campaign prepares the facts for the maker instead. A listening or reply campaign mentions the launch only in a
  reply where it answers the thread's question.
- **First ask (day 2), to each:** the launch day and the post times (below), what's coming (the film, its 9:16 cut,
  the gallery), and two questions: its accounts' followers and median engagements over their last 10 posts, for
  `plan.py`'s `reach.channels`, and whether it will post for the launch. `plan.py` runs on what it has; the reach
  is counted again when the answers arrive.
- **Launch-day ask (once the launch is booked), to each:** the confirmed day; the post times, 12:01 a.m. Pacific and
  the four waves, each in Pacific, UTC and the maker's time zone; the Product Hunt link; what the product is and the
  one thing the maker wants feedback on; the media it may use (the film's YouTube link, the 9:16 cut and its cover,
  the gallery); that the film is on the brand's YouTube channel already, so a campaign with YouTube links it and never
  uploads it again; and that no post asks for votes. This campaign writes none of the posts' words. The reply says
  what it will post, on which account and at what time; it goes into `<saves>/social-campaigns.md` and `ready.py`'s
  `social` input, one entry per social campaign.
- **Keep them current:** a share when the day, a time, the link or the media change; on launch day what the
  comments taught by wave 3; the results in the follow-up week.
- One ask to a campaign may be open at a time, so each ask carries everything for that step. While one is still
  open, wait for its reply; a reply that hasn't come by the next review is noted there, and the launch never waits
  on it.
- **Send from the daily review.** `message` is refused from a task card's run (its terminal can't write other
  boards) and works from the `campaign-review` run. A task card that needs to ask or share writes the text, the
  campaign and the kind to `<saves>/outbox/<campaign>-<kind>.md` and says so; the next review sends each file and
  deletes it once OMA returns its `message_id`. Each review also reads `messages` for answers to the launch's asks
  and for messages to it, and acts on them there.
- A finished image or video in a preview is not waiting for approval. The video maker's and designer's summaries
  name what carries the asset next (the launch page, or the film's YouTube upload), never "ready for approval".

## The film on YouTube
Product Hunt plays the film only from its YouTube link, public at least 12 hours before launch. This campaign uploads
it to the brand's channel itself, whatever other campaigns the brand runs there:
1. **The channel (writer, day 2, before the profile kit):** read the connected channel with `YOUTUBE_LIST_CHANNELS`
   (`mine` true, `part` `snippet,status`). Its ID, name, handle and picture are the upload's `account`. Two things
   only the maker can do go into the profile kit as one more item, so they are done in the same minute: no channel on
   that Google account yet (create it at `https://www.youtube.com/create_channel`), or `longUploadsStatus` is not
   `allowed` (verify the channel by phone at `https://www.youtube.com/verify`; until then YouTube refuses the film's
   own cover).
2. **The upload (writer, the day the film passes its gates and claim check):** the orchestrator queues it at once.
   Save a `post` publication for `youtube`, due now and without `--planned`, so the owner is asked at once and not in
   the daily approval round, like this [example](../../references/product-launches.md#product-hunt-launch-film): the
   title is the page's name and tagline, the description the page's own description, the product's link with
   the name `?ref=launch-film-yt` ([links that people see](../../references/tracked-links.md)), and the credits the
   licences in `CREDITS.md` ask for, and the media are `film.mp4` and `cover.jpg` from the newest `launch-film`
   preview. OMA refuses it without the cover or those credits, and says what to add.
3. **The question (OMA):** in every mode OMA asks the owner "Do you like this film?", in Approvals, where it plays, and in
   their chat. Their yes has no deadline: it uploads the film whenever it comes. When YouTube isn't connected, save the
   draft all the same, with the brand's channel or name as `account`: its button leads the owner to connect YouTube.
   Open no card for it, and nothing else waits meanwhile.
4. **Out (publisher):** upload it public as soon as the owner said yes, as `channels/youtube.md` says ("How an upload
   goes out").
5. **The link:** OMA puts it into the launch page itself, and the page goes to Approvals when nothing else is missing.
   The writer leaves `video_url` out of the page and never types it.

When it goes another way:
- **The owner says no and what to change:** a card brings their words to the orchestrator. The video maker changes what
  they said, keeps the rest and publishes the preview again, and the writer saves the new upload with `--remake-of <ID>`.
  OMA asks the owner again, as often as they say no. When they asked for the change in a chat, the upload still waits
  for them: the writer saves the new version in it (`--id`, `--revision`).
- **The owner says no and nothing to change:** the launch goes without a film. The writer saves the page with
  `without_video: true`, and the review notes it once. When they say yes to the film after all, OMA puts its link into the
  page by itself, and the page comes back to Approvals.
- **YouTube refuses the upload:** `channels/youtube.md` says what each answer means, and the publisher sends the same film
  again once that is settled. A wait, such as the day's uploads being used up, keeps the owner's yes: OMA sends the film by
  itself when it is over. What only the maker can settle (a channel to create, a connection that ended) is one card
  that asks for that alone.
- **OMA can't upload it at all** (YouTube isn't connected by the end of week 1, or refuses for good with nothing left to
  settle): one card for the maker (`kind: needs_input`) with the film as a download: "Upload this to YouTube and paste its
  youtube.com/watch?v= link here, or reply skip to launch without the film." Never ask this while OMA can upload the film
  itself. A link goes into the page as `video_url`, in its full form `https://www.youtube.com/watch?v=<id>`. On a skip the
  writer saves the page with `without_video: true`; the review notes it once, and the launch goes on.
- **The film went out without its own cover:** the maker verifies the channel (the profile kit asks for it), and the
  publisher then sets the cover. That is an edit to a live video, so it needs no new approval.

## What the maker does, and the kits that make it a minute
The writer drafts the maker's first comment and the Forums thread in the maker's voice, from `maker-notes` and the
maker's own story; the maker edits and approves them, so what goes out is theirs. The researcher drafts a finished
reply for each launch comment and a finished comment for each daily pick (`maker-notes`); the maker reads each,
changes what they'd say differently, and posts it from their account. Product Hunt's API can't post comments or a
Forums thread, and OMA never posts them, so each is a kit the maker posts in a minute. Each kit is a campaign
preview with a `kit.json` (the
[profile kit format](../../channels/README.md#the-profile-kit) with a `title`, and a `url` per item pointing at the
exact place), linked from one blocked card (`kind: needs_input`) whose first line is the action.

| Kit (preview name) | `title` | When |
|---|---|---|
| `profile-kit` | none (a profile kit) | Day 2, with every image as a download; its card also asks the one launch-day question ("Asking the maker") |
| `ph-forum-thread` | Your Forums thread | Launch week, once the launch is scheduled: the drafted thread with Copy, and Open Forums; the card asks the maker to answer with the thread's link once it is posted |
| `ph-daily-picks` | Today's launches to comment on | Daily, from `maker-picks`; one standing card links the preview without a version, closed on launch day |
| `ph-reply-notes` | Reply notes | Every read with new replies in the maker's Forums thread (from its posting) or new launch comments (on launch day and after); 20 a card at most, questions first |

The first comment is not a kit: it is the launch page's `first_comment`, drafted by the writer, shown in Approvals
where the maker reads it in place, edits it and approves the page. Never open a card asking the maker to write it;
the maker's story comes from `maker_story` when the maker has offered one, and is never asked for. The draft follows
`launch-page`'s `references/first-comment.md` (what the year's day winners do): a first line that says something
specific, the problem before the product, 2 to 4 short outcome lines, the biggest worry answered, the offer and how
to get it, and one question a stranger can answer; 150 to 250 words, plain words, never an ask for upvotes. It is
complete as drafted: no placeholder or note to the maker in it, and no made-up story when the maker gave none.
The Forums thread follows the same rule: a complete title and body with its own specific question, ready to post,
with nothing in brackets for the maker to fill in.

People who answer the Forums thread before launch day are the launch's first supporters, so their replies get
answers like launch comments do. When the maker answers the Forums card with the thread's link, the orchestrator
records it in `<saves>/social-campaigns.md` under "Forums thread" and settles the card. From then until the end of
the follow-up week, the researcher reads the thread logged out (the web tools, or the agent browser when Product
Hunt's check blocks them) once a day in `maker-picks`, and with each launch-page read on launch day. Each reply
new since the last read gets a finished `maker-notes` `reply` note with that reply's own link, on the reply-notes
cards (`ph-reply-notes`) with the launch's comments from launch day on. A thread
with no new replies opens no card. A maker who never posts the thread is asked nothing more; the review notes it
once.

The profile kit carries its images as files in the preview, so the maker downloads them instead of making them:
the product logo and the 240 x 240 thumbnail (`ph-gallery`'s thumbnail), the gallery images in order (the first
is the cover), and, for the maker's profile, their own photo from `brand` when the brand has one (`avatar`). Never
make up a photo of the maker; Product Hunt asks for a real one. The writer copies these files from the designer's
`ph-gallery` output and the brand's logos into the kit folder before publishing it, and sets `avatar` on the
maker's item; every other image shows in the kit with its own Download.

When every comment on a card is answered, the orchestrator settles it: it comments that they are answered and
unblocks the card so its agent closes it.

When the maker's answer changes what a kit says (which Product Hunt account launches, a link, the launch day), the
writer rewrites every open kit and its card in the same run; a card never asks the maker to act on a choice they
have replaced.

## The launch desk
The orchestrator switches the desk on: once the launch is submitted, it schedules the `launch-desk` job (play.yaml)
to start at 12:01 a.m. Pacific on launch day, and moves it to `desk.py`'s `next_read_in_hours` after each read.

Each read is a researcher task on the live launch page, logged out (the MCP has no comment tools). Read it with the
web tools (`web_extract`, or Firecrawl where it is connected) first: Product Hunt's Cloudflare check often blocks a
logged-out agent browser. Use the agent browser only when the web tools fail, and say in the read which route worked.
It records the numbers and the new comments; new comments become a reply-notes kit on that task's card.
The orchestrator runs `desk.py` on the reads, posts its `note` on the campaign every hour of launch day, and acts on
its `actions`. When `fallback` turns on (not featured four hours after launch): stop talking about the rank; share it
with the social campaigns, so their posts point people to the product and the offer; the maker keeps answering; the
goal becomes signups and a lasting page. The recap says so plainly.

## Approvals
- The launch page reaches Approvals once, whole: OMA keeps it as a draft until it has the gallery, the film's
  `video_url` (OMA fills it in), the drafted first comment and the plan's `launch_date`, because an approved page
  can't take a missing part. Save it as the parts arrive, and never tell the maker the page is waiting for approval
  before then. Approvals shows it laid out like the Product Hunt launch page, and the maker edits the first comment
  there before approving.
- A person approves the film (as its YouTube upload) and the launch page, with its gallery, in every mode. The launch
  email and the badge pull request are separate approvals under the campaign's mode: in yolo mode OMA approves them
  itself. Approvals shows each as it will look, each claim with its items, and the gates passed.
- The maker's kits are not approvals: they are cards for the maker.

## Asking the maker
Ask only what OMA can neither read nor default, and only when the answer changes what OMA does. The maker's real
decisions are the approvals: the film, and the page with its gallery, which also schedules the launch.

One question goes out in every launch, once, on the profile kit's card (day 2, when `plan.py` has picked the day):
"<Product> launches on <weekday, day> at <12:01 a.m. Pacific in the maker's time zone>. Can you answer comments for the
first four hours?", with yes pre-filled. The orchestrator saves the answer in the plan with `plan-save`, next to the
launch day, and `ready.py`'s `maker_ready` reads it from there. On a no, it runs `plan.py` again with the saved day and
the weekdays the maker can do (`maker_days`), and the day moves. With no answer, the question stays open on that card
and the review names it; no other card asks.

Never open a card for:
- The Product Hunt username: read it with `get_my_account` and use it as `maker_handle`. Only when no account, or
  several, are connected does one card ask, as a choice between the connected usernames.
- Anything else about launch-day hours or days: every launch goes live at 12:01 a.m. Pacific. `plan.py` picks the day
  with all weekdays open, and the plan shows the four waves in the maker's time zone; the maker says in chat or on the
  plan if a day doesn't work.
- Followers or the profile photo: read the public profile in Camofox; when it can't be read, count 0 followers,
  and the profile kit says to add a real photo.
- The maker's story, a demo account, or whether to start a social campaign: the first comment opens on the buyer's
  problem, the designer signs up for its own free account, and the launch goes on with the social campaigns that
  are running.
A card that still has to ask puts every question in one card, each with the answer OMA would pick pre-filled.

## Readiness checklist (ready.py)
- The maker's account is eligible, with a real name and photo; the signup works.
- The page complete and within Product Hunt's limits, topics read from Product Hunt, 4 or more gallery images, the
  thumbnail, the film approved and on YouTube at least 12 hours before launch; the page approved with its gallery.
- The launch day within 30 days of scheduling.
- The day before: the maker's yes to the first four hours (in the plan), the approved first comment, the badge pull
  request; each social campaign's answer to the launch-day ask (a warning when there is none, never a hold).

## Definition of done
- One launch, scheduled for the plan's day with a complete page, live with its page recorded and sent to the person.
- Every launch comment had reply notes on a card within 30 minutes of the read that found it.
- The film is public on the brand's YouTube channel with its own cover, and plays first in the launch's gallery.
- Each running social campaign was asked in time (reach, its launch-day posts), every change was shared, and its
  answers are in the review.
- The recap names first-four-hour supporters and comments, featuring, rank, visits and signups against the estimate,
  and `learnings.md` holds the measured share.

## Non-negotiables
- Never ask for upvotes, in any words, and never tie a giveaway or contest to votes. Ask people to try it and say
  what they think.
- OMA drafts the first comment, the Forums thread, each reply and each daily pick's comment, only for the maker to
  read, edit and post; it never posts a comment, reply or thread itself. Each comment is written for its own launch
  or comment, never from a template. Never pass any of it through a humanizer to hide that it was drafted.
- No DMs, no mass messages, no scraped lists, no launch link in a community the brand has never taken part in. The
  launch email goes only to the brand's opted-in list.
- No paid hunters, vote groups, extra accounts, boosts or ads.
- One launch per product; schedule only a complete page (`ready.py`).
- Everything shown is real: captures of the live product, nothing from the roadmap.
- The plan's length, day and waves come from `plan.py`; the fallback from `desk.py`.
- Channel rules: `channels/product_hunt.md`.
- The film is the only thing this campaign posts on YouTube, once, and it posts on no other social account. It answers
  no comments there: the brand's social campaigns do. It never writes the social campaigns' posts: it gives them the
  facts and the times and asks; each writes its own.

## Measuring
- Leading: the maker's followers, estimated supporters against the target, supporters and comments in the first four
  hours, featuring, minutes from a comment to its notes.
- Lagging: signups and visits from Product Hunt (links tagged `ref=producthunt`), Product Hunt reviews, the measured
  share (it sizes the next launch).
- A site with no analytics can use OMA's own app `umami`. How its tag gets on the site, and how the analyst reads visits and signups by link or referring site: [Counting visits with Umami](../../references/umami.md).

## If it does not work
- The reach stays under half the target after two build-up weeks: launch on the plan's day with the lower target
  stated; don't keep delaying.
- Not featured after four hours: the fallback (above). The launch still earns a lasting page, a backlink and users.
- Few comments by wave 3: share with the social campaigns one sharper question, from a comment the launch already
  has.

## Fallbacks
- The owner doesn't want the film, or it can't go on YouTube and the maker skips the card that asks: the launch goes on
  without it ("The film on YouTube").
- No running social campaign: the launch email, the brand's own community and the maker's own network carry the
  launch; the reach estimate says so, and the review says once that a social campaign would help. No card asks.
- No demo account: the designer signs up for a free account itself where the product offers one, fills it with data
  that looks real, and captures it with the public pages and free tools; it never asks for a demo account.
- A missing connection is never a blocker: the campaign runs on the connected tools and the Overview shows what to
  connect ([missing connections](../../channels/README.md#a-missing-connection-is-never-a-blocker)).

## Failure modes
- Scheduling a half-finished page because the date felt urgent.
- Asking for votes, or a key message that reads as a call to vote.
- The maker away during the first four hours.
- Making social posts, Reels or Shorts in this campaign, or uploading the 9:16 cut to YouTube as well, or writing
  their words for the social campaigns: they are the social campaigns' work.
- A mock-up or a roadmap screen in the gallery or the film.
- Treating rank as the only goal; an unfeatured launch can still bring users.
