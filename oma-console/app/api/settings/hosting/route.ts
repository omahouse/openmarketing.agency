import { getSessionUser } from "@/lib/dal";
import { hostingResponse } from "@/lib/server/apps-http";
import { countChange, hostingChanged } from "@/lib/server/settings-events";

async function handle(request: Request) {
  return countChange(request, (asked) => hostingResponse(asked, getSessionUser), hostingChanged);
}

export { handle as GET, handle as POST };
