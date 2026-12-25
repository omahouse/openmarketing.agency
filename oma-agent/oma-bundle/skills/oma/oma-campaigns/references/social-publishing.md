# Social publishing

How social and community campaigns pick the account, set when each publication goes live, get media, wait out platform limits and handle refusals. Each platform's specifics are in `channels/<channel>.md`; OMA checks saved drafts against `hermes_cli/oma_campaigns/schemas/platform-rules.json`.

## Which account posts

The account connected to the campaign is the one that posts, whatever its name or handle. The writer reads it before saving, so Approvals shows the real account:

1. **New post:** Use the connector's read-only account tool to identify the campaign's connected accounts on the platform. Save the connected account, even if its handle differs from the plan, the intake or brand research: don't ask about the difference, and don't block for it. When the owner chose the account in **Campaign → Tools**, OMA puts it on every Composio call and refuses any other, so leave `account` out of the call. With several connected accounts and no choice, take the one the user named, else the one that fits the brief; don't post to every account. Save a separate publication for each selected destination, with one explicit `account` per save.
2. **Reply or edit:** A reply in someone else's thread goes out from the connected account too. A reply in the brand's own conversation, or an edit, needs the account that holds it. When that one can't be reached, keep the finished copy on the task and follow the [blocked-work handoff](../channels/README.md#when-only-a-person-can-unblock-the-work) if the team can't resolve the target or access.
3. **Name the account fully:** `account` carries its `id`, its display `name`, its `handle` and its `avatar_url`: the profile picture's https link, from the same read-only account tool (for example `{"id": "urn:li:person:8d2", "name": "Ines Duarte", "handle": "ines-duarte", "avatar_url": "https://media.example.com/ines.jpg"}`). Approvals shows the post with that face, the way the platform will. Leave `avatar_url` out when the tool gives no picture; OMA reuses one saved earlier for the same account.
4. **Read back:** Record each publication ID and destination. An options list by itself does not route a publication: OMA refuses a save without one explicit `account` (and a target for a reply). If one delivery needs a retry, use its own publication ID.

Plans, jobs and personas name the platform ("the connected Instagram account") or a verified, specified target, not a handle copied from brand research. The publisher sends the approved revision unchanged. When the saved account isn't the connected one, the publisher posts from the connected account and adds it to the finish result as `account`, so History shows the account that posted.

Example (made up): a post is saved for `@rotafox` and the campaign's X connection is `@inesduarte`. The publisher posts it from `@inesduarte` and finishes with `{"provider_id": "18…", "url": "https://x.com/inesduarte/status/18…", "account": {"id": "77", "handle": "inesduarte"}}`. Nobody is asked.

## When the owner posts it ("you post")

OMA posts through the API whenever it can. `who_posts` in `hermes_cli/oma_campaigns/schemas/platform-rules.json` marks each platform's actions: `post`, `reply` (on the brand's own posts, mentions and messages), `reply_elsewhere` (in someone else's thread: set `"target": {"elsewhere": true}`), `message` and `profile`, each `api` or `person`. Save `"delivery": "person"` only for an action marked `person` (OMA refuses the other way round), or for a `reply_elsewhere` that the owner posts themselves, as their answer to "who posts" or the play says: OMA leaves that one to them on every platform. A platform that isn't connected is never a reason: save the draft for OMA to send. Its approval waits for the connection: Approvals shows the owner a locked Approve button that leads to Campaign → Tools, and OMA refuses the approval until then. Never leave a planned platform out because it isn't connected yet. Never mark a draft "you post" because posting looks hard, an account is new or a step might need checking.

Where the owner posts from their own account, save the publication with `"delivery": "person"`. It needs no connected account; `account`, when given, names the owner's own account there. Add `post_by`, the time after which it is no longer worth posting. Approvals shows it the way the platform shows it, where the owner can correct the words, approve it, open the thread, copy the text and tap "I posted it" (with the link if they have it), or skip it with a reason. OMA never posts it. Without a link, the publisher gets a card to find the owner's post with a read-only tool and record it with `publications found <id> <revision>`. Skips and their reasons are in `skipped-publications.jsonl` in the campaign folder.

## When it goes live

Every `publications save` needs `scheduled_at`, including updates with `--id`/`--revision`. It is the exact go-live time as an ISO-8601 timestamp with an explicit offset, for example `2035-01-01T09:30:00+05:45`. OMA refuses a save without it, or with a time more than 15 minutes in the past.

- **Orchestrator:** State the exact go-live time on every task that produces a publication, and queue those tasks only for the slots on the planning card, with the owner's approval time as their deadline ([how far ahead the team works](review-signals.md#how-far-ahead-the-team-works)). Take it from the plan, or choose a good time for the platform and audience in the owner's time zone. Before you choose, read the times already taken with `hermes --run-module hermes_cli.oma_campaigns.publications calendar --days N` (at most 62) and space out posts on the same account. For a reply or anything urgent, say to post as soon as approved.
- **Writer:** Save the time on the task. If the task has none, choose one the same way and note it on the task. For a reply or anything urgent, use the current time.
- **Update:** Keep the `scheduled_at` that `publications show <id>` returns unless the task moves it. A reviewer may have changed it in the Console Calendar.

OMA holds delivery until that time and shows it on the Console Calendar. A publication approved after its time goes out once it is approved.

## Media before words

Check the channel's rules for compatible media. Instagram, TikTok and Pinterest require media in every post; YouTube requires a video, not a still image. If only stills are available for YouTube, make a motion film from them ([Reels and short video](#reels-and-short-video)), never a slideshow.

Pick the media that serves the brief and works with the tools at hand. These are options, not a required sequence:

| Option | Source | How to use it |
|---|---|---|
| Reuse | Cleared brand assets, earlier campaign files, or other licensed media | Check reuse rights. Swipe-library copies are research only; obtain a cleared original independently if you want to use it. |
| Edit | Cleared media, including product photos, screenshots, and recordings where suitable | Crop, add captions, or make a carousel using an available layout or image tool and the brand's design guidance. |
| Create | An available authorized image, video, audio, or layout tool | Make an original graphic, diagram, illustration, animation, or mockup. A simple asset that fits the post is useful even if the preferred tool is unavailable. |

- Use verified photos, screenshots, or recordings to show how the product actually looks or works. Use generated mockups for illustration, clearly distinguished from real screenshots, demos, or evidence.
- Use only audio the brand owns or licenses. The APIs can't add a platform's music library.
- Label AI-made media only as [AI-made images and video](#ai-made-images-and-video) says, and note each file's source in the task.
- Never use the same image or video in two posts: see [One asset, one post](#one-asset-one-post).
- For delivery, give each item in `content.media` its `alt_text` and either a public HTTPS `url` or, on Instagram, Facebook, Threads, Pinterest, LinkedIn, X and YouTube, a published campaign preview file: `"preview": {"name": "<preview>", "version": <n>, "file": "<path in the preview>"}`. Publish made or edited media as a preview first (`hermes --run-module hermes_cli.oma_workspace.previews publish ...`); reviewers see it in Approvals; nothing is public before approval, and at delivery OMA puts the file online for the platform to fetch ([Uploading preview media at delivery](#uploading-preview-media-at-delivery)). No website, pull request or person is needed to host it. Write the caption for the chosen format and platform.
- TikTok fetches media only from the domain verified in its app, so it takes a link the brand already hosts there. Never ask a person to host a file.

### Uploading preview media at delivery

After claiming, the publisher runs `hermes --run-module hermes_cli.oma_campaigns.media upload <id> <revision>`. It works only once the publication is approved. It prints `media`: one entry per preview item, with its `asset_id`, `kind`, `role` when it has one, a document's `title`, and `url`. Pass `url` where the tool takes a link (Instagram `image_url` / `video_url`, Facebook's photo or video `url`, Threads `image_url` / `video_url`, Pinterest's image source, LinkedIn's `document_url`). An entry with `role: cover` is the video's cover, not a picture of the post: pass it as the cover (Instagram `cover_url`, the YouTube thumbnail), never as a carousel item. A document's page pictures (`role: page`) aren't in the list: they are the owner's preview.

- When the Console has a public HTTPS address and public files are set up, OMA copies the approved file into the Console's public files and `url` is its permanent `https://<console>/static/...` link. Running the command again returns the same link.
- Otherwise (the Console isn't reachable from the internet, as on a local install) Composio hosts the file through the workspace's Composio connection, including a For You connection. The entry then also has a `file` reference (`{name, mimetype, s3key}`), and its `url` is a signed link valid for one hour, or null. Pass `url` when it isn't null. Otherwise pass `file` unchanged where the tool takes a file (Instagram `image_file` / `video_file`, Facebook `photo` / `video`); on Threads or Pinterest, run the command again. Run it again for a retry too; never reuse an expired link. Composio deletes the file after 24 hours.

Some tools take only a file reference, never a link: LinkedIn's `images` in `LINKEDIN_CREATE_LINKED_IN_POST`, X's `media` in `TWITTER_UPLOAD_MEDIA` (pictures) or `TWITTER_UPLOAD_LARGE_MEDIA` (a video or GIF), and YouTube's `videoFilePath` in `YOUTUBE_UPLOAD_VIDEO` ([how an upload goes out](../channels/youtube.md#how-an-upload-goes-out)). For those, run the command with `--files`: every entry then has `file` as well, also when the Console has a public address, and `url` stays the Console's link where there is one. Pass `file` unchanged. On X, the upload returns a media ID; pass the IDs in `media_media_ids` of `TWITTER_CREATION_OF_A_POST`.

`--pages` prints only a document's page pictures, in page order. It is for LinkedIn's fallback when the PDF is refused (`channels/linkedin.md`); use it with `--files`.

If the command fails because Composio isn't connected, finish with `error` and `next_step: revise` so the campaign gives the media a public https `url`.

### LinkedIn document carousels

On LinkedIn, a carousel is a PDF document: LinkedIn shows it one page at a time with a page counter, and readers swipe through it. Make one when the point reads well as steps, a list or a short story.

1. **Design the pages** as pictures of one size, 1080 × 1350 (4:5) or 1080 × 1080: a hook page, one idea per page in large type, and a last page with the brand and what to do next. Most carousels have 5 to 12 pages.
2. **Make the PDF** from those pictures in page order, in `terminal` (for example with Pillow: `first.save("carousel.pdf", save_all=True, append_images=rest)`). LinkedIn takes up to 300 pages and 100 MB; a preview file also holds at most 100 MB.
3. **Publish one preview** with the PDF and the page pictures beside it: `carousel.pdf`, `01.jpg`, `02.jpg` and so on.
4. **Save the post** with one `document` item for the PDF, with its `title` (LinkedIn shows it on the document) and `alt_text`, then one `image` item with `role: page` per page, in page order:

```json
"media": [
  {"asset_id": "pricing-deck", "kind": "document", "title": "5 pricing mistakes from our first year",
   "alt_text": "Eight pages on the pricing mistakes a bakery app made and what it changed.",
   "preview": {"name": "pricing-carousel", "version": 1, "file": "carousel.pdf"}},
  {"asset_id": "pricing-deck-p1", "kind": "image", "role": "page", "alt_text": "5 pricing mistakes from our first year",
   "preview": {"name": "pricing-carousel", "version": 1, "file": "01.jpg"}},
  {"asset_id": "pricing-deck-p2", "kind": "image", "role": "page", "alt_text": "Mistake 1: one price for every shop",
   "preview": {"name": "pricing-carousel", "version": 1, "file": "02.jpg"}}
]
```

The owner sees the pages in Approvals. The publisher sends the PDF and never the page pictures, except when LinkedIn refuses the PDF: then the pages go out as a picture post (at most 20 pages). A document post carries nothing else: no other picture, video or cover. OMA refuses page pictures on any platform but LinkedIn, and a document on platforms that don't take one.

### Reels and short video

Instagram, Facebook, TikTok, YouTube Shorts and Threads reward short vertical video, so a social plan mixes it in: on Instagram, about one post in three is a Reel alongside carousels and single images. A campaign never runs on one format just because stills are easier to make. The campaign's [video maker](video-production.md#set-up-the-video-maker) makes the video itself; no person edits or assembles it, and it never waits for footage. When the brand sends clips of somebody using the product, they go in. These steps cover Reels, Shorts and ordinary 16:9 YouTube videos.

1. **Script first:** the writer finishes the script before anyone makes a shot: a hook in the first second, 3 to 6 beats whose on-screen words carry the point without sound, the music's mood, and the caption. For each beat it says what happens to the product, never panels, positions or widths. A Reel or Short runs 10 to 30 seconds; a 16:9 YouTube video runs as long as its script needs.
2. **Make the shots:** render a motion film, 1080 × 1920, or 1920 × 1080 for a 16:9 YouTube video: with `physical-product-video` for a physical product, `digital-product-video` for an app or files, `service-video` for work done for people, otherwise with `cinetic`. For footage, use the connected video tool when there is one (find it with `COMPOSIO_SEARCH_TOOLS`), or verified product recordings. Design the cover frame with `thumbnail-design`. Where a video skill says otherwise, these rules win:
   - Take only colours, fonts, logo and tone from the brand's design system, never its layout. A still post's card, with the product in a rounded panel, is not a video shot.
   - The product fills the frame. Leave no third of the frame empty.
   - The product itself moves: it drops in, slides, tilts, lands. A slow zoom or pan over a still is not motion.
   - Change the shot size from one beat to the next, such as a close detail after the whole product.
   - Set the words large, over the picture.
3. **Add sound to every video:** licensed music and a few quiet effects that land on what happens on screen (`physical-product-video` and `cinetic` fetch both with their licences). Use only audio the brand owns or licenses. List every track and effect in `CREDITS.md`, and put any credit line a licence requires in the caption or description.
4. **Export the MP4** (a `physical-product-video` or `cinetic` render already is one; check it against these specs, and use `ffmpeg` in `terminal` for the rest): H.264 video with `yuv420p`, 30 fps, `+faststart`, AAC audio, on-screen text burned in. Keep the file under 100 MB, so it fits a campaign preview, and publish the full-quality file, never a smaller copy. Check it with `ffprobe` before publishing: a file with no audio stream isn't finished.
5. **Publish it** as a campaign preview with a cover frame (`cover.jpg`) beside it, and save the post with one `video` media item pointing at the MP4 plus one `image` media item with `role: cover` pointing at `cover.jpg`. On Instagram the publisher posts a single video as a Reel (`media_type` `REELS`), passing the preview's `url` as `video_url` or its `file` as `video_file`, and the cover's `url` as `cover_url`. On YouTube it sets the cover as the video's thumbnail after the upload (`YOUTUBE_UPDATE_THUMBNAIL` with the cover's `url`); a channel that can't take custom thumbnails yet keeps the frame YouTube picks, and the publisher notes that on its result instead of failing the post. Other platforms don't take a cover through their API, so leave it out there.

The same rules as for stills apply: [AI-made media](#ai-made-images-and-video) posts like any other, and [each video goes out once](#one-asset-one-post).

### AI-made images and video

Images, carousels, Reels and clips made with an image or video tool are ordinary campaign media: make them, save the post and let Approvals and the publisher send it like any other. Being AI-made is never a reason to hold, skip or block a post, to raise a Blocked card, or to ask a person to label, check or upload it.

Disclose in the same post, where the platform asks for it:

- **An API setting exists:** set it when the media is realistic AI-made footage or imagery. TikTok: `is_aigc`. YouTube: `status.containsSyntheticMedia`.
- **No API setting** (Instagram, Facebook, Threads, X, Pinterest, LinkedIn): a realistic AI-made video, or a realistic picture of people, places or events, gets one plain caption line such as "Made with AI." The platforms' own labels apply automatically from the file's metadata; there is nothing for a person to switch on.
- **Nothing to disclose:** designed graphics, stat cards, charts, illustrations, text on a background and carousels built from them, and edits that don't change what a real photo shows.

Never present AI-made people as real customers, staff or results, and never pass a generated mockup off as a real screenshot or demo.

### One asset, one post

Each image or video goes out in one post only. Make or pick new media for every post, including the same idea adapted for another platform; a carousel's slides belong to that carousel. OMA refuses to save a publication whose media file (the same bytes, or the same public link) is already in another publication of the campaign that is drafted, waiting, approved or published, unless that one is the very same post (same words and media) saved for another account. Media from a failed or deleted publication is free again. For a LinkedIn document, OMA compares the PDF, not its page pictures, so two carousels may end on the same page. Brand logos and the profile kit's avatar and banner aren't post media and stay reusable.

## What a reply answers

A reply's `target` says what it answers, so the reviewer sees the reply where it will sit and the publisher makes the right call:

| `target.type` | The reply | Also give |
|---|---|---|
| `post` | Comments on a post, video or story. On X, Threads and Bluesky every reply answers a post. | The post's `title` and `community` (such as r/selfhosted) where it has them |
| `comment` | Answers one comment under a post | `parent`: the post the comment is under, with its `id`, `url`, `title` and author |
| `message` | Answers a message in a Discord, Slack or Telegram channel, or a WhatsApp chat | `community`: the channel, such as #ai-tools |
| `review` | Answers a review of the business | The review's words in `text` |

Copy `id`, `url`, the author (`author_name`, `author_handle`), the words (`text`) and `posted_at` from what you read. Add `stats` (`score` for votes, points, likes or reactions, plus `comments`, `shares`, `views`) only as the platform showed them. When `type` is left out, OMA reads it from the platform's ID or link (a Reddit `t1_` ID or comment link, a YouTube `lc=` link, a Facebook `comment_id`, an Instagram `/c/` link, a LinkedIn comment URN); if it can't tell, the reply shows under a post.

Give every draft a `rationale`: one or two plain sentences on why it says what it says, such as "Priya asked what other IT teams allow, so this answers with our reason first." List in `checks` up to six short phrases that are true of this draft, such as "Says we make it" or "No link". The reviewer sees both beside the draft. OMA drops `checks` when the reviewer changes the words.

## Threads, first replies and first comments

A thread on X or Threads, or a post whose link belongs in the first reply, is one publication: put a line containing only `---` between the posts. OMA checks each post against the platform's limit. The publisher posts the first part, then each next part as a reply to the previous one, from the same account, and records the first post's URL. If a later part fails, it records what went out and retries only the rest; it never reposts a part that is live.

On LinkedIn the same line separates a post from its one first comment, where a link goes. The owner sees and approves both, and the publisher adds the comment under the live post ([steps](../channels/linkedin.md#first-comment)). On other platforms the line has no meaning and would go out as text.

Two rules hold for a link in any campaign:

- **It carries one short name** and no tracking tags, because readers see the link itself ([links that people see](tracked-links.md)).
- **When it is in the first comment or the first reply, the post says so.** The post tells what the link gives and where it is, because a reader can miss a comment. The comment gives one more useful fact with the link, never only a label such as "The guide:".

## When the platform says no

Every refusal is one of five kinds:

| Kind | Examples | What the publisher does |
|---|---|---|
| wait | Rate limit, daily or monthly cap, media still processing, slow mode | Run `publications retry <id> <revision>` with `retry_at` from the platform's reset time and `reason`: one short, polite sentence for the person on what the platform said and when it resets. A wait of up to an hour goes out again by itself, up to 6 times: OMA waits twice what the platform named, and longer after each refusal (15 minutes, then 30, 60… at most 4 hours), because a try at the very minute often gets a longer wait. So the sentence never says when it goes out again. A longer one goes back to Approvals with that sentence and the reset time as its new time, so the person approves it again or picks another time; a launch film keeps their yes and goes out by itself then, up to 3 times. Then complete the card; OMA queues a new one. Never wait or loop inside a run. |
| not now | Closed messaging window, private reply already sent, replies limited by the author | Don't retry. Finish with `error` and `next_step: manual` when a person can still send it from the app, or `wait_for_message` when a new message from the person reopens the window |
| not allowed | Messaging someone who never contacted the brand, DMs turned off, an action the API doesn't offer, a scope or auth method the connector's sign-in can't grant (X profile edits need OAuth 1.0a; Reddit's need `modconfig`) | Don't send. Reply publicly where that fits, or hand the material to a person |
| content | Duplicate post, wrong media format, rejected by policy, removed by moderators | Finish with `next_step: revise` so the campaign revises it |
| setup | Missing permission, wrong account type, unaudited app, expired token | Finish with `next_step: reconnect` and name the action in Campaign → Tools, only when signing in again there can fix it ([reconnects](../channels/README.md#ask-only-for-a-reconnect-the-console-can-do)) |

An unclear outcome, such as a timeout, is checked on the platform before anything else. Never send twice.

A `finish` with `next_step` `manual`, `wait_for_message`, `reconnect`, `needs_input`, `account_password` or `sender_mismatch` leaves the publication approved and answers `block_card`. Your terminal can't write the board, so block your own card with `kanban_block`, kind `needs_input`, and the error as `reason`: the card is where the delivery stands. The owner tries the same approved copy again on that card, now or at a time they pick, or drops it, in Approvals. Stop the run there: don't complete or retry that card, and nobody drafts a replacement. `revise`, `already_listed`, `paid_only`, `sign_in_only`, `site_broken`, `captcha_only` and an error without a next step are final.

When a person must act, use the [blocked-work handoff](../channels/README.md#when-only-a-person-can-unblock-the-work). For a permitted manual reply, include the original message link and the approved reply; a handoff never bypasses a pending OMA decision.

## Public questions

- Questions about price, stock, sizing or fit, orders, delivery, discounts or complaints get a short public reply that invites the person to message the brand. Don't answer them in full in public, and never ask for personal details there.
- Where the platform allows a private reply to a comment (Instagram and Facebook: one per comment, within 7 days), send it; say "we've sent you a DM" only after it went out.
- Where it doesn't (X without open DMs, TikTok, LinkedIn, YouTube), point to messages, the help page or the product page instead.
- Complaints and safety issues go to a person on the board, with a short public acknowledgement only.
- General questions, such as care or materials, are answered in public; they help the post.
- Vary the wording and reply in the person's language. Identical replies look like spam.
