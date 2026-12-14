# Example: Ledgerkit

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Ledgerkit is an invoicing app for freelance designers, $9 a month with a free plan. It just shipped recurring invoices. Gmail is connected through Composio for the listing inbox, the inbox on ledgerkit.app receives mail, and Toolfound MCP is connected in Campaign → Tools. Its Product Hunt launch runs as a separate campaign (`product-hunt-launch`).

## Why this idea
Idea 152 (free launch boards). The product is live with a free plan, and recurring invoices give a reason to launch now. Each board also leaves a permanent launch page and a backlink.

## Campaign
```yaml
id: launches
name: Launches
description: Launch Ledgerkit's recurring invoices on the free launch boards that fit it, one approved launch per board.
orchestrator: launches__orchestrator
agents: [launches__orchestrator, launches__launch-writer, launches__designer, launches__publisher]
integrations: [gmail, toolfound-mcp, google-analytics]
integration_categories: [analytics]
goals:
  - Freelance designers find Ledgerkit on launch boards and start the free plan; track launch-page visits, signups and referring domains, with targets after four weeks.
plans:
  - "Boards: TinyLaunch, Toolfound and SaaS Page through their APIs, then LaunchOnIt and Peerlist in the browser. DevHunt is for developer tools and is left out; Fazier signs in only with Google and is skipped. Product Hunt launches from its own campaign."
  - Draft the next board once the previous launch is booked. Free tiers only; never ask for upvotes.
  - Review daily with launch-list and report weekly.
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| launches__orchestrator | Boards that fit with target days, then a review note per launch | file, web, skills, memory, session_search, kanban, integrations | launch, analytics |
| launches__launch-writer | One product-launch draft per board | file, web, skills, memory, kanban | launch, copywriting, writing-style-and-tone, humanizer |
| launches__designer | Logo, thumbnail and gallery per board, as a preview | file, terminal, web, skills, memory, kanban | design-and-templates, platform-specs-and-validation |
| launches__publisher | Approved launches submitted, days and pages recorded | file, web, skills, memory, kanban, integrations (browser added for LaunchOnIt and Peerlist) | none |

## First weeks
- TinyLaunch booked for its first free date about four weeks out, Toolfound and SaaS Page on their assigned days, LaunchOnIt and Peerlist on their earliest free days.
- Each launch page sent to the founder when it went live, and a weekly note with visits and signups per page.
