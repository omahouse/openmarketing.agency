# Counting visits with Umami

Umami is OMA's own analytics app. It is for a site that has no analytics: when the site already has a tool such as GA4 or Plausible, the campaign uses that one and does not list `umami`. While Umami is not connected, visits and signups are a gap like any other, and no work waits for it.

## Put the tag on the site

The orchestrator starts this in the first campaign review that finds `umami_tracking` among its tools, and saves the result as `umami` in its notes (in the site record, when the play keeps one).

1. Call `umami_tracking` with the domain of the site this campaign sends people to. When it gives no tag, note its reason as a gap and call it again only in the weekly review.
2. Read the live HTML of the home page and of one page this campaign sends people to. When both hold the `website_id`, the tag is there: save today as the first day of data and go to step 6.
3. The tag is needed once for each site, not once for each campaign. When another campaign in `oma/campaigns/` lists `umami`, look on its board for an open card or pull request that adds the tag. When there is one, add no card: read the two pages again in the next review.
4. Otherwise queue one card to add it, by the way the site is built:
   - **A GitHub repository that this campaign can write to:** one `pull-request` publication that puts the tag, unchanged, in the `<head>` that every page shares. When the signup form is in the same repository, the same pull request calls `window.umami?.track('signup')` after a signup succeeds. It changes nothing else, and the owner merges it.
   - **Anything else:** one owner step with the tag to copy and where to paste it: just before `</head>` on every page. For OMA's WordPress: Appearance → Editor → Patterns → Footer, add a Custom HTML block at the end, paste the tag, Save.
     When the site has a signup, the same card ends with an optional step, marked as optional, that counts signups. It offers both ways, and the owner uses the one that fits:
     - The signup ends on its own page, such as a thank-you page: paste this on that page, after the tag: `<script>addEventListener('load', () => window.umami?.track('signup'))</script>`
     - The signup stays on the same page: the site's code calls `window.umami?.track('signup')` after the signup succeeds, never on the click.
     A signup page at another address of the brand, such as `app.rotafox.com`, needs the same tag too. The card is done when the tag is on the site, with or without this step. Never ask for the step again.
5. After it is live, read the two pages again. Save the first day of data only when both hold the `website_id`.
6. In each later review, until the notes have `signups_since`: when `/metrics` with `type=event` shows `signup`, save the day of the first one as `signups_since`, and ask the analyst to measure signups if the plan has them under its gaps.

Example (made up): Rotafox has no analytics, and its founder posts link to `rotafox.com`. The review of 4 May finds no tag on the home page or on `/pricing`, and no other campaign is adding one. It queues one owner card: the tag, and the optional step for signups. The founder pastes both on 5 May, both pages hold the tag, and the notes say `umami: {since: 2026-05-05}`. The first signup comes on 7 May, so the notes add `signups_since: 2026-05-07`.

## Read the numbers

For the analyst's collectors. Umami has no numbers from before the first day of data, so a window that starts earlier is `too early`, never zero.

| Number | Read it |
|---|---|
| Visits to a page, or that start on it | `/metrics/expanded` with `type` `path` or `entry`; the page's own row |
| Which links brought visits ([the link's name](tracked-links.md)) | `/metrics/expanded` with `type=query` and `search=ref=`: each row is a whole query, such as `ref=pricing-li`. Take the name out of it and add up the rows of one name |
| The same by day | The same call for each day |
| Visits through short links | `/metrics/expanded` with `type=utmContent` and `utmCampaign` as filter |
| Visits from another site | `/metrics/expanded` with `type=referrer`; the row is the host, such as `producthunt.com` |
| Signups by page, link or referring site | The first page view of each session that signed up (below) |

`/metrics/expanded` gives `visits`, `visitors` and `pageviews` for each row; plain `/metrics` gives visitors only.

Filter only by `path`, `referrer`, `query` or a UTM name. Umami ignores a filter it does not know, such as `entry` or `channel`, and answers with the numbers of the whole site.

**Signups by source.** Umami keeps the UTM tags, the query and the referrer on the page view where the visit arrived, not on the `signup` event. A report that filters the event by `utmSource` or `referrer` answers 0 even when there were signups. So:

1. Page through `/sessions` with `event=signup`.
2. For each session read `/sessions/{sessionId}/activity` and take the oldest row with `eventType` 1.
3. Its `urlPath` is the landing page, `urlQuery` holds `ref` and the UTM tags, and `referrerDomain` is the referring site.

When the site sends no `signup` event, signups are a gap, not zero.
