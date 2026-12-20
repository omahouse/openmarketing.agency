# Search foundation

The search foundation is the shared, read-only search evidence for the brand. The playbook uses it to decide the SEO program tier, and every SEO campaign plans from it instead of rebuilding its own copy. It has these files under `oma/brand/`:

- `research/search.md`: the narrative, with a dated source for every finding.
- `research/search/foundation.yaml`: the structured record below, checked by `scripts/validate_search.py <path-to-oma/brand>`.
- `research/search/properties.json` and `research/search/queries.json`: what the [search property check](#search-properties) saw. Only the check writes them.

Record what you observed. Mark what you could not measure as unmeasured with the reason, and never estimate a number you did not see. Use the bundled `seo` helpers (`sitemap_discovery.py`, `fetch_page.py`, `pagespeed_check.py`, `render_page.py`) when their runtime is ready, `web_search` and `web_extract` otherwise. Connected Search Console or Bing data is read-only evidence; don't connect or log in to anything.

## Search properties

List every host the brand publishes on first. Then, from the default profile, run `hermes --run-module hermes_cli.oma_campaigns search-properties <host> [<host> ...]` in `terminal` with every host (an onboarding card gives the same command through its helper). It asks the workspace's Composio connection, read-only, for the Search Console and Bing Webmaster properties of every connected account, and saves:

- `research/search/properties.json`: for each host, `search_console` and `bing` as one of the values below, the properties that cover the host, and `notes` (for example a property that covers only part of the host).
- `research/search/queries.json`: the top queries of each verified property that covers a host, up to 250 a property. Search Console rows are the last 90 days of final data.

| Value | Meaning |
| --- | --- |
| `verified` | A verified property covers the whole host. |
| `not_covered` | The tool is connected, but no verified property covers the whole host. |
| `not_connected` | No account is connected for the tool. |
| `unknown` | OMA could not check: Composio is not set up or did not answer. Never write `not_connected` for this. |

A domain property (`sc-domain:example.com`) covers the domain and every subdomain, never another registrable domain. A URL-prefix property covers only the URLs that start with it, so only an `https://` prefix at the host's root covers the whole host. Copy each host's values into `foundation.yaml` as the check gives them, and name the covering property in the host's `note`. Run the check again after you add a host. When `queries.json` has rows, build the keyword universe from those real queries with their clicks, impressions and positions, set `keywords.source` to `search_console` (or `bing` when only Bing returned rows), and use public search results only for groups the rows don't reach. `validate_search.py` refuses a host the check did not see, a value that differs from the check, and a `public_serp` keyword source when the check saved query rows.

## `foundation.yaml`

```yaml
as_of: 2026-12-04
maturity: new                      # new | growing | established
properties:                        # every host the brand publishes on
  - host: www.example.shop
    role: storefront               # storefront | marketing_site | blog | docs | help | app | other
    owned_domain: true             # false when the host belongs to a platform (for example example.wordpress.com)
    search_console: verified       # as the search property check found: verified | not_covered | not_connected | unknown
    bing: not_connected            # as the search property check found: verified | not_covered | not_connected | unknown
    note: Domain property sc-domain:example.shop covers this host.
  - host: example.wordpress.com
    role: blog
    owned_domain: false
    search_console: not_covered
    bing: not_connected
    note: No connected property covers it; blog links and rankings accrue to wordpress.com, not the store.
pages:
  source: sitemap                  # sitemap | crawl_sample | manual
  groups:
    - type: product                # home | category | product | pricing | feature | landing | comparison | blog | docs | help | location | other
      host: www.example.shop
      count: 11                    # null when the count could not be observed
      samples: ["https://www.example.shop/products/classic"]
platform:
  stack: Nuxt (Vue 3)
  rendering: server                # server | client | static | mixed | unknown
  change_route: unknown            # repository | cms | owner | unknown
keywords:
  source: search_console           # search_console | bing | paid_provider | public_serp (only when the check saved no query rows)
  groups:
    - name: Comparison with the category leader
      intent: comparison           # informational | commercial | comparison | transactional | navigational | local
      seeds: ["brand-a vs brand-b", "brand-a alternatives"]
      target_page_type: comparison
      evidence: research/search/queries.json (sc-domain:example.shop, 90 days); research/search.md#demand
    - name: Product category for a buyer
      intent: commercial
      seeds: ["lightweight clogs for women", "best everyday clogs"]
      target_page_type: category
      evidence: research/search/queries.json (sc-domain:example.shop, 90 days)
    - name: Care and sizing questions
      intent: informational
      seeds: ["how to clean foam clogs", "clog sizing guide"]
      target_page_type: help
      evidence: research/search.md#demand
search_competitors:
  - domain: publisher.example
    groups: [Comparison with the category leader]
baseline:
  measured: [search_console_queries, page_speed, index_spot_check]   # what this card measured
  unmeasured:
    - {what: field_core_web_vitals, reason: No Google API key for CrUX.}
eligibility:                       # every key, each with eligible and reason
  local: {eligible: false, reason: Online only; no locations or service area.}
  international: {eligible: false, reason: Sells to the United States only.}
  ecommerce: {eligible: true, reason: Product pages with prices; checkout not live yet.}
  video: {eligible: false, reason: No video library.}
  apps: {eligible: false, reason: No mobile app.}
gaps:
  - The blog is hosted on a platform domain, so search equity does not reach the store.
  - No Search Console property covers the blog host.
```

## What the playbook takes from it

- **Tier.** `new` sites with thin demand evidence usually start `standard`; a brand that depends on search, or a user who asks for full SEO, is `comprehensive`.
- **Ownership.** Hosting and property gaps go to Technical; keyword groups to Content; AI answer questions to AI Search; search competitors and link targets to Authority; eligibility decides Local and the conditional workstreams.
- **Measurement.** A host whose property is `not_covered` or `not_connected` can't supply a Search Console baseline. The campaign's first step records a public sample and asks the operator for the missing property.
