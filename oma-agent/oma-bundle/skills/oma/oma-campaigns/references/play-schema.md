# Play schema

A play is a folder with a `play.yaml`, a `rules.md` and an `example.md`. Bundled plays live in `plays/<play-id>/` inside this skill. They are only examples: each shows catalog ideas worked out for a made-up business, and campaigns use them as references, never as templates. Plays you design for a business live in `oma/plays/<play-id>/` under the default Hermes home. Values for product types, stages, channels, fallbacks, write policies, approvals, toolsets, tools and slot sources come from `plays/vocab.yaml`, plus any additions in `oma/plays/vocab.yaml`. Run `scripts/plays.py validate <play-id>` after every change.

## Top-level fields

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Lowercase, hyphen-separated slug, the same as the folder name. Custom plays can't reuse a bundled id. |
| `version` | yes | Integer. Bump it when behavior changes: roster, channels, deliverables, approvals, limits, jobs, or the meaning of the rules. Fixing wording doesn't need a bump. |
| `based_on` | no | `<play-id>@<version>` of the play this one was adapted from. `plays.py new --from` sets it. |
| `name` | yes | Display name. |
| `summary` | yes | One sentence used when choosing plays. |
| `notice` | no | One line of at most 160 characters that the owner must know before they start, such as a play that needs a large model. The Console shows it on the cards of every campaign with this `play`; don't copy it into the campaign's description. |
| `fits` | yes | `product_types`, `stages`, `best_when`, `avoid_when`. |
| `outcome` | yes | Goal template. Every `{slot}` placeholder must be a slot id. Becomes the campaign's first goal once filled. |
| `horizon` | yes | `ongoing`, or a duration such as `4w` for a time-boxed play. |
| `time_to_signal` | yes | When leading signals should appear, so reviews don't judge too early. |
| `requires` | yes | Channels the play reads or writes. See below. |
| `tools` | no | Extra capabilities such as `video_render`. |
| `roster` | yes | Roles. Must include `orchestrator` and `publisher`. See below. |
| `deliverables` | yes | What the campaign ships and how often. See below. |
| `jobs` | yes | Scheduled work. Must include `campaign-review` owned by the orchestrator. |
| `kpis` | yes | `leading`, `lagging`, `targets` and, for `after_baseline`, `baseline_weeks`. Optional `from_play`: the numbers the play's own programs save. |
| `limits` | yes | Numeric caps, such as posts per day. An enforcement layer can read them, and agents must respect them. |
| `slots` | yes | Business-specific inputs to fill before install. |
| `kickoff` | yes | First tasks, copied into the campaign's `kickoff` field; OMA queues them in order at the campaign's first start so day one has visible work. They follow [how a campaign starts](review-signals.md#how-a-campaign-starts). |
| `flow` | no | The play's short plan, in the format of a campaign's `flow` ([plan flow](plan-flow.md), without `from`). The Console shows it to the owner until the campaign's own plan is written, so write it for any brand: what each role does, and a `you` step where the owner approves. Every role needs a step, and it has at most six cards, or one for each role and the approval in a larger team. Give it the shape of the play's own work, not another play's. Don't copy it into the campaign. |
| `plan` | yes | 2 to 6 ordered steps. They become the campaign's `plans` once slots are filled. |
| `rules` | yes | Execution rules file inside the play folder, normally `rules.md`. Must contain `## Definition of done` and `## Non-negotiables`. |
| `ideas` | no | Catalog numbers from `ideas/catalog.yaml` that this play shows. Each must exist in the catalog. |
| `example` | no for custom plays | The worked example file inside the play folder, normally `example.md`. It must contain `## Business`, `## Campaign` and `## Team`. Bundled plays always have one. |
| `pairs_with` | no | Plays that complement this one. |
| `results` | no | `work`: the play's own sections of "What OMA did" on the campaign's Results tab. See below. |

Unknown fields fail validation, so typos are caught. `TODO` anywhere in `play.yaml`, `rules.md` or `example.md` also fails validation, so a scaffold can't be used before it is finished.

## `requires`

`{channel, mode, fallback, optional, note}`

- `mode`: `read` or `write`.
- `fallback`: what happens when the channel is not connected. `assisted` (writes only): OMA prepares the work, a person publishes it, and the publisher reads it back and records the URL. `research_only` (reads only): the campaign runs on public data and makes no performance claims. `none`: the play is not eligible without this access.
- Plan writes based on the authorized connector, account permissions, and the platform's rules for the action and destination. `write_policy` labels are planning metadata, not gates. Use `assisted` only as a fallback where a person is both available and permitted to act.
- `optional: true` means the play uses the channel when it is there. Non-optional entries are the play's core channels. The Console offers their apps to connect while the campaign's own plan is being written, so mark a channel some campaigns leave out as optional.

## `roster`

`{role, does, per_run, toolsets, reads, writes, untrusted_input, skills}`

- Agent ids become `<campaign_id>__<role>`.
- `does` is the core of the agent's SOUL, together with the business specifics it needs and the path to `rules.md`.
- `per_run` is what the role hands over every time it runs, with a count where it has one: "Up to 15 new threads, each with link, venue rules and fit", "One finished article per task". A role with nothing to hand over doesn't belong on the team. Required in bundled plays; custom plays without it get a warning.
- `toolsets` use the vocabulary names. `integrations` stands for the connected-app toolsets on the instance (for example the Composio or MCP toolset that is actually configured): put the real toolset name in the agent record only when that integration is connected, and leave it out otherwise.
- `reads` and `writes` are the role's allowed channels. An enforcement layer should scope integration tools to them, with read-only actions for `reads`.
- Only `publisher` may have `writes`, and its `writes` must cover every write requirement. This keeps planning, making and publishing separate.
- Every read requirement must be read by at least one role.
- `untrusted_input: true` (the role reads public or inbound content) forbids `terminal`.
- The publisher never gets `browser`. It acts through official integrations, or packages work for a person.
- `skills` lists shared skill package IDs from `oma-bundle/skills/` (for example `copywriting`). They become the agent's `oma_skills` after `skills_search` confirms they exist. When a skill's advice conflicts with the play's rules or a platform rule, the rules win.

## `deliverables`

`{id, what, cadence, owner, approval, standing_ok, pace}`

- `cadence`: `N/day`, `N/week`, `N/month`, `N/quarter`, `daily`, `weekly`, `weekly on monday` (any weekday), `monthly`, `per_event` or `once`. Cadences are drafting defaults, not campaign keys. Replies and answers (to comments, mentions, reviews, community threads or help-channel questions) are always `per_event`: never give them a count or a schedule such as `1/week`, and never cap them. Each one that deserves an answer gets it.
- `owner`: the role that makes the item. The publisher ships it.
- `approval`: `none`, `per_item`, or `batch` (a set reviewed together). These are planning labels, not runtime approval settings. Follow the [channel rules](../channels/README.md) for publication handoff.
- `standing_ok`: legacy planning metadata. It does not grant permission to publish or override OMA's workflow.
- `pace` (optional, approved deliverables only): the name of a whole-number limit in `limits` that ends in `_per_day`, `_per_week` or `_per_month`, such as `pace: max_new_pages_per_week`. Deliverables may share one. OMA then counts, over the last 1, 7 or 30 days, the deliverable's drafts that wait for the owner plus the ones approved in that window, and `hermes --run-module hermes_cli.oma_campaigns quota` reports `limit`, `used`, `pending`, `approved_in_window`, `free`, `next_free_at` and `can_start` for each pace (with `max_jobs_waiting_for_approval`, when the play has it, as the cap on drafts waiting at once). A rejected, skipped, cancelled, dropped or expired draft frees its slot; a new revision is the same draft. In a play with a `pace`, every draft names its deliverable in the publication's `deliverable` field, and OMA refuses a save without it. rules.md says that a job starts only when its pace has `can_start: true`.

## `jobs`

`{id, owner, cadence, hours, checks, max_items, schedule_note}`

- `cadence` as above, `hourly` for lightweight activity checks, or `custom` with a `schedule_note` describing the schedule. Keep broader social performance reviews at weekly cadence. A plain `weekly` job runs on a weekday that `scripts/plays.py jobs` picks; when the rules name the day, write it: `weekly on monday`.
- `hours` (optional, only with `daily` or `N/day`): `[8, 22]` keeps the job's runs between 08:00 and 22:00, spread evenly over them. Use it for a job that can only work at those hours. The hours are in the schedule's time zone, so draft the job with `--timezone`.
- The orchestrator's `campaign-review` keeps the board on pace, so `scripts/plays.py jobs` schedules it at least `daily` and reports a raised cadence as `play_cadence`. A faster or `custom` cadence is kept. Set the saved schedule from the plan's pace ([how often the team lead reviews](review-signals.md#how-often-the-team-lead-reviews)): `2n` times a day when the plan ships `n` items a day.
- `checks` name the activity or data to read. Write them as activity ("new comments and replies on our posts"), never as access checks.
- `max_items` bounds each run.
- `scripts/plays.py jobs <campaign-id> --play <play-id> --agent <role> --sources "..."` drafts native `jobs` entries for one owning agent. It doesn't save or schedule them.

## `kpis`, `limits`, `slots`, `kickoff`, `plan`

- `kpis.targets`: `after_baseline` (with `baseline_weeks`) or `fixed` when the user gave a number. Never invent targets.
- `kpis.from_play`: numbers that only the play's own work can give, such as the counts of a weekly check, 1 to 10 `{metric, label, unit, window}` (`metric` one snake_case word, `label` 40 characters or fewer, `unit` and `window` as in the monitoring plan). The monitoring plan offers them as the built-in source `oma-play`, with no collector. The campaign's agents save them with `hermes --run-module hermes_cli.oma_campaigns play-numbers-save` (a JSON array on stdin; each row `{source: "oma-play", account: <campaign id>, metric, period_start, period_end, value, unit, dimensions}`); rules.md says which program makes them and when.
- `limits`: snake_case names with numbers, such as `max_posts_per_platform_per_day: 2` or `vote_requests: 0`. Platform rules live in the channel files. Put business-specific limits in the existing campaign `plans` and relevant personas.
- `slots`: `{id, required, source, ask}`. `source` says where to look first (`brand`, `playbook`, `research`, `user`, `integration`); `ask` says in plain words what the value is. When it can't be found, the campaign records it as missing (a need, or a first step in `plans`); campaigns are created without asking the user.
- `kickoff`: `{owner, task}`, at least 2. Each task waits for the one before it; add `after` (the numbers of the
  earlier tasks it needs, counting from 1, or `[]` to start at once) when it needs fewer, so independent work runs
  side by side on day one. The campaign keeps each task's `after`. When the tools changed or the owner wrote
  instructions before the first start, the tasks that would start at once wait until the team lead has updated the
  plan and the team.

## `results`

The Results tab shows what OMA did in sections. OMA fills two by itself: the problems on the site, from a site-health list, and the publications. A play adds its own under `results.work`, for work that is neither:

```yaml
results:
  work:
    - id: actions                       # lowercase slug; not problems or publications
      title: Changes OMA made           # at most 60 characters
      stages: [{id: planned, label: Planned}, {id: written, label: Written, owner: true}, {id: live, label: Live}]
      aside: [{id: dropped, label: Dropped}]                       # optional, at most 4
      facts: [{id: checks_run, label: Weekly checks, unit: count}]  # optional, at most 6
```

- `stages`: 2 to 8, in order. `owner: true` marks a stage that waits for the owner; the Console links it to Approvals. `aside` holds what left the stages, such as dropped items. Labels are at most 40 characters, in plain words for the owner.
- `facts`: numbers the section shows, each with a unit: `count`, `ratio`, `percent`, `currency` or `seconds`.
- The campaign's agents fill a section with `hermes --run-module hermes_cli.oma_campaigns work-save <campaign-id> <section-id>` and JSON on stdin: `{"records": [{"id", "title", "detail", "stage", "at", "effect": {"tone", "text"}}], "facts": {"<fact id>": number}, "status": {"tone", "text"}}`, each part optional. A record's `id` is the agent's own stable name for the item; a save with the same `id` moves it, and the latest saved come first. `stage` is one of the section's stages or `aside` ids. Facts and status replace the saved ones. Tones: `good`, `warn` or `bad` for the status, and `good`, `bad`, `neutral` or `wait` for an effect. Title at most 160 characters, detail 240, effect and status text 160.

## Channel rules

Platform rules live in `channels/<channel>.md` inside this skill, one file per channel, shared by every play and campaign. Each says when it was checked, who publishes, the rules, the limits and the sources to re-check. A file at `oma/plays/channels/<channel>.md` under the default home takes precedence, and is where rules for a new channel go. A play's `rules.md` points to the channel files in its Non-negotiables instead of copying them. `scripts/plays.py validate` warns when a play writes to a channel with no rules file, and `show` prints the paths a play uses.

## Ideas catalog

`ideas/catalog.yaml` lists the campaign ideas: `{id, name, what, integrations, for, section, gate, example, note}`. `for` is a hint, never a filter. Put setup and verified-access prerequisites in the existing campaign `plans` and select canonical connector IDs for `integrations`. `example` names the bundled play that shows a similar campaign. `scripts/plays.py ideas` prints it, and `validate` checks every `example` points to a play.

## Vocabulary additions

When a business needs a channel, product type, stage, tool or toolset the vocabulary lacks, add it in `oma/plays/vocab.yaml`:

```yaml
channels:
  etsy:
    name: Etsy shop
    write_policy: api
    note: Listings through Etsy's official tools. Reviews follow review_sites rules.
product_types:
  marketplace_seller: Sells mainly through third-party marketplaces.
```

Additions can't redefine existing values. For new channels, use `write_policy: api` and note the connector and platform requirements. This doesn't imply that an API or write permission exists. Legacy labels are still accepted for existing custom references.

## How a play maps to campaign records

| Play | Campaign records |
|---|---|
| Idea IDs and play version | Drafting references only; don't add campaign keys |
| `outcome` with slots filled | First entry in `goals` |
| `plan` with slots filled | `plans` |
| `deliverables` | Outcomes to ship in `plans` and outputs in the owning agent's SOUL |
| `requires` (minus unused optional channels) | Declared connector IDs in `integrations` (also each Composio toolkit a `requires` note names as the way to read or write, such as `getanyapi`), catalog category labels in `integration_categories`, prerequisites in `plans` |
| `roster` | One existing agent record per role: verified toolsets and skill IDs, plus a SOUL with the role, per-run output, applicable rules and business limits, and saves path |
| `jobs` | The owning agent's `jobs` list, drafted with `scripts/plays.py jobs` |
| `kickoff` | The campaign's `kickoff` list, each task adapted and owned by its role; OMA queues it at the first start |
