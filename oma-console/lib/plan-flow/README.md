# Plan flow

What a campaign does, told as its main loop: a few nodes (a short title, who does the step and how often) joined by
what each hands to the next, coming back round to the first, under a one-sentence goal. The team lead writes it next
to the plan's long text; the details stay in the plan.

- `spec.ts`: the format (zod): `steps`, each a `title`, a one-line `text`, an `agent`, a `tool` (or up to four) or
  `glyph`, and optionally `when`, `handoff` and the plan items it stands for (`from`); then an optional `loop` label
  and a one-sentence `goal`. Usually four to six steps; any number is accepted.
- `parse.ts`: `parsePlanFlow(input)` reads JSON or YAML text, an object, or a campaign config with a `flow` key.
  `readSavedPlanFlow` also draws a flow saved in an earlier format with phases, condensed to one node per phase.
- `layout.ts`: `layoutPlanFlow(flow, width)` snakes the nodes through rows of up to three from `WIDE_WIDTH`
  pixels (one column below it), draws a line from each node's edge to the next's with its hand-off on it, and closes
  the loop with a line back up when the last node sits under the first.
- `stages.ts`: `planStages(flow)` puts the same steps in at most five stages (get ready, make the drafts, the owner's
  approval, go live, review), and `planCards(flow)` tells each as one card: a stage's only step as it is, several as one.
- `graph.ts`: `layoutPlanGraph({ cards, loop }, width)` places those cards the way the setup chat shows a plan before it
  starts: larger, with their tool and their text. The owner's approval goes on to the next step, and their notes go back
  to the step before it. `components/plan-graph.tsx` draws it.
- `timeline.ts`: `planFlowTimeline(layout)` times the single run: when each node lights and each hand-off after it.
  A long flow runs faster, never longer than `LONGEST_RUN`.

`example.yaml` is a complete flow. Steps name their agent by the campaign's role (`technical-auditor`), or `you`
for a person's step. A node shows its agent's mascot; the step's `text` and its tools show when it is opened.

This folder imports nothing from the console, so it can move into its own package. The console draws it with
`components/plan-flow.tsx`.
