/** Links an AI client sends the owner to: the page to enter a secret it asked for (`/secrets/<id>`), and where sign-in returns to. */

const SECRET_REQUEST_ID = /^[A-Za-z0-9_-]{32}$/;

export function secretRequestPath(id: string): string {
  return "/secrets/" + id;
}

export const AUTHORIZE_PATH = "/oauth/authorize";

/** Where sign-in may return to. Only secret request links and an app's request to connect, so `next` can't send the owner anywhere else. */
export function signInReturnPath(next: unknown): string | undefined {
  if (typeof next !== "string") return undefined;
  if (next.startsWith(AUTHORIZE_PATH + "?") && next.length <= 16_384) {
    // Rebuilt from its parameters, so nothing but this page's own query survives.
    return AUTHORIZE_PATH + "?" + new URLSearchParams(next.slice(AUTHORIZE_PATH.length + 1));
  }
  if (!next.startsWith("/secrets/")) return undefined;
  const id = next.slice("/secrets/".length);
  return SECRET_REQUEST_ID.test(id) ? secretRequestPath(id) : undefined;
}
