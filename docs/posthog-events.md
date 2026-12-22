# Everything OMA sends to PostHog

The complete reference for OMA's product analytics: every event, every property, what travels with each request, and what
is never sent. For how it is wired and how to set up the PostHog project, see
[Product analytics](./product-analytics.md). The user-facing page is
[Privacy and product analytics](../oma-docs/content/docs/user/privacy.mdx).

Written from the code and checked against recorded traffic from the Console, the docs and the landing page
(`posthog-js` 1.467.3). [How to check it again](#check-this-page-against-real-traffic) is at the end.

- [Where events come from](#where-events-come-from)
- [Where the key and the IDs live](#where-the-key-and-the-ids-live)
- [All events at a glance](#all-events-at-a-glance)
- [Properties every event has](#properties-every-event-has)
- [CLI events](#cli-events)
- [Agent events](#agent-events)
- [Console events](#console-events)
- [Landing page and docs events](#landing-page-and-docs-events)
- [What posthog-js adds in the browser](#what-posthog-js-adds-in-the-browser)
- [What travels with the request](#what-travels-with-the-request)
- [What is stored in the browser and on the host](#what-is-stored-in-the-browser-and-on-the-host)
- [What is never sent](#what-is-never-sent)
- [What isn't counted](#what-isnt-counted)
- [Adding or changing an event](#adding-or-changing-an-event)

## Where events come from

Everything goes to PostHog project `836393` on US cloud (`https://us.i.posthog.com`). `oma_surface` says which side sent it.

| `oma_surface` | Sent by | Route to PostHog | Who it is counted as (`distinct_id`) |
| --- | --- | --- | --- |
| `cli` | The `oma` command and the supervisor on the host | Direct, `/batch/` | The installation ID |
| `agent` | The Hermes agent on the host | Direct, `/batch/` | The installation ID |
| `console` | The Console's server, and the browser of whoever has it open | Server: direct, `/batch/`. Browser: the Console's own `/ingest/e/` | The installation ID |
| `docs` | The reader's browser | `https://openmarketing.agency/ingest/e/` | A random visitor ID |
| `landing` | The visitor's browser | `https://openmarketing.agency/ingest/e/` | The same visitor ID as `docs` |

The **installation ID** is a random UUID made on the first `oma install` or `oma start` and kept in `.oma/analytics.json`.
One installation is one PostHog person, however many people use its Console. Nothing links the website's visitor ID to an
installation ID, so a visit can't be followed into an install.

## Where the key and the IDs live

The project key (`phc_…`) is a constant in the code, once per surface, so no build needs a secret or a variable for it. A
project key is public by design: it can only send events, not read them. A key that can read (`phx_…`) must never be put
here.

| Surface | Where the key is | When it is fixed | What overrides it |
| --- | --- | --- | --- |
| cli | `POSTHOG_PROJECT_KEY` in `oma-cli/src/product-analytics.ts` | Compiled into the `oma` binary | `OMA_POSTHOG_KEY` when it runs |
| agent | `POSTHOG_PROJECT_KEY` in `oma-agent/hermes_cli/oma_campaigns/product_analytics.py` | Read from the source when it runs | `OMA_POSTHOG_KEY` when it runs |
| console | `POSTHOG_PROJECT_KEY` in `oma-console/lib/product-analytics.ts` | Built in by `next build` | `OMA_POSTHOG_KEY` when it runs, for server events only. Browser events always use the constant |
| docs | `POSTHOG_KEY` in `oma-docs/components/analytics.tsx` | Built in by the docs build | `NEXT_PUBLIC_POSTHOG_KEY` at build time |
| landing | `POSTHOG_KEY` in `src/components/Analytics.tsx` of `oma-landing` | Built in by the site build | `NEXT_PUBLIC_POSTHOG_KEY` at build time |

To move OMA to another project, change all five. The project ID (`836393`) isn't in the code: PostHog works the project out
from the key. The installation ID isn't in a build either: every host makes its own and keeps it in `.oma/analytics.json`.

## All events at a glance

| Event | Surface | When it is sent | Own properties |
| --- | --- | --- | --- |
| [`stack_started`](#stack_started) | cli | The stack has started and is ready | `first_start`, `scope`, `public_ingress`, `agent_browser`, `$set` |
| [`cli_command_ran`](#cli_command_ran) | cli | A counted `oma` command ended | `command`, `subcommand`, `outcome`, `duration_ms` |
| [`campaign_created`](#campaign_created) | agent | A campaign was installed, still paused | `play`, `mode`, `roles`, `tools` |
| [`campaign_started`](#campaign_started) | agent | A campaign started or resumed | `play`, `first_start`, `mode` |
| [`campaign_paused`](#campaign_paused) | agent | A campaign finished pausing | `play` |
| [`publication_approved`](#publication_approved) | agent | The owner approved a draft | `kind`, `platform` |
| [`publication_finished`](#publication_finished) | agent | OMA's publisher recorded a result | `kind`, `platform`, `outcome` |
| [`owner_registered`](#account-and-chat) | console (server) | The owner account was created in the Console | `source` |
| [`user_signed_in`](#account-and-chat) | console (server) | Someone signed in | none |
| [`chat_message_sent`](#account-and-chat) | console (server) | A new chat message was sent | `campaign_chat`, `characters` |
| [`onboarding_started`](#onboarding) | console (server) | The project details reached the agent | `start`, `files` |
| [`onboarding_skipped`](#onboarding) | console (server) | Project setup was skipped | none |
| [`onboarding_plan_change_requested`](#onboarding) | console (server) | Changes to the plan were asked for | `files` |
| [`onboarding_plan_confirmed`](#onboarding) | console (server) | The plan was confirmed | `campaigns_left_out` |
| [`install_command_copied`](#landing-page-and-docs-events) | landing | The install command was copied | `manager` |
| [`$pageview`](#what-posthog-js-adds-in-the-browser) | console, docs, landing | A page opened | see the section |
| [`$pageleave`](#what-posthog-js-adds-in-the-browser) | console, docs, landing | A page was closed or left | see the section |
| [`$autocapture`](#what-posthog-js-adds-in-the-browser) | console, docs, landing | A click, a changed field or a submitted form | see the section |
| [`$rageclick`](#what-posthog-js-adds-in-the-browser) | console, docs, landing | Several quick clicks in one place | see the section |
| [`$opt_in`](#what-posthog-js-adds-in-the-browser) | console, docs, landing | Analytics was accepted or turned back on | see the section |

Names starting with `$` are PostHog's own; `posthog-js` sends them. The rest are ours.

## Properties every event has

| Property | Values | On | Meaning |
| --- | --- | --- | --- |
| `oma_surface` | `cli`, `agent`, `console`, `docs`, `landing` | all | Which side sent it |
| `oma_environment` | `production`, `development` | all | See below |
| `install_id` | UUID | cli, agent, console | The installation ID, the same as `distinct_id` |
| `oma_version` | such as `1.2.3`, `dev`, `source` | cli, agent, console | The version of the side that sent it |
| `$lib` | `oma-cli`, `oma-agent`, `oma-console-server`, `web` | all | What sent it. `web` is `posthog-js` in a browser |
| `distinct_id` | UUID | all | Who it is counted as |
| `timestamp` | ISO time | all | When it happened, by the sender's clock |

`oma_environment` is `development` when:

- **cli:** the command or supervisor runs from a source checkout.
- **agent:** the agent's release name starts with `dev`, or it runs from source.
- **console:** the Console isn't a released image (it has no `OMA_VERSION`), or its `OMA_ENVIRONMENT` isn't `production`.
- **docs, landing:** the page is open on `localhost`, `127.0.0.1` or `[::1]`.

## CLI events

Code: `oma-cli/src/product-analytics.ts`. Both events also have `os` (`darwin` or `linux`) and `arch` (`arm64` or `x64`).

### `stack_started`

Sent by the supervisor once the stack is ready. Not sent when a start fails.

| Property | Type | Meaning |
| --- | --- | --- |
| `first_start` | boolean | The Console had never run on this installation: it had no database when the start began. If the very first start fails after the Console came up, the next one says `false` |
| `scope` | `stack` or `core` | Whether the whole stack or only its core was started |
| `public_ingress` | boolean | Whether public access is set up |
| `agent_browser` | boolean | Whether the agent browser (Camofox) is on |
| `$set` | object | Person properties kept on the installation: `oma_version`, `os`, `arch` |

### `cli_command_ran`

Sent when a counted command ends, whether it worked or not.

| Property | Type | Meaning |
| --- | --- | --- |
| `command` | string | One of the commands below |
| `subcommand` | string or null | The next word, only if it is one listed below. Any other word is sent as `null`, never as typed |
| `outcome` | `success`, `failure` or `stopped` | How the command ended; `stopped` is Ctrl+C. The error message is not sent |
| `duration_ms` | integer | How long the command ran. For `dev` and `start --foreground` that is how long the stack stayed up |

| Counted commands | Subcommands sent |
| --- | --- |
| `install`, `upgrade`, `uninstall`, `reconfigure`, `setup`, `register`, `reset-password`, `configure-agents`, `updates`, `versions`, `dev`, `dev-setup`, `dev-start`, `dev-clean` | none |
| `start` | `agent`, `console`, `camofox`, `--foreground` |
| `stop`, `restart` | `agent`, `console`, `camofox` |
| `service`, `maintenance`, `camofox` | `enable`, `disable` |
| `hosting` | `setup`, `enroll` |
| `tunnel` | `start` |
| `ingress` | `setup` |
| `console` | `provision`, `set`, `domain` |
| `mcp` | `enable`, `disable`, `key` |
| `apps` | `install`, `remove`, `update`, `init` |

## Agent events

Code: `oma-agent/hermes_cli/oma_campaigns/product_analytics.py`. Only an agent whose home is `.oma/agent`, beside an
`analytics.json`, sends anything. Plain Hermes never does.

Three properties come up more than once:

- **`play`**: the ID of the play the campaign came from, only when that play ships with OMA (`buying-intent-listening`,
  `directory-listings`, `founder-posts`, `product-hunt-launch`, `seo-blog-engine`, `technical-seo-sweep`, `tutorials`).
  `null` for a custom campaign or the owner's own play, because its name could name the brand.
- **`kind`**: `post`, `reply`, `directory-listing`, `product-launch`, `pull-request` or `profile-update`.
- **`platform`**: where the publication goes. For posts and replies, a platform such as `x`, `linkedin` or `reddit`. For
  directory listings and launches, the ID of the directory or launch site, including any a campaign added to OMA's own
  catalog. Never an account name.

### `campaign_created`

| Property | Type | Meaning |
| --- | --- | --- |
| `play` | string or null | See above |
| `mode` | `yolo`, `approve`, `control` or `default` | How much needs the owner's approval. `default` means the campaign didn't set one, and it works as `approve` |
| `roles` | integer | How many agents it has |
| `tools` | integer | How many integrations it lists |

### `campaign_started`

Sent on every start and resume.

| Property | Type | Meaning |
| --- | --- | --- |
| `play` | string or null | See above |
| `first_start` | boolean | This start queued the campaign's kickoff tasks. A campaign without kickoff tasks always says `false`, also the first time |
| `mode` | `yolo`, `approve` or `control` | As above. A campaign that didn't set one says `approve` here |

### `campaign_paused`

`play` only. Sent once the campaign's running work has stopped, not when Pause was pressed.

### `publication_approved`

`kind` and `platform`. Sent once per approval; approving the same revision again isn't counted again.

### `publication_finished`

`kind`, `platform` and `outcome`:

| `outcome` | Meaning |
| --- | --- |
| `published` | It went out |
| `held` | It hit a problem the owner can fix, and waits for them |
| `failed` | It hit a final error, or the owner chose on its card not to send it |

A publication that is held and later goes out sends two events: `held`, then `published`.

## Console events

The server sends the events in this section (`oma-console/lib/server/product-analytics.ts`). The browser sends page views
and clicks, described under [What posthog-js adds in the browser](#what-posthog-js-adds-in-the-browser).

### Account and chat

| Event | Property | Meaning |
| --- | --- | --- |
| `owner_registered` | `source`: always `console` | The owner account was created on the Console's own page. `oma register` on the host shows up as `cli_command_ran` instead |
| `user_signed_in` | none | A sign-in with email and password. The automatic sign-in right after registering isn't counted again |
| `chat_message_sent` | `campaign_chat`: boolean | Whether it was sent in a campaign's chat |
| | `characters`: integer | How long the message was. The message itself is not sent |

### Onboarding

| Event | Property | Meaning |
| --- | --- | --- |
| `onboarding_started` | `start`: `link`, `description` or `files` | What the owner gave: a website or GitHub link, a description, or only files. Not the link, text or files themselves |
| | `files`: integer | How many files were attached |
| `onboarding_skipped` | none | Project setup was skipped |
| `onboarding_plan_change_requested` | `files`: integer | How many files came with the request |
| `onboarding_plan_confirmed` | `campaigns_left_out`: integer | How many proposed campaigns were unticked |

## Landing page and docs events

Code: `src/components/Analytics.tsx` in the `oma-landing` repo, and `oma-docs/components/analytics.tsx`.

`install_command_copied` is the only event of our own here. Its `manager` is the tab that was open: `npm`, `pnpm`, `bun`,
`pipx` or `uv`. The rest are the browser events below. Both sites send only from a production build.

## What posthog-js adds in the browser

These apply to every event a browser sends, ours included. The Console rewrites or drops part of it before it leaves
(`scrubEvent` in `oma-console/lib/product-analytics.ts`); the docs and the landing page are public, so they send it as is.

### Events

| Event | Console | Docs and landing |
| --- | --- | --- |
| `$pageview` | Each page, by route shape | Each page, by address and title |
| `$pageleave` | When the tab is closed or the page reloaded | The same |
| `$autocapture` | Clicks, changed fields and submitted forms: the element's tag and position only | The same, with the element's visible text, classes, attributes and link |
| `$rageclick` | Several quick clicks in one place, described the same way | The same |
| `$opt_in` | Analytics was turned back on in Settings → Privacy without a reload | "Okay" on the notice, or "Turn on" later |

What someone types into a field is never captured, on any surface. Turning analytics off sends no event.

### Properties

| Group | Properties | Console | Docs and landing |
| --- | --- | --- | --- |
| Page | `$current_url`, `$pathname` | Route shape: `https://console/campaigns/:id/plan?view=tasks` | The real address, with its query |
| | `$host` | Always `console` | The site's hostname |
| | `title` (on `$pageview`) | Dropped | The page title |
| | `navigation_type`, `$pageview_id` | Sent | Sent |
| Where they came from | `$referrer`, `$referring_domain` | Dropped | Sent |
| | `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` | Sent if the address has them | Sent if the address has them |
| | Ad click IDs: `gclid`, `gclsrc`, `gad_source`, `gbraid`, `wbraid`, `dclid`, `fbclid`, `msclkid`, `twclid`, `li_fat_id`, `ttclid`, `rdt_cid`, `igshid`, `mc_cid`, `epik`, `qclid`, `sccid`, `irclid`, `bfcid`, `oppref`, `_kx` | Sent if the address has them, else `null` | Sent if the address has them, else `null` |
| Session | `$session_id`, `$window_id`, `$device_id` | New on every full page load | Kept between visits (`$device_id`) or for the session |
| | `$session_entry_url`, `$session_entry_pathname`, `$session_entry_host`, `$session_entry_referrer`, `$session_entry_referring_domain`, `$session_entry_utm_*` | Route shape; referrers dropped | Sent as is |
| Previous page | `$prev_pageview_pathname`, `$prev_pageview_duration`, `$prev_pageview_id`, and how far it was scrolled (`$prev_pageview_last_scroll`, `$prev_pageview_max_scroll`, `$prev_pageview_last_content`, `$prev_pageview_max_content`, each also as `_percentage`) | Route shape | Sent as is |
| Browser and device | `$browser`, `$browser_version`, `$os`, `$os_version`, `$device_type`, `$raw_user_agent` | Sent | Sent |
| | `$browser_language`, `$browser_language_prefix`, `$timezone`, `$timezone_offset` | Sent | Sent |
| | `$screen_width`, `$screen_height`, `$viewport_width`, `$viewport_height` | Sent | Sent |
| Clicks (`$autocapture`, `$rageclick`) | `$event_type`, `$ce_version` | Sent | Sent |
| | `$elements`, `$elements_chain` | Tags and positions only | With text, classes, attributes and links |
| | `$el_text`, `$external_click_url` | Dropped | Sent |
| Person | `$is_identified`, `$process_person_profile` | `true`: the installation is a person | `false`: no person profile is made |
| | `$set_once`: the first values seen, as `$initial_current_url`, `$initial_pathname`, `$initial_host`, `$initial_utm_*` and `$initial_` with each ad click ID, and the same without `$initial_` | Sent, with route shapes | Not sent |
| Library | `$lib_version`, `$lib_custom_api_host`, `$insert_id`, `$time`, `$sdk_dist_channel`, `$initialization_time`, `$configured_session_timeout_ms`, `$config_defaults`, `$recording_status` (`disabled`), `$lib_rate_limit_remaining_tokens`, `$sdk_debug_*`, `token` (the public project key) | Sent | Sent |

A **route shape** keeps the Console's own words and turns everything else into `:id`, so
`/campaigns/acme-launch/plan?view=tasks&q=pricing` is sent as `/campaigns/:id/plan?view=tasks`. Of the query, only `view`,
`tab`, `status`, `step`, `panel` and `group` are kept, and only when the value is a plain lowercase word.

## What travels with the request

Apart from the event itself, PostHog sees the connection it arrives on.

| Surface | IP address PostHog sees | Headers |
| --- | --- | --- |
| `cli`, `agent` | The host's public address | `Content-Type`, and the HTTP client's own defaults |
| `console`, server and browser events | The host's public address. The visitor's is not passed on | `Content-Type`, and the HTTP client's own defaults. The sign-in cookie, the Console's address and every other browser header stay behind |
| `docs`, `landing` | The visitor's own address, passed on by the Worker as `X-Forwarded-For` | The browser's usual headers, without cookies |

PostHog works out a rough location (country, region, city) from the IP address and adds it to the event as `$geoip_*`, with
the address as `$ip`. That happens on PostHog's side. **Settings → Project → Discard client IP data** keeps the address from
being stored; it is a project setting and nothing in this repo turns it on.

## What is stored in the browser and on the host

| Where | What | Why |
| --- | --- | --- |
| Host, `.oma/analytics.json` | `enabled` and `installId` | The installation's choice and ID |
| Console browser | Nothing. PostHog keeps its state in memory | |
| Docs and landing browser | Cookie and local storage `ph_<project key>_posthog`, for up to a year. On the real sites the cookie is shared across `openmarketing.agency` | The visitor and session IDs |
| | Local storage `__ph_opt_in_out_<project key>` | On or off, for that site |
| | Local storage `oma-analytics-notice` | The notice was answered |

The docs and the landing page each keep their own on or off choice: turning one off doesn't turn off the other.

## What is never sent

From an installation (`cli`, `agent`, `console`):

- Brand material, research, plans, drafts, posts, replies, chat messages, prompts or files
- Campaign names, account names, handles, the owner's email address
- The link given at onboarding, links to published posts, the Console's own address, file paths or hostnames
- Passwords, keys, tokens or the sign-in cookie
- Error messages: only that a command or a publication failed

From any surface: screen recordings, heatmaps, surveys, what is typed into a field, console logs or exceptions. Feature
flags are off, and no extra PostHog script is loaded.

## What isn't counted

Know these gaps before reading a chart:

- **A first `oma install` that fails.** There is no installation ID yet, so nothing is sent.
- **A stack start that fails.** There is no `stack_started`, but `cli_command_ran` has `command = start` and
  `outcome = failure`.
- **Read-only commands** such as `oma status` and `oma logs`, `oma analytics` itself, and anything run with `--help`.
- **Posts the owner sends themselves** ("I posted it") have no `publication_finished`. Approving one is counted.
- **Drafts sent without an approval**, in `yolo` mode or with automatic replies, have no `publication_approved`.
- **Rejected or edited drafts.** Neither has an event.
- **A project setup that failed to reach the agent and worked on Retry** has no `onboarding_started`.
- **Extra instructions sent while the agent is still answering** aren't counted as chat messages.
- **Browsers with Do Not Track on, known bots, and test runs** send nothing.
- **Events that can't be delivered** are dropped by the CLI, the agent and the Console's server. They don't retry.

## Adding or changing an event

1. Send it from the surface's own module, named `object_action` in snake case.
2. Send kinds, counts and outcomes. A value the owner or the agent can choose freely may name the brand: send it only when
   it matches a fixed list, as `subcommand` and `play` do.
3. A new Console page: add its fixed route words to `ROUTE_WORDS` in `oma-console/lib/product-analytics.ts`, or they are
   counted as `:id`.
4. Update this page, and the user page if it is a new kind of thing to count.

## Check this page against real traffic

- **One installation, live:** `oma analytics status` prints its ID. In PostHog, open **Activity** and filter by
  `install_id`. Expand an event to see every property.
- **A browser:** open the developer tools' **Network** tab and filter by `/ingest/e/`. The body is gzipped; adding
  `__posthog_debug=true` to the page's address prints each event in the console instead.
- **Tests:** `oma-cli/tests/product-analytics.test.ts`, `oma-console/tests/product-analytics.test.ts` and
  `oma-agent/tests/hermes_cli/oma_campaigns/test_product_analytics.py` hold the event shapes, the opt-outs, the scrubbing and
  what the Console's `/ingest/e/` passes on.
- **After upgrading `posthog-js`:** compare a recorded event with
  [the properties above](#what-posthog-js-adds-in-the-browser). New versions add properties of their own.
