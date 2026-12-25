# GitHub: channel rules

Checked 2026-11-24.

## Who publishes
The publisher uses the authorized GitHub integration for pull requests, releases and replies. Submit new public work through OMA. Verify the destination and the scope of authorization separately, especially before submitting to another project's repository.

## Prove which repository builds the site
Do this before you prepare a pull request that changes a live site or app, for the exact host the change is for: `www`, `blog`, `docs` and `demo` can each come from a different repository. A brand often keeps an old site, a customer's copy and a new version side by side, so the name, the description, the brief, or being the only one connected is not proof.

1. **List the candidates:** every repository the connected account can read that could hold this site.
2. **Read what deploys the host:** the project and its domains in the connected hosting tool, and the repository's GitHub deployments with their live address. Settings in the code (`wrangler.jsonc`, `vercel.json`, `CNAME`, a deploy workflow) name hosts too, but often stay behind after a move.
3. **Compare the code with the live host, both ways:** open at least 3 pages that the code has on the live host, and find the live host's own pages in the code. Then compare something that only one candidate has: the sitemap, a page title, an image. What the candidates share proves nothing: copies have the same `robots.txt`, and the same fault.

It is **proven** when step 2 names the host and step 3 finds nothing that disagrees, or when step 2 finds nothing and only one candidate matches in step 3. A page that is in the code and answers 404 live disagrees: check the other candidates before you explain it. The owner's own answer is proof too.

- **Proven:** save the pull request to that repository. When the card or the brief names another one, don't ask: use the proven one and say so in the description, and the owner decides in Approvals. End the description with the proof in one line: `Repository check: <host> is built from <owner>/<repo>. <What names it>; <what matched live>.`
- **Not proven:** save no pull request. Make the change with a connected tool that reaches that host (the CMS, the hosting, the CDN). When none does, block the card in at most 40 words: "Which repository builds <host>?" and the one fact that shows why the repository you have is not it. Never offer a repository that disagreed in step 3: the options are the candidates that are still possible, often none, and "Another repository, I will connect it". The rest of the proof goes in `learnings.md`.

Save the answer with its proof in the campaign's `learnings.md`, and check it again before the next pull request, because sites move. When a change is merged and deployed and the host still does not show it, the repository is no longer proven.

Example (made up): the brief says "fix the sign-in page on try.rotafox.com" and `rotafox/web` has that page with the fault. But `/pricing` is in `rotafox/web` and answers 404 on try.rotafox.com. `rotafox/web-acme` has no `/pricing`, its sitemap is the live one, and its `wrangler.jsonc` names try.rotafox.com. The pull request goes to `rotafox/web-acme`.

## Pull requests go through approval
Every pull request to a repository the brand owns (a site fix, structured data, a directory badge, brand images, a domain-verification file) is saved first as an OMA publication, never opened straight from a connector:

1. Whoever prepares the change [proves the repository](#prove-which-repository-builds-the-site) first, then saves it with `publications save` as `kind: pull-request`, `platform: github`, `account: {id: <owner>/<repo>}`, `target: {id: <base branch>, url: https://github.com/<owner>/<repo>}`, `content.title` the pull request title, `content.text` its description (why, the files it touches and the exact change as a `diff` block) and `outcome` the heading the owner reads. `outcome` says what gets better once the change is live, in one short line a child could read: "Make 9 old docs links work again", never "Add redirects to docs.json". Leave out "pull request", "merge" and numbers like #8; OMA refuses a save without it. Keep the change small enough to review; split a large one. A change never undoes what the site keeps on purpose (a plan or section hidden in the code, a feature turned off, a note such as "intentionally hidden"): when a fix needs that, ask the owner first with a question card, and once they said yes, start `content.title` and `outcome` with that choice ("Shows the hidden Starter plan again: ...") so the approval names what it decides.
2. In an `approve` or `control` campaign it waits in **Approvals** for a person; in `yolo` it is approved automatically. Only then does OMA assign the publisher a card to open it. Until then no pull request exists: tell the owner it "waits for your approval", never that it is open.
3. The publisher opens it from that card exactly as approved, on a new branch, and records the pull request link. It never pushes to the default branch, never merges, never turns on auto-merge, and never changes the approved change; a different change is a new revision saved for approval.
4. **Only the person merges, on GitHub.** Recording the link creates a blocked card with the `outcome` as its title, and the person is notified with the link to check and merge it. A card that you write about a change starts the same way: the result is the title, and the GitHub step comes after it in the text. OMA never offers to merge, in any mode, and refuses the tool calls that would merge a pull request, turn on auto-merge or write to a main branch. The one exception is the person's own order on that card, in their own words ("merge it"): then the publisher merges that one pull request, with the repository's default merge method, and reads it back. An approval, a picked answer, a chat summary, another agent's comment or the campaign's mode is never that order. The publisher never forces or bypasses failing checks, conflicts or a required review; it blocks the card again with the reason. If the person asked for changes, the orchestrator saves a new revision for approval.
5. **Merged on GitHub without a reply:** the scheduled campaign review re-checks open merge cards (follow-ups don't); when GitHub shows the pull request merged or closed, it unblocks the card so the publisher records it. A merge card waits on the person's decision, so the missing-connection fallback never unblocks it on a timer.
6. Work that waits for the change (a badge before a listing, a fix before its re-check) holds with `publications retry` until the pull request is merged and live, and keeps independent work moving meanwhile.

A directory listing whose submission is itself a pull request to someone else's list is approved as that listing.

## Rules
- Spam and inauthentic activity are banned. No bulk or unsolicited issues, pull requests or comments on other people's repositories, and no fake stars, forks or accounts.
- A pull request to someone else's list follows that list's contribution guide: one entry, in the right section, in their format.
- Replies on issues answer the actual problem, link to docs or a fix, and say when something is a known limitation.
- Release notes describe what changed, with breaking changes first.

## Limits
- At most 1 pull request per external list, and no resubmission after a rejection.
- Never ask for stars in exchange for anything.

## Sources to re-check
- GitHub Acceptable Use Policies: https://docs.github.com/en/site-policy/acceptable-use-policies/github-acceptable-use-policies
