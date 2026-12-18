/**
 * What Approvals and the calendar say about an approved delivery, from the state oma-agent reports: queued for the
 * publisher now, held until its time (a platform wait included), going out, or blocked on the owner.
 */

import type { deliveryStates } from "@/lib/server/agent-workspace";

export type DeliveryState = (typeof deliveryStates)[number];

export const deliveryLabels: Record<DeliveryState, string> = {
  queued: "Queued", held: "Held", going_out: "Going out", blocked: "Blocked",
};

/** How many times OMA waits out a platform's limit before the publisher must finish one way or the other. */
const maxWaits = 3;

export type DeliveryFacts = {
  state: DeliveryState;
  /** Its release time: when a held one goes out. */
  at: string | null;
  wait?: { waits: number; reason: string };
  /** The step a person does in the publisher's browser, while it goes out. */
  step?: string;
  /** Why it's blocked. */
  error?: string;
};

/** The state's label ("Held until Jan 5, 9:30 AM") and the line under it. */
export function deliveryStatus({ state, at, wait, step, error }: DeliveryFacts, formatAt: (at: Date) => string) {
  const when = at && Number.isFinite(Date.parse(at)) ? formatAt(new Date(at)) : "";
  switch (state) {
    case "queued": return { label: deliveryLabels.queued, detail: "The publisher sends it in a few minutes." };
    case "held": return {
      label: when ? `Held until ${when}` : deliveryLabels.held,
      detail: wait ? `${wait.reason} (wait ${wait.waits} of ${maxWaits})` : "",
    };
    case "going_out": return {
      label: deliveryLabels.going_out,
      detail: step ? `It waits for you: ${step}` : "The publisher is sending it now.",
    };
    case "blocked": return {
      label: deliveryLabels.blocked,
      detail: [error, "Try it again now or at a time you pick, or drop it."].filter(Boolean).join(" "),
    };
  }
}
