# Short links: channel rules

Checked 2026-12-23. Covers `shlink_api`, the brand's own short links on OMA's Shlink app. Short links are optional: they count clicks on the links a campaign shares, also when the brand has no web analytics. A campaign without `oma-shlink` in its tools uses the page's own address with one `ref` name ([links that people see](../references/tracked-links.md)).

## Where a short link goes
| Place | Link |
|---|---|
| A post, a first comment, or the first reply under a post | Short |
| A video description (YouTube 16:9) | Short |
| The website link on the brand's or founder's own profile | Short |
| An email sent from a mailbox, a slide, a printed code | Short |
| A newsletter or email sent through Listmonk or Ghost | Full: that platform counts clicks itself |
| Articles, site pages and docs, and links between them | Full: search engines read them |
| Directory listings, launch pages (Product Hunt and others), repositories and pull requests | Full: reviewers and readers check where a link goes |
| Answers and replies to people, in a community or under a post | Full, and only where a link is allowed: a short link there reads as spam |
| A link to any site that is not the brand's own | Leave it as it is |

## Make one
One short link for each post on each platform, so every post has its own count. Make it after the text passed its checks and just before you save the publication:

1. **Choose the ending:** it is the link's name ([how to name a link](../references/tracked-links.md)): `pricing-x`, `pricing-li`, `shift-swaps-yt`, and for a profile `x`, `linkedin`, `youtube`.
2. **Write the full address behind it:** the page's address with `utm_source` (the platform), `utm_medium=social`, `utm_campaign` (the campaign's play, such as `founder-posts`) and `utm_content` (the ending). Readers never see it, and web analytics gets every detail. Leave `ref` out of it.
3. **Create it** with `POST /rest/v3/short-urls`: `longUrl` (the full address), `customSlug` (the ending), `title` (the post's first words), and `tags`: the campaign's ID and the platform.
4. **Use `shortUrl`** from the answer in place of the full link. In `checks`, say where it goes, such as "Short link opens the pricing page".

When Shlink answers that the ending is in use, look at that link first: the same post in the same campaign means it is yours, so use it. Else add one word to the ending. When you rewrite a saved post, keep its short link. To send a live link somewhere else, `PATCH` its `longUrl`; never delete a link that is in a live post, because the post then opens an error page.

When `shlink_api` is missing or refuses, save the post with the page's address and `?ref=<name>`. Never hold a post, ask a person or make a card for a short link.

Example (made up): the X post about shift swaps links to `https://rotafox.example/changelog/shift-swaps`. The writer creates `customSlug: shift-swaps-x` with `longUrl` `https://rotafox.example/changelog/shift-swaps?utm_source=x&utm_medium=social&utm_campaign=founder-posts&utm_content=shift-swaps-x` and the tags `founder-posts` and `x`, and the saved post says `https://go.rotafox.example/shift-swaps-x`.

## Read the clicks
- `GET /rest/v3/short-urls/{ending}/visits` with `excludeBots=true`, `startDate` and `endDate` for one link; `GET /rest/v3/tags/{tag}/visits` for all of a campaign's links. Platforms open every new link themselves to build its preview, so always leave bots out.
- A click is one open of the link. It is not a visitor, a visit or a signup: never add clicks to visits, and call them clicks. Web analytics shows what the person did next, under the same ending in `utm_content`.

## Sources to re-check
- Shlink REST API: https://api-spec.shlink.io
