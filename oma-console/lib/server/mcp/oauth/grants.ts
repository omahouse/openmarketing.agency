/**
 * What the owner approved for each OAuth client. Approving makes a one-time code; the client exchanges it for an access
 * token (1 hour) and a refresh token. Each refresh replaces the refresh token, and one used again later ends the
 * connection, because only a copy would do that. Everything secret is random and stored as a SHA-256 digest.
 */

import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { getDb, writeTransaction } from "../../../db";
import { findUser } from "../../identity/users";
import { digest, LAST_USED_RESOLUTION_MS, parseScopes, type McpPrincipal, type McpScope } from "../keys";
import { OAuthError } from "./clients";

const CODE_MS = 5 * 60_000;
export const ACCESS_TOKEN_MS = 60 * 60_000;
/** A connection nobody uses for this long ends. */
export const REFRESH_TOKEN_MS = 90 * 86_400_000;
/** A client may refresh twice at once, or retry when the answer got lost; after this, reuse means a copied token. */
export const REFRESH_REUSE_GRACE_MS = 60_000;
/** A redeemed code stays this long, so using it again is noticed. */
const CODE_RETAIN_MS = 86_400_000;

export type McpGrant = {
  id: string; clientName: string; scopes: McpScope[]; createdAt: string; lastUsedAt: string | null;
};
export type TokenSet = { accessToken: string; refreshToken: string; expiresIn: number; scopes: McpScope[] };
export type Approval = {
  userId: string; clientId: string; clientName: string; redirectUri: string; codeChallenge: string; scopes: McpScope[]; resource: string;
};
type GrantRow = {
  id: string; user_id: string; client_id: string; client_name: string; scopes: string; resource: string;
  created_at: number; last_used_at: number | null; expires_at: number; revoked_at: number | null;
};
type CodeRow = {
  user_id: string; client_id: string; client_name: string; redirect_uri: string; code_challenge: string; scopes: string;
  resource: string; expires_at: number; grant_id: string | null;
};

const secret = (prefix: string) => prefix + randomBytes(32).toString("base64url");
const invalidGrant = (message: string) => new OAuthError("invalid_grant", message);

/** The owner approved: a code the client can exchange once. */
export function createCode(approval: Approval, now = Date.now()): string {
  const code = secret("oma_code_");
  const db = getDb();
  writeTransaction(db, () => {
    db.prepare("DELETE FROM mcp_oauth_codes WHERE expires_at < ?").run(now - CODE_RETAIN_MS);
    db.prepare(`
      INSERT INTO mcp_oauth_codes (code_hash, user_id, client_id, client_name, redirect_uri, code_challenge, scopes, resource, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(digest(code), approval.userId, approval.clientId, approval.clientName, approval.redirectUri, approval.codeChallenge,
      JSON.stringify(approval.scopes), approval.resource, now + CODE_MS);
  });
  return code;
}

function endGrant(db: DatabaseSync, id: string, now: number): boolean {
  return Number(db.prepare("UPDATE mcp_oauth_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now, id).changes) > 0;
}

function issueTokens(db: DatabaseSync, grantId: string, scopes: McpScope[], now: number): TokenSet {
  const accessToken = secret("oma_at_");
  const refreshToken = secret("oma_rt_");
  const insert = db.prepare("INSERT INTO mcp_oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES (?, ?, ?, ?)");
  insert.run(digest(accessToken), grantId, "access", now + ACCESS_TOKEN_MS);
  insert.run(digest(refreshToken), grantId, "refresh", now + REFRESH_TOKEN_MS);
  return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_MS / 1000, scopes };
}

/** Commits what `work` wrote even when it answers with an error: a reused credential must end its grant. */
function settle(work: (db: DatabaseSync) => TokenSet | OAuthError): TokenSet {
  const db = getDb();
  const result = writeTransaction(db, () => work(db));
  if (result instanceof OAuthError) throw result;
  return result;
}

type CodeExchange = { code: string; clientId: string; redirectUri?: string; verifier: string; resource?: string };

export function redeemCode({ code, clientId, redirectUri, verifier, resource }: CodeExchange, now = Date.now()): TokenSet {
  return settle((db) => {
    const row = db.prepare("SELECT * FROM mcp_oauth_codes WHERE code_hash = ?").get(digest(code)) as CodeRow | undefined;
    if (!row) return invalidGrant("This code is unknown.");
    if (row.grant_id) {
      endGrant(db, row.grant_id, now);
      return invalidGrant("This code was already used.");
    }
    if (row.expires_at <= now) return invalidGrant("This code has expired.");
    if (row.client_id !== clientId) return invalidGrant("This code belongs to another client.");
    if (redirectUri !== undefined && redirectUri !== row.redirect_uri) return invalidGrant("The redirect_uri doesn't match the authorization request.");
    if (createHash("sha256").update(verifier).digest("base64url") !== row.code_challenge) return invalidGrant("The code_verifier doesn't match.");
    if (resource !== undefined && resource !== row.resource) return new OAuthError("invalid_target", "The resource doesn't match the authorization request.");
    const id = randomBytes(8).toString("hex");
    db.prepare(`
      INSERT INTO mcp_oauth_grants (id, user_id, client_id, client_name, scopes, resource, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, row.user_id, row.client_id, row.client_name, row.scopes, row.resource, now, now + REFRESH_TOKEN_MS);
    db.prepare("UPDATE mcp_oauth_codes SET grant_id = ? WHERE code_hash = ?").run(id, digest(code));
    return issueTokens(db, id, parseScopes(row.scopes), now);
  });
}

type TokenRow = GrantRow & { token_expires_at: number; used_at: number | null };

function findToken(db: DatabaseSync, token: string, kind: "access" | "refresh"): TokenRow | undefined {
  return db.prepare(`
    SELECT g.*, t.expires_at AS token_expires_at, t.used_at FROM mcp_oauth_tokens t JOIN mcp_oauth_grants g ON g.id = t.grant_id
    WHERE t.token_hash = ? AND t.kind = ?
  `).get(digest(token), kind) as TokenRow | undefined;
}

/** Trade a refresh token for the next pair. The scopes stay what the owner approved. */
export function refreshTokens({ token, clientId, resource }: { token: string; clientId: string; resource?: string }, now = Date.now()): TokenSet {
  return settle((db) => {
    const row = findToken(db, token, "refresh");
    if (!row || row.revoked_at !== null || row.token_expires_at <= now) return invalidGrant("This refresh token is invalid, expired or revoked.");
    if (row.client_id !== clientId) return invalidGrant("This refresh token belongs to another client.");
    if (resource !== undefined && resource !== row.resource) return new OAuthError("invalid_target", "This refresh token is for another resource.");
    if (row.used_at !== null && now - row.used_at > REFRESH_REUSE_GRACE_MS) {
      endGrant(db, row.id, now);
      return invalidGrant("This refresh token was already used, so the connection was ended. Connect again.");
    }
    db.prepare("UPDATE mcp_oauth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(now, digest(token));
    db.prepare("DELETE FROM mcp_oauth_tokens WHERE grant_id = ? AND expires_at <= ?").run(row.id, now);
    db.prepare("UPDATE mcp_oauth_grants SET expires_at = ? WHERE id = ?").run(now + REFRESH_TOKEN_MS, row.id);
    return issueTokens(db, row.id, parseScopes(row.scopes), now);
  });
}

/** Resolve an access token to its owner. A token made for another address (`resource`) is refused. */
export function verifyMcpAccessToken(token: string, resource: string, now = Date.now()): McpPrincipal | null {
  if (!/^oma_at_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const db = getDb();
  const row = findToken(db, token, "access");
  if (!row || row.revoked_at !== null || row.token_expires_at <= now || row.resource !== resource) return null;
  const user = findUser(row.user_id);
  const scopes = parseScopes(row.scopes);
  if (!user || !scopes.length) return null;
  if (row.last_used_at === null || now - row.last_used_at >= LAST_USED_RESOLUTION_MS) {
    try {
      db.prepare("UPDATE mcp_oauth_grants SET last_used_at = ? WHERE id = ?").run(now, row.id);
    } catch {
      // A busy database must not fail the call; the next request records the use.
    }
  }
  return { user: { id: user.id, email: user.email }, scopes, credentialId: row.id, kind: "oauth" };
}

/** RFC 7009: a client that signs out ends its whole connection, whichever of its tokens it sends. */
export function revokeToken(token: string, now = Date.now()): void {
  const db = getDb();
  const row = findToken(db, token, "refresh") ?? findToken(db, token, "access");
  if (row) endGrant(db, row.id, now);
}

export function mcpGrantActive(id: string, now = Date.now()): boolean {
  return Boolean(getDb().prepare("SELECT 1 FROM mcp_oauth_grants WHERE id = ? AND revoked_at IS NULL AND expires_at > ?").get(id, now));
}

export function listMcpGrants(userId: string, now = Date.now()): McpGrant[] {
  return (getDb().prepare(`
    SELECT * FROM mcp_oauth_grants WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC, id
  `).all(userId, now) as GrantRow[]).map((row) => ({
    id: row.id, clientName: row.client_name, scopes: parseScopes(row.scopes), createdAt: new Date(row.created_at).toISOString(),
    lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at).toISOString(),
  }));
}

/** End a connection from Settings; true when an active one was ended. */
export function revokeMcpGrant(userId: string, id: string): boolean {
  const db = getDb();
  return Boolean(db.prepare("SELECT 1 FROM mcp_oauth_grants WHERE id = ? AND user_id = ?").get(id, userId)) && endGrant(db, id, Date.now());
}
