/** Next.js calls this for every error the server didn't handle. The error itself still goes to the log and the page as before. */

import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportServerError } = await import("@/lib/server/error-reports");
  // In the background: the person's response doesn't wait for PostHog.
  void reportServerError(error, context).catch(() => {});
};
