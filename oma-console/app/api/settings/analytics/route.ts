import { getSessionUser } from "@/lib/dal";
import { analyticsResponse } from "@/lib/server/apps-http";
import { rememberAnalytics } from "@/lib/server/product-analytics";

function handle(request: Request) {
  return analyticsResponse(request, getSessionUser, rememberAnalytics);
}

export { handle as GET, handle as POST };
