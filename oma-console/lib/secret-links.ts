/** Links to the page where the signed-in owner enters a secret an AI client asked for (`/secrets/<id>`). */

const SECRET_REQUEST_ID = /^[A-Za-z0-9_-]{32}$/;

export function secretRequestPath(id: string): string {
  return "/secrets/" + id;
}

/** Where sign-in may return to. Only secret request links, so `next` can't send the owner anywhere else. */
export function signInReturnPath(next: unknown): string | undefined {
  if (typeof next !== "string" || !next.startsWith("/secrets/")) return undefined;
  const id = next.slice("/secrets/".length);
  return SECRET_REQUEST_ID.test(id) ? secretRequestPath(id) : undefined;
}
