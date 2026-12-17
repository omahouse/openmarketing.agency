# Blog: channel rules

Checked 2026-11-23.

## Who publishes
If the brand has no blog, plan the campaign on an OMA-managed local WordPress site: add `wordpress` to the campaign's `integrations` and tell the user to install and connect it in **Campaign → Tools** ([local apps](../references/campaign-tools.md#fill-missing-channels-with-omas-local-apps)). Draft articles while it isn't connected yet.

Use the campaign's connected CMS site by default when it fits the brief and supports the action. An OMA-managed local WordPress site is a normal destination when its CMS connection supports the write; seeing the site or managing its hosting does not prove CMS write access. Follow the [destination and blocker rules](README.md). Submit new articles through OMA. For authorized changes to an existing article's excerpt, metadata, or other specified fields, update those fields in place and read them back without asking for new-publication approval.

## Saving an article
Save an article as `kind: post` with the blog's `platform` (`wordpress`, `ghost` or `webflow`), so the card shows the page as it will look:
- `content.title`: the page title.
- `content.text`: only what readers see on the page, in Markdown. No slug, description, schema or notes about how the article was made.
- `content.fields`: the page fields the publisher sets, each as `{label, value}`: `Slug`, `Description`, `H1`, `Byline`, `Schema`; for a live page also `URL` and `Updated`, with `current` for its value now.
- `checks`: what the writer made sure of, as short phrases.

The publisher sets each field on the post and reads it back.

## Rules
- Every page must be useful to a person on its own. Google treats pages made mainly to rank, at scale, as scaled content abuse, whether a person or AI wrote them.
- Add something real to each page: first-hand experience, product data, screenshots, examples or a named expert.
- Name a real author with a short bio. Never invent authors, credentials or reviews.
- Comparison and alternatives pages are fair: describe competitors accurately, date the comparison, and say where a competitor is the better fit.
- Cite sources for facts and statistics. No invented numbers.
- Don't publish near-duplicate pages that differ only by a swapped keyword or city.

## Limits
- New pages and refreshes stay within the campaign's weekly caps.
- Programmatic pages go out only when each page has unique, useful content.

## Sources to re-check
- Google Search spam policies: https://developers.google.com/search/docs/essentials/spam-policies
- Creating helpful, reliable, people-first content: https://developers.google.com/search/docs/fundamentals/creating-helpful-content
