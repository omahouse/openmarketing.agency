/**
 * A form action whose request fails on the way (a gateway timeout on a busy host, a lost connection) answers with a
 * plain error the card can show, instead of crashing the page with "An unexpected response was received from the
 * server". Next's own redirects and not-found signals still pass through.
 */
export const notSaved = "Not saved: OMA didn't answer in time. Try again.";

function nextSignal(error: unknown): boolean {
  const digest = typeof error === "object" && error !== null ? (error as { digest?: unknown }).digest : undefined;
  return typeof digest === "string" && digest.startsWith("NEXT_");
}

export function answerFailures<S extends { error?: string }, A extends unknown[]>(
  action: (state: S, ...args: A) => Promise<S>,
): (state: S, ...args: A) => Promise<S> {
  return async (state, ...args) => {
    try {
      return await action(state, ...args);
    } catch (error) {
      if (nextSignal(error)) throw error;
      return { ...state, error: notSaved };
    }
  };
}
