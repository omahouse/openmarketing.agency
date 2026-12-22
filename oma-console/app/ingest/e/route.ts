/**
 * Where the browser's product analytics events go: `POST /ingest/e/`, handed on to PostHog by the Console's server so
 * content blockers and strict networks don't drop them. See `ingestResponse` for what is, and isn't, passed on.
 */

import { ingestResponse } from "@/lib/server/product-analytics";

export function POST(request: Request) {
  return ingestResponse(request);
}
