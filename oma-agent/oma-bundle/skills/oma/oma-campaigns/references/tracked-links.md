# Links that people see

People read the link itself in a post, a comment, a video description and a profile. A row of tracking tags with a long ID takes more room than the words around it and looks like an advert. So a link that people see carries one short name and nothing else. OMA's record of the post already holds the network, the campaign and the day.

## Give the link a name

The topic in one or two words, then the place: `pricing-li`, `pricing-x`, `shift-swaps-yt`. Lowercase letters, digits and hyphens, at most 30 characters, in words a reader understands. Never a code, a date alone or an ID.

- Each post on each platform has its own name. When a name is in use, add one word: `pricing-teams-li`.
- An answer in a community is named by the place alone, such as `reddit-barista`: a name about a campaign reads as an advert there.
- The link on a profile is named by the place alone: `x`, `linkedin`, `youtube`, `instagram`, `tiktok`.

| The campaign has | The link |
|---|---|
| `shlink_api` | The short link that ends with the name: `https://go.rotafox.example/pricing-li` ([short links](../channels/short_links.md)) |
| no `shlink_api` | The page's address with `ref` and the name: `https://rotafox.example/pricing?ref=pricing-li` |

- No `utm_` tag and no other tag of your own. When the page's address already has a query, add `&ref=…` to it.
- Open the link once before you save the post: it opens the page.
- A link to a site that is not the brand's own stays as it is.
- A link that hides behind a button or a word, as in an email, may carry the full tags: nobody reads it.

Example (made up): Rotafox posts about shift swaps on LinkedIn and on X, without Shlink. The LinkedIn comment ends with `https://rotafox.example/changelog/shift-swaps?ref=shift-swaps-li`, and the first reply on X with `…?ref=shift-swaps-x`. On Monday the review shows 14 visits for the first name and 3 for the second.

## Read the visits

For the analyst's collectors: one row for each day and name, with the dimension `{"link": "<name>"}`. The campaign's names are in the links of its own publications and profile updates; leave out names that are not there, because another campaign may use them.

The name is in the address of the page where the visit started:

| Tool | Where to read it |
|---|---|
| Google Analytics | Sessions by landing page with its query (`landingPagePlusQueryString`) |
| Plausible | The visit's source: Plausible takes it from `ref` |
| PostHog | The address where the session started (`$entry_current_url`) |
| Umami | [Counting visits with Umami](umami.md) |
| Another tool | The first page address of the visit, with its query |

- Take the name from `ref`. A visit through a short link has it in `utm_content`, because the hidden address behind the short link keeps the full tags.
- Compare the whole name: `pricing-x` is not `pricing-x-teams`, and the platform may add tags of its own after it, such as `&fbclid=…`.
- A post from before links had names carries its publication ID in `utm_content`. Save that ID as the name.
- When the tool cannot read the address where a visit started, the visits from links are a gap, not zero.
