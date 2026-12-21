/** Tells the console's rail whether anything waits in Approvals: a draft to approve, a reply, or a blocker. */

import { getSessionUser } from "@/lib/dal";
import { loadApprovalQueue } from "@/app/(console)/(workspace)/approvals/load-queue";
import { queueRows } from "@/app/(console)/(workspace)/approvals/queue";

const headers = { "Cache-Control": "private, no-store" };

/** `{ waiting }`: how many rows the Approvals page lists, across every campaign, with the blocked tasks past its first page. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to see what waits for you." }, { status: 401, headers });
  const { groups, blocked } = await loadApprovalQueue({});
  const { drafts, blockers } = queueRows(groups, blocked.items);
  return Response.json({ waiting: drafts.length + blockers.length + blocked.more }, { headers });
}
