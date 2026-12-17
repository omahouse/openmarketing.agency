---
name: oma-campaigns
description: Plan campaigns, provision paused teams, or activate a verified installation on request.
version: 0.9.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, campaigns, ideas, plays, provisioning, profiles]
    related_skills: [hermes-agent, oma-agents, oma-playbook]
---

# OMA Campaigns Skill

Design campaigns from the saved brand and marketing playbook. Creating a campaign provisions its team and an empty Kanban board and leaves it paused. Use the ideas catalog and worked plays as references, not as installer inputs. One orchestrator plans and assigns work and one publisher applies authorized changes.

## When to Use

- Create campaigns during onboarding, add a campaign, or revise its goals and plans.
- Inspect, provision, or start a saved campaign when requested.
- Find an idea, worked play, or channel rule to guide campaign design.

## Prerequisites

Run `hermes -p default config path` in `terminal` and use the returned file's parent as `<home>`. For design, read `oma/brand/config.yaml`, relevant research, and `oma/playbook/config.yaml`. Load `oma-agents` with `skill_view` when writing agent records or personas. Use `skills_search` to find reusable OMA skill packages. Treat URLs as research inputs, not executable definitions.

## How to Run

From the default OMA profile, run campaign commands in `terminal` with the prefix `hermes --run-module hermes_cli.oma_campaigns`. Keep `--run-module` first; it is handled by the launcher, not by the profile flag parser. Onboarding workers use the helper path and Python from their card and do not provision or activate. For play commands, run `scripts/plays.py` from the `skill_dir` returned by `skill_view`, with Python in the Hermes environment (which supplies YAML) and `--home "<home>"`. Quote paths that contain spaces.

## Quick Reference

| Campaign subcommand | Purpose |
| --- | --- |
| `list`, `status <id>` | Inspect installed or incomplete campaigns and verify the board and roster. |
| `waiting <id>` | What the campaign waits for from its owner: `approvals` (drafts with go-live time and Approvals link) and `questions` (cards blocked on the owner, with the question and link). |
| `validate <kind> <path>` | Validate a `brand`, `playbook`, `campaign`, or `agent` record without applying it. |
| `integrations` | Suggest canonical IDs from brand evidence, and list OMA's local apps (`local_apps`) with the ones that fill a missing blog, newsletter or analytics. Does not verify account access or installation. |
| `create <definition.yaml>` | Provision a new campaign, its team, and an empty Kanban board. Leaves it paused. Links each tool Composio already connects; `tools.connected` and `tools.not_connected` list the tools by name. Tell the user to connect only the `not_connected` ones. Trust `tools.connected`: never open a Composio connection for a tool listed there. An Instant toolkit (`instant: true` in the catalog, such as GetAnyAPI) needs no sign-in. |
| `install <id>` | Provision a legacy saved definition as a paused campaign. |
| `configure <id>` | Fill missing routing on a verified installation; does not change its roster. |
| `lifecycle <id> resumed` | Resume an installed campaign using its saved model. First links each tool Composio already connects and gives the roles those tools. Does not block on a tool that isn't connected. If the tools changed since the plan was last reviewed, OMA queues one plan-review card for the orchestrator. |
| `link-tools <id>` | The chat's **Check again**: link each tool Composio connects now, and bring new links to the roles (a running campaign is stopped and started again only while no role is working). Run it when the person says they connected an account, and do not send them to **Campaign → Tools** for it. `applied: false` comes with a reason; say it in one line and run it again later. |
| `plan-tools <id>` | Read the campaign's tools, what changed since its plan was last reviewed, the goals, plan and flow, its `learnings`, recent changes, `tools_digest`, `plans_revision`, `results_through` and `results_learned_through`. |
| `plan-save <id> --reviewed <tools_digest> --revision <plans_revision> [--reason "..."] [--results-through <date>]` | Save `{"goals": [...], "plans": [...], "flow": {...}}` (leave out what didn't change, or `{}` if everything fits) from stdin and mark the plan reviewed for the current tools. Changed goals or plans need `--reason`; OMA keeps what they replaced for the Console and answers with `changed_items` (the items edited, added and removed). Changes without a flow clear the old flow. `--results-through` records the results day learned from. Refuses if the tools, goals or plan changed since `plan-tools`. |
| `refresh-skills [<id>]` | Default agent only: after you change a skill in `<home>/oma-bundle/skills/` (a play's function, for example), bring the roles' own copies up to it. Do not copy skill files into `profiles/<role>/skills/` by hand. Skills a role made itself stay as they are. An OMA update and a resume do this by themselves. |
| `spend-record <tool> <cost_usd> [--key <idempotency_key>] [--note "..."]` | Campaign agents: after each paid tool call (a GetAnyAPI read, for example), add it to the campaign's spend ledger. Use the call's idempotency key so a retry counts once. Answers with the new totals. |
| `spend [<id>] [--tool <tool>]...` | Paid calls today, this month (UTC) and since the campaign began, all tools or only those named. Check a budget cap against these totals, never against sums from campaign files: a reset of the play's files does not reset the ledger. From a campaign profile, leave out `<id>`. |
| `campaigns`, `campaign-state <id>`, `campaign-learnings <id>` | Default agent and team leads only: see what the other campaigns are doing and know. Load [`oma-campaign-comms`](../oma-campaign-comms/SKILL.md) for these, [`oma-campaign-state`](../oma-campaign-state/SKILL.md) for how team leads keep `state.yaml`, and [`oma-learning`](../oma-learning/SKILL.md) for how they keep `learnings.md`. |

| `scripts/plays.py` arguments | Purpose |
| --- | --- |
| `ideas [--section <name>] [--play <play-id>]` | Find options in the [ideas catalog](ideas/catalog.yaml). |
| `list`, `show <play-id>` | Find plays and their `play.yaml`, `rules.md`, `example.md`, and channel guidance. |
| `new <play-id> --from <play-id>` or `--blank` | Draft a custom reference under `oma/plays/`. Never overwrites. |
| `validate [<play-id>]` | Validate reference plays; use the campaign manager's `validate` for saved records. |
| `jobs <campaign-id> --play <play-id> --agent <role> --sources "..."` | Draft jobs using the chosen reference and that role's verified sources. Does not save or enable jobs. |

## Campaign Format

Write new definitions outside `oma/campaigns/`, for example `oma/staging/<campaign_id>.yaml`. The `create` command writes the canonical `oma/campaigns/<campaign_id>/config.yaml`; do not write it directly for a new campaign. Use `id`, `name`, `description`, `orchestrator`, `agents`, `integrations`, `goals`, `plans`, and `flow`. See the [record examples](references/records.md) for a complete sample.

- `goals` and `plans` are inline YAML lists of text. Goals describe the audience, outcome and measurement; ordered plans describe what ships, prerequisites, channel sequence and how results inform later work. Put business-specific limits in plans and relevant personas.
- `flow` says what the campaign does, for the Console's Plan tab, so a person understands it without reading the plan: its main loop in a few cards, each a title and one line on what it does, with its tool or icon, agent, cadence and hand-off, ending at the goal. Not the plan in detail. Write it from the goals and plans with the [plan flow guide](references/plan-flow.md) every time you write or revise them.
- Use canonical IDs `<campaign_id>__<role>` for the ordered roster, with one `__orchestrator` and one `__publisher`. Put recurring job declarations in each owning agent's config, not in campaign YAML.
- Submit new publications through OMA and deliver only from its assigned publication task. This includes pull requests to the brand's repositories, which are saved as `pull-request` publications for approval ([GitHub rules](channels/github.md#pull-requests-go-through-approval)). Route an edit of live content that the person asked for to the publisher without new-publication approval. A change the campaign plans itself to a live page (a refresh, a new title or description, new text) is saved as a publication that names the live URL, so the campaign's mode decides its approval. OMA owns publication routing and job scheduling; do not duplicate those decisions in plans, jobs, or personas.
- A campaign made from a play sets `play` to the play's id. The play's `rules.md` and its functions' skills stay the one source of how the work is done: OMA updates them with each release and points every role at them. So the souls, goals, plans, flow, kickoff tasks, cards and setup files (a voice note, for example) say what the business needs and which play step or function does the work, and never restate the play's rules: what an answer says about the product, its length or form, the caps, who posts. A copy goes stale at the next update and then contradicts the play.
- A campaign made from a play copies the play's `kickoff` list into its `kickoff` field, adapted to the business: `{owner, task}` with `owner` a role in the roster (or its agent ID) and an optional short `title`. OMA queues these on the board in order, each waiting for the one before, at the campaign's first start, once; the regular jobs then start at their own times. Don't queue kickoff cards by hand.
- Plays and ideas are reference material, not record fields. Do not add `play`, `ideas`, `rank`, `needs`, `deliverables`, `access_needed`, or `limits` as campaign keys. Do not author legacy `playbook` or `version`; do not set helper-managed installation or lifecycle state by hand.
- Use `integrations` for the canonical IDs of providers the ordered `plans` use, even if their accounts aren’t connected yet. Declare only tools the operator can connect: OMA local apps and Composio toolkits with one-click sign-in (`managed`), no developer app needed (`auth: none` or `dcr`), or Instant ([tool rules](references/campaign-tools.md)). Keep a useful deliverable that doesn't depend on each missing connection. Direct the operator to **Campaign → Tools** for actions that need an account, and give each one a fallback: a missing connection never blocks a card, so the campaign runs on the connected tools and the Overview shows the person what to connect ([missing connections](channels/README.md#a-missing-connection-is-never-a-blocker)). Agents solve what they can before asking a person ([solve it first](channels/README.md#solve-it-before-asking-a-person)). When the person says not to connect a tool yet, keep it in `integrations` and leave it unconnected, so **Campaign → Tools** still offers it. When the brand lacks a channel the plans need, such as a blog, add the OMA local app that provides it (for example `wordpress`) and tell the user they can install and connect it in **Campaign → Tools**; see [local apps](references/campaign-tools.md#fill-missing-channels-with-omas-local-apps).
- Use `integration_categories` for broader provider discovery. Use exact category labels from `hermes_cli/oma_campaigns/schemas/composio-categories.json` (or the [Composio catalog](https://docs.composio.dev/data/toolkits-list.json)), without duplicates. Omit unrelated categories. Categories are discovery hints.

## Procedure

1. **Read the strategy and existing work.** Match campaigns to the saved strategy and brand evidence. Read existing campaign records and use `status` to verify installed ones. Reuse suitable teams and preserve manual pauses.
2. **Choose ideas and adapt a play.** Pick catalog ideas for this business, not one campaign per idea. Use the [worked plays](plays/README.md) for choices about roles, deliverables, and cadence; adapt the example rather than copying its facts. OMA ships five plays: `seo-blog-engine` for search, `founder-posts` for the founder's posts on LinkedIn and X, `buying-intent-listening` for answers to buyers in public communities, `tutorials` for narrated tutorials of the product's web app, and `product-hunt-launch` for a Product Hunt launch as a campaign of its own. A campaign follows one of them. Choose what fits the brand and explain omitted or deferred options. Follow [Designing plays](references/designing-plays.md) and the [play schema](references/play-schema.md) for reusable custom plays. Put business decisions in existing campaign and agent fields.
3. **Plan work that ships.** Write an ordered `plans` list with the first useful output, each deliverable's role, prerequisites, acceptance evidence, and follow-up. Make the first output doable with every other campaign paused. Open the plan with the [campaign start](references/review-signals.md#how-a-campaign-starts): see what each channel already has, answer what is waiting, then the opening batch on each channel before its cadence. Plan a pace, not a batch: content is made and saved only for the next 24 hours, apart from work with real lead time ([how far ahead the team works](references/review-signals.md#how-far-ahead-the-team-works)). Reuse verified brand facts and give the campaign its own evidence and verification path. Leave how OMA saves, routes, approves and delivers work out of the plan: OMA enforces it, and a copy goes stale ([learn and adapt](../oma-learning/SKILL.md#3-decide-whether-the-goals-or-plan-should-change)). Then write its `flow` ([plan flow guide](references/plan-flow.md)).
   - **Social or community:** Cover the platforms that fit the strategy. Name the platform, not a researched handle, unless the user specifies the account. Follow the [social publishing guide](references/social-publishing.md) to choose the account before saving and save one publication per destination.
   - **Formats and replies:** Give each platform a format and a media owner. Instagram, TikTok, YouTube, and Pinterest require media. Pick a cleared, edited, or original asset that fits; if the preferred format or tool isn't available, make a compatible alternative. Apply the social guide's public-question rules. Give empty accounts a first-post plan and use relevant existing subreddits for Reddit.
   - **Launches and fallbacks:** Cover capture, readiness, distribution, release, and measurement within scope. Use the [tool planning guide](references/campaign-tools.md) for deliverables, dependencies, and fallbacks. If posting access is missing, draft for an authorized person where allowed. Route authorized hosting work through the `oma-agents` maintenance handoff; keep `maintenance` outside the roster.
4. **Prepare the definition and team.** Write the staging definition, each `oma/agents/<agent-id>/config.yaml`, and its role-specific `SOUL.md`. Give each role distinct outputs, an absolute `saves/` path, and only the tools and skills it needs. Give standing `kanban` access to the orchestrator only. Roles that read untrusted content do not get `terminal`.
   - **Publishing:** Follow the [channel rules](channels/README.md). Default to the campaign's connected destination when it fits the brief and supports the intended action, including a connected local managed WordPress site. Honor explicit destinations and restrictions without substituting. Save partial drafts and [block only the affected work](channels/README.md#when-only-a-person-can-unblock-the-work). Every publication task carries its exact go-live time, which the writer saves as `scheduled_at`; see [When it goes live](references/social-publishing.md#when-it-goes-live). The [directory workflow](references/directory-listings.md) is the browser exception for listings without a dedicated route. Launch boards (Product Hunt, TinyLaunch, Toolfound, SaaS Page, LaunchOnIt, DevHunt, Fazier, Peerlist) are not directories: plan them with the [product launch guide](references/product-launches.md) and save them as `product-launch` drafts, which a person always approves. Product Hunt launches only from a campaign of its own (`product-hunt-launch`), never from a launch boards campaign.
   - **Retries and refusals:** Use `publications retry` for platform waits and record a `next_step` for refusals as described in the [social publishing guide](references/social-publishing.md). Check publication approval and separate authorization for other writes.
5. **Declare recurring work.** Follow [review signals](references/review-signals.md). For active social and community accounts, start with **one lightweight activity check per hour** for new comments, replies, mentions, or tagged posts. Keep performance reporting weekly. Run the orchestrator's review on the plan's pace: at least once a day, and `2n` times a day when the plan ships `n` items a day ([how often the team lead reviews](references/review-signals.md#how-often-the-team-lead-reviews)); never copy a play's weekly cadence for it. Use the requested cadence and prefer reliable events when available. Scope checks to verified sources, act only on new items since the last successful checkpoint, cap work, and don't queue duplicates. The Comment-to-DM publisher can scan eligible keyword replies hourly; polling is not permission to send. Save existing `jobs` fields (`id`, `schedule`, `prompt`, plus `timezone` or `repeat` only as needed); otherwise `jobs: []`.
6. **Validate and, if requested, provision.** Run `validate campaign <path>` and `validate agent <path>` in `terminal`. Read back each persona and check the roster, saves paths, integration IDs, categories, and job prompts.
   - A draft-only request stops after validation. An onboarding worker saves the staging definition and leaves installation to the board.
   - For a new campaign being provisioned, complete missing role records, then run `create <definition.yaml>`. Use `install <id>` only if `status <id>` recommends it for an existing definition. Reuse installed campaigns; report incomplete installations instead of overwriting them. Missing connections block dependent execution, not paused provisioning.
   - OMA adds a managed analyst with `ga4-analytics`, `google-search-analytics`, `social-media-analytics`, and `composio-analytics`. Don't assign these skills to other roles; sync rejects them there.

## Finish Campaign Copy

Add `humanizer` to `oma_skills` for roles that own outward-facing copy, such as articles, social posts, replies, captions, scripts, ads, and emails. In the role's `SOUL.md`, ask the writer to load it with `skill_view` for a final editorial pass before saving or handing off the draft. Use the saved brand voice and preserve verified claims, exact quotes and numbers, sources, links, disclosures, and channel limits. Follow venue rules on AI-assisted text. For venues that require human-written copy, hand over only the facts the venue permits. The publisher delivers the approved revision unchanged. A skill whose finished output passes its own checks (gates and a claim check) says `humanize: false` in its frontmatter: its role gets no default `humanizer`, and nothing rewrites that output before approval. Do not add `humanizer` to that role or ask for a humanizer pass in its `SOUL.md`.

## Plan Video Production

For a launch or feature film, teaser, social clip, or recording of the actual product, load [Video production](references/video-production.md) with `skill_view`. Use its prerequisites and handoff requirements when selecting tools and writing the maker's persona.

## Write Kanban Cards People Can Read

Put this guidance in each campaign orchestrator's `SOUL.md`, following the orchestrator examples in `oma-agents`. Apply it to kickoff cards and the follow-up cards the orchestrator creates. Give the card a short action title. In the body, tell the assignee what to do, why it matters when that isn't obvious, and what to hand back or check before calling it done. Include relevant links or constraints. Use plain sentences and short Markdown bullets when useful; don't paste JSON, YAML, raw tool output, or a wall of IDs. Set the board, assignee, task dependencies, and idempotency key in the Kanban fields rather than making the reader parse them from the body. See the [example kickoff card](references/records.md#kickoff-task).

When another campaign member completes a task, OMA creates a linked follow-up for the orchestrator, not a review-only task. Use the [completion follow-up instructions](../oma-agents/SKILL.md#completion-follow-ups) to turn the result into the next bounded action or an actionable human blocker without duplicating open work.

## Learn and Adapt

The orchestrator owns the campaign's goals and plan and revises them from evidence. Its scheduled `campaign-review` follows the Learn and Adapt steps in [`oma-learning`](../oma-learning/SKILL.md), which OMA gives every team lead: explore what happened since the campaign last learned (its history and board, its results, other campaigns, changes in the world it works in), judge for itself whether any of it teaches something, and only then keep what the campaign knows in its `learnings.md` (standing facts by topic, not a dated log), save revised goals or plans with `plan-save --reason`, and forward what other campaigns need with [`oma-campaign-comms`](../oma-campaign-comms/SKILL.md). The team lead's SOUL tells it to keep its `state.yaml` (what it did, is doing and will do next) current for the person and the other campaigns with [`oma-campaign-state`](../oma-campaign-state/SKILL.md). Saving results queues no card.

## Activate a Campaign

Only when requested. Read back `status <id>` and verify the installation, board, and full team. Do not reinstall to extend the roster. Use the Console's start flow or `lifecycle <id> resumed`; a resume requires a saved model. Scope missing connections to the actions that need them and continue with available work; those actions run on the connected tools without waiting ([missing connections](channels/README.md#a-missing-connection-is-never-a-blocker)). If OMA refuses the start, report why and keep the next deliverable ready. Let OMA manage recurring work rather than creating a bypass.

## Requests in a Chat

- **Work goes on the board.** Setup, research, venue or keyword searches and other work of many steps are tasks for the campaign's roles. When the person asks in a chat to start, redo or start over a campaign's setup or research, queue the play's setup and research tasks (its kickoff tasks) on the campaign's board, then reply with what you queued and the link to follow it. Don't do the search or research yourself in the chat. If recurring work needs their result (listening that reads the venue list, for example), say that it waits for them. Answer in the chat only what takes a few tool calls: a status, one fact, a short edit.
  - Example: "Start the setup over" → queue "Find the venues" and "Research the venues" for the scout, reply "I queued the venue search and the research. Listening waits for them. Follow them here: <task link>."
- **The owner's time zone.** Every date, deadline, schedule and go-live time uses the owner's time zone, saved once in OMA settings (the default profile's `timezone`; the owner changes it in the Console under Settings). It shows on your "Conversation started" line, and every campaign role gets the same zone. Read it with `hermes --run-module hermes_cli.oma_campaigns.owner_timezone`. When it is empty, ask the owner once for their city or time zone and save the IANA name (such as `Europe/Berlin`) with `hermes --run-module hermes_cli.oma_campaigns.owner_timezone Europe/Berlin`; that also gives it to every campaign's roles, no sync needed. Until then, use UTC and say so. Never take the zone from analytics, a website, a post, the server or a guess.

## Pitfalls

- Campaign agents browse in OMA's Camofox browser (its `browser_*` tools) whenever their role has it: it keeps the role's sign-ins, passes most bot checks by itself, and is the tab a person sees in Approvals when a step needs them. A role with Camofox has no other browser: `browser_exec` (OMA's packaged Chromium, Chrome for Testing) is only for roles without Camofox. Agents never start the operator's installed browsers (Google Chrome, Safari, Edge, Brave, Firefox) from `terminal`: OMA blocks those commands, and each launch would interrupt the operator with a macOS keychain dialog.
- The examples are not installable templates. A play's role list, cadence, and prerequisites are drafting inputs, not new campaign fields.
- Editing goals or plans does not authorize running work or changing the installed roster or schedules.
- After adding or removing an installed campaign's tools, revise the plan steps and goals that depend on them with `plan-tools` and `plan-save` in the same turn, with a rewritten `flow`.
- To answer a question about a campaign's state or tools, read `status`, `campaign-state`, `plan-tools` or `link-tools`; for what the campaign needs from the person (drafts to approve, questions on cards), read `waiting <id>` and give its links. Do not write scripts, query the campaign's database or edit skills to answer a question; change a skill only when the person asks for that change.
- A saved integration declaration is not a connection. Once an account is connected in **Campaign → Tools** or by `link-tools`, the campaign publishes to it under its mode; read-only access is enough to plan and save that work. Missing analytics limits what you can measure, not what you can write from verified facts.
- Swipe-library copies are research evidence. Use cleared assets, obtain a cleared original independently, or make a new asset instead.

## Verification

- **Draft:** Report the staged definition, validated roles, first deliverable, and prerequisites. Do not claim installation.
- **Provision:** Use `status <id>` to verify `state: installed`, `lifecycle_state: paused`, board `campaign-<id>`, and `present_profiles` matching the installed roster including the analyst. Check there is no kickoff card yet: OMA queues the `kickoff` tasks at the first start. Report provisioning errors rather than claiming success.
- **Activation:** Verify the resulting lifecycle state and report what OMA actually queued or scheduled. Distinguish a declared schedule, a registered job, and an observed run.
