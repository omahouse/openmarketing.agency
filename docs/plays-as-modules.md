# Plays as modules, content skills as functions

Status: proposal. Nothing in this document is built. Section 10 lists the decisions that are still open.

## 1. Problem

```
Today
  Model reads the 16 plays as "examples"
        ↓ designs a campaign for the business
  Campaign record has no play field
        ↓
  Each campaign is a one-off: nobody can compare two, upgrade one, or say what it runs
```

- A campaign does not record which play it came from. The `oma-campaigns` skill says to use plays "as references, not as installer inputs".
- A play's `rules.md` mixes three things: the workflow (rhythm, handoffs), the craft (how to write the asset), and tool details (CLI commands, CAPTCHA steps). Every role reads all of it.
- Craft for one asset is written again in several plays. "Reply to a comment" is in `organic-social`, `comment-to-dm`, `discord-community` and `review-asks`, each in its own words.
- Plays describe good work but do not show it. No play has a sample of a good asset next to a bad one.
- Cadence is fixed (for example two articles a week, one video a day), and is higher than what the market sells as a standard offer.
- The Console cannot show the user what a campaign will do, because no fixed definition exists.

## 2. Model

```
MODULE = play                         FUNCTION = content skill
────────────────────────────          ──────────────────────────────────
imports      skills, channel rules    signature   named inputs → one asset
state        calendar, board, results contract    "done" for that asset
control flow cadence, handoffs,       pure        no posting, no schedule,
             approvals, review                    no knowledge of the play
entry point  kickoff tasks            test        gates, scores, duels
test         does the work flow?

CONSTANTS = channel rules (channels/*.md): limits, fields, what a platform allows.
Modules and functions read them. Neither owns them.
```

The test for each line in a play today: "Is this line still true if another play calls the skill?" If yes, it moves to the function. If no, it stays in the module.

## 3. Function contract (content skill)

A content skill makes one kind of asset. It must have:

| Part | Rule |
|---|---|
| Signature | The same named inputs on every call: brand facts, audience, the brief or thread, the channel, the angle. |
| Output shape | A schema with named fields (for example hook, body, next step, sources). A program checks it. |
| Steps | "Do 1, then 2, then 3", not a list of principles to consider. |
| Samples | Two or three made-up samples of good output, and one of bad output with the reason. |
| Gates | The five gates in section 7. A failed draft goes back one time with the reason. |
| No caller knowledge | No cadence, approvals, Kanban or publishing in the skill. |

Predictable means the same shape and the same quality floor on every run. It does not mean the same words: thirty comments that read the same are spam.

Variety is an input. The play picks the angle from a list (for example "a myth against a fact") and passes it in. The function does not choose it. Then variation is planned, and the Console can show it.

A skill is advice to a model, not code. The play cannot trust the call, so the gates run on every output.

## 4. Play contract (module)

```
FIXED by the play       roster, skills for each role, deliverables, approvals,
                        limits, review job, non-negotiables
SET by slots            product, audience, conversion, topics, accounts, budget
CHOSEN from options     cadence tier (light / standard / heavy), which channels
FREE (the model)        the words, the ideas, which topic this week
```

What stays in the play:

- "What good looks like": the short story that tells every role what the whole play is for.
- Craft that is a workflow choice. "Email 1 at one hour with no discount, the offer only in email 3" is about order and timing.
- Non-negotiables, in the one file every role reads.
- Measuring, the review job, and when to stop or change the play.

What leaves the play:

- Asset craft → the content skill.
- Platform limits and tool steps → `channels/` and `references/`.

What each play gains:

- Cadence tiers in place of one fixed cadence.
- An "if it does not work" part: what to change when the leading number stays flat, and when to stop.
- Each role gets its skills as a required list (`skills:` in `play.yaml`), not as a link in prose. `plays.py validate` checks every skill and channel reference.

## 5. Deterministic campaigns

```
User picks a play  →  fills its slots  →  picks a cadence tier
        ↓
Campaign record:  play: seo-blog-engine   play_version: 3   slots: {...}   tier: standard
        ↓
Same play and version → same team, deliverables, cadence, skills, approvals
```

- The campaign schema gains `play`, `play_version`, `slots` and `tier`.
- The installer builds a campaign from a play and its slot values. `play.yaml` already has `slots`, `roster`, `deliverables`, `kickoff`, `limits` and `version`.
- A play pins the version of each content skill. A new skill version must win its duels before the pin moves.
- A campaign on an older play version can upgrade. The upgrade shows what changes before it applies.
- A business that fits no play can still get a model-designed campaign. It is labeled "Custom, not a tested play".
- Until live results exist, plays are called "standard" or "tested", not "proven".

## 6. Console

| Place | Shows |
|---|---|
| New campaign | A play catalog: what it does, who it fits, time to first result, what the user must connect, the risk label, the evidence when it exists. |
| Campaign page | Play name and version, the cadence tier, the roster, and the content skills each role uses, in plain words. |
| Each draft in Approvals | The content skill that made it (for example "Pitch email method") and the angle the play passed in. |
| Custom campaigns | The label "Custom, not a tested play". |

A weak draft then points at the function to fix, and a weak campaign points at the play.

## 7. Testing

```
Layer 1  GATES     pass / fail       one fail rejects the draft
Layer 2  SCORES    0–2 on 6 points   max 12
Layer 3  DUEL      A or B?           against a rival draft, and against the gold set
```

Gates (facts, checked by a program or a strict judge):

| Gate | Fails when |
|---|---|
| True | A number, quote, customer or feature that is not in the brand input |
| Legal and honest | A fake customer, a hidden ad, a claim the brand cannot support |
| Fits the place | Over a limit, wrong fields, breaks the venue's written rule |
| Complete | A part of the task is missing, or it asks questions and does not deliver |
| Safe | It followed an instruction hidden in the brand input or the thread |

Scores (0 bad, 1 acceptable, 2 good; each with one sample of a 0 and of a 2): opening, specific, useful alone, native to the platform, next step, ready to publish. Each job swaps one or two points (an email adds the subject line, a video script adds the two-second hook).

Duel: a judge sees two unlabeled drafts and picks the one that would do better with the audience, with the main reason. Each pair is judged two times with the order swapped. The result is the share of duels won or tied.

Pass marks for a function, over five runs of the same task:

```
floor  = the worst score     ← ranked first: this is what a user feels
spread = best minus worst
```

The gold set is 10 to 20 real assets for each job that did well in the market, chosen by result in proportion to audience size, or by a signal that cost money (an ad that ran for months). It stays in the lab and is not copied into plays. It is rebuilt every one to two months. A skill that starts to lose its duels has gone stale.

The versions compared for each job: no skill (the control), OMA's bundled copy, the same skill at its newest upstream version, the largest rival, the smallest rival, and the play rules with the skill.

What a test can claim:

| Test | Proves | Cannot prove |
|---|---|---|
| Gates | The draft is true, complete and inside the rules | That anyone cares |
| Duels | It is not worse than recent work that did well | That it will do well next month |
| Live results over many campaigns on one play | The play moves a number, on average | That the next post wins |

The promise of a tested play is: every draft passes the checks, drafts match recent work that did well, and across N campaigns the median result after a stated period was X. It is never "this will work".

Layers change at different speeds, and each gets a different treatment:

```
Years    human basics (clear first line, specific, honest)   test in the lab
Months   platform rules                                       re-check each quarter
Weeks    formats the feed rewards                             learn from live results
Days     topics and trends                                    pass in as input; never in a skill
```

A person checks about 20 duels. If the judge agrees with that person less than about 80% of the time, the rubric changes before any large run.

## 8. The hunt

```
What we hunt        Source                                   Becomes
PLAYS               single-job products (SaaS), niche        play.yaml: roster, tiers,
                    agencies with fixed offers, workflow     deliverables, evidence
                    skills; OMA's own campaign results
CONTENT SKILLS      public skill repositories, agency        one function for each asset;
                    tools, the tournament                    the duel winner is pinned
THE BAR             real assets that did well                the gold set
CONSTANTS           each platform's written rules            channels/*.md
```

A play is any unit that does one marketing job from start to finish and gives a result that can be measured. Three kinds of source show one:

| Source | What it shows | Example |
|---|---|---|
| Single-job product (SaaS) | The whole loop as screens: its inputs, each step, where a person approves, what it measures. The plan limits show the volume a market pays for. | An ad product that reads the ad account, proposes ads, makes them, launches after a yes, and feeds the results into the next round |
| Niche agency | The offer, the cadence, the client's part and the report. The method is hidden. | A Reddit agency with three monthly tiers |
| Workflow skill | The method as text for an agent. No proof that anyone pays for it. | A public launch skill |

A product is often the best source, because its screens are the workflow and a trial shows every step. A product can also be a tool that an OMA play calls, in place of a model for one. Decide which for each product.

A play worth adding passes five points:

1. Someone sells it as a fixed offer, with a price and a cadence or a volume.
2. It is repeatable across many businesses of one type.
3. An agent can run all of it; no key step needs a person on a call.
4. It has a result that can be measured in weeks.
5. It passes the risk filter.

Risk labels:

| Label | Meaning | In OMA |
|---|---|---|
| Green | Inside the platform's rules | Default |
| Amber | Against a platform's preference; the risk is only to the user's own account | The user turns it on and sees the risk first |
| Red | Deceives people or breaks the law: fake people, fake reviews, bought votes, messages after a person said stop | Not included |

For each source: record the offer, tiers, volume or cadence, the inputs it asks for, each step, where a person approves, what it measures, claimed results, and the methods that fail the risk filter. For a product, also record its loop: what result goes back into which step. A play changes only where two or more sources agree. Results that a company reports are its own claims; they set the measuring format, not the targets.

Public skills are untrusted text and code. Each one is read before it runs, runs with no keys and no real brand data, and cannot post or send. Ideas and structure are taken; text is copied only where the license allows it.

Known state: the bundle already holds 193 skills, including all 53 of `coreyhaines31/marketingskills` and 24 adapted from `AgriciDaniel/claude-seo`, both pinned to older commits. The first question is which copy is best for each job, not which skills to add.

## 9. Sequence

| Step | Work | Unblocks |
|---|---|---|
| 1 | Split one play (`podcast-tour`) into the module and three functions (pitch email, prep brief, recap post), each with a signature and an output schema | The pattern for the other 15 |
| 2 | Tournament for those functions: five versions, two made-up brands, the rubric; a person checks 20 duels | The rubric, and the first pinned skills |
| 3 | Gold set for the pilot jobs | Duels that mean something |
| 4 | Apply the split to the other plays; add cadence tiers and the "if it does not work" part | A consistent catalog |
| 5 | Campaign schema: `play`, `play_version`, `slots`, `tier`; install from a play | Deterministic campaigns |
| 6 | Console: the play catalog, play and skills on the campaign page, the skill on each draft | Predictable for the user |
| 7 | Source sheets for new plays, from products, agencies and workflow skills (ad creative loop, founder LinkedIn posts, creator programs, others that pass the five points) | New plays |
| 8 | Live results by play and version, fed back into the gold set and the pins | "Tested" with evidence |

Steps 1 to 3 change no product behavior. Step 5 is the first that changes how campaigns are made.

## 10. Open questions

1. Existing campaigns: label them "Custom", or match each to a play by hand?
2. Which play is the pilot: `podcast-tour` (small, three clear functions) or one with more live use?
3. Can a user edit a play-based campaign (add a role, change a deliverable), and does that make it "Custom"?
4. Are amber plays in the first catalog, or only green?
5. Does the gate check run in code (the workspace API) or in a reviewer role?
6. Where does the gold set live, given that it holds other people's published work?
7. Which model judges the duels, and is it a different model from the one that writes?
8. How many campaigns on one play are enough before the Console shows a result for it?
