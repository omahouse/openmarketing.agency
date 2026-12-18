"use server";

import { requireUser } from "@/lib/dal";
import type { HistoryPage } from "@/lib/history";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { readHistory } from "@/lib/server/history";

/** The next page of History, below the rows the person has. */
export async function loadMoreHistoryAction(before: string, campaign?: string): Promise<HistoryPage | { error: string }> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    return await readHistory({ before, ...(campaign && { campaign }) });
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { error: error.message };
    return { error: "Couldn’t read more of History. Try again." };
  }
}
