import { getSessionUser } from "@/lib/dal";
import { backupsResponse } from "@/lib/server/apps-http";
import { backupsChanged, countChange } from "@/lib/server/settings-events";

async function handle(request: Request) {
  return countChange(request, (asked) => backupsResponse(asked, getSessionUser), backupsChanged);
}

export { handle as GET, handle as POST };
