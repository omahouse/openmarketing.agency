# OMA Campaign Analytics API

**Availability:** The analytics runtime is on `oma-agent/main` at `06618d0ffb5`. This document describes the local `openmarketing.agency` HTTP handlers. The campaign analytics routes are not present on `openmarketing.agency/main` as checked at `33e845985645`; live availability has not been verified.

## Routes

`{id}` is the saved campaign ID. Use the console routes from a signed-in session. The agent routes are internal HTTP endpoints on the workspace API (`http://agent:8643` in Compose) and require its bearer token. They are not public URLs.

| Operation | Console route | Private VM route | Success |
| --- | --- | --- | --- |
| Read saved observations | `GET /api/campaigns/{id}/analytics` | `GET /workspace/campaigns/{id}/analytics` | `200 OK` |
| Queue a refresh | `POST /api/campaigns/{id}/analytics/refresh` | `POST /workspace/campaigns/{id}/analytics/refresh` | `202 Accepted` |
| Read Analyst refresh status | `GET /api/campaigns/{id}/analytics/status` | `GET /workspace/campaigns/{id}/analytics/status` | `200 OK` |

## Read saved observations

`GET /api/campaigns/{id}/analytics`

No request body. All query parameters are optional; unknown or repeated parameters are rejected.

| Parameter | Type | Meaning |
| --- | --- | --- |
| `source` | string | Exact, case-sensitive source ID, e.g. `oma-publications`, `google-analytics`, or `google-search-console`. |
| `account` | string | Exact, case-sensitive account or property ID. For `oma-publications`, this is the campaign ID. |
| `metric` | string | Exact, case-sensitive metric ID, e.g. `drafts_created`. |
| `start` | ISO date or timestamp | Include rows with `period_end > start`. |
| `end` | ISO date or timestamp | Include rows with `period_start < end`. If `start` is also supplied, `start` must precede `end`. |
| `limit` | integer | `1`–`100`; defaults to `50`. |
| `before` | integer | Exclusive observation ID bound, `1`–`9007199254740991`. Pass `next_cursor` from the preceding page. |

String labels must be nonblank, printable, and at most 512 characters. Dates in `YYYY-MM-DD` mean midnight UTC. Timestamps require a timezone; URL-encode a `+` in a timezone offset as `%2B`.

Example: `GET /api/campaigns/seo/analytics?source=oma-publications&metric=drafts_created&start=2026-11-01&end=2026-12-01&limit=25`

### Response schema (`200`)

```ts
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

interface AnalyticsObservation {
  id: number;             // integer
  source: string;
  account: string;
  metric: string;
  period_start: string;   // UTC ISO timestamp, inclusive
  period_end: string;     // UTC ISO timestamp, exclusive
  dimensions: Record<string, Json>;
  value: Json;
  unit: string;
  collected_at: string;   // UTC ISO timestamp
}

interface AnalyticsResponse {
  campaign_id: string;
  observations: AnalyticsObservation[];
  last_collected_at: string | null;
  next_cursor: number | null;
}
```

Results are ordered by descending `id`. If there are more results, repeat the same filters with `before=<next_cursor>`; stop when `next_cursor` is `null`. `last_collected_at` is the newest saved observation timestamp across the campaign, regardless of filters. No matching rows returns `observations: []`, not a measurement of zero. The route works while the campaign is stopped and never calls a provider.

## Queue a refresh

`POST /api/campaigns/{id}/analytics/refresh`

Send **no body and no query parameters**; an empty JSON object (`{}`) is not accepted. Browser calls must be same-origin.

For any running campaign, the request queues the managed Analyst job for the next scheduler tick. In `approve` and `yolo`, that job also runs every six hours, and manual refresh does not move a future scheduled slot. In `control`, no scheduled analytics runs occur; this endpoint is the only way to request one. If an analytics run is already queued or running, the request returns its current state without scheduling another run. `202` confirms acceptance, not completion.

Both triggers refresh local OMA draft/publication counts and start a turn on the campaign's Analyst profile. The Analyst uses its analytics skills and authorized read-only integrations to collect and save verified measurements. Unavailable or partial sources are reported, not filled with zeros.

### Sources and history

Every managed Analyst has access to the OMA analytics skills. They guide the Analyst to check saved measurements first, discover authorized read-only tools for any gaps, and save verified observations. A legacy dataset mapping on an installed campaign is ignored; connectors do not need to advertise analytics datasets.

- [`google-search-analytics`](oma-bundle/skills/analytics/google-search-analytics/SKILL.md) and [`ga4-analytics`](oma-bundle/skills/analytics/ga4-analytics/SKILL.md) explain which metrics to request, how to match the verified website to its property, and how to handle reporting limits. Either can use a native MCP connection or Composio.
- [`composio-analytics`](oma-bundle/skills/analytics/composio-analytics/SKILL.md) explains how to discover read-only tools and schemas from connected integrations.
- [`social-media-analytics`](oma-bundle/skills/analytics/social-media-analytics/SKILL.md) covers post counts, per-post metrics and separate engagement totals by platform/account, and replied, unreplied, and unknown audience-comment counts. Totals distinguish activity during the reporting period from lifetime counters on posts published in that period.

The [`analytics-dataset` skill](oma-bundle/skills/analytics/analytics-dataset/SKILL.md) gives Analysts the observation format and save/read workflow. The Analyst's CLI reads and writes its own campaign's `data.sqlite3`. The default profile can also read saved observations. These commands do not contact providers.

```bash
hermes --run-module hermes_cli.oma_campaigns analytics-status <id>
hermes --run-module hermes_cli.oma_campaigns analytics-read <id> --source google-analytics --metric sessions
hermes --run-module hermes_cli.oma_campaigns analytics-breakdown <id> google-search-console page --metric clicks
hermes --run-module hermes_cli.oma_campaigns analytics-save <id> < observations.json
```

`analytics-read` supports `--source`, `--account`, `--metric`, `--start`, `--end`, `--breakdown`, `--limit`, and `--before`. The existing HTTP observations endpoint continues to return totals separately. `analytics-save` accepts 1–100 observations as a JSON array on stdin. Each row supplies `source`, `account`, `metric`, `period_start`, `period_end`, `value`, `unit`, and `dimensions`. Repeat saves update the same series and period. See each row's `collected_at` for external data freshness. No old saved observations are deleted.

### Orchestrator commands

The campaign's orchestrator can run the read commands (`analytics-status`, `analytics-read`, `analytics-breakdown`,
`analytics-plan`, `analytics-collectors`) and `analytics-refresh`, but never changes what is measured: it doesn't run
`analytics-save`, `analytics-plan-save` or the collector commands. For any change to what is measured or how (add,
drop or redefine a measure, fix a collector) it assigns a Kanban task to the campaign's analyst
(`<campaign>__analyst`) saying what to change and why. The
[`oma-campaign-analytics`](oma-bundle/skills/oma/oma-campaign-analytics/SKILL.md) skill covers reading and refreshing.

```bash
hermes --run-module hermes_cli.oma_campaigns analytics-plan-save <id> < plan.json   # analyst or default profile
hermes --run-module hermes_cli.oma_campaigns analytics-refresh <id>                 # orchestrator or default profile
hermes --run-module hermes_cli.oma_campaigns analytics-plan-gap <id> <measure-id> --reason "..."   # analyst only
```

`analytics-plan-gap` is the analyst's: it moves a planned measure its source can't give to the plan's `gaps` with
the reason, keeping the plan's `created_at`, so the dashboard shows it as not measured yet and no repair card asks
for its collector again. The orchestrator asks the analyst on Kanban instead.

`analytics-plan-save` is the campaign analyst's (own campaign only) and the default profile's, naming the campaign.
The orchestrator is refused with `Assign analytics changes to the campaign's analyst on Kanban; the analyst revises
the plan.`; every other profile with `Only the campaign's analyst revises its analytics plan.` It reads
`{"summary": "...", "measures": [...], "gaps": [...]}` (at most 64 KiB) on stdin and
checks it like the plan Workspace drafts: 3–10 measures, 1–4 of them `headline`, each with a lowercase-slug `id`,
`label`, `question`, `description`, `source` (a connected tool or `oma-publications`), `metric`, `unit`
(`count | ratio | percent | currency | seconds`), `window` (`daily | weekly | 28d | per-send | lifetime`) and `how`;
at most 6 `gaps`, each `{label, reason}`. A valid plan replaces `monitoring-plan.json`. The answer is
`{campaign_id, saved: true, task_id, plan, note}`. When the analyst saves, no card is queued: `task_id` is `null`,
`note` is `Plan saved. Write and test a collector for each new or changed measure in this task with
analytics-collector-save and analytics-collector-test.`, and the analyst's current Kanban task (`HERMES_KANBAN_TASK`)
is recorded as the plan's `task_id` so a later campaign start doesn't queue the cards again. When the default profile
saves, OMA queues the analyst's "Write the campaign's data collectors" card and its test card (each distinct plan gets
its own pair); `task_id` is `null` with the reason in `note` while the analyst isn't installed, and OMA queues the
cards when the campaign starts. An invalid plan is refused with what to fix, and nothing is saved.

`analytics-refresh` does what the Console's refresh does and answers with the same status fields. When the campaign
has tested collectors and no run is pending, it runs them now and answers `state: "idle"`, `last_outcome: "ok"`,
`summary` and `last_successful_refresh_at`; otherwise it queues the analyst (`state: "queued"` or `"running"`). A
stopped campaign or missing analyst fails with `Start the campaign and install its analyst before refreshing
analytics.`, and a paused analyst job with `The campaign analyst job is unavailable or paused.`

### Response schema (`202`)

```ts
type RefreshResponse = Omit<AnalyticsStatusResponse, "state" | "last_successful_refresh_at"> & {
  state: "queued" | "running";
};
```

## Read Analyst refresh status

`GET /api/campaigns/{id}/analytics/status`

No query parameters or request body are needed.

### Response schema (`200`)

```ts
interface AnalyticsStatusResponse {
  campaign_id: string;
  state: "queued" | "running" | "idle" | "unavailable";
  running: boolean;
  run_id: string | null;
  last_outcome: string | null; // previous cron outcome, e.g. "ok", "error", "cancelled"
  last_finished_at: string | null; // ISO timestamp
  last_successful_refresh_at: string | null; // UTC ISO timestamp
}
```

- `queued`: Accepted and waiting to start. `running` is `false`.
- `running`: The managed analytics execution is active on the Analyst profile. `running` is `true`. Unrelated Analyst chats are not tracked by this endpoint.
- `idle`: The managed job exists, but no run is queued or running. This does not mean the campaign is started or the previous run succeeded.
- `unavailable`: The managed analyst or its job is not available.

Treat `run_id` as opaque: a queued refresh can return a timestamp that changes to an execution ID once it starts. Poll status after a `202`. `last_outcome` describes the completed cron run; `last_successful_refresh_at` is the local publication refresh timestamp. Use each external row's `collected_at` for its freshness: a finished run does not imply every provider returned data.

## Errors

The console returns `{ "error": "..." }`; the private VM socket returns `{ "message": "..." }` for handler errors.

| Status | Meaning |
| --- | --- |
| `401 Unauthorized` | Console session is not signed in. |
| `403 Forbidden` | Console rejected a cross-origin refresh request. |
| `404 Not Found` | Campaign or route not found. |
| `409 Conflict` | Refresh is blocked: the campaign is stopped, the Analyst is not installed, or the managed job is missing or paused. |
| `422 Unprocessable Content` | Invalid observation filters or pagination, or unexpected refresh input. |
| `503 Service Unavailable` | Analytics storage or runtime is unavailable, the agent image lacks analytics support, or the Analyst job could not be queued. |

## Implementation references

- [Observation validation, filters, and pagination](hermes_cli/oma_campaigns/analytics.py#L116)
- [Managed refresh and execution status](hermes_cli/oma_campaigns/analytics_cron.py#L52)
- [Analyst analytics skills](oma-bundle/skills/analytics/)
- Local sibling checkout: `openmarketing.agency/vm/workspace.py` (`campaign_analytics`, `WorkspaceHandler`)
- [Console analytics route](<../oma-console/app/api/campaigns/[id]/analytics/[[...action]]/route.ts>)
