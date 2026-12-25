# Pinterest: channel rules

Checked 2026-12-04.

## Who publishes
The publisher uses the campaign's authorized official connector and the account the user connected, whatever its name. Every pin goes on one of the account's boards.

## Rules
- Pins link to a page with the same product or idea the image shows.
- Disclose paid partnerships with Pinterest's paid partnership tool.
- No misleading links or repeated identical pins.

## Formats and media
- Every pin needs an image or a video, a board and a destination link. Vertical 2:3 images work best.
- The destination link to the brand's own site carries one short name and no tracking tags, such as `?ref=lime-clog-pin` ([links that people see](../references/tracked-links.md)).
- Titles are at most 100 characters and descriptions at most 500.
- An image is a public https link or a published campaign preview file (`preview`), passed at delivery as its `url` (see social-publishing, Uploading preview media at delivery). Video pins need a brand-hosted link.

## When the platform says no
Kinds are explained in `references/social-publishing.md`. A `finish` with `next_step` `manual`, `wait_for_message` or `reconnect` answers `block_card`: your terminal can't write the board, so block your own card with `kanban_block`, kind `needs_input`, and that error as `reason`, then stop. For a wait, `retry` and complete your card.

| What happens | Kind | What to do |
|---|---|---|
| A rate limit or a posting cap | wait | `retry` with the platform's reset time |
| The destination link is flagged as spam or broken | content | Finish with `next_step: revise` |
| The board doesn't exist or access is missing | setup | Finish with `next_step: reconnect` |

## Public questions
- Pinterest has no comment replies or messages through the API; answer questions on the destination page.

## Limits
- Suggested starting cadence: up to 5 pins a day.

## Sources to re-check
- Pinterest API, pins: https://developers.pinterest.com/docs/api/v5/pins-create
- Pinterest community guidelines: https://policy.pinterest.com/en/community-guidelines
