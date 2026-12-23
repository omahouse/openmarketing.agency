# Public Directory Listings: rules

## What good looks like
The product is listed on every free public directory that fits it, the highest Domain Rating first: each listing
accurate, in its own words, with the brand's real logo and screens, and linking to the product's site. The owner's
only part is approving listings in Approvals. Everything else (finding directories, checking existing listings,
accounts, confirmation mail, codes, CAPTCHAs, forms, corrections, the weekly check) is OMA's. Directory rules and the
workflow every listing follows are in [directory listings](../../references/directory-listings.md) and
[the directories channel](../../channels/directories.md); read them first.

## How the play earns links and visitors

| What decides it | What the play does |
|---|---|
| A listing counts when it goes live and links to the product | `linkcheck.py` reads every listing each week; `report.py` counts only links it found |
| Higher-rated directories pass more authority and send more buyers | `shortlist.py` orders free directories by Domain Rating, highest first; a CAPTCHA, sign-in or email step never changes the order |
| Moderators approve plain, specific copy | `listing-copy`'s gates refuse hype, ranks, exclamation marks and facts no item holds |
| The same product everywhere, a different text on each directory | One deck, one name and URL; each fit is checked against the listings already sent |
| A steady pace looks like a real team and keeps every listing approved and followed | Five on the first day, then three a day; a parked listing gives its place to the next |
| Directories outside the catalog | Each refill adds 10 to 15 from a web search, rated and added with `directory-add` |

## Rhythm
1. **Day 1 (kickoff):** where the product is already listed (a web search for its domain and name, never a search of
   every candidate) and product facts (researcher), captures (designer), the copy deck (writer), `shortlist.py`'s
   first picks (orchestrator), the listing kit (designer).
2. **Each listing:** just before drafting, the researcher searches the picked directory for the product in the agent
   browser and records the answer (`directory-existing record`; a listing found goes to the existing-listing review,
   never a second submission), then reads its submit form (fields, limits, required, every list's options, badge and
   link rules). Only the publisher signs in to directories, so when the form sits behind a sign-in the researcher
   hands the read to the publisher: it signs in or signs up with `directory-account` on the listing inbox, reads the
   live form the same way and stops before submit. A CAPTCHA on that sign-up goes through the CAPTCHA steps in
   `channels/README.md`, ending with `publications browser-step` when OMA can't clear it: the owner only ever solves
   the check and presses the form's own button right after it, in OMA's browser in Approvals, never the sign-up
   form or the email confirmation. A form read from help
   pages alone, or from a public copy that the
   site's own submit links don't lead to (signed-out visitors to the real form are sent to a sign-in), is never
   drafted from: the form behind the sign-in can ask for more. When
   the read rules the directory out (paid only; sign-in only with an outside account such as Google, GitHub,
   Microsoft or Discord, which OMA's inbox account can't use; entry rules the product doesn't meet; the same site as
   another directory), it records `directory-existing skip <id> --reason paid|sign_in|not_a_fit|same_site` with a
   one-line detail and archives that directory's listing card, so no writer run is spent and the next review
   refills the place. When the free listing needs the directory's badge on the product's site (whatever the
   catalog said), it records `directory-existing badge <id> --detail "<the rule>"` and does what its `next` says,
   which follows the owner's badge choice: go on with the badge code for the draft, or archive the listing card. A free tier where no free slot can be booked at all (every week it offers is full) counts as
   ruled out (`not_a_fit`, "no free slot through <date>"), badge or not: parking it for the badge batch only moves
   the wait. A long queue that still books a date is fine; the draft says the date. Otherwise the
   writer runs `listing-copy` (job `fit`) and saves the
   `directory-listing` draft; the owner approves it; the publisher delivers it from its own card.
3. **Each review:** save the three commands' output, run `shortlist.py`, and do what it says: queue the picks,
   redraft refused listings, settle stuck and cleared cards, refill, the badge batch, the existing-listing review.
4. **Each week:** `linkcheck.py`, then `report.py`; post the note; queue a correction for every lost link.

These jobs are the campaign's schedule: `campaign-review` (twice a day) and `link-check` (weekly). Card completions
wake the orchestrator between reviews. Do not add faster model checks.

## Running the desk
From the orchestrator's work folder, with `hermes --run-module hermes_cli.oma_campaigns` as `<oma>`:

```bash
<oma> directories --niche "<niche>" --limit 1000 > DIRS-1.json   # one file per niche that fits, the whole niche each
<oma> directories --niche "Added by a campaign" --limit 1000 > DIRS-added.json   # the ones refills added from the web
<oma> directory-existing list > EXISTING.json
<oma> directory-list > LISTINGS.json
python3 -I <listing-desk>/scripts/shortlist.py --directories DIRS-1.json [--directories DIRS-2.json ...] \
  --directories DIRS-added.json --existing EXISTING.json \
  --listings LISTINGS.json --today <today> --started <first day> --utc-offset <offset> --niche "<niche>" \
  [--queued <id> ...] [--refill-empty] [--first <n> --daily <n>] > SHORTLIST.json
```

`--first` and `--daily` only when the campaign's plan sets another pace than five, then three a day (the owner may
ask for one, such as a faster pace for a test): pass the plan's numbers on every run, never your own.
`shortlist.py` reads the owner's badge choice from `LISTINGS.json`; never pass `--badges`. `--queued` names directories whose listing card is
open but not saved yet. When the researcher's refill searched the catalog and the web and added no directory that
fits, note it with its date in the plan (`plan-save`) and pass `--refill-empty` on every run after it; until then
`shortlist.py` keeps asking for a refill and is not `done`. Follow `SHORTLIST.json`; never pick, reorder or batch
directories by hand.

## Calling a function
Pinned versions are in `functions.lock.yaml`. Always call the pinned version.

| Output | Function | Who |
|---|---|---|
| Copy deck | `listing-copy` (job `deck`) | writer |
| One directory's fields | `listing-copy` (job `fit`) | writer |
| Captures | `product-capture` | designer |
| Logos, icon, cover, screenshots | `listing-kit` | designer |
| Today's directories, refill, badge batch | `listing-desk` (`shortlist.py`) | orchestrator |
| Live and linking, the weekly report | `listing-desk` (`linkcheck.py`, `report.py`) | orchestrator |

1. Build the input from the contract: `brand`, `listing` (job, product URL), `brief` (material ids), `material` (the
   product facts, `competitor` items, the form's `option` values), and for a fit the approved `deck`, the
   `directory` form and `earlier` (the descriptions already sent: `directory-list` gives the publications, and
   `publications show <id>` their text).
2. Gates, then the claim check (a fresh agent with `references/claim-check.md` on the pack `claimcheck.py pack`
   prints). An output that fails goes back to the function once, with its FAIL lines. If it fails again, the missing
   facts become research tasks, and the listing waits on a blocked card that names them; the next directory takes its
   place.
3. Do not edit a function's words before approval, and do not run another skill on them. The owner's edit in
   Approvals goes through the gates again before the next revision.

## The listing draft
- `platform`: the directory's id, or for a directory with a direct route the route's own ID (`automation.platform` in
  its catalog row). A direct route works only with Gmail connected through Composio: with an IMAP inbox OMA refuses the
  draft when you save it and names the ID that sends the same directory through the browser; save it with that one.
  `account`: the listing inbox; `target`: the product's host and URL; `content`: the
  fit's `title` and `text` (the form's fields only); `rationale` and `checks`: how the publisher delivers it (which
  free form, where to stop); `scheduled_at`: now, so it goes as soon as it is approved, or the moment a directory's
  free slots reopen when the form read says they are full
  ([save and deliver](../../references/directory-listings.md#save-and-deliver-a-directory-draft)).
- One draft per directory, ever. A refused draft is fixed with a new draft, which `shortlist.py` lists under
  `redraft`; a parked one keeps its own card.

## What the publisher does without anyone
- **Accounts:** one per directory, on the listing inbox, from `directory-account`; an account OMA's password doesn't
  open is reset through the inbox. Never a second account.
- **Mail:** confirmation links and codes from `directory-inbox`, every folder, Spam included; a code in an image is
  read with vision.
- **CAPTCHAs:** cleared by OMA in the agent browser, in the order
  [CAPTCHAs and bot checks](../../channels/README.md#captchas-and-bot-checks) gives, both rounds. Keep the campaign's
  CAPTCHA setting at `ask`, so only a CAPTCHA every round failed on reaches the owner, as the live tab in Approvals.
- **Form facts:** worked out from the deck, the brand record and `publications facts`; only a fact that would be false
  if guessed (legal name, street address, phone, team size, revenue) becomes a question, answered in Approvals.
- **Images:** uploaded from the listing kit; image links from the site's own `og:image`, logo and screenshots.
- **Activity a free tier asks for:** only what the approved draft names. The listing text ends with a section
  `Done on <directory> before submitting, in <brand>'s name:` listing each act (votes by count; each review,
  comment or answer as "one or two sentences of the team's own about a related product, no links"), so the owner
  sees and approves it with the listing; the publisher fills the form from the fields above it, never from this
  section. Done on related products, never on the brand's own listing. A free tier that asks for more than three
  written posts (reviews, comments, answers) is ruled out at the form read (`not_a_fit`, "asks for <n> posts in
  the brand's name"): that is the brand posting, not a listing. So is one whose review form makes a star rating
  required (`not_a_fit`, "asks for rated reviews"): a rating says the team used that product, and the team has not,
  so any rating OMA gave would be a fake review.
- **A broken form:** two tries, a day's hold, then `site_broken`; the next directory takes its place.

## What the owner does, and only in Approvals
| What | When |
|---|---|
| Approve (or edit and approve) each listing | Five on day 1, then about three a day |
| Approve the badge pull request, and merge it | Once, after the free listings without a badge |
| Answer a fact OMA can't find and must not guess | Only when a form asks for one |
| Clear a CAPTCHA in the live tab | Only after every round OMA tries has failed |
| Enter a directory password | Only when the directory's own reset can't be done |

Nothing else reaches the owner: no blocked card asking to connect, confirm, choose or write. A missing connection is
never a blocker: the campaign runs on what is connected and the Overview shows the rest
([missing connections](../../channels/README.md#a-missing-connection-is-never-a-blocker)). The one exception is a
tool another campaign connects, such as GitHub for the badge pull request: one card asks to add it
([connected elsewhere](../../channels/README.md#a-tool-connected-in-another-campaign)). Paid directories are never
a question: `report.py` lists them with their price each week, and OMA never pays.

## Badges and images
- The owner chooses how badge directories go before the first start (the campaign's `badge_directories`, set in the
  Console); `shortlist.py`'s `badges` says it. Never ask the owner again.
- `github`: badge directories go after every free listing without a badge, together: once `shortlist.py`'s
  `badge_batch` is ready, the publisher signs up on each, confirms the free tier and copies its badge code, stopping
  before submit; the writer saves ONE pull request titled "Add directory badges" with every badge in the site's
  footer or "featured on" strip; once it is merged and live, each listing is submitted and verified. A directory
  whose listing then fails for good gets its badge removed in a later pull request. `wait` is the same choice before
  GitHub is connected: badge directories wait and the report says so.
- `owner`: the owner adds each badge themselves. Badge directories come in `picks` after the others. The form read
  brings back the exact badge code and the page it goes on; the writer puts it in the draft's `content.code`
  (`{"label": "<where it goes, such as presenton.ai footer>", "code": "<the exact code>"}`), never in
  `content.text`, so the approval card shows it in a code block with a Copy button. The publisher checks the badge
  is on the page before it submits.
- `skip`: badge directories are left out (`set_aside`).
- A directory that verifies the company through the site itself (a meta tag on the homepage or a file such as
  `/.well-known/<directory>-verify.txt`, because it refuses a Gmail inbox) joins the badge batch: its token goes in
  the same pull request, never as a DNS change, which OMA can't make. The form read records it with
  `directory-existing skip <id> --reason not_a_fit --detail "site verification: <how>"` only when the site has no
  repository OMA can reach.
- Without GitHub, check `workspace-tools --tool github`: when another campaign connects it, the badge batch's card
  asks the owner to add GitHub to this campaign ([connected elsewhere](../../channels/README.md#a-tool-connected-in-another-campaign)),
  never to edit the site by hand. Otherwise badge directories wait and the report says so; nothing else waits for them.
- The brand-images pull request only when the site serves no logo or screenshots at public links.

## Approvals
- Each listing one by one, in the campaign's OMA approval mode, with the directory's terms where it has them. Approvals
  shows the fields as the directory will show them, and the owner can edit any field.
- The deck and the kit are not publications: the gates and the claim check pass them, and every listing made from
  them is approved.
- Corrections of the brand's own facts on listings it already has are authorized by this plan; the publisher makes
  them through each directory's edit page with OMA's account, matching the deck.

## Definition of done
- Every fitting free directory from the catalog and the web search is live, in review, parked with its reason, or
  skipped with its reason, and the last refill found no new one; `shortlist.py` says `done`.
- Every live listing was read by `linkcheck.py` in the last week; lost links were corrected or reported.
- Existing listings match the deck, or the report names the ones OMA could not edit; `shortlist.py` is not `done`
  while one of them still needs its review.
- The weekly report names listings by stage, links by Domain Rating tier, and referral visits and signups when an
  analytics tool is connected.

## Non-negotiables
- One account and one listing per directory; never a second account, never a resubmission of a listing the directory
  holds.
- Free tiers only: never pay, never take a paid upgrade, boost or skip-the-queue offer.
- Every fact is the deck's, and every deck fact is an item's; no invented customers, numbers, awards or ranks.
- Real screens and the brand's own logo only; nothing on the roadmap shown as shipped.
- Clean links: the product's own URL, HTTPS, no tracking parameters.
- No vote or review asks, no fake reviews, no activity on the brand's own listing.
- The pace and the order come from `shortlist.py`; the live count only from `linkcheck.py`.
- Channel rules: [the directories channel](../../channels/directories.md) and
  [directory listings](../../references/directory-listings.md).

## Measuring
- Leading: listings submitted against the pace, listings live and linking, the share whose link passes authority.
- Lagging: referring domains from directories, referral visits and signups by directory (`report.py`).
- Too early to judge before four weeks: most directories review listings by hand, and links show in search tools
  weeks after they go live.
- A site with no analytics can use OMA's own app `umami`. How its tag gets on the site, and how the analyst reads visits and signups by link or referring site: [Counting visits with Umami](../../references/umami.md).

## If it does not work
- Most listings sit in review after three weeks: look each up on the directory, and favour directories with a route
  or quick review in the next refill.
- Many `no_link` results: the directory links through a redirect or not at all; prefer directories whose live listings
  link directly in later refills.
- Referral visits stay near zero after eight weeks: list on the niche directories buyers actually browse (the
  competitors' listings show which) before more general ones.

## Fallbacks
- Badge choice `github` and no GitHub yet: badge directories wait; everything else goes.
- No analytics: the report counts listings and links only, and says visits and signups are not measured.
- No demo account: the kit uses captures of the public pages and the onboarding the site shows.
- A directory refuses a free hosting subdomain: it waits until the brand has its own domain, named in the report.

## Failure modes
- Sending listings in a burst, or one at a time, instead of `shortlist.py`'s pace.
- Skipping a high-rated directory because of a CAPTCHA, a sign-in or an email step.
- The same description on every directory.
- Calling a listing live because the form said thanks.
- A blocked card asking the owner for something OMA can find, do or clear itself.
