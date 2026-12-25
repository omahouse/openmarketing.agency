# Channel rules

One file per channel, shared by every campaign that uses it. Follow the rules for every channel used in the campaign's plans. Each agent's SOUL points to the files for the channels it works on, and the publisher's always does.

These rules cover the platform and the law. Craft rules live in each play's `rules.md`; business-specific constraints go in the campaign's `plans` and relevant personas.

## Choose the destination before saving

Publish to the campaign's connected account or site. Its handle can differ from the plan, the intake or brand research, and a connected WordPress site can be locally managed: use it, and don't ask or block for the difference. With several connections on one platform, use the one the owner chose in **Campaign → Tools** (OMA puts it on every Composio call, so leave `account` out). Without a choice, take the one the user named, else the one that fits the brief; don't broadcast to every connection. Honor the user's restrictions, and never move content to another platform or reply target than the approved one.

An account or site connected in **Campaign → Tools** is where the campaign publishes, under the campaign's mode: don't wait for a separate authorization, write test or "drafts only" phase before saving work for it. Use read-only discovery to identify the exact account or site and check that the connector supports the action; the publisher confirms access when it delivers. Do not inspect credentials or make a test write.

- **New posts and replies:** Save one explicit destination per publication (and the original target for a reply, with [what it answers](../references/social-publishing.md#what-a-reply-answers)), with its exact go-live time in `scheduled_at` (see [When it goes live](../references/social-publishing.md#when-it-goes-live)). Read back the saved revision and let OMA route it. The publisher delivers only the assigned, approved revision unchanged through the authorized connector and records the verified URL or receipt. If OMA reports a pending decision, do not deliver around it.
- **Authorized live edits:** Apply only the requested changes and verify them without requesting new-publication approval.

## Solve it before asking a person

A campaign runs on its own. Before any question or Blocked card, work through these in order, and stop at the first that works:

1. **Find it yourself.** Facts, edit pages, help and support pages, correction forms, support addresses and account settings are on the venue's site, the brand record, saved facts and the campaign's saves. Use `web_search`, `web_extract`, the browser and `read_file`. Never ask a person for something a page, file or connected tool can tell you.
2. **Do it with what is connected.** Use the connected account, CMS, repository, mailbox or the directory account OMA keeps, including setting something up through it (such as adding and verifying a search property, below). When this campaign lacks the tool, check whether another campaign connects it before you hand the work to a person ([connected elsewhere](#a-tool-connected-in-another-campaign)).
3. **Let OMA's gates decide approval.** Save new public work through OMA (a publication or a pull request) and Approvals applies the campaign's mode. An approve-mode campaign can also send replies without review (Campaign → Setup → Publishing at `/campaigns/<id>?view=settings`, or `replies <id> auto`); posts still wait for a person. Never raise a card asking a person to "authorize", "confirm" or "approve" work: either OMA's workflow gates it, or the campaign's plan already authorizes it ([corrections](#corrections-to-the-brands-own-profiles-and-listings)).
4. **Fall back and keep going.** Do the part you can, record what is unmeasured or skipped, and move to the next independent step.

Only these are left for a person: signing in to connect an account, a password or other secret, a payment, a CAPTCHA that every step in [CAPTCHAs and bot checks](#captchas-and-bot-checks) failed to clear, a fact that would be false if guessed and that no source states (legal name, street address, phone), a pull request's merge decision, a destination the user named that can't be used, and an action no connected tool, API or permitted route can do. Each is a blocker only when due work can't go ahead without it ([only when work waits on it](#only-when-work-waits-on-it)). For those, block only that action, as below, and give the exact steps, text and files so it takes the person a minute. AI-made images and video are never on this list: they post like any other media ([AI-made media](../references/social-publishing.md#ai-made-images-and-video)).

### Only when work waits on it

A Blocked card stops work and lands in the person's Approvals, so raise one only for a due step that can't go ahead any other way. Settle the rest yourself:

- **The work can ship without it.** Ship it and record the gap in `learnings.md`. A guide without a named author keeps the brand's existing credit ("By the Acme team"); an optional improvement waits for a plan step that needs it.
- **Nothing waits on the answer.** A question for another team, such as whether support already owns a complaint the account answered in public, goes on the relevant card as a comment, not on a card of its own. Never create a card already blocked for it.
- **OMA itself lacks it.** A field missing from OMA's data, a command or a feature OMA doesn't have is not a person step and not the campaign's to build. Use what OMA has, record the metric or step as unavailable in `learnings.md` (for example, "Instagram post format isn't recorded by OMA yet, so format breakdowns stay unmeasured"), and continue. Don't patch or deploy OMA, or ask anyone to.
- **The person left the choice to you.** An answer such as "anyone you like", "your call" or "whatever works" is the decision: choose what the sources support, such as the brand's existing credit or the current setup, say what you chose on the card, and finish it. Ask again only for a fact that would still be false if guessed.

## CAPTCHAs and bot checks

Clearing the CAPTCHA is part of the submission, not a reason to stop. The operator wants every approved submission to go through, so the agent clears CAPTCHAs and bot checks itself (reCAPTCHA, hCaptcha, Cloudflare Turnstile, "Verify you are human" checkboxes, distorted text, picture grids). A CAPTCHA is never a reason to skip a directory or board, to finish with `captcha_only`, or to ask a person while a step below is still untried. One refusal proves nothing: these checks score each attempt, and a check that refuses once often passes on a fresh page or a few minutes later.

Do all of it in OMA's Camofox browser (its `browser_*` tools), never in any other browser: Camofox keeps the role's sign-ins and passes most checks with no puzzle, and its tab is what a person sees if one is needed. Work through every step in order and continue the submission as soon as one works:

1. **Wait and look again.** Many checks pass on their own in Camofox, often within 30 seconds: wait 5–10 seconds, take a fresh `browser_snapshot`, and keep looking for up to a minute. Reload the page once if it is still there.
2. **Run OMA's CAPTCHA solver.** `hermes --run-module hermes_cli.oma_campaigns captcha solve --url <part of the page's address>` finds every check on that page in your own Camofox tab and clears it there: checkboxes and Turnstile, reCAPTCHA (through its audio challenge, then its picture grids), hCaptcha and other picture grids, sliders, press-and-hold and distorted text. It takes up to about three minutes and prints a JSON report; do what its `next` says. When `status` is `solved`, submit the form right away (a solved check expires in about two minutes). `score_only` means the page has no puzzle and scores the browser when the form is sent: submit it. `unsolved` lists what is left; carry on with step 3. `captcha scan --url …` only reports what the page shows.
3. **Click it like a person.** For a checkbox ("Verify you are human", "I'm not a robot"), scroll the widget into view, find the checkbox in the page snapshot (it may sit inside the widget's frame; Turnstile's box is at the widget's left edge) and click it (`browser_click`), then wait 5–10 seconds and look again. Try up to three clicks, with a reload between them.
4. **Solve the puzzle.** For a picture grid or distorted text, read the challenge and the tiles or characters with vision (`browser_vision`, or a screenshot and `vision_analyze`), then click the matching tiles or type the answer. Use the audio or "new challenge" option when one puzzle is unreadable. Try up to five challenges.
5. **Start fresh.** Close the tab, open the page again in a new Camofox tab (the role's sign-ins stay), fill the form again from the approved copy, and repeat steps 1–4.
6. **Try again later.** When the check still refuses, hold the task with `publications retry` (`retry_at` 30–60 minutes ahead, `reason` "Retrying the CAPTCHA on <venue>") and end this run (when the answer carries `park_card`, with `kanban_schedule` using its `task_id` and `reason`); when the card resumes, go through steps 1–5 once more. A card with no publication yet (signing up on a directory to read the form behind its sign-in) has no `publications retry`: park it with `kanban_schedule` yourself, the same 30–60 minutes. Never wait inside the run (`sleep`, heartbeats while waiting): a role works one card at a time, so a wait inside the card holds every other approved submission behind it, while `publications retry` lets the next one go meanwhile. Skip this step for a picture or drag puzzle that neither the solver (step 2) nor `browser_vision` (step 4) could read: a later attempt brings the same puzzle, so go straight to step 7. Waiting helps only a checkbox or invisible check (Turnstile, "I'm not a robot") whose score may pass on a fresh try.
7. **Only then, the fallback.** When the second round fails too, use the venue's CAPTCHA fallback in the task (the person step, or leave it for the end), and say on the task which steps you tried and what the page showed each time. On a card with no publication yet, the person step is `publications browser-step <your task id>` with `{url, reason}` on stdin, the form filled up to the check: block your card with `kanban_block` using the `block_card` it returns and end the run. Approvals shows the person your browser on that page; they solve the check, press the form's own button right after it (a solved check expires in about two minutes, long before your next run, so never say you will click it), and answer Done; your next run carries on from the page in the same session. A person only ever does the check and that one button press, in OMA's browser: never ask them to type into the form, sign in, confirm an email or fill a form by hand, in Approvals or in a normal browser. Filling the sign-up form, confirming the email from the listing inbox and everything after the check stay yours.

Record on the task which step cleared the check. A plain question in the page's own text ("What is 2+3?", "Type the word launch") is a form field: answer it.

## When only a person can unblock the work

If the exact destination is inaccessible, conflicting, or still ambiguous after checking authorized sources, keep the useful work on the task: the finished copy, media and the intended target or restriction. OMA refuses a publication without its destination, so save it once the destination is resolved, with the go-live time on the task. For an edit, save the proposed change on the task. If delivery is already assigned, keep it tied to that revision and use OMA's reporting or retry path; never re-save or send elsewhere to get around a blocker. A `publications finish` with an error the owner can act on answers `block_card`: block your own delivery card with `kanban_block` using its `kind` and `reason` (the error), since your terminal can't write the board.

If the team cannot resolve the blocker, put only the affected action in **Blocked / Needs input** on its existing card. If that card can't isolate the blocked action, reuse or create one linked card for the same action and prerequisite, with a stable idempotency key. Include what was checked, the precise question or access action for the person who can resolve it, and a link to the task, target, or relevant settings (for example, **Campaign → Tools** for a connection). When the step is connecting campaign tools, also name them in the blocker's `tools` (on `kanban_block`, or on `kanban_create` with `initial_status: blocked`): OMA resumes the card as soon as they are all connected, so the person only connects and nobody has to answer the card. Don't ask for secrets or duplicate a decision already waiting in OMA. Keep independent channels, drafting, and writing that doesn't require analytics moving. Neither route overrides permissions or platform, venue, or budget rules.

### A tool connected in another campaign

Each campaign uses only its own tools, but the tool it lacks may already be connected in the workspace: in another campaign, or for OMA in Settings. Before you give the person work to do by hand because this campaign has no tool for it (edits in a CMS, a change in a repository, a post), run:

`hermes --run-module hermes_cli.oma_campaigns workspace-tools --tool <id>`

For each tool it gives `this_campaign` (`connected`, `no source yet` or `not added`) and `elsewhere`: each connection's `source`, `account`, the campaigns that use it (`used_in`; "OMA" means Settings) and `works`. Without `--tool` it lists every tool connected elsewhere that this campaign lacks.

When a connection there has `works: true`, or `works: null` (OMA can't check that connection from a campaign; **Campaign → Tools** checks it when the person opens it):

- Don't hand over the work. Ask the person one thing: add that tool to this campaign. Block the card that needs it with `kanban_block` (kind `needs_input`, `tools: [<id>]`), or make one card blocked for it with `kanban_create` and `tools`. `tools` takes a tool this campaign doesn't have yet only in this case.
- Title it "Add <tool> to <campaign>". The first line says what it unlocks and where the tool is connected: the account and the campaign. Say they can use that connection or connect another account in **Campaign → Tools**.
- The work stays OMA's. Once the tool is connected, OMA resumes the card by itself, and you do the work with the tool.
- Never connect, add or bind a tool yourself, and never ask for a key.

Example (made up): 40 blog links need fixing, WordPress isn't one of this campaign's tools, and `workspace-tools --tool wordpress` shows `{"source": "external-mcp", "account": "Acme blog", "used_in": ["Blog Articles"], "works": true}`. The card is "Add WordPress to Site Health: it's connected in Blog Articles as Acme blog. In Campaign → Tools, use that connection or connect another account, and OMA fixes the 40 links." Not a card that lists the 40 edits for the person.

When every connection elsewhere has `works: false`, the tool is missing: follow [a missing connection is never a blocker](#a-missing-connection-is-never-a-blocker).

### Write a person step as a to-do, with everything in it

When the work is ready and only a person can put it in place (a profile, a manual post), the card hands over finished work; it is not an error report:

- Title and first sentence name the person's action and target, for example "Update Precertly's profiles on X, Reddit and Instagram", never "A person needs to … because the connector refused".
- Put the whole package on the card first: each field's exact text, inline where it fits; every file with its size and a link; where to click on each platform. A preview holds the long version, linked in the first lines.
- Give at most one plain line on why OMA can't do it ("X and Reddit don't let connected apps edit profiles; Instagram has no API"). Leave out error codes, endpoints and scopes.
- End with what happens next: "Reply done here and OMA checks the profiles logged out."

### Ask only for a reconnect the Console can do

Reconnecting in **Campaign → Tools** signs the account in again through the connector's standard sign-in. That fixes an expired or revoked token, a disconnected account or the wrong account. It can't add an OAuth scope the standard sign-in doesn't grant, or switch to another auth method (for example Reddit's `modconfig` scope or X's OAuth 1.0a): the Console has no scope or method choice. When a refusal names such a scope or method, treat the action as one no connected tool can do:

- Never ask a person to reconnect "with" a scope or auth method, or list extra scopes for a reconnect.
- Never send a person to Campaign → Tools to record an approval, a scope or any other setting: it only connects, manages and removes tools.
- If the plan needs the action, make it a person step with the exact text and files; otherwise skip it and note the gap.
- Record the refusal in your saves so later runs don't call that endpoint again.

## A missing connection is never a blocker

A tool the operator hasn't connected, such as Search Console, Bing Webmaster Tools, analytics or a backlink provider, never blocks a card. The campaign's Overview and **Campaign → Tools** already show the person every declared tool that isn't connected, so don't create a card or ask for it. The one exception is a tool another campaign connects when due work would otherwise go to the person by hand: ask once to add it ([connected elsewhere](#a-tool-connected-in-another-campaign)).

1. **Fall back in the same run.** Do the action with the connected tools and your own `web`, `browser` and `file` tools, record what the missing tool would have added as unmeasured or skipped, and keep the evidence you did gather:
   - **No Search Console or Bing data:** use public search results and the bundled SEO helpers, and mark volumes and clicks as unmeasured.
   - **No Bing inbound links:** use `web_search`, `web_extract` and any connected backlink provider.
   - **No Bing URL submission:** rely on the sitemap and internal links, and note the submission as skipped.
   - **No analytics:** record the metric as unmeasured.
2. **Mention it once.** One line in the review note and the orchestrator's saves; never a Blocked card, and not again in later reviews.
3. **Use it once it's connected.** When a later run finds the tool connected, queue the work it unlocks once: backfill the baseline, submit the URLs published meanwhile, and start the measured series from that date.

A card blocked only on a missing connection, or only on a person authorizing or confirming work the plan or Approvals already covers, is unblocked by the orchestrator when it triages that block, with a `kanban_comment` saying what to do instead. A card that asks to add a tool another campaign connects stays blocked: it resumes by itself once the tool is connected.

### Add a missing search property yourself

When Search Console or Bing Webmaster Tools is connected but no property covers a host the campaign works on, add it instead of asking:

1. Find the toolkit's add-site, verification and sitemap actions with `COMPOSIO_SEARCH_TOOLS` scoped to that toolkit, and confirm each schema before calling it.
2. Add a domain property only when the site's DNS is in reach. Otherwise add a URL-prefix property for the exact host (for example `https://www.example.com/`), which covers that host.
3. Get the HTML meta-tag (or file) verification token and place it through the site's route: the connected CMS where its connector can set the site head or the SEO plugin's verification field, or a `pull-request` publication on the site's repository ([GitHub rules](github.md#pull-requests-go-through-approval)).
4. Once the tag is live, verify the property, submit the sitemap, and start the baseline. In Bing, import the verified site from Search Console when the toolkit offers it; otherwise add and verify it the same way.

Until the property verifies, keep the dated public sample and carry on.

### When the connected account can't read the property

The property exists, but the Google account behind the connection isn't one of its users (Search Console answers that the
user isn't verified for the site, or the property is missing from the account's list). First try adding and verifying
the property yourself, as above. When that can't be done (the site's head and DNS are out of reach), only the property's
owner can fix it, so raise one card for the measurement work, written as a to-do:

- **Title:** the action, for example "Give OMA read access to the Journal's Search Console".
- **First line:** what is wrong and what waits, for example "OMA's Google connection can't read Search Console for
  https://journal.example.com/, so search clicks and impressions for the Journal stay unmeasured. Publishing carries on."
- **Steps:** 1. Open [Search Console](https://search.google.com/search-console) as the property's owner and pick the
  exact property (name it). 2. Open **Settings → Users and permissions → Add user**. 3. Enter the email of the Google
  account connected in **Campaign → Tools** (name it when the connection shows it) and choose **Restricted**.
  4. Select **Add**. When the site isn't in Search Console at all, give the steps to add it as a URL-prefix property and
  the platform's own place for the verification tag instead (for WordPress.com: **Tools → Marketing → Traffic → Site
  verification services**).
- **Last line:** "Reply done here and OMA starts the search baseline."
- Put the error text and tool names only under **Details** at the end.

### A Composio tool error is about that one tool

Some Composio toolkits run on Composio's shared account (Instant) with no account to connect, but only some of their tools do.

- **"Not available" means that tool only.** An error that a tool is not available on the shared or Instant account, or a 403 from it, says nothing about the site. Find another tool for the same site with `COMPOSIO_SEARCH_TOOLS` (for example a toolkit's own search tool for X or Threads) and use it. Write a site off only when no tool that runs can read it, and name the tools you tried.
- **An empty Instant wallet is the owner's money, not the tool.** "Your Composio Instant wallet is empty" stops every Instant tool at once. Don't switch tools, retry or rewrite anything for it. Ask the owner once with `needs_input`: what it stops, in plain words, and the add-credits link from the error. When an activity watcher meets it, OMA asks the owner by itself.
- **Don't call a contract or pricing tool to learn a price.** A tool's text may say to call a contract tool (such as `GETANYAPI_GET_API_CONTRACT`) before you set `max_cost_usd`. When the play, the card or an earlier result gives the price, skip that call: it may not run on the shared account.
- **Set `max_cost_usd` yourself** on every paid call, from the known price and the campaign's read cap, for example `"0.02"` for one search page.

## Corrections to the brand's own profiles and listings

Correcting the brand's own facts where the brand owns the profile or listing is authorized by the campaign's plan, so apply it without asking when all three hold:

- the target is a profile, page or listing the brand owns and OMA can reach (a connected account, the directory account OMA keeps, or a self-serve edit page);
- every new value comes from the brand record or the live site: name, description, category, links, pricing, address and phone, logo and avatar from `oma/brand/logos/`;
- the change is in the campaign's plan, such as Authority's external profiles or AI Search's entity-consistency fixes.

Find each venue's correction channel yourself, in this order: its edit page signed in with the account OMA keeps or the connected account; its own claim or correction form; then its support address from the help pages, written to from the connected mailbox with the exact correction and the brand's evidence. Read every change back and record it. Only an action no connected tool or route can do (for example, an Instagram bio, which has no API) becomes a person step, with the exact text and the file to upload.

Social profile fields (picture, banner, name, bio, link) are marked `profile` in `who_posts` in `hermes_cli/oma_campaigns/schemas/platform-rules.json`; on every platform today that is `person` ([X](x.md#profile), [Reddit](reddit.md#profile), [Instagram](instagram.md#profile), LinkedIn has no profile API). Don't try the connectors first, and never make a blocked card or a to-do for it.

### The profile change

Propose a profile change only when the profile is missing something the campaign needs (no link to the site, a bio that names the wrong product, no picture), never to restyle an account that works. On a founder's or another person's own profile, suggest only the link and the bio line about the product; never their name or photo. Save one publication per platform, which Approvals shows like the profile itself, and the owner approves with "I'll update it", then copies each field, downloads each picture and taps "I did it":

1. The writer writes the fields from the brand record: the platform's own field names in the order its edit page shows them, each exact new value at the platform's length (never a placeholder or "TBD"), and the current value when known. A website link carries one tag, `?ref=` and the platform ([links that people see](../references/tracked-links.md)); on X or LinkedIn it is at most 100 characters, and OMA refuses a longer one.
2. The designer makes the pictures at each platform's size (Instagram avatar 320 × 320 shown in a circle, X avatar 400 × 400 and header 1500 × 500, Reddit avatar 256 × 256 and banner 1920 × 384, LinkedIn photo 400 × 400 and banner 1584 × 396) as PNG or JPEG, from the brand's logo and design system, and publishes them as a campaign preview.
3. Save it with `publications save`: `kind: profile-update`, `delivery: person`, the platform and account, `target` with the edit page as `url` (for X `https://x.com/settings/profile`), `content.text` one or two sentences on what changes and why ("Your bio doesn't mention self-hosting, which every post points to"), `content.fields` and `content.media` with each picture's `role` (`avatar` or `banner`) and `preview`.

```json
{"kind": "profile-update", "platform": "x", "delivery": "person", "account": {"id": "1690", "handle": "precertly"},
 "target": {"id": "precertly", "url": "https://x.com/settings/profile"},
 "content": {"text": "Your X bio is empty, and the posts send people to the site. This adds the one-line pitch and the tracked link.",
             "fields": [{"label": "Bio", "value": "Prior auth for 2-20 provider practices. A clinician signs every submission.", "current": ""},
                        {"label": "Website", "value": "https://www.precertly.site/?ref=x"}],
             "media": [{"asset_id": "x-avatar", "kind": "image", "role": "avatar", "alt_text": "Precertly logo",
                        "preview": {"name": "profile-pictures", "version": 1, "file": "x-avatar.png"}}]}}
```

Once the owner taps "I did it", check the profile logged out and record the audit.

### Hand-over kits

A kit carries hand-overs that are text a person posts or acts on, such as the notes a maker replies from where a venue bans AI-written text ([Product Hunt](product_hunt.md)). Publish it as a campaign preview with a `kit.json` and an `index.html` that shows the same thing (`hermes --run-module hermes_cli.oma_workspace.previews publish <campaign> <name> <folder> --title "<title>"`), where `kit.json` is `{"title": ..., "platforms": [{"platform", "account", "where", "url", "fields": {"<field>": "<text>"}, "avatar", "banner"}]}` with file paths inside the preview, then block the card (`kind: needs_input`) with a reason that names the action and the kit's link; Approvals lays the kit out per item with Copy and Download. Give the kit a top-level `title` (up to 60 characters, for example "Reply notes"), which Approvals shows instead of "Profile kit", and give each item a `url` (HTTPS) for the exact place to act, such as the comment to reply under; up to 20 items a kit. A card that links the preview without a version always shows its newest version.

The rules above never replace a destination the user named, a publication's approval, a pull request's merge decision, a payment, a password or other secret, or a play channel whose `fallback` is `none`. A write or send that needs an account that isn't connected keeps its draft. The work around them keeps moving.

Each social file also lists the formats and media the platform accepts, what to do when the platform says no, and how to handle public questions. OMA checks saved posts against `hermes_cli/oma_campaigns/schemas/platform-rules.json`; keep both in step. The [social publishing guide](../references/social-publishing.md) covers account choice, media sourcing and retries for every platform.

**Cadence is a planning default.** Suggested posting frequencies are starting points; adapt them to the campaign, audience, capacity, and venue. Treat actual provider limits, consent, and budget rules separately: those still apply at delivery.

Rules change. Each file says when it was checked; re-check the sources before relying on a file that is more than three months old. To change rules for one business, copy a file to `oma/plays/channels/<channel>.md` under the default Hermes home and edit the copy; it takes precedence over the bundled file.
