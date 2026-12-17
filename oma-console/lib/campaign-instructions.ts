/** Where the owner's campaign instructions stand: applied by the team lead, being applied, or waiting for it. */

export type InstructionsState = {
  text: string;
  revision: string;
  applied: { revision: string } | null;
  card: { status: string } | null;
  started: boolean;
};

export type InstructionsStatus = { label: "Applied" | "Applying" | "Waiting for the team lead"; note: string };

/** Nothing to show for a campaign whose owner never wrote instructions. */
export function instructionsStatus({ text, revision, applied, card, started }: InstructionsState): InstructionsStatus | null {
  if (applied ? applied.revision === revision : !text.trim()) {
    return applied ? { label: "Applied", note: "The team lead brought these into the team’s instructions." } : null;
  }
  if (card?.status === "running") {
    return { label: "Applying", note: "The team lead is updating the team for these instructions now." };
  }
  return {
    label: "Waiting for the team lead",
    note: started ? "The team lead picks these up on its next run." : "The team lead applies these when the campaign starts.",
  };
}
