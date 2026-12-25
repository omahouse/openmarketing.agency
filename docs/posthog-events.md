# Everything OMA sends to PostHog

The complete reference for OMA's product analytics: every event, every property, what travels with each request, and what
is never sent. For how it is wired and how to set up the PostHog project, see
[Product analytics](./product-analytics.md). The user-facing page is
[Privacy and product analytics](../oma-docs/content/docs/user/privacy.mdx).

Written from the code. The browser sections were also checked against recorded traffic from the Console, the docs and the
landing page (`posthog-js` 1.467.3). [How to check it again](#check-this-page-against-real-traffic) is at the end.

- [Where events come from](#where-events-come-from)
- [Where the key and the IDs live](#where-the-key-and-the-ids-live)
- [The journey, step by step](#the-journey-step-by-step)
- [All events at a glance](#all-events-at-a-glance)
- [Properties every event has](#properties-every-event-has)
- [CLI events](#cli-events)
- [Agent events](#agent-events)
- [What the owner changes](#what-the-owner-changes)
- [What the agents do](#what-the-agents-do)
- [Console events](#console-events)
- [Error reports](#error-reports)
- [The survey](#the-survey)
- [Recordings of the websites](#recordings-of-the-websites)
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
| docs | `POSTHOG_KEY` in `oma-docs/lib/analytics.ts` | Built in by the docs build | `PUBLIC_POSTHOG_KEY` at build time |
| landing | `POSTHOG_KEY` in `src/components/Analytics.tsx` of `oma-landing` | Built in by the site build | `NEXT_PUBLIC_POSTHOG_KEY` at build time |

To move OMA to another project, change all five. The project ID (`836393`) isn't in the code: PostHog works the project out
from the key. The installation ID isn't in a build either: every host makes its own and keeps it in `.oma/analytics.json`.

## The journey, step by step

What a person does with OMA, in order, and the event that shows it. For "did they get this far", put these in a funnel. For
"their first", use PostHog's **First time for user** on the event.

| Step | Event |
| --- | --- |
| Copies the install command | `install_command_copied` (landing) |
| Installs and starts OMA | `cli_command_ran` (`install`), `stack_started` with `first_start` |
| Creates the owner account | `owner_registered` |
| Signs in to an AI provider, chooses a model | `provider_sign_in_started`, `provider_sign_in_finished`, `model_selected` |
| Gives a link, a description or files | `file_uploaded`, `onboarding_started` |
| Research runs | `agent_task_finished` with `board = onboarding`, one for each `step` |
| Reads the research and the plan | `onboarding_research_finished`, `onboarding_report_opened`, `$pageview` of `/onboarding/plan` |
| Changes the plan | `onboarding_plan_change_requested`, `onboarding_plan_steered` |
| Picks the first campaign, and it is set up | `onboarding_plan_confirmed`, `campaign_created`, `onboarding_finished` |
| Connects tools and channels | `tool_sign_in_started`, `tool_connected`, `channel_connected`, `app_changed` |
| Starts a campaign | `campaign_started`, or `campaign_start_refused` |
| Plans posts on the calendar | `planned_post_added`, `planned_post_changed` |
| Reviews the first draft | `publication_drafted`, then `publication_approved`, `publication_edited` or `publication_skipped` |
| It goes out | `publication_finished` with `outcome = published`, or `publication_posted_by_owner` |
| Trusts OMA with more | `campaign_mode_changed` to `yolo` |
| Keeps using it | `installation_active` every day |

## All events at a glance

| Event | Surface | When it is sent | Own properties |
| --- | --- | --- | --- |
| [`stack_started`](#stack_started) | cli | The stack has started and is ready | `first_start`, `scope`, `public_ingress`, `agent_browser`, `$set` |
| [`cli_command_ran`](#cli_command_ran) | cli | A counted `oma` command ended | `command`, `subcommand`, `outcome`, `duration_ms` |
| [`app_changed`](#app_changed) | cli | An app was installed, removed, started or stopped | `action`, `app`, `outcome`, `duration_ms` |
| [`incident_opened`](#incident_opened-and-incident_recovered) | cli | Something stopped working | `source`, `reason`, `component`, `app` |
| [`incident_recovered`](#incident_opened-and-incident_recovered) | cli | It works again | the same, `minutes_open` |
| [`campaign_created`](#campaign_created) | agent | A campaign was installed, still paused | `play`, `mode`, `roles`, `tools` |
| [`campaign_started`](#campaign_started) | agent | A campaign started or resumed | `play`, `first_start`, `mode` |
| [`campaign_paused`](#campaign_paused) | agent | A campaign finished pausing | `play` |
| [`campaign_deleted`](#campaign_deleted) | agent | A campaign was deleted | `play` |
| [`publication_drafted`](#publication_drafted) | agent | An agent saved a draft, or a new version of it | `kind`, `platform`, `status`, `revision`, `remake`, `planned`, `role` |
| [`publication_approved`](#publication_approved) | agent | The owner approved a draft | `kind`, `platform`, `revision`, `remake`, `hours_since_draft` |
| [`publication_finished`](#publication_finished) | agent | OMA's publisher recorded a result | `kind`, `platform`, `outcome`, `hours_since_draft` |
| [`publication_skipped`](#drafts-and-publications) | agent | The owner said no to a draft | the draft, `stopped`, `reasons`, `has_note`, `remake` |
| [`publication_posted_by_owner`](#drafts-and-publications) | agent | The owner posted it themselves | the draft, `has_link` |
| [`publication_edited`, `publication_rescheduled`, `publication_sent_now`, `publication_approval_undone`, `publication_restored`, `publication_retried`, `publication_dropped`, `publication_question_answered`, `publication_step_done`](#drafts-and-publications) | agent | The owner did that to a draft or post | the draft |
| [`planned_post_added`, `planned_post_changed`, `planned_post_removed`](#planned-posts) | agent | The owner planned a post on the calendar, before anyone wrote it | `kind`, `platform`, `play`, `has_topic`, `moved`, `has_reason` |
| [`model_selected`](#models-and-ai-providers) | agent | An AI model was saved | `provider`, `model`, `scope`, `reasoning_effort`, `speed`, `new_key`, `own_endpoint`, the result |
| [`provider_sign_in_started`, `provider_sign_in_finished`, `provider_signed_out`](#models-and-ai-providers) | agent | Signing in to an AI provider with an account | `provider`, `result` |
| [`channel_connected`, `channel_setup_started`, `channel_switched`, `channel_chat_assigned`](#channels-and-tools) | agent | Telegram, Slack and the other chat channels | `channel` |
| [`tool_added`, `tool_removed`, `tool_sign_in_started`, `tool_connected`, `tool_disconnected`](#channels-and-tools) | agent | The tools a campaign or the main agent uses | `tool`, `source`, `play` |
| [`external_mcp_added`, `external_mcp_removed`](#channels-and-tools) | agent | The owner's own MCP servers | `auth` |
| [`campaign_mode_changed`](#campaigns-and-tasks) | agent | How much needs the owner's approval changed | `mode`, `previous_mode`, `play` |
| [`campaign_start_refused`](#campaigns-and-tasks) | agent | A campaign couldn't start | `missing_model`, `play`, the result |
| [`campaign_instructions_changed`, `campaign_plan_edited`, `campaign_plan_question_asked`, `monitoring_plan_requested`, `agent_schedule_changed`, `app_login_changed`](#campaigns-and-tasks) | agent | The owner steered a campaign | see the section |
| [`task_answered`, `task_changed`](#campaigns-and-tasks) | agent | The owner answered, commented on or stopped a task | `action`, `board` |
| [`onboarding_plan_steered`](#campaigns-and-tasks) | agent | Guidance while the plan was being revised | none |
| [`record_edited`, `file_uploaded`, `asset_deleted`, `wordpress_brand_applied`](#campaigns-and-tasks) | agent | Brand material and files | see the section |
| [`agent_task_finished`](#agent_task_finished) | agent | An agent's run of a task ended | role, outcome, duration, model, tokens and cost |
| [`onboarding_research_finished`, `onboarding_finished`](#onboarding_research_finished-and-onboarding_finished) | agent | The plan is ready; the campaigns picked first are set up | `campaigns`, `outcome`, `revisions` |
| [`installation_active`](#installation_active) | agent | Once a day while OMA runs | campaigns, drafts, channels, tools, model |
| [`ai_usage_daily`](#ai_usage_daily) | agent | Once a day for each model used | `provider`, `model`, tokens and cost |
| [`owner_registered`](#account-and-chat) | console (server) | The owner account was created in the Console | `source` |
| [`user_signed_in`, `user_sign_in_failed`, `user_signed_out`](#account-and-chat) | console (server) | Signing in and out | none |
| [`chat_message_sent`](#account-and-chat) | console (server) | A new chat message was sent | `campaign_chat`, `characters` |
| [`chat_message_steered`](#account-and-chat) | console (server) | More was said while the agent was answering | `campaign_chat`, `characters` |
| [`chat_question_answered`](#account-and-chat) | console (server) | The agent's question in a chat was answered | none |
| [`onboarding_started`](#onboarding) | console (server) | The project details reached the agent | `start`, `files`, `retried` |
| [`onboarding_question_answered`](#onboarding) | console (server) | The agent's question during setup was answered | none |
| [`onboarding_report_opened`](#onboarding) | console (browser) | A research report was opened | `report` |
| [`onboarding_skipped`](#onboarding) | console (server) | Project setup was skipped | none |
| [`onboarding_plan_change_requested`](#onboarding) | console (server) | Changes to the plan were asked for | `files` |
| [`onboarding_plan_confirmed`](#onboarding) | console (server) | The first campaign was picked, which confirms the plan | `campaigns_left_out` |
| [`mcp_tool_called`](#ai-clients-and-settings) | console (server) | Claude, ChatGPT or another AI client used an OMA tool | `tool`, `access`, `outcome`, `duration_ms` |
| [`mcp_key_created`, `mcp_key_revoked`, `mcp_connection_approved`, `mcp_connection_revoked`, `mcp_server_switched`](#ai-clients-and-settings) | console (server) | Settings → AI clients | `can_write`, `expires`, `enabled` |
| [`hosting_changed`, `console_url_changed`, `maintenance_switched`](#ai-clients-and-settings) | console (server) | Hosting and Maintenance settings | `action`, `mode`, `enabled` |
| [`$exception`](#error-reports) | cli, agent, console | Something broke that OMA didn't expect, or a command stopped with an error | the error's class and place, `part`, `route`, `command`, `code` |
| [`survey shown`, `survey sent`, `survey dismissed`](#the-survey) | console (server) | Home's one question about OMA | the survey's ID, a number from 1 to 5 |
| [`$snapshot`](#recordings-of-the-websites) | docs, landing | A recorded visit | see the section |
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

Code: `oma-cli/src/product-analytics.ts`. Every event also has `os` (`darwin` or `linux`) and `arch` (`arm64` or `x64`).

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

### `app_changed`

Sent when an app operation ends, whoever asked for it: the Console, an agent, or OMA itself for an app a campaign needs.
`oma apps …` typed on the host shows up as `cli_command_ran` instead.

| Property | Type | Meaning |
| --- | --- | --- |
| `action` | string | `install`, `remove`, `start`, `stop`, `restart`, `tunnel` (a temporary public address), `init`, or `enable` and `disable` for the agent browser |
| `app` | string or null | An app OMA ships: `ghost`, `listmonk`, `openscreen`, `shlink`, `umami`, `wordpress`, or `camofox` for the agent browser. An app from the operator's own catalog is `other` |
| `outcome` | `success` or `failure` | The error message is not sent |
| `duration_ms` | integer | How long it took |

### `incident_opened` and `incident_recovered`

Sent when OMA's health checks open an incident and when it recovers. A repeat of an open incident isn't counted again.

| Property | Type | Meaning |
| --- | --- | --- |
| `source` | `core`, `catalog` or `infrastructure` | OMA itself, an app, or what they run on |
| `reason` | string | `unhealthy`, `exited`, `missing`, `restarting`, `dependency`, `starting`, `startup`, `restart_loop`, `restart_limit`, `docker_unavailable` or `tunnel_unreachable` |
| `component` | string or null | For `core`, the service (`gateway`, `kanban` or `workspace`). For `infrastructure`, `docker` or `tunnel` |
| `app` | string or null | For `catalog`, the app, as in `app_changed` |
| `minutes_open` | integer | Only on `incident_recovered` |

## Agent events

Only an agent whose home is `.oma/agent`, beside an `analytics.json`, sends anything. Plain Hermes never does. The code is in
three files under `oma-agent/hermes_cli`:

| File | What it counts |
| --- | --- |
| `oma_campaigns/product_analytics.py` | Campaigns and publications, where they change (this section) |
| `oma_workspace/owner_events.py` | [What the owner changes](#what-the-owner-changes), by the workspace request that changed it |
| `oma_workspace/usage_worker.py` | [What the agents do](#what-the-agents-do), looked up once a minute |

These properties come up more than once:

- **`play`**: the ID of the play the campaign came from, only when that play ships with OMA (`buying-intent-listening`,
  `directory-listings`, `founder-posts`, `product-hunt-launch`, `product-social`, `seo-blog-engine`, `technical-seo-sweep`,
  `tutorials`).
  `null` for a custom campaign or the owner's own play, because its name could name the brand.
- **`kind`**: `post`, `reply`, `directory-listing`, `product-launch`, `pull-request` or `profile-update`.
- **`platform`**: where the publication goes. For posts and replies, a platform such as `x`, `linkedin` or `reddit`. For
  directory listings and launches, the ID of the directory or launch site. `other` for one that isn't on OMA's lists, such as
  a directory a campaign added or the brand's own blog under its own name. Never an account name.
- **`role`**: `orchestrator`, `writer`, `designer`, `researcher`, `publisher`, `analyst`, `scout`, `producer`, `video-maker`,
  `engineer`, `auditor`, `maintenance` or `default` (the main agent). `other` for a role a custom campaign made up.
- **`provider`** and **`model`**: the AI provider's ID and the model's public name. `provider` is `custom` for the owner's own
  endpoint, and `model` is `other` when it isn't in the public model lists: a fine-tune or an own deployment is often named
  after the company.
- **`hours_since_draft`**: hours since the draft was first saved, to one decimal.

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

### `campaign_deleted`

`play` only.

### `publication_drafted`

`kind`, `platform` and `role`, sent each time an agent saves a draft or a new version of it.

| Property | Type | Meaning |
| --- | --- | --- |
| `status` | `draft`, `pending_approval` or `approved` | `approved` means it went on without the owner: `yolo` mode, or replies that need no approval. `draft` still lacks its exact destination |
| `revision` | integer | `1` is a new draft, more is a new version |
| `remake` | boolean | Made again after the owner skipped an earlier one |
| `planned` | boolean | It took the place of a post planned on the calendar |

### `publication_approved`

`kind`, `platform`, `revision`, `remake` and `hours_since_draft`. Sent once per approval; approving the same revision again
isn't counted again.

### `publication_finished`

`kind`, `platform`, `hours_since_draft` and `outcome`:

| `outcome` | Meaning |
| --- | --- |
| `published` | It went out |
| `held` | It hit a problem the owner can fix, and waits for them |
| `failed` | It hit a final error, or the owner chose on its card not to send it |

A publication that is held and later goes out sends two events: `held`, then `published`.

## What the owner changes

Code: `oma-agent/hermes_cli/oma_workspace/owner_events.py`. The Console and AI clients change an installation through one
service, so each change is counted once, whichever of them made it.

A change is counted when it worked. The steps where people get stuck are also counted when they were refused, with **the
result**: `outcome` (`success` or `failure`) and `status` (the HTTP status, never the message). `422` means something entered
was wrong or a sign-in is missing, `409` that it changed in the meantime or clashes, `502` and `503` that something didn't
answer. The events with a result are `model_selected`, `provider_sign_in_started`, `channel_connected`,
`channel_setup_started`, `tool_added`, `tool_connected`, `tool_sign_in_started`, `external_mcp_added` and
`campaign_start_refused`.

### Models and AI providers

| Event | Property | Meaning |
| --- | --- | --- |
| `model_selected` | `provider`, `model` | The choice that was saved, also when only the key or the effort changed |
| | `scope` | `workspace` for the model all agents use, `campaign` for one campaign's own settings. Saving a campaign's settings always sends one, and `provider` is `null` when it names none of its own |
| | `reasoning_effort` | `none` to `ultra`, or `null` when it wasn't part of the choice |
| | `speed` | `standard`, `fast`, `ultrafast`, `auto`, `cold` or `null` |
| | `new_key`, `own_endpoint` | Whether a key was entered, and whether a base URL is set. Neither is sent itself |
| `provider_sign_in_started` | `provider` | Sign-in with an account instead of a key |
| `provider_sign_in_finished` | `provider`, `result` | `approved`, `denied`, `expired` or `error` |
| `provider_signed_out` | `provider` | |

### Channels and tools

| Event | Property | Meaning |
| --- | --- | --- |
| `channel_connected` | `channel` | `telegram`, `slack`, `discord`, `signal`, `google_chat`, `whatsapp` or `whatsapp_cloud`: its credentials were saved |
| `channel_setup_started` | `channel` | A WhatsApp QR code was asked for |
| `channel_switched` | `channel`, `enabled` | Turned on or off |
| `channel_chat_assigned` | `channel`, `assigned` | A chat was given to an agent, or taken back |
| `tool_added`, `tool_removed` | `tool`, `play` | A tool in a campaign's list |
| `tool_sign_in_started` | `tool`, `play` | A sign-in link for the tool was made |
| `tool_connected`, `tool_disconnected` | `tool`, `play` | A campaign's tool got its source or lost it. `play` is `null` for the main agent's tools too |
| | `source` | `composio`, `oma-managed` (an app OMA installed) or `external-mcp` |
| `external_mcp_added` | `auth`: `headers` or `oauth` | An MCP server of the owner's. Not its name or address |
| `external_mcp_removed` | none | |

`tool` is the ID in OMA's tool catalog, such as `gmail`. Anything else is `other`.

### Drafts and publications

Each has **the draft**: `kind`, `platform`, `play` and `hours_since_draft`.

| Event | Property | Meaning |
| --- | --- | --- |
| `publication_edited` | | The owner changed the wording. They still have to approve it |
| `publication_skipped` | `stopped` | `skipped` (with a skip), `rejected` (before approval) or `cancelled` (after) |
| | `reasons` | A list of the reasons picked: `off_brand`, `weak_facts`, `weak_media`, `wrong_place`, `bad_timing`, `too_salesy`, `other` |
| | `has_note` | Whether they wrote why. What they wrote is not sent |
| | `remake` | Whether the team makes a better one |
| `publication_restored` | | A stopped one was put back |
| `publication_rescheduled`, `publication_sent_now` | | A new time, or right away. Sending a waiting draft now also sends `publication_approved` |
| `publication_approval_undone` | | |
| `publication_posted_by_owner` | `has_link` | "I posted it", with or without the link |
| `publication_question_answered`, `publication_step_done` | | A listing's questions were answered; a step only a person can do is done |
| `publication_retried`, `publication_dropped` | | After a problem: try again, or give up |

### Planned posts

A place on the calendar for a post nobody has written yet. Each has `kind` (`post`, `pull-request` or `profile-update`),
`platform` and `play`. Only the owner's own changes are counted; what the team lead plans shows in `posts_planned` on
[`installation_active`](#installation_active).

| Event | Property | Meaning |
| --- | --- | --- |
| `planned_post_added` | `has_topic` | Whether they wrote what it is about. The topic and the note are not sent |
| `planned_post_changed` | `moved` | Whether its time changed. The time is not sent |
| `planned_post_removed` | `has_reason` | Whether they wrote why. The reason is not sent |

### Campaigns and tasks

| Event | Property | Meaning |
| --- | --- | --- |
| `campaign_mode_changed` | `mode`, `previous_mode`, `play` | `yolo`, `approve` or `control`. Not sent when the mode stayed the same. `previous_mode` is `null` for a campaign that never set one, which works as `approve` |
| `campaign_start_refused` | `missing_model`, `play` | A start that didn't happen, and whether a missing model was why |
| `campaign_instructions_changed` | `action`, `play` | `saved`, `undone` or `applied_again` |
| `campaign_plan_edited`, `campaign_plan_question_asked`, `monitoring_plan_requested` | `play` | |
| `agent_schedule_changed` | `role`, `play` | When an agent's scheduled job runs |
| `app_login_changed` | `action`, `play` | The test account for the owner's product: `saved`, `removed` or `not_needed` |
| `task_answered` | `action`, `board` | `choose` (picked an option) or `answer` (wrote one). `board` is `onboarding`, `campaign` or `other` |
| `task_changed` | `action`, `board` | `comment`, `stop`, `complete` or `archive` |
| `onboarding_plan_steered` | none | |
| `record_edited` | `record`, `knowledge` | `brand`, `playbook`, `campaign` or `agent`, and whether it was the brand's knowledge |
| `file_uploaded` | `area` | `onboarding` or `chat`. Not the name, type or size |
| `asset_deleted`, `wordpress_brand_applied` | none | |

## What the agents do

Code: `oma-agent/hermes_cli/oma_workspace/usage_worker.py`. It looks once a minute and keeps its place in
`.oma/agent/oma/product-analytics.json`, so nothing is counted twice. An installation starts counting from its first look:
work done before the update that added this, or while analytics was off, is never sent.

### `agent_task_finished`

One run of a task by an agent, sent about two minutes after it ended, with the time it ended. A task that is blocked and later
continues has more than one run.

| Property | Type | Meaning |
| --- | --- | --- |
| `board` | `onboarding`, `campaign` or `other` | |
| `step` | string or null | Onboarding only: `brand-core`, `market`, `search-foundation`, `creatives-own`, `playbook` or `plan-revision` |
| `role`, `play` | string or null | See [Agent events](#agent-events) |
| `outcome` | string | `completed`, `blocked` (it waits for something, often the owner), `crashed`, `timed_out`, `spawn_failed`, `gave_up`, `reclaimed` or `other` |
| `duration_s` | integer | |
| `provider`, `model` | string or null | The model that used the most tokens |
| `models` | integer | How many different models took part |
| `input_tokens`, `output_tokens`, `cache_read_tokens`, `cache_write_tokens`, `reasoning_tokens`, `api_calls` | integer | The run and the helpers it started |
| `cost_usd` | number | What the provider reported, else Hermes's estimate. Subscriptions often cost nothing per call, so `0` doesn't mean unused |

From `provider` on, the properties are missing when the run's session wasn't found, as when it never started.

### `onboarding_research_finished` and `onboarding_finished`

| Event | Property | Meaning |
| --- | --- | --- |
| `onboarding_research_finished` | `campaigns` | All research is done and the plan can be read, with this many campaigns |
| `onboarding_finished` | `campaigns`, `revisions` | Every campaign picked so far was set up, this many, after this many changes to the plan. Sent once; campaigns picked later don't send it again |
| | `outcome` | `success` or `failure`. A failed setup that works later sends both |

### `installation_active`

Once a day (UTC) while OMA runs. This is the event for retention: a stack that works quietly sends little else.

| Property | Type | Meaning |
| --- | --- | --- |
| `campaigns`, `campaigns_running` | integer | |
| `plays_running` | list | The shipped plays among them |
| `modes` | list | The modes in use |
| `posts_planned`, `drafts_waiting`, `publications_queued`, `publications_published`, `publications_failed` | integer | As they stand now. The last two are totals so far |
| `channels` | list | The channels that are set up and on |
| `tools` | integer | How many different tools the campaigns list |
| `provider`, `model` | string or null | The main agent's |
| `$set` | object | Person properties kept on the installation: `campaigns`, `main_provider`, `main_model` |

### `ai_usage_daily`

One event for each model used since the last one, sent with `installation_active`: all agents together, chats and scheduled
jobs included. It has `provider`, `model`, the token counts, `api_calls` and `cost_usd`, as in `agent_task_finished`. Don't
add the two up: the tasks are part of the daily numbers.

## Console events

The server sends the events in this section (`oma-console/lib/server/product-analytics.ts`). The browser sends page views
and clicks, described under [What posthog-js adds in the browser](#what-posthog-js-adds-in-the-browser).

### Account and chat

| Event | Property | Meaning |
| --- | --- | --- |
| `owner_registered` | `source`: always `console` | The owner account was created on the Console's own page. `oma register` on the host shows up as `cli_command_ran` instead |
| `user_signed_in` | none | A sign-in with email and password. The automatic sign-in right after registering isn't counted again |
| `user_sign_in_failed` | none | A sign-in was refused. Not why, or for whom |
| `user_signed_out` | none | |
| `chat_message_sent` | `campaign_chat`: boolean | Whether it was sent in a campaign's chat |
| | `characters`: integer | How long the message was. The message itself is not sent |
| `chat_message_steered` | the same | Instructions sent while the agent was still answering |
| `chat_question_answered` | none | The agent asked something in the chat and got an answer |

### Onboarding

| Event | Property | Meaning |
| --- | --- | --- |
| `onboarding_started` | `start`: `link`, `description` or `files` | What the owner gave: a website or GitHub link, a description, or only files. Not the link, text or files themselves |
| | `files`: integer | How many files were attached |
| | `retried`: boolean | The first try didn't reach the agent, and Retry did |
| `onboarding_skipped` | none | Project setup was skipped |
| `onboarding_question_answered` | none | The agent asked something during setup and got an answer |
| `onboarding_report_opened` | `report`: `brand`, `market`, `search`, `posts` or `playbook` | The full report behind a research card was opened. Sent by the browser |
| `onboarding_plan_change_requested` | `files`: integer | How many files came with the request |
| `onboarding_plan_confirmed` | `campaigns_left_out`: integer | How many proposed campaigns stayed ideas |

The agent sends the rest of onboarding: [`onboarding_plan_steered`](#campaigns-and-tasks),
[`onboarding_research_finished` and `onboarding_finished`](#onboarding_research_finished-and-onboarding_finished).

### AI clients and settings

| Event | Property | Meaning |
| --- | --- | --- |
| `mcp_tool_called` | `tool`, `access` | An OMA tool by its name, such as `list_campaigns`, and `read` or `write` |
| | `outcome`, `duration_ms` | `success` or `failure`. Not the input, the answer or the error. A change it makes is also counted as that change |
| `mcp_key_created` | `can_write`, `expires` | Booleans. Not the key's name |
| `mcp_key_revoked` | none | |
| `mcp_connection_approved` | `can_write` | The owner allowed an app that signs in with OAuth. Not the app's name or site |
| `mcp_connection_revoked` | none | An app was disconnected in Settings |
| `mcp_server_switched` | `enabled` | |
| `hosting_changed` | `action` | `apply`, `resume`, `connect` or `confirm-public-access`. A preview isn't counted |
| | `mode` | `local`, `direct`, `external`, `tunnel`, `managed-tunnel` or `public-http` |
| `console_url_changed` | none | Not the address |
| `maintenance_switched` | `enabled` | Whether the Maintenance agent gets incidents |

## Error reports

`$exception`, for PostHog's error tracking. Code: `errorEvent` in `oma-cli/src/product-analytics.ts`,
`oma-agent/hermes_cli/oma_campaigns/error_reports.py`, and `oma-console/lib/error-reports.ts` with
`oma-console/lib/server/error-reports.ts`.

| Property | From | Meaning |
| --- | --- | --- |
| `$exception_list` | all | The error, and on the agent up to four that caused it |
| └ `type` | all | Its class, such as `TypeError` |
| └ `value` | all | Always `Message not sent` |
| └ `stacktrace` | all | At most 50 steps: function, file, line, and whether it is OMA's own code. A file is a path inside OMA or a library; any other, with its function, is `other` |
| `$exception_level` | all | `error`; from the CLI `warning` when OMA stopped a command with advice of its own |
| `$issue_name`, `$issue_description` | all | Made from the fields here |
| `$exception_fingerprint` | console | The part, the class and the route: what makes one issue |
| `part` | agent, console | agent: `workspace` (a request), `worker` or `campaigns` (a command). console: `browser`, `page`, `API`, `action` or `proxy` |
| `route` | console | The route's shape, such as `/campaigns/:id/plan` |
| `command`, `code` | cli | The counted command, else `internal` or `other`; the system's error code, such as `ENOENT`, or `null` |

The same error is sent once an hour by the agent and the Console's server, and once per page load by the browser (at most ten).
Not sent: a browser extension's error, a cancelled request, and a client that went away.

## The survey

Home asks "How well is OMA working for you?" once a post has been published in the last seven days. It stays until the person
answers or closes it, then never returns for them. It isn't shown while analytics is off or to a browser that sends
Do Not Track. Code: `oma-console/lib/survey.ts`.

| Event | Property | Meaning |
| --- | --- | --- |
| all | `$survey_id` | The survey in the PostHog project |
| `survey sent` | `$survey_response_<question id>` | The number, 1 to 5. There is no text field |
| | `$survey_questions`, `$survey_completed` | The question above; always `true` |

## Recordings of the websites

While **Session replay** is on in the PostHog project, the landing page and the docs send `$snapshot` events to `/ingest/s/`:
the page's elements and text as shown, with mouse movement, clicks, scrolling and window size. Every field's value is masked in
the browser. Console output, request headers and request bodies are not recorded. PostHog keeps a recording for 30 days.

To learn whether to record, these two sites first ask for the project's settings (`GET /ingest/array/<project key>/config`, with
nothing about the visitor in it). A browser that sends Do Not Track or has turned analytics off doesn't ask, and isn't recorded. The
Console never records: `disable_session_recording` is set and it never loads PostHog's settings.

## Landing page and docs events

Code: `src/components/Analytics.tsx` in the `oma-landing` repo, and `oma-docs/lib/analytics.ts`.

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
- Error messages: only that something failed, for a refused setup step its HTTP status, and in an [error report](#error-reports)
  the error's class and place in OMA's code
- Names an owner can choose, unless they match a list OMA ships or a public one: any other tool, app, play, role, provider or
  model is sent as `other`, `custom` or `null`

From any surface: heatmaps, what is typed into a field or console logs. From the Console: recordings. Feature
flags are off, and no extra PostHog script is loaded.

## What isn't counted

Know these gaps before reading a chart:

- **A first `oma install` that fails.** There is no installation ID yet, so nothing is sent.
- **A stack start that fails.** There is no `stack_started`, but `cli_command_ran` has `command = start` and
  `outcome = failure`.
- **Read-only commands** such as `oma status` and `oma logs`, `oma analytics` itself, and anything run with `--help`.
- **Posts the owner sends themselves** ("I posted it") have a `publication_posted_by_owner` instead of `publication_finished`.
- **Drafts sent without an approval**, in `yolo` mode or with automatic replies, have no `publication_approved`. Their
  `publication_drafted` says `status = approved`.
- **Changes the agents make with their own commands**, such as a mode the main agent sets when asked in a chat, aren't counted
  as the owner's. Creating, starting, pausing and deleting a campaign, drafts and approvals are counted however they happen.
- **Files sent in parts**, because they are too big for one request, have no `file_uploaded`.
- **An app's settings and domains.** Saving them has no event.
- **AI usage of deleted sessions.** When deleting some lowers a model's total, that day has no `ai_usage_daily` for the model.
- **An incident that stops OMA itself** may not get out before the process ends.
- **Browsers with Do Not Track on, known bots, and test runs** send nothing. Global Privacy Control doesn't count as Do Not Track.
- **Events that can't be delivered** are dropped by the CLI, the agent and the Console's server. They don't retry.

## Adding or changing an event

1. Send it from the surface's own module, named `object_action` in snake case.
2. Send kinds, counts and outcomes. A value the owner or the agent can choose freely may name the brand: send it only when
   it matches a fixed list, as `subcommand`, `play`, `tool` and `model` do. A change the owner makes through the workspace
   service is one line in `_ROUTES` in `owner_events.py`.
3. A new Console page: add its fixed route words to `ROUTE_WORDS` in `oma-console/lib/product-analytics.ts`, or they are
   counted as `:id`.
4. Update this page, and the user page if it is a new kind of thing to count.

## Check this page against real traffic

- **One installation, live:** `oma analytics status` prints its ID. In PostHog, open **Activity** and filter by
  `install_id`. Expand an event to see every property.
- **A browser:** open the developer tools' **Network** tab and filter by `/ingest/e/`. The body is gzipped; adding
  `__posthog_debug=true` to the page's address prints each event in the console instead.
- **Tests:** `oma-cli/tests/product-analytics.test.ts`, `oma-console/tests/product-analytics.test.ts`, and
  `test_product_analytics.py` and `test_usage_events.py` in `oma-agent/tests/hermes_cli/oma_campaigns` hold the event shapes,
  the opt-outs, the scrubbing and what the Console's `/ingest/e/` passes on. `test_usage_events.py` puts a brand's name in
  the free-text fields and checks that no event carries it.
- **After upgrading `posthog-js`:** compare a recorded event with
  [the properties above](#what-posthog-js-adds-in-the-browser). New versions add properties of their own.
