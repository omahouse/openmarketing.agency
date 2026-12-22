import { getSessionUser } from "@/lib/dal";
import { maintenanceResponse } from "@/lib/server/apps-http";
import { countChange, maintenanceSwitched } from "@/lib/server/settings-events";

function handle(request: Request) {
  return countChange(request, (asked) => maintenanceResponse(asked, getSessionUser), maintenanceSwitched);
}

export { handle as GET, handle as POST };
