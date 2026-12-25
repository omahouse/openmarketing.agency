# Plan flow

The `flow` says what the campaign does: its main loop as a few cards, each with its tool's logo or an icon, a short
title, one line on what that step does, who does it and how often, joined by what each hands to the next, under a
one-sentence goal. The Console draws it in two places:

- **The setup chat**, where the owner decides whether to start the campaign. Until the campaign's own flow is saved,
  the play's short plan stands in for it.
- **The Plan tab**, above the plan in full. Opening a card there shows the `plans` items it stands for.

Both draw every card you write, in your order. A long flow is a long drawing, and one copied from the play looks like
every other campaign's. A person should understand what this campaign really does in a few seconds, without reading
`plans`. Write it from the campaign's own `goals` and `plans` whenever you write or revise them. The `plans` text
stays the source agents work from; the flow adds nothing the plans don't say.

It is an overview, not the plan in detail: no phases, no card per plan item, no scope notes or rules.

## Format

```yaml
flow:
  steps:                                   # the main loop, in the order the work happens: 4 to 6 cards
    - title: Drafts                        # ≤28: the thing made or done in two or three words, or the tool's name
      text: Writes each post for its channel, ready for approval.   # ≤72: what this step does, one plain line
      agent: content-lead                  # the role part of the agent id, or `you`
      tool: openscreen                     # a campaign integration id (or up to four: [linkedin, youtube, x]), or…
      glyph: draft                         # …a step icon when no tool does the work
      when: Per post                       # optional, ≤16: how often or when (First, Per post, Weekly, On approval)
      handoff: Drafts                      # optional, ≤16: what the next card receives
      from: [3, 4]                         # plan items (1-based) this card stands for
  loop: Next week                          # optional, ≤16: what brings the work back to the first card that isn't First
  goal: Followers grow from posts people answer and share.   # one short sentence, ≤120
```

`agent` is the role after `<campaign_id>__` (`technical-auditor` for `technical-seo__technical-auditor`;
`orchestrator` for the team lead). Use `you` for a step only a person does, such as merging a pull request or
posting from their own account; the Console marks it so the person sees where they act.

Glyphs, by stage (the tile takes the stage's colour):

| Stage | Glyphs |
| --- | --- |
| research | baseline, keywords, listening, mentions, competitors, audience, trends, news, ai-answers, crawl |
| plan | plan, brief, query-map, goal, prospects, brand-kit, priorities, go-no-go, schedule |
| create | draft, article, script, graphic, video, screen-recording, demo, clip, podcast, voiceover, post, landing-page, case-study, translation, launch-kit, slides |
| review | review, approve, polish, fact-check, gate, notes, blocked |
| publish | publish, email, scheduled, release, version, deploy, submit-url, live-link, share |
| engage | reply, community, outreach, link-request, partners, events, live, reviews, support, giveaway |
| measure | results, growth, funnel, signups, stars, clicks, experiment, speed, report, revenue, re-check |
| fix | fix, bug, refresh, redirect, alert, security, patch, archive |

## Writing it

1. **Start from this campaign's plan, not from another flow.** Say in one breath what it does for this brand: what it
   finds or picks, what it makes, where the owner approves, where it goes out, and what happens then. Those are the
   cards. The play's `flow` is a stand-in for any brand; the owner has seen it already, and yours replaces it.
2. **Four to six cards.** Every agent in the roster does at least one, because the setup chat introduces it with that
   card, and the owner has one for the approval. The `analyst` OMA adds to every campaign only measures, so it needs
   none. Give an agent a second card only for different work the owner would miss. Only a team of six or more needs
   more cards: one each, and the approval.
3. **Fold small work into the card it belongs to:** facts into the article, words into the clip, a check into what it
   checks. A review that only shapes the next round goes into the card that picks the work ("Picks the next page from
   search data and what brought signups."). It has its own card when it does more, such as reading live pages again.
   Scope notes, limits and rules stay in `plans`.
4. **Set-up happens once.** Fold it into the first card of the loop, or give it `when: First` when it makes something
   the owner sees or gives: two cards at most. `loop` brings the work back to the first card after them, so that card
   is the one that picks or starts the next piece of work.
5. **The approval is one `you` card with the glyph `approve`, right after the work the owner reads.** The setup chat
   draws it with its two answers: "Approve" goes on to the next card, and the owner's notes go back to the card
   before, so give that card a one-word `handoff`, such as "Drafts". Work only a person does, such as merging a pull
   request, is a `you` card with another glyph. The person appears only where they really act.
6. **The shape follows the work.** A campaign that answers threads has its approval early, a blog has facts, text and
   images before it, and a launch runs once and has no `loop`. Two campaigns of one brand never have the same cards
   with other words.
7. `text` says what the step does for this campaign, in plain words and with its own subject, channels and pace:
   "Approved posts go out on LinkedIn, YouTube, Instagram and X.", not "Run the publisher workflow".
8. Name the tool when the step happens in one of the campaign's `integrations` (several for a step that goes out
   on several channels); otherwise pick the closest glyph.
9. `when` says how often: First for set-up, Per post, Weekly, On approval. `handoff` names what the next card gets.
   Add `loop` when the work repeats.
10. Point `from` at the plan items each card stands for, so opening the card shows the details.
11. Plain words, no ids, no tool slugs in titles or text, no Markdown.

A social campaign, for example: Brand kit (the voice, formats and visuals every post follows; Content lead; First)
→ Drafts (writes each post for its channel, ready for approval; Per post) → OpenScreen (records product clips and
cuts them for each format; Producer) → Channels (approved posts go out on LinkedIn, YouTube, Instagram and X;
Publisher; On approval) → Discord (answers questions and brings the recurring ones to the team; Community manager)
→ Review (followers, reach and replies shape the next day's posts; Team lead; Daily), looping back "Next day" to
Drafts. A campaign that repairs a site has another shape: Issue list (each fault that keeps a page out of search;
Auditor; Daily) → Fixes (one fix for one cause; Engineer) → You approve → Shipping (a pull request in the site's
repository; Publisher) → Check (reads the live page again; Auditor; After 7 days), looping back "Next fault".

`validate campaign` and `plan-save` accept a flow of any length and answer with `flow_notes` when it has too many
cards, too much set-up, or the play's own words; `plan-tools` gives them for the saved flow. Fix each note and run the
command again.

## Saving it

- New campaigns: include `flow` in the staging definition, written last from its `plans`; `validate campaign` and
  `create` check it.
- Installed campaigns: `plan-tools`, then `plan-save` with `{"plans": [...], "flow": {...}}` (plus `"goals"` and
  `--reason` when you revise them; see [Learn and adapt](../../oma-campaign-learning/SKILL.md#learn-and-adapt)), or `{"flow": {...}}` to add or fix
  only the flow. New goals or plans saved without a `flow` clear the old one, and so does a person editing the
  goals or plans in the Console; write a new flow in the same turn.
- OMA asks for it by itself: whenever an installed campaign has plans but no flow in this format (on a resume,
  after any member's completed task, or once new goals or plans drop the old flow), it queues one "Write the plan
  flow for the Plan tab" card for the orchestrator. Close that card if `plan-tools` already shows a flow for the
  current plan.
