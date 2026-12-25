import { getSessionUser } from "@/lib/dal";
import { updatesResponse } from "@/lib/server/apps-http";
import { countChange, updateStarted } from "@/lib/server/settings-events";

async function handle(request: Request) {
  return countChange(request, (asked) => updatesResponse(asked, getSessionUser), updateStarted);
}

export { handle as GET, handle as POST };
