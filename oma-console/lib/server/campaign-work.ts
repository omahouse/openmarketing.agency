/** Reads what OMA did for a campaign, as sections of stages, facts and records, through the private workspace API. */

import { z } from "zod";
import { workspaceRequest, WorkspaceRequestError } from "./agent-workspace";

const instant = z.string().refine((value) => Number.isFinite(Date.parse(value)), "Expected a date and time.");
const count = z.number().int().nonnegative();
const stage = z.object({ id: z.string(), label: z.string(), count, owner: z.boolean().nullish() });
const fact = z.union([
  z.object({ label: z.string(), at: instant.nullable() }),
  z.object({ label: z.string(), value: z.number().nullable(), unit: z.enum(["count", "currency", "percent", "seconds"]) }),
]);
const record = z.object({
  title: z.string(),
  detail: z.string().nullish(),
  stage: z.string().nullish(),
  at: instant.nullish(),
  effect: z.object({ tone: z.enum(["good", "bad", "neutral", "wait"]), text: z.string() }).nullish(),
});
const section = z.object({
  id: z.string(),
  title: z.string(),
  stages: z.array(stage),
  aside: z.array(stage.omit({ owner: true })).nullish(),
  status: z.object({ tone: z.enum(["good", "warn", "bad"]), text: z.string() }).nullish(),
  facts: z.array(fact).nullish(),
  records: z.array(record).nullish(),
});
export const campaignWork = z.object({ sections: z.array(section), updatedAt: instant });

export type CampaignWork = z.infer<typeof campaignWork>;
export type WorkSection = z.infer<typeof section>;
export type WorkFact = z.infer<typeof fact>;
export type WorkRecord = z.infer<typeof record>;

/** The campaign's work summary, or null when the agent is older than this summary. */
export async function readCampaignWork(id: string): Promise<CampaignWork | null> {
  let raw: unknown;
  try {
    raw = await workspaceRequest(`/workspace/campaigns/${id}/work`);
  } catch (error) {
    // An agent from before this summary answers 404: the Results tab then shows nothing for this part.
    if (error instanceof WorkspaceRequestError && error.status === 404) return null;
    throw error;
  }
  const work = campaignWork.safeParse(raw);
  if (!work.success) throw new WorkspaceRequestError(503, "The agent workspace returned an invalid summary of the campaign’s work.");
  return work.data;
}
