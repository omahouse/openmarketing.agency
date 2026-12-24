# Onboarding Stages

The board owns card creation and dependencies. Workers load the stage skills named on their cards and follow the card's narrower instructions. A fixed slot uses `brief` to resolve its target; an empty slot completes without work. Workers merge only their assigned brand config keys with `merge-config`, not direct writes to the shared `config.yaml`.

## First Stage (`start`)

| Card | Waits for |
| --- | --- |
| Brand core: website, profile discovery, launches, integrations, technologies, and docs; no repository clone or code analysis | — |
| Market research | Brand core |
| Search foundation: hosts and properties, page inventory, keyword universe, search competitors, baseline, and eligibility | Brand core |
| Own posts, labels, and summary; ad libraries recorded as deferred | Brand core |
| Playbook: search program tier and draft campaigns with named roles | Brand core, market, search foundation, own posts |

## After the User Picks a Campaign (`setup`)

`setup <id>` sets up one campaign. The first pick confirms the plan and adds every card below; a later one adds only its own campaign card. The campaigns not picked stay in the plan as drafts, and nothing deletes them. `confirm` does the same for the whole plan at once; its `--leave-out <id>` takes a campaign out of the plan and deletes its draft.

| Card | Waits for |
| --- | --- |
| Screenshots and visual assets | Brand core |
| Design system | Visual assets, own posts |
| Playbook refresh | Playbook, design system |
| Agents and plan of each picked campaign: configs, personas, goals, plans, and declared schedules | Playbook refresh |

`setup` in `.onboarding.yaml` lists the picked campaigns with the card that writes each one. Setting up a campaign registers a script-only job that checks every ten minutes. Once a campaign's own card is done, it promotes the enriched draft and installs the campaign **paused**; a campaign still being planned holds up no other. The job tries each campaign once and removes itself after the last; picking a failed campaign again tries it again. It does not start campaign work or turn declared role schedules into active work.

## Competitors (`competitors`, on request)

| Card | Waits for |
| --- | --- |
| Discovery and scoring (up to 30 candidates); up to five direct competitors at full depth | Brand core |
| Profile and teardown for each occupied slot | Discovery |
| Posts, labels, and summary for each occupied slot; ads recorded as deferred | That slot's profile |
| Landscape and validation (`--full 5 --light 0`) | Every profile and posts card, own posts |

## Ads (`ads`, on request)

| Card | Waits for |
| --- | --- |
| Own ads and labels, replacing deferred records | Own posts |
| Ads and labels for each profiled competitor, when competitor research is on the board | That competitor's posts, landscape |
| Updated landscape with ad evidence, when competitor research is on the board | Every ads card |
