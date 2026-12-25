import { getSessionUser } from "@/lib/dal";
import { claudeSignInResponse } from "@/lib/server/provider-auth-http";

export function POST(request: Request) {
  return claudeSignInResponse(request, getSessionUser);
}
