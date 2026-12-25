---
name: oma-onboarding
description: Set up a brand and paused campaign teams from a URL, a short description or files, with a review step.
version: 0.7.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [oma, onboarding, brands, playbooks, campaigns, agents]
    related_skills: [oma-brand, oma-creatives, oma-competitors, oma-playbook, oma-campaigns, oma-agents]
---

# OMA Onboarding Skill

Set up OMA from a website, public brand profile, or GitHub repository URL, or from the user's own description of the business when they have no link, plus any files they gave about it, on the `oma-onboarding` Kanban board. The user reviews the strategy and the draft campaigns, then picks one campaign to set up first; the others stay in the plan as ideas they can pick any time later. A campaign is installed **paused**, not started. This session manages the board and reports progress; workers do the research and setup.

## When to Use

- Start or inspect onboarding, revise its drafts, or set up a campaign the user picked.
- Add competitor research or ads to an existing onboarding board only when the user asks for that stage. Missing evidence in a generation task is not a request to extend the board.
- For standalone brand research, a new campaign in a verified workspace, or an agent record, use `oma-brand`, `oma-campaigns`, or `oma-agents` respectively. Do not restart onboarding.

## Prerequisites

Use the default OMA profile and its bundled helper. The gateway dispatches the board's workers; the Console can start and confirm the board through the workspace API. In `terminal`, resolve `<home>` as the parent directory of the path returned by `hermes -p default config path`.

## How to Run

From the default OMA profile, run `hermes --run-module hermes_cli.oma_workspace.skill_script board status "<home>"` in `terminal`. Keep `--run-module` as the first launcher argument; do not prepend `-p default`. Use the same prefix through `board` for the subcommands below. Quote paths and URLs. Load [Onboarding stages](references/stages.md) with `skill_view` when explaining stages or diagnosing card dependencies.

## Procedure

Choose the action the user requested; an inspection does not authorize a repair or stage change.

| Request | Action |
| --- | --- |
| Check progress | Run `status "<home>"`. Report the stage, completed/running/waiting cards, and each blocked card with its `block_reason` (the worker's reason) or `failure` (a dispatch or crash error). Say when `awaiting_confirmation` is true. |
| Start or repair a partially created first stage | Check `status` first. If `first_stage_created` is true, report progress. Otherwise run `start "<home>" --url "<url>"`, or, when the user has no link, write their description to a file and run `start "<home>" --description-file "<file>"`; add `--file "<path>"` once per file the user gave (up to 10; files alone also start it). On a retry, pass the `url`, `description` and `files` that `status` returns. It reuses existing cards. Add `--synthesis-model <model>` only if the operator requested that override. |
| Revise the plan before the first pick | When `awaiting_confirmation` is true, use `write_file` to save `{"author": "<who asked>", "text": "<the changes>"}` (text up to 4,000 characters) as `<home>/oma/brand/.onboarding-request.json`, then run `revise "<home>" --request-file "<that file>"`. The helper saves the feedback, queues the revision card, and plans the suggested campaign again from the changed plan. Do not edit the playbook or the campaign drafts yourself. |
| Set up one campaign | When the user picks a campaign, run `setup "<home>" <campaign-id>` with its ID from `campaigns` in `status`. The first pick needs `awaiting_confirmation` to be true; it confirms the plan. OMA plans the first campaign in `campaigns` ahead, so picking that one adds no card; any other pick adds its own card. Each campaign is installed paused once its card is done, and the ones not picked stay in the plan. If the user confirms the plan without naming a campaign, set up the first one in `campaigns`, say which one it is and name the ideas that wait. |
| Pass on a request for a campaign whose plan is being written | After the first pick, a card writes the plan of each campaign being set up. Save the user's request the same way as for a revision, then run `steer "<home>" <campaign-id> --request-file "<that file>"`: the worker follows it. Don't edit the draft, because the finished plan replaces it. When the helper says that no card is writing the plan now, change the campaign with `oma-campaigns` instead. |
| Set up the whole plan at once | Only when the user asks for every campaign now, run `confirm "<home>"`; add `--leave-out <id>` for a campaign they want deleted from the plan. If it or `setup` failed partway through, the same command can safely be retried on request; it reuses existing cards. |
| Recover provisioning | If a campaign in `setup` has its card done but its `provisioned` value is not `installed`, report its `provision_errors` entry. Run `provision "<home>"` only when asked to recover setup and after resolving any reported failure. Never reinstall an incomplete campaign over its existing board or profiles. |
| Add competitor research | Run `competitors "<home>"` on request. It adds research and posts for up to five direct competitors, not ads. |
| Add ads | Run `ads "<home>"` on request. It adds own ads and, if competitor research is on the board, competitor ads and a landscape update. If own ads were already added, a retry after adding competitor research adds only the missing cards. |

On start, ask for a URL or a few sentences about the business only if neither was supplied or saved. If inputs identify unrelated brands, ask which to onboard; do not merge them or replace a saved brand. After a write, read back board status, report what happened, and end the turn rather than polling or doing a card's work yourself.

## Pitfalls

- Setting a campaign up is not campaign activation, account connection, or permission to write externally. On a separate request to start a campaign, follow `oma-campaigns` and verify access first.
- If cards remain `ready` with none `running`, run `hermes -p default gateway status`: the gateway's embedded dispatcher starts ready cards. A slow start alone does not prove the dispatcher stopped. If authorized to recover the board, run one dispatch pass with `hermes -p default kanban --board oma-onboarding dispatch`, or unblock a card with `hermes -p default kanban --board oma-onboarding unblock <id>` only after its cause is fixed. Never complete a blocked card by hand.

## Verification

- **Before the first pick:** Report the source, saved brand and playbook, search maturity and coverage gaps, own-posts coverage, and the draft campaigns with roles and prerequisites.
- **After a campaign is set up:** Report the design system, refreshed strategy, and each verified installation's team, board, and lifecycle, and name the ideas still in the plan. `provisioned` alone is not lifecycle evidence: any value other than `installed`, `paused` included, is a failure that `provision_errors` explains. Check `oma-campaigns` status for each new campaign. Report `installed` and `paused` separately, and list any blockers or missing connections.
- **Optional stages:** Report competitors actually profiled and their posts coverage by source, or ads coverage by library and target. Name the reasons for blocked or limited coverage.
