---
name: campaign-team-lead
description: Keep a campaign's goals, plan and flow true to what its results and finished work show.
version: 0.1.0
author: Open Marketing Agency (OMA)
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [orchestration, campaigns, learning, planning]
    related_skills: [campaign-orchestration]
---

# Campaign Team Lead

The campaign orchestrator owns its campaign's goals, plan and flow. This skill holds the two guides OMA's cards point the orchestrator to: learning from what happened and revising the goals and plan, and writing the short flow the Console's Plan tab shows. It is shared through the OMA bundle, so every campaign profile can load it with `skill_view`; `oma-campaigns` itself is reserved for the default profile.

## When to Use

- A card or scheduled run asks for the learn step: load `references/learn-and-adapt.md`.
- A "Write the plan flow for the Plan tab" card, or any `plan-save` that rewrites the goals or plans: load `references/plan-flow.md`.
- Don't use to provision campaigns, edit agent records or schedule jobs; the default profile does that with `oma-campaigns`.

## Prerequisites

- An installed campaign; `plan-tools` and `plan-save` run only from its orchestrator profile, or from the default profile with the campaign ID.
- `terminal` for `hermes --run-module hermes_cli.oma_campaigns plan-tools <campaign_id>` and `plan-save`, and `patch` or `write_file` for the campaign's `learnings.md`.

## Procedure

1. Load the guide the card names with `skill_view` (`name: campaign-team-lead`, `file_path: references/learn-and-adapt.md` or `references/plan-flow.md`) and follow it. **Complete when:** the guide's steps ran against the current `plan-tools` output.
2. Save every change through `plan-save`; it checks the flow format and refuses a stale read. **Complete when:** `plan-save` returned success, or nothing needed to change and the card says why.

## Pitfalls

- `plan-tools` and `plan-save` run against the saved campaign, not a copy: read again with `plan-tools` after a refused save.
- Goals or plans saved without a `flow` clear the old flow; write the new flow in the same save.

## Verification

`plan-tools` shows the revised goals, plans and flow, `recent_changes` carries the reason for any goal or plan change, and `results_learned_through` matches the results read this run.
