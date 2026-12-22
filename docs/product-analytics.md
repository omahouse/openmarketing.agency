# Product analytics (PostHog)

OMA sends anonymous product analytics to OMA's PostHog project (project `836393`, US cloud,
`https://us.i.posthog.com`). This page is for the OMA team: how it is wired, what each event means, and how to
set up and check the PostHog project. The user-facing page is
[Privacy and product analytics](../oma-docs/content/docs/user/privacy.mdx).

## How it fits together

| Surface (`oma_surface`) | Code | Sends | Person (`distinct_id`) |
| --- | --- | --- | --- |
| `landing` | `oma-landing` repo: `src/components/Analytics.tsx`, Worker `/ingest` proxy in `src/worker.js` | page views, clicks, `install_command_copied` | anonymous visitor (cookie shared on `.openmarketing.agency`) |
| `docs` | `oma-docs/components/analytics.tsx` | page views, clicks | same visitor as `landing` |
| `console` | browser: `oma-console/components/product-analytics.tsx`; server: `oma-console/lib/server/product-analytics.ts` | route-shaped page views, masked clicks, server events | installation ID |
| `cli` | `oma-cli/src/product-analytics.ts` (supervisor and `oma` commands) | `stack_started`, `cli_command_ran` | installation ID |
| `agent` | `oma-agent/hermes_cli/oma_campaigns/product_analytics.py` | campaign and publication events | installation ID |

**One switch per installation.** The host file `.oma/analytics.json` (`{"enabled": true, "installId": "<uuid>"}`,
mode 0644, owned by the `.oma` owner) holds the choice. It is created on the first `oma install`/`oma start`, on by
default, and turned off by:

- Console **Settings → Privacy** (Console → `/api/settings/analytics` → host app manager `GET/POST /analytics`);
- `oma analytics enable|disable|status`;
- `DO_NOT_TRACK=1` or `OMA_ANALYTICS=0` where `oma install`/`oma start` runs (saved as off).

The CLI and supervisor read the file directly, the Console reads it through the app manager (cached 30 s, cleared on
change), and the agent reads `<HERMES_HOME>/../analytics.json` on every event. Plain Hermes, with no such file beside
its home, never sends. Test runs never send (`NODE_ENV=test` for the CLI and Console; the agent needs the file).

**Content stays out.** Events carry kinds, counts and outcomes only. The Console rewrites every URL to its route shape
(`/campaigns/:id/plan`), replaces the host with `console`, drops titles and referrers, and masks all text and attributes
in clicks. No session recording, surveys, heatmaps, feature flags or external scripts are loaded on any surface.

**Ad blockers.** The Console sends through its own `/ingest` route (Next rewrites); the landing page through the
Worker's `/ingest`; the docs through `https://openmarketing.agency/ingest` (override with `NEXT_PUBLIC_POSTHOG_HOST`).

## Event catalog

Every event has `oma_surface`. Install-side events also have `install_id`, `oma_version` and `oma_environment`
(`production` or `development`; checkouts and `dev-*` releases are `development`).

| Event | Surface | Properties |
| --- | --- | --- |
| `$pageview`, `$pageleave`, `$autocapture` | landing, docs, console | Console: route shape only |
| `install_command_copied` | landing | `manager` (npm, pnpm, bun, pipx, uv) |
| `stack_started` | cli | `first_start`, `scope`, `public_ingress`, `agent_browser`, `$set` (version, os, arch) |
| `cli_command_ran` | cli | `command`, `subcommand` (known words only), `outcome`, `duration_ms`, `os`, `arch` |
| `owner_registered` | console | `source` |
| `user_signed_in` | console | |
| `onboarding_started` | console | `start` (link, description, files), `files` |
| `onboarding_skipped` | console | |
| `onboarding_plan_change_requested` | console | `files` |
| `onboarding_plan_confirmed` | console | `campaigns_left_out` |
| `chat_message_sent` | console | `campaign_chat`, `characters` |
| `campaign_created` | agent | `play` (shipped plays only, else null), `mode`, `roles`, `tools` |
| `campaign_started` | agent | `play`, `first_start`, `mode` |
| `campaign_paused` | agent | `play` |
| `publication_approved` | agent | `kind`, `platform` |
| `publication_finished` | agent | `kind`, `platform`, `outcome` (published, held, failed) |

Add an event in the surface's own module, keep it to kinds and counts, add it to this table and to the user page.

## Set up the PostHog project

In PostHog (project `836393`):

1. **Settings → Project → Product analytics → Filter out internal and test users:** add the filter
   `oma_environment` *is not* `development`. Turn on "Filter out internal and test users" by default for new insights.
   Checkout stacks, `next dev` and local previews then stay out of the numbers.
2. **Settings → Project → General → Discard client IP data:** turn it on if you don't want IP addresses stored
   (country breakdowns from GeoIP stop working for new events). Recommended for the strongest privacy promise.
3. **Settings → Project → Web analytics / Toolbar → Authorized URLs:** add `https://openmarketing.agency` and
   `https://docs.openmarketing.agency`.
4. **Settings → Project → Session replay, Surveys, Heatmaps:** leave off. OMA's code disables them anyway.
5. **Data management → Properties:** describe `oma_surface`, `install_id`, `oma_version` and `oma_environment`, and
   mark the events above as verified so they show first in pickers.

## Insights to build

- **Activation funnel** (aggregated by unique persons, 14-day window): `stack_started` where `first_start = true` →
  `user_signed_in` or `owner_registered` → `onboarding_started` → `onboarding_plan_confirmed` → `campaign_started`
  where `first_start = true` → `publication_approved` → `publication_finished` where `outcome = published`.
- **Active installations:** unique persons with any event where `oma_surface` is `console`, `cli` or `agent`,
  weekly; break down by `oma_version`.
- **Where installs fail:** `cli_command_ran` where `outcome = failure`, broken down by `command` and `os`.
- **Publishing health:** `publication_finished` broken down by `outcome`, then by `platform`.
- **Plays in use:** `campaign_started` broken down by `play`.
- **Website to install:** landing `$pageview` → `install_command_copied` → docs `$pageview` on `/docs/user/quickstart`.
- **Surfaces at a glance:** total events broken down by `oma_surface`.

## Ship it

1. Merge the OMA monorepo branch and cut a release: the CLI, agent and Console ship together (the Console reads the
   setting through the new app-manager route, so an older host shows "Couldn’t read this setting" in Settings → Privacy).
2. Deploy the landing site first (`npm run deploy` in `oma-landing`): the docs send through its `/ingest`.
3. Deploy the docs site.

## Check that events arrive

- **Landing and docs:** open the site, accept the notice, click around; PostHog **Activity** shows `$pageview` with
  `oma_surface = landing|docs` within a minute. `respect_dnt` means a browser with Do Not Track on sends nothing.
- **Installation:** on a stack, `oma analytics status` prints the installation ID. Start the stack, open the Console and
  sign in, then filter Activity by `install_id = <that ID>`: `stack_started`, `cli_command_ran`, `user_signed_in` and
  Console `$pageview` events appear as one person. Start a campaign for `campaign_started`.
- **Off really is off:** `oma analytics disable`, reload the Console: no new events for that `install_id`.

## Forks

A fork can send to its own project: `OMA_POSTHOG_KEY` and `OMA_POSTHOG_HOST` for the CLI (and the Agent and Console
when set in their environments); `NEXT_PUBLIC_POSTHOG_KEY` (and `NEXT_PUBLIC_POSTHOG_HOST` for the docs) at build time
for the websites. The Console's `/ingest` rewrite targets OMA's US host at build time (`lib/product-analytics.ts`).
