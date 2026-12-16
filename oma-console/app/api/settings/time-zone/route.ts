import { getSessionUser } from "@/lib/dal";
import { ownerTimeZoneResponse } from "@/lib/server/owner-time-zone-http";

async function handle(request: Request) {
  return ownerTimeZoneResponse(request, getSessionUser);
}

export { handle as GET, handle as POST };
