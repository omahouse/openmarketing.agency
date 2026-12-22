import { getSessionUser } from "@/lib/dal";
import { consoleDomainResponse } from "@/lib/server/apps-http";
import { consoleUrlChanged, countChange } from "@/lib/server/settings-events";

async function handle(request: Request) {
  return countChange(request, (asked) => consoleDomainResponse(asked, getSessionUser), consoleUrlChanged);
}

export { handle as GET, handle as POST };
