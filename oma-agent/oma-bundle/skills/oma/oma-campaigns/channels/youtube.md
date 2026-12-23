# YouTube: channel rules

Checked 2026-12-23.

## Who publishes
The publisher uses the official YouTube API. Submit new uploads and comment replies through OMA. Authorized edits to the title, description, or thumbnail of an existing video do not need publication approval.

## How an upload goes out
1. Claim the publication, then run `hermes --run-module hermes_cli.oma_campaigns.media upload <id> <revision> --files` with a terminal timeout of 600 seconds. YouTube takes a video as a file, never as a link, and the file goes over in pieces.
2. Call `YOUTUBE_UPLOAD_VIDEO` with the approved title and description, `videoFilePath` set to the video entry's `file` unchanged, `privacyStatus` `public` unless the task says unlisted, `categoryId` `28` (Science & Technology) for software and `22` otherwise, and up to five `tags` taken from the approved words.
3. Set the cover before anything links to the video: `YOUTUBE_UPDATE_THUMBNAIL` with the video's ID and the cover entry's `url` (JPG or PNG, under 2 MB).
4. Read the video back with `YOUTUBE_GET_VIDEO_DETAILS_BATCH` (`parts`: `snippet`, `status`, `contentDetails`): `privacyStatus` is what you asked for, `embeddable` is true and `hasCustomThumbnail` is true.
5. Finish with the video's ID as `provider_id` and `https://www.youtube.com/watch?v=<id>` as `url`.

One publication is one upload. When the upload's answer is missing or unclear, and on every later try, look for the video among the channel's newest first (`YOUTUBE_LIST_CHANNEL_VIDEOS`), and go on from step 3 when it is there. Leave a live video's `status` alone: an update that sets the privacy without `embeddable` turns embedding off, and the pages that show the video can't play it any more.

## Rules
- AI-made video uploads like any other; set `status.containsSyntheticMedia` when it is realistic ([AI-made media](../references/social-publishing.md#ai-made-images-and-video)). Never hold an upload for it.
- Turn on the paid promotion disclosure whenever there's a sponsorship or material connection, and say so in the video.
- Each video is made for viewers. Mass-produced or repetitive videos with little variation fall foul of YouTube's spam and inauthentic content policies.
- Use only music, footage and images you have the rights to use commercially.
- Titles and thumbnails match what the video shows.
- Never present actors, AI avatars or staff as real customers.

## Limits
- Suggested starting cadence: up to 2 uploads a day, subject to the account's actual upload limits.
- Reply to comments; don't post the same reply text on many videos.

## Formats and media
- Every upload is one video with a title of at most 100 characters and a description of at most 5,000 bytes (an accented letter is two, an emoji four). Neither may hold `<` or `>`.
- The campaign makes Shorts and 16:9 videos itself, script first and always with sound ([Reels and short video](../references/social-publishing.md#reels-and-short-video)).
- A Short is vertical and at most 3 minutes. Links in Shorts descriptions aren't clickable.
- A link in a description to the brand's own site carries one short name and no tracking tags, such as `?ref=pricing-yt` ([links that people see](../references/tracked-links.md)).
- Set "made for kids" correctly, add a custom thumbnail where the channel allows it, and mark altered or synthetic content. A post's media item with `role: cover` is that thumbnail: after the upload, set it with `YOUTUBE_UPDATE_THUMBNAIL` and the cover's `url`.
- Community posts can't be made through the API; hand them to a person.

## When the platform says no
Kinds are explained in `references/social-publishing.md`. A `finish` with `next_step` `manual`, `wait_for_message` or `reconnect` answers `block_card`: your terminal can't write the board, so block your own card with `kanban_block`, kind `needs_input`, and that error as `reason`, then stop. For a wait, `retry` and complete your card.

| What happens | Kind | What to do |
|---|---|---|
| The daily API quota is used up (`quotaExceeded`) | wait | `retry` with the reset at midnight Pacific time, in the person's time, as `retry_at`. Uploads have a quota of their own, 100 a day for the Google app the connection signs in with, so a shared app can run out before the campaign's first upload. |
| The channel's own daily upload limit is reached (`uploadLimitExceeded`) | wait | `retry` 24 hours ahead |
| The Google account has no YouTube channel (`youtubeSignupRequired`, or `YOUTUBE_LIST_CHANNELS` with `mine` lists none) | setup | Finish with `next_step: manual` and "This Google account has no YouTube channel yet. Create it at youtube.com/create_channel, then try again." |
| The cover is refused (403) because the channel isn't verified by phone | not now | The video stays published, with a picture YouTube picked. Finish with its receipt and the `note` "YouTube shows its own picture for this video until the channel is verified by phone at youtube.com/verify; then OMA can set the cover." |
| The video comes back `private` although you asked for public | not now | Never count it as published, and don't upload it again. Finish with `next_step: manual` and "YouTube kept this video private. Set it to Public in YouTube Studio, then try again." |
| The title or description is refused (`invalidTitle`, `invalidDescription`) | content | Finish with `next_step: revise` and what is too long or not allowed |
| The comment is held for review or comments are off | not now | Finish with the error |
| Upload or processing failed | content | Finish with `next_step: revise` |

## Public questions
- Questions about price, stock, sizing, an order, a discount or a complaint get a short public reply that invites the person to message the brand. Don't answer them in full in public. YouTube has no direct messages: point to the help or product page, or the brand's contact address.
- Don't paste the same reply under many videos.

## Sources to re-check
- Uploads, privacy and quota: https://developers.google.com/youtube/data/guides/quota_and_compliance_audits and https://developers.google.com/youtube/data/determine_quota_cost
- Upload errors: https://developers.google.com/youtube/v3/docs/errors
- Custom thumbnails: https://support.google.com/youtube/answer/72431
- YouTube, disclosing altered or synthetic content: https://support.google.com/youtube/answer/14328491
- YouTube spam, deceptive practices and scams policies: https://support.google.com/youtube/answer/2801973
- FTC rule on fake reviews and testimonials: https://www.ftc.gov/news-events/news/press-releases/2024/08/federal-trade-commission-announces-final-rule-banning-fake-reviews-testimonials
