# Product Hunt Launch: rules

## What good looks like
The product launches on a day the plan chose, with a complete page from the moment it is scheduled, and about 50
genuine supporters, mostly established Product Hunt members, try it and comment in the first four hours. That is
what gives the launch its best chance to be featured. Every comment gets a fast, personal answer that the maker
writes. Every post on every connected account has its own new image or video, made from real screens of the product.
Product Hunt's rules are in [the channel file](../../channels/product_hunt.md); read it first.

Featuring is an editorial decision and only a few percent of launches get it. The play cannot promise it. It does
everything in its control: the page, the people who already know the brand, the first four hours, the answers.

## How the play earns featuring

| What decides it | What the play does |
|---|---|
| A complete, clear page from the moment it is scheduled (editors can review early) | `launch-page`, `ph-gallery` and `launch-film` with their gates; `ready.py` refuses to schedule a page with missing parts |
| Votes from established members count far more than new accounts | The reach estimate counts people who already know the brand: engaged followers, the brand's own community, the opted-in list, the maker's Product Hunt followers |
| The maker's followers get Product Hunt's email at launch | The maker's profile kit on day 2 and their daily picks: real comments on other launches grow followers |
| The first four hours | Four waves by time zone from 12:01 a.m. Pacific; the launch email in wave 1 or 2; `desk.py` against the target every hour |
| Comments raise the launch | Posts ask one specific question; reply notes reach the maker within 30 minutes |
| The day | `plan.py` picks the weekday with the lowest median eighth place in 8 weeks of leaderboards, avoiding big launches and holidays |

## Rhythm
1. **Plan (orchestrator):** gather the inputs and run `plan.py` (functions/launch-plan). It sets the length, the day and
   the waves. Write them into the plan and `state.yaml`. At the end of each build-up week, count the reach again and
   run it again.
2. **Make:** every public word with a pinned writing function, every image and video with a pinned asset function (see
   "Calling a function"). The designer and the video maker draw only from the captures manifest.
3. **Approve:** under the campaign's OMA approval mode. The launch page, gallery, film, email and badge are always
   approved one by one; a person approves every launch, in every mode.
4. **Schedule (end of week 1):** `ready.py` stage `schedule`, then the publisher submits the launch for its day.
5. **Publish (publisher):** each approved post at its time, with its media.
6. **Launch day:** the desk (below).
7. **Follow-up week, then recap:** `recap.py`, and the measured share goes into `learnings.md`.

These jobs are the campaign's schedule: `campaign-review` (daily), `maker-picks` (daily), `comment-desk` (hourly, the
brand's own posts) and `launch-desk` (launch day on). Do not add faster model checks.

## Week by week
Every plan has week 1, launch week and the follow-up week; build-up weeks sit between week 1 and launch week only
when `plan.py` adds them. A short plan does the same work in parallel; it never drops a step.

**Week 1: research, captures, page (in parallel)**
- Researcher, days 1 to 2: account and eligibility check, signup walk, the reach inputs, the leaderboards, the channel
  read (what each account already has, comments waiting). Days 2 to 4: the past-launch study (15 to 20 launches in the
  product's topics from the last 12 months, through `search_launches`, `get_leaderboard`, `get_product_profile` and
  `find_alternatives`, with their galleries read in the agent browser).
- Orchestrator, day 2: `plan.py`; the week plan and readiness checklist; the posts and assets queued.
- Designer: from day 2, `product-capture`; days 4 to 6, `ph-gallery` in the order the study found.
- Video maker: days 4 to 7, `launch-film`, then its 9:16 cut; the first short.
- Writer: the profile kit on day 2; `launch-page` on days 4 to 5 (topics read with `get_launch_context` `topic=` just
  before drafting); the first build-in-public posts.
- Researcher: the first-comment and Forums notes (`maker-notes`) by day 5, from the study and the maker's story.
  The writer drafts the first comment from them into the launch page, where the maker edits and approves it.
- End of week 1: page, gallery and film approved; the film on YouTube; `ready.py` stage `schedule` passes; the
  launch submitted for its day (`launch-submit`), complete.

**Build-up weeks**
- Three posts a week per connected account, each with its own new image or video: progress, decisions, behind the
  scenes, sneak peeks. Ask people to follow the maker on Product Hunt (followers get an email at launch), never to vote.
- The maker's daily picks; posts in communities the brand already takes part in, under their rules.

**Launch week**
- Countdown posts 7, 3 and 1 day before (plus 21 and 14 days before in longer plans), each with new media; at least
  one teaser short.
- The site: badge and launch banner with one call to action and the offer, as a pull request (the badge comes from
  the launch's ID in `launch-status`; check the embed renders before saving).
- The launch email (`launch-email`) approved for wave 1 or 2.
- Every launch-day post written, gated, approved and scheduled; prepared answers to the likely questions (pricing,
  data handling, integrations, what's next) saved as items for the reply notes.
- The day before: a run sheet with each wave's time in the maker's time zone (from `plan.py`), and `ready.py` stage
  `launch`.

**Launch day (24 hours, Pacific time)**

| Wave | When (Pacific) | Who it reaches | What goes out |
|---|---|---|---|
| 1 | 12:01 a.m. | Europe and Asia; the maker's followers get Product Hunt's email | The launch with the maker's first comment; "we're live" posts on every connected account, each with new media |
| 2 | 6 a.m. | US East mornings | Posts with a new short or carousel; the launch email when the list is mostly in the Americas |
| 3 | 11 a.m. | Everyone | A progress post with something learned from the comments so far, new media |
| 4 | 5 p.m. | US evenings | Thanks; still live for a few more hours |

Move waves 2 and 3 to where the audience lives (`plan.py` says where).

**Follow-up week**
- Days 1 to 3: reply notes for late comments; the results and thank-you posts (new media); the award badge on the
  site when Product Hunt sends one.
- Days 3 to 5: posts and an in-app note asking happy users for a Product Hunt review; the feedback digest (every
  comment worth acting on).
- Day 7: `recap.py` and `learnings.md`.

## Calling a function
Pinned versions are in `functions.lock.yaml`. Always call the pinned version.

| Output | Function | Who |
|---|---|---|
| Launch page | `launch-page` | writer |
| X and LinkedIn posts | `x-post`, `x-thread`, `linkedin-post` (job `launch`, `feature`, `numbers`, `proof`) | writer |
| Instagram, TikTok, Threads, Facebook, Reddit and YouTube captions | `social-caption` (moment `build-up`, `countdown`, `live`, `progress`, `thanks`, `results`, `review-ask`) | writer |
| Launch email | `launch-email` | writer |
| Replies on the brand's own posts | `comment-reply` | writer |
| Maker's notes | `maker-notes` (`first-comment`, `forum`, `daily-pick`, `reply`) | researcher |
| Captures | `product-capture` | designer |
| Thumbnail and gallery | `ph-gallery` | designer |
| Post images and carousels | `social-visual`; LinkedIn documents `linkedin-carousel` | designer |
| Reels, Shorts, TikToks | `short-video` | video maker |
| Launch film and its 9:16 cut | `launch-film` (with `cinetic`) | video maker |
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
3. `needs_input`: the `needs` list goes to the orchestrator; it becomes a research or capture task, or the post is
   swapped for one the material can carry.
4. Do not edit a function's words before approval, and do not run another skill on them (humanizer, copy-editing).
   An edit from the person goes back through the gates.

## Assets
| Asset | Spec | Function |
|---|---|---|
| Captures | 2,000 px wide or more, the brand's own pages, checked for personal data | `product-capture` |
| Thumbnail | 240 x 240; an animated GIF works; 3 MB at most | `ph-gallery` |
| Gallery | 1270 x 760, 4 to 8; slide 1 the product working | `ph-gallery` |
| Launch film | 1920 x 1080, 20 to 60 seconds, H.264, with `CREDITS.md`; on YouTube 12 hours before launch | `launch-film` |
| 9:16 cut, Reels, Shorts, TikToks | 1080 x 1920, 15 to 30 seconds, H.264, 10 MB at most, with a cover; the hook in 3 seconds | `launch-film`, `short-video` |
| Post images and carousels | Each platform's size (X 1600 x 900, Instagram, Threads, Facebook, LinkedIn 1080 x 1350) | `social-visual` |
| Site badge and banner | A pull request | writer, shipped by the publisher |

Real screens of the live product and brand assets only; nothing on the roadmap shown as shipped. Renders use OMA's
own Chromium (`CHROME_PATH`), never an installed browser. After approval, each image and video is recorded in
`<saves>/assets-seen.json` (`launch_assets.py seen`), and the gates refuse a later asset that looks the same.

## Posts and media
- Every post gets its own new image or video ([one asset, one post](../../references/social-publishing.md#one-asset-one-post));
  mix the formats, with about one Instagram post in three a Reel.
- Each platform gets its own format and length from its function; nothing is pasted across.
- Posts go through Approvals as `post` publications; launch-day posts are approved in launch week and scheduled for
  their wave.
- Every post asks one thing: try it and say what you think, with the one thing the maker wants feedback on. Never
  "upvote", "support us", "help us reach #1" or any words that mean it.
- A post added outside the plan (a person asks for one, an extra Reel) moves the account's later unapproved build-up
  posts, so two posts of one account never land within a day of each other. An approved post keeps its time.
- A finished image or video in a preview is not waiting for approval: only a saved post reaches Approvals. The video
  maker's and designer's summaries name the post that carries the asset and who saves it ("the writer saves it as
  the Dec 22 YouTube post for approval"), never "ready for approval".

## What the maker does, and the kits that make it a minute
The writer drafts the maker's first comment and the Forums thread in the maker's voice, from `maker-notes` and the
maker's own story; the maker edits and approves them, so what goes out is theirs. Replies on launch day stay the
maker's own words, from reply notes. Product Hunt's API can't post a Forums thread, so it is a kit the maker posts
in one minute. Each kit is a campaign preview with a `kit.json` (the
[profile kit format](../../channels/README.md#the-profile-kit) with a `title`, and a `url` per item pointing at the
exact place), linked from one blocked card (`kind: needs_input`) whose first line is the action.

| Kit (preview name) | `title` | When |
|---|---|---|
| `profile-kit` | none (a profile kit) | Day 2, with every image as a download |
| `ph-forum-thread` | Your Forums thread | Launch week, once the launch is scheduled: the drafted thread with Copy, and Open Forums |
| `ph-daily-picks` | Today's launches to comment on | Daily, from `maker-picks`; one standing card links the preview without a version, closed on launch day |
| `ph-reply-notes` | Reply notes | Every read with new comments, on launch day and after; 20 comments a card at most, questions first |

The first comment is not a kit: it is the launch page's `first_comment`, drafted by the writer, shown in Approvals
where the maker reads it in place, edits it and approves the page. Never open a card asking the maker to write it.
A draft follows Product Hunt's maker-comment guide: who the maker is, why they built it, what it does and for whom,
what is different, the offer, and one specific question; plain words, no hype, never an ask for upvotes.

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
its `actions`. When `fallback` turns on (not featured four hours after launch): stop talking about the rank; posts
keep pointing people to the product and the offer; the maker keeps answering; the goal becomes signups and a lasting
page. The recap says so plainly.

## Approvals
- The launch page reaches Approvals once, whole: OMA keeps it as a draft until it has the gallery, the film's
  `video_url` and the drafted first comment, because an approved page can't take a missing part. Save it as the
  parts arrive, and never tell the maker the page is waiting for approval before then. Approvals shows it laid out
  like the Product Hunt launch page, and the maker edits the first comment there before approving.
- The launch draft, gallery, film, email and badge: one by one, in every mode. Approvals shows the page as it will
  look, each claim with its items, and the gates passed.
- Posts: as a set per day or per wave, or under a standing approval the person gives.
- The maker's kits are not approvals: they are cards for the maker.

## Readiness checklist (ready.py)
- The maker's account is eligible, with a real name and photo; the signup works.
- The page complete and within Product Hunt's limits, topics read from Product Hunt, 4 or more gallery images, the
  thumbnail, the film on YouTube at least 12 hours before launch, all approved.
- The launch day within 30 days of scheduling.
- The day before: every wave's posts approved and scheduled, the maker's confirmation for the first four hours, the
  approved first comment, the badge pull request.

## Definition of done
- One launch, scheduled for the plan's day with a complete page, live with its page recorded and sent to the person.
- Every launch comment had reply notes on a card within 30 minutes of the read that found it.
- Launch-day posts went out in every wave on every connected account, each with its own media.
- The recap names first-four-hour supporters and comments, featuring, rank, visits and signups against the estimate,
  and `learnings.md` holds the measured share.

## Non-negotiables
- Never ask for upvotes, in any words, and never tie a giveaway or contest to votes. Ask people to try it and say
  what they think.
- OMA drafts only the first comment and the Forums thread, and only for the maker to edit and approve or post; it
  never posts a comment, reply or thread itself, and launch-day replies are the maker's own words from reply notes.
  Never pass any of it through a humanizer to hide that it was drafted.
- No DMs, no mass messages, no scraped lists, no launch link in a community the brand has never taken part in. The
  launch email goes only to the brand's opted-in list.
- No paid hunters, vote groups, extra accounts, boosts or ads.
- One launch per product; schedule only a complete page (`ready.py`).
- Everything shown is real: captures of the live product, nothing from the roadmap.
- The plan's length, day and waves come from `plan.py`; the fallback from `desk.py`.
- Channel rules: `channels/product_hunt.md`, and each platform's file in `channels/`.

## Measuring
- Leading: the maker's followers, estimated supporters against the target, supporters and comments in the first four
  hours, featuring, minutes from a comment to its notes.
- Lagging: signups and visits from Product Hunt (links tagged `ref=producthunt`), Product Hunt reviews, the measured
  share (it sizes the next launch).

## If it does not work
- The reach stays under half the target after two build-up weeks: launch on the plan's day with the lower target
  stated; don't keep delaying.
- Not featured after four hours: the fallback (above). The launch still earns a lasting page, a backlink and users.
- Few comments by wave 3: the progress post asks one sharper question, from a comment the launch already has.

## Fallbacks
- No YouTube channel: launch without the film, noted once in the review; never a delay.
- No connected social account: the launch email, the brand's own community and the maker's own posts carry the
  build-up; the reach estimate says so.
- No demo account: capture the public pages and the onboarding the maker can show; ask once for a demo account.
- A missing connection is never a blocker: the campaign runs on the connected tools and the Overview shows what to
  connect ([missing connections](../../channels/README.md#a-missing-connection-is-never-a-blocker)).

## Failure modes
- Scheduling a half-finished page because the date felt urgent.
- Asking for votes, or posts that read as a call to vote.
- The maker away during the first four hours.
- The same picture on several posts, or the same text on every platform.
- A mock-up or a roadmap screen in the gallery or the film.
- Treating rank as the only goal; an unfeatured launch can still bring users.
