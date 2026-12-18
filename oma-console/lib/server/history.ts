/** Reads History, who did what in the campaigns, from oma-agent's workspace service. */

import { z } from "zod";

import { historyItem, type HistoryPage } from "@/lib/history";
import { workspaceId, workspaceRequest, WorkspaceRequestError } from "./agent-workspace";

const page = z.object({
  items: z.array(z.unknown()).max(200), unavailable: z.array(z.string().max(64)).max(500),
  next_before: z.string().max(260).nullable(),
});

export const historyQuery = z.object({
  campaign: workspaceId.optional(),
  before: z.string().max(260).regex(/^[0-9T:.+-]+\|[a-z]:[A-Za-z0-9_:.-]+$/).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

/** One page of History, newest first. A row the Console can't read is counted in ``skipped``, never shown half. */
export async function readHistory(query: z.input<typeof historyQuery>): Promise<HistoryPage> {
  const valid = historyQuery.safeParse(query);
  if (!valid.success) throw new WorkspaceRequestError(422, "Refresh History and try again.");
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(valid.data)) if (value !== undefined) params.set(key, String(value));
  let reply: unknown;
  try {
    reply = await workspaceRequest("/workspace/history" + (params.size ? "?" + params : ""));
  } catch (error) {
    if (error instanceof WorkspaceRequestError && error.status === 404 && error.message === "Unknown workspace request.") {
      throw new WorkspaceRequestError(501, "History needs a newer OMA. Restart OMA to update it.");
    }
    throw error;
  }
  const parsed = page.safeParse(reply);
  if (!parsed.success) throw new WorkspaceRequestError(502, "Couldn’t read History.");
  const items: HistoryPage["items"] = [];
  let skipped = 0;
  for (const item of parsed.data.items) {
    const row = historyItem.safeParse(item);
    if (row.success && (row.data.publication || row.data.task)) items.push(row.data);
    else skipped++;
  }
  return { items, nextBefore: parsed.data.next_before, unavailable: parsed.data.unavailable, skipped };
}
