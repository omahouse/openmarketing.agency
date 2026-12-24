# The brand's own Discord server: channel rules

Checked 2026-11-24.

## Who publishes
The publisher uses the bot the brand installed on its own server. Submit new announcements and replies through OMA. OMA never uses a personal account; self-bots and user-bots are banned.

## Rules
- The bot posts in the server's own channels. No direct messages a member didn't ask for, and no DMs unrelated to the bot's function, such as advertising.
- Don't automate messages just to keep the server looking active.
- The bot says it's a bot, answers from the docs and the brand's own knowledge, links sources, and hands off to a person when it isn't sure.
- Never ask for or accept login credentials.
- Follow the server's own rules and Discord's Community Guidelines. Members under 13 aren't allowed on Discord.

## Limits
- Announcements: at most 1 a day.
- DMs to members who didn't ask: 0.

## Formats and media
- Messages are at most 2,000 characters, with up to 10 attachments.
- A link to the brand's own site carries one short name and no tracking tags, such as `?ref=pricing-discord` ([links that people see](../references/tracked-links.md)).
- Use threads for long answers and events for scheduled sessions.

## When the platform says no
Kinds are explained in `references/social-publishing.md`. A `finish` with `next_step` `manual`, `wait_for_message` or `reconnect` answers `block_card`: your terminal can't write the board, so block your own card with `kanban_block`, kind `needs_input`, and that error as `reason`, then stop. For a wait, `retry` and complete your card.

| What happens | Kind | What to do |
|---|---|---|
| Too many requests (the response says how long to wait) | wait | `retry` after that time |
| Slow mode in the channel | wait | `retry` after the slow-mode delay |
| Missing access or permission in the channel | setup | Finish with `next_step: reconnect` |
| The member doesn't accept DMs from server members | not allowed | Reply in the channel or thread instead |

## Public questions
- Answer in the channel or a thread so others can find it.
- Move to DMs only for account or order details, and only when the member agrees.

## Sources to re-check
- Discord Developer Policy: https://support-dev.discord.com/hc/en-us/articles/8563934450327
- Discord Community Guidelines: https://discord.com/guidelines
- Discord Platform Manipulation Policy: https://discord.com/safety/platform-manipulation-policy-explainer
