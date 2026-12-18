# Example: Quillmark

A made-up business, to show the play producing real work. Don't copy its details into a real campaign.

## Business
Quillmark sends polite invoice reminders for freelancers and small studios: it connects to Stripe or QuickBooks,
watches unpaid invoices and emails the client on a schedule the freelancer sets. It has a free plan for up to 5
invoices a month and a $9 Pro plan. The site is quillmark.example; the team's Gmail on hello@quillmark.example is
connected, as are GitHub (the site's repository) and Plausible. A web search found it already on two directories,
added by hand last year, one of them with the old $7 price.

## Why this play
Idea 34 (directory submissions). Freelancers browse SaaS and productivity directories when they look for invoicing
help, and the site has almost no links pointing at it. The catalog holds 112 directories in the niches that fit
(General startups/SaaS and Software reviews), 61 of them free with no badge.

## Campaign
```yaml
id: directory-listings
name: Public directory listings
description: List Quillmark on every free public directory that fits it, highest Domain Rating first, with OMA doing the accounts, mail, forms and checks and the owner only approving.
orchestrator: directory-listings__orchestrator
agents: [directory-listings__orchestrator, directory-listings__researcher, directory-listings__writer, directory-listings__designer, directory-listings__publisher]
integrations: [gmail, github, plausible-analytics]
integration_categories: [email, "developer tools", analytics]
goals:
  - Freelancers and small studios find Quillmark on the public directories they browse, each listing accurate and linking to quillmark.example, so more of them visit it and start the free plan; track listings live and linking, referring domains, visits and signups, with targets after four weeks.
plans:
  - "Day 1: existing-listing check on the 112 candidates in General startups/SaaS and Software reviews (two found and recorded), product facts from the site and pricing page, captures of the reminder timeline and settings, the copy deck and the listing kit; shortlist.py's first five drafted and in Approvals."
  - "Every day after: shortlist.py's three, free with no badge first and highest Domain Rating first, each read from its own form and written in its own words; the publisher submits with OMA's account on hello@quillmark.example and clears confirmations and CAPTCHAs itself."
  - "When the shortlist runs low: 10 to 15 more free directories from the catalog and a web search."
  - "After the free listings: the 14 badge directories behind one pull request on the site's repository; then the two existing listings corrected to the deck (the $7 price to $9)."
  - "Every week: linkcheck.py and report.py with Plausible's referral rows."
kickoff:
  - {owner: researcher, task: "Search the web for quillmark.example and \"Quillmark\" and record the directories found; run directory-existing check on every candidate in General startups/SaaS and Software reviews; save the facts from the home, pricing and integrations pages as dated items."}
  - {owner: designer, task: "Capture the reminder timeline, the schedule settings and the Stripe connection page with product-capture; check each capture for personal data."}
  - {owner: writer, task: "Write the copy deck with listing-copy and save it as the preview listing-deck."}
  - {owner: orchestrator, task: "Run shortlist.py for day 1 and queue a form read and a listing card for each of its five picks; queue the listing kit."}
  - {owner: designer, task: "Make the listing kit with listing-kit and publish it as the preview listing-kit."}
```

## Team
| Agent | Per run | Toolsets | Skills |
|---|---|---|---|
| directory-listings__orchestrator | shortlist.py's picks queued; stuck cards settled; the weekly report.py note | file, web, skills, memory, session_search, kanban, integrations | listing-desk, directory-submissions |
| directory-listings__researcher | Existing-listing answers; refills of 10 to 15 directories; one directory's form read; product facts | file, web, browser, skills, memory, kanban | directory-submissions, competitors |
| directory-listings__writer | The copy deck; one listing draft per directory; the badge pull request | file, web, skills, memory, kanban | listing-copy, directory-submissions |
| directory-listings__designer | Captures; the listing kit | file, terminal, web, browser, vision, skills, memory, kanban | product-capture, listing-kit, platform-specs-and-validation |
| directory-listings__publisher | Each approved listing submitted with its link or review state; corrections; the pull request opened | file, web, skills, memory, kanban, integrations | directory-submissions |

## First two weeks
- Day 1: five listings in Approvals by the afternoon (Domain Ratings 91, 88, 84, 80 and 77). The gates sent back the
  first fit for one: its description shared 72% of its wording with the one before; the second draft opened with the
  freelancer's problem instead and passed. The owner approved all five from his phone.
- Day 2: three more. One directory asked for "company city and country", which no page states: one question in
  Approvals, answered once, and two other waiting listings went out with it.
- Day 4: a directory's Turnstile cleared on the first checkbox; another needed a fresh tab. None reached the owner.
- Day 9: shortlist.py asked for a refill with 5 directories left; the researcher added 13 from a web search,
  four of them rated above 60.
- Week 2: linkcheck.py found 11 listings live, 8 with a followed link; one older listing linked to a page that no
  longer exists, and the publisher corrected it through its edit page. Plausible counted 46 visits and 3 signups
  from directories.
