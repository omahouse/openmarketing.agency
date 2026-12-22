# Product analytics (PostHog)

OMA sends anonymous product analytics to OMA's PostHog project (project `836393`, US cloud,
`https://us.i.posthog.com`). This page is for the OMA team: how it is wired, and how to set up and check the PostHog
project. Every event and property is in [Everything OMA sends to PostHog](./posthog-events.md). The user-facing page is
[Privacy and product analytics](../oma-docs/content/docs/user/privacy.mdx).

## How it fits together

| Surface (`oma_surface`) | Code | Sends | Person (`distinct_id`) |
| --- | --- | --- | --- |
| `landing` | `oma-landing` repo: `src/components/Analytics.tsx`, Worker `/ingest` proxy in `src/worker.js` | page views, clicks, `install_command_copied` | anonymous visitor (cookie shared on `.openmarketing.agency`) |
| `docs` | `oma-docs/components/analytics.tsx` | page views, clicks | same visitor as `landing` |
| `console` | browser: `oma-console/components/product-analytics.tsx`; server: `oma-console/lib/server/product-analytics.ts` | route-shaped page views, masked clicks, server events | installation ID |
| `cli` | `oma-cli/src/product-analytics.ts` (supervisor and `oma` commands) | starts, commands, app operations and incidents | installation ID |
| `agent` | `oma-agent/hermes_cli/oma_campaigns/product_analytics.py`, `oma_workspace/owner_events.py` and `oma_workspace/usage_worker.py` beside it | campaigns and publications; every change the owner makes; finished tasks, AI usage and a daily sign of life | installation ID |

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

**Ad blockers.** The Console's browser events go to its own `/ingest/e/` route (`oma-console/app/ingest/e/route.ts`), and
its server hands on only the event body: never the sign-in cookie, the Console's address or any other browser header. The
landing page sends through the Worker's `/ingest`, which drops cookies; the docs through
`https://openmarketing.agency/ingest` (override with `NEXT_PUBLIC_POSTHOG_HOST`).

## Events

[Everything OMA sends to PostHog](./posthog-events.md) lists every event and property, what travels with each request, what
is never sent, and what isn't counted. Update it with every change to an event.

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
   mark our own events in [the list](./posthog-events.md#all-events-at-a-glance) as verified so they show first in pickers.

## Insights to build

Getting started:

- **Activation funnel** (unique persons, 14-day window): `stack_started` where `first_start = true` → `owner_registered` →
  `model_selected` where `outcome = success` → `onboarding_started` → `onboarding_research_finished` →
  `onboarding_plan_confirmed` → `campaign_started` → `publication_approved` → `publication_finished` where
  `outcome = published`. For the last step, add `publication_posted_by_owner` as an alternative (an action combining both).
- **Where setup fails:** events with a result (`model_selected`, `channel_connected`, `tool_connected` …) where
  `outcome = failure`, broken down by event and `status`.
- **Models chosen:** `model_selected` where `scope = workspace`, **First time for user**, broken down by `model`; and
  `installation_active` broken down by `model` for what they use now.

Whether they stay:

- **Retention:** first `campaign_started`, returning `installation_active`, weekly.
- **Active installations:** unique persons with `installation_active`, weekly; break down by `oma_version`, or by
  `campaigns_running` for the ones that really run something.
- **Trust:** `campaign_mode_changed` broken down by `mode`.
- **Planning ahead:** unique persons with `planned_post_added` or `planned_post_changed`, weekly; and how many
  `publication_drafted` have `planned = true`.

Whether the work is good:

- **Draft quality:** a funnel from `publication_drafted` where `revision = 1` to `publication_approved`, by `kind` and
  `platform`; beside it `publication_edited` and `publication_skipped`, the latter broken down by `reasons`.
- **Time to approve:** the median of `hours_since_draft` on `publication_approved`.
- **Agent reliability:** `agent_task_finished` broken down by `outcome`, then by `role` or `model`.
- **What a published post costs:** the sum of `cost_usd` on `ai_usage_daily` divided by the count of `publication_finished`
  where `outcome = published` (a formula, `A / B`). Installations on a subscription count as `0`.

Running it:

- **Incidents:** `incident_opened` broken down by `reason`; the median of `minutes_open` on `incident_recovered`.
- **AI clients:** `mcp_tool_called` broken down by `tool`, and by `outcome`.
- **Failing commands:** `cli_command_ran` where `outcome = failure`, broken down by `command` and `os`. A first
  `oma install` that fails isn't in it: there is no installation ID yet.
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
for the websites. The Console's browser events always carry the key in `oma-console/lib/product-analytics.ts`, so change
`POSTHOG_PROJECT_KEY` there as well.
