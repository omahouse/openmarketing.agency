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

`start` also prepares what the first campaign needs, so its plan can be ready when the user picks. The review doesn't wait for these cards, and on a small machine the research goes first:

| Card | Waits for |
| --- | --- |
| Screenshots and visual assets | Brand core |
| Design system | Visual assets, own posts |
| Playbook refresh | Playbook, design system |
| Agents and plan of the campaign the plan puts first, which OMA suggests: configs, personas, goals, plans, and declared schedules | Playbook refresh |

A change request (`revise`) adds a revision card, stops the suggested campaign's card if it isn't done, and adds one that plans the suggestion of the changed plan. The revision and the playbook refresh never edit the playbook at the same time.

## After the User Picks a Campaign (`setup`)

`setup <id>` sets up one campaign. The first pick confirms the plan. It uses the card that was prepared for that campaign, or adds one, which waits for the playbook refresh. The campaigns not picked stay in the plan as drafts, and nothing deletes them. `confirm` does the same for the whole plan at once; its `--leave-out <id>` takes a campaign out of the plan and deletes its draft.

While a picked campaign's card writes its plan, `steer <id>` passes on what the user asks for in a chat, as a comment on that card.

`setup` in `.onboarding.yaml` lists the picked campaigns with the card that writes each one, and `briefs` lists the campaign and plan revision of every campaign card. Setting up a campaign registers a script-only job that checks every ten minutes. Once a campaign's own card is done, it promotes the enriched draft and installs the campaign **paused**; a campaign still being planned holds up no other. The job tries each campaign once and removes itself after the last; picking a failed campaign again tries it again. It does not start campaign work or turn declared role schedules into active work.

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
