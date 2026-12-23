/**
 * The apps that may ask the owner for access to the MCP server. An app identifies itself with a Client ID Metadata Document
 * (its client id is an https URL OMA reads its name and redirect addresses from), which current clients prefer, or
 * registers itself first (RFC 7591), which older ones need. Every client is public: PKCE protects its codes, not a secret.
 */

import { randomBytes } from "node:crypto";

import { getDb, writeTransaction } from "../../../db";
import { loadClientMetadata, metadataDocumentUrl } from "./client-metadata";

export type OAuthClient = {
  id: string;
  /** What the app calls itself. Nobody checks it, so it is never shown as who the app is. */
  name: string | null;
  redirectUris: string[];
  /** The site that hosts its metadata document, which does prove who it is; null for an app that registered itself. */
  host: string | null;
};

/** An OAuth error by its protocol name (RFC 6749, RFC 7591). */
export class OAuthError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = "OAuthError";
  }
}

const NAME_MAX = 80;
const URI_MAX = 2048;
const MAX_REDIRECT_URIS = 20;
/** Registration is open to anyone who can reach the Console, so what it can store is bounded. */
const MAX_UNUSED_CLIENTS = 1000;
const REGISTRATIONS_PER_MINUTE = 60;

export function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/** Where a code may be sent: an https address, or http on the owner's own computer. */
export function usableRedirectUri(value: unknown): value is string {
  if (typeof value !== "string" || value.length > URI_MAX || value.includes("#")) return false;
  const url = URL.parse(value);
  if (!url || url.username || url.password) return false;
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopbackHost(url.hostname));
}

/** An exact match, except that an app on the owner's computer picks its port at run time (RFC 8252, section 7.3). */
export function redirectUriRegistered(client: OAuthClient, requested: string): boolean {
  if (!usableRedirectUri(requested)) return false;
  if (client.redirectUris.includes(requested)) return true;
  const wanted = new URL(requested);
  if (wanted.protocol !== "http:") return false;
  return client.redirectUris.some((value) => {
    const known = new URL(value);
    return known.protocol === "http:" && known.hostname === wanted.hostname && known.pathname === wanted.pathname && known.search === wanted.search;
  });
}

/** A self-declared name, made safe to show: one line, without control or text-direction characters. */
function clientName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX) || null;
}

/** The addresses OMA can use; an app may also list ones it can't, such as Cursor's `cursor://`. */
function redirectUris(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.slice(0, MAX_REDIRECT_URIS).filter(usableRedirectUri))] : [];
}

let registrations: number[] = [];

export function resetClientRegistrations() {
  registrations = [];
}

export function registerClient(input: unknown, now = Date.now()): OAuthClient & { createdAt: number } {
  registrations = registrations.filter((at) => now - at < 60_000);
  if (registrations.length >= REGISTRATIONS_PER_MINUTE) throw new OAuthError("temporarily_unavailable", "Too many registrations. Try again in a minute.", 429);
  registrations.push(now);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new OAuthError("invalid_client_metadata", "Send the client's metadata as a JSON object.");
  const metadata = input as Record<string, unknown>;
  const uris = redirectUris(metadata.redirect_uris);
  if (!uris.length) throw new OAuthError("invalid_redirect_uri", "Send at least one redirect URI that uses https, or http on localhost.");
  const id = "oma-client-" + randomBytes(16).toString("hex");
  const name = clientName(metadata.client_name);
  const db = getDb();
  writeTransaction(db, () => {
    db.prepare("INSERT INTO mcp_oauth_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)").run(id, name, JSON.stringify(uris), now);
    // An app the owner ever approved stays; of the rest, the oldest make room.
    db.prepare(`
      DELETE FROM mcp_oauth_clients WHERE id IN (
        SELECT id FROM mcp_oauth_clients WHERE id NOT IN (SELECT client_id FROM mcp_oauth_grants)
        ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
      )
    `).run(MAX_UNUSED_CLIENTS);
  });
  return { id, name, redirectUris: uris, host: null, createdAt: now };
}

/** The app behind a client id, or null when it is unknown or its metadata document can't be used. */
export async function findClient(id: string, load = loadClientMetadata): Promise<OAuthClient | null> {
  const row = getDb().prepare("SELECT id, name, redirect_uris FROM mcp_oauth_clients WHERE id = ?").get(id) as
    { id: string; name: string | null; redirect_uris: string } | undefined;
  if (row) return { id: row.id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) as string[], host: null };
  const url = metadataDocumentUrl(id);
  if (!url) return null;
  const metadata = await load(url).catch(() => null);
  if (!metadata || metadata.client_id !== id) return null;
  const uris = redirectUris(metadata.redirect_uris);
  return uris.length ? { id, name: clientName(metadata.client_name), redirectUris: uris, host: url.hostname } : null;
}
