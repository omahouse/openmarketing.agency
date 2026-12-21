/**
 * When the Console asks the owner for a lasting web address. OMA on its own machine (Private only) or on a bare
 * IP (Public HTTP) has no HTTPS address that readers can open; a tunnel, a managed tunnel or the owner's own edge
 * has one. The owner sets it up in a terminal with `oma tunnel setup`, so the Cloudflare token never goes
 * through a browser page.
 */

export const TUNNEL_COMMAND = "oma tunnel setup";
export const CLOUDFLARE_TOKENS_URL = "https://dash.cloudflare.com/profile/api-tokens";
export const WEB_ADDRESS_PROMPT_CLOSED = "oma.web-address-prompt.closed";

export function needsWebAddress(mode: unknown): boolean {
  return mode === "local" || mode === "public-http";
}

/** A page anyone on the network path can read: plain HTTP to anything other than this machine. */
export function unencryptedPage(location: { protocol: string; hostname: string }): boolean {
  return location.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]", "::1"].includes(location.hostname);
}
