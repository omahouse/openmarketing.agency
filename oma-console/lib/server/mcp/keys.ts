/**
 * API keys for the OMA MCP server. A key is `sk-oma-<id>-<secret>`; keys made before that prefix read
 * `oma_mcp_<id>_<secret>` and keep working. The id finds the row, and only the SHA-256 digest of the
 * high-entropy secret is stored and compared in constant time. Keys belong to the installation's owner,
 * carry coarse scopes, and stay valid until they expire (if the owner chose an expiry) or are revoked.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { getDb, writeTransaction } from "../../db";
import { findUser } from "../identity/users";

export const MCP_SCOPES = ["oma:read", "oma:write"] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

/** Who is calling the MCP server, with an API key or an OAuth access token. `credentialId` is the key's or the grant's id. */
export type McpPrincipal = {
  user: { id: string; email: string };
  scopes: McpScope[];
  credentialId: string;
  kind: "api_key" | "oauth";
};

export type McpApiKey = {
  id: string;
  name: string;
  scopes: McpScope[];
  createdAt: string;
  lastUsedAt: string | null;
  /** When the key stops working; null for a key that never expires. */
  expiresAt: string | null;
};

type Row = {
  id: string; user_id: string; name: string; secret_hash: string; scopes: string;
  created_at: number; last_used_at: number | null; expires_at: number | null;
};

const ROW_COLUMNS = "id, user_id, name, secret_hash, scopes, created_at, last_used_at, expires_at";
/** The id is a fixed 16 characters, so the secret may itself contain `-` and `_`. */
const KEY_PATTERNS = [/^sk-oma-([a-z0-9]{16})-([A-Za-z0-9_-]{43})$/, /^oma_mcp_([a-z0-9]{16})_([A-Za-z0-9_-]{43})$/];
export const MCP_KEY_NAME_MAX = 80;
/** Lifetimes a key can be created with, in days; null means the key never expires. */
export const MCP_KEY_EXPIRY_DAYS = [7, 30, 90, 365] as const;
const DAY_MS = 86_400_000;
const MAX_ACTIVE_KEYS = 50;
/** Writing last_used_at on every call would serialize MCP traffic behind SQLite's write lock. */
export const LAST_USED_RESOLUTION_MS = 60_000;

export function digest(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function parseScopes(value: string): McpScope[] {
  try {
    const scopes = JSON.parse(value) as unknown;
    return Array.isArray(scopes) ? MCP_SCOPES.filter((scope) => scopes.includes(scope)) : [];
  } catch {
    return [];
  }
}

function view(row: Row): McpApiKey {
  return {
    id: row.id, name: row.name, scopes: parseScopes(row.scopes),
    createdAt: new Date(row.created_at).toISOString(),
    lastUsedAt: row.last_used_at === null ? null : new Date(row.last_used_at).toISOString(),
    expiresAt: row.expires_at === null ? null : new Date(row.expires_at).toISOString(),
  };
}

export class McpKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpKeyError";
  }
}

type KeyInput = { name?: unknown; scopes?: unknown; expiresInDays?: unknown };

/**
 * Validate a name, scope list and lifetime from Console; `oma:write` always implies `oma:read`. A missing or null
 * `expiresInDays` makes a key that never expires.
 */
export function normalizeKeyInput(input: KeyInput): { name: string; scopes: McpScope[]; expiresInDays: number | null } {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new McpKeyError("Name the key after the client that uses it.");
  if (name.length > MCP_KEY_NAME_MAX) throw new McpKeyError(`Use at most ${MCP_KEY_NAME_MAX} characters for the name.`);
  const requested = Array.isArray(input.scopes) ? input.scopes : ["oma:read", "oma:write"];
  if (requested.some((scope) => !MCP_SCOPES.includes(scope as McpScope))) throw new McpKeyError("Choose read or read and write access.");
  const scopes = MCP_SCOPES.filter((scope) => requested.includes(scope) || (scope === "oma:read" && requested.includes("oma:write")));
  if (!scopes.length) throw new McpKeyError("Choose read or read and write access.");
  const expiresInDays = input.expiresInDays ?? null;
  if (expiresInDays !== null && !MCP_KEY_EXPIRY_DAYS.includes(expiresInDays as (typeof MCP_KEY_EXPIRY_DAYS)[number])) {
    throw new McpKeyError(`Choose an expiry of ${MCP_KEY_EXPIRY_DAYS.join(", ")} days, or no expiry.`);
  }
  return { name, scopes, expiresInDays: expiresInDays as number | null };
}

/** Create a key. The full key is returned once and never stored. */
export function createMcpApiKey(userId: string, input: KeyInput): { key: string; record: McpApiKey } {
  const { name, scopes, expiresInDays } = normalizeKeyInput(input);
  const id = randomBytes(10).toString("hex").slice(0, 16);
  const secret = randomBytes(32).toString("base64url");
  const db = getDb();
  const now = Date.now();
  const row = writeTransaction(db, () => {
    // Expired keys no longer work, so they don't count against the limit.
    const active = db.prepare(`
      SELECT count(*) AS count FROM mcp_api_keys WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
    `).get(userId, now) as { count: number };
    if (active.count >= MAX_ACTIVE_KEYS) throw new McpKeyError(`Revoke an unused key first: at most ${MAX_ACTIVE_KEYS} keys can be active.`);
    return db.prepare(`
      INSERT INTO mcp_api_keys (id, user_id, name, secret_hash, scopes, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      RETURNING ${ROW_COLUMNS}
    `).get(id, userId, name, digest(secret), JSON.stringify(scopes), now, expiresInDays === null ? null : now + expiresInDays * DAY_MS) as Row;
  });
  return { key: `sk-oma-${id}-${secret}`, record: view(row) };
}

export function listMcpApiKeys(userId: string): McpApiKey[] {
  return (getDb().prepare(`
    SELECT ${ROW_COLUMNS} FROM mcp_api_keys
    WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC, id
  `).all(userId) as Row[]).map(view);
}

/** Revoke a key; true when an active key was revoked. */
export function revokeMcpApiKey(userId: string, id: string): boolean {
  const result = getDb().prepare("UPDATE mcp_api_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .run(Date.now(), id, userId);
  return Number(result.changes) > 0;
}

/** Whether a key that was used earlier still works: not revoked (a new owner password revokes every key) or expired. */
export function mcpKeyActive(id: string, now = Date.now()): boolean {
  return Boolean(getDb().prepare("SELECT 1 FROM mcp_api_keys WHERE id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)").get(id, now));
}

/** Whether the owner turned the MCP server on. It is off by default, including on upgraded installations. */
export function mcpServerEnabled(): boolean {
  return (getDb().prepare("SELECT enabled FROM mcp_server WHERE id = 1").get() as { enabled: number } | undefined)?.enabled === 1;
}

/** Turn the MCP server on or off. Off refuses every /mcp request; keys are kept for when it is on again. */
export function setMcpServerEnabled(enabled: boolean): boolean {
  getDb().prepare(`
    INSERT INTO mcp_server (id, enabled, changed_at) VALUES (1, ?, ?)
    ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled, changed_at = excluded.changed_at
  `).run(enabled ? 1 : 0, Date.now());
  return enabled;
}

/** Resolve a presented key to its owner, or null for a malformed, unknown, expired, revoked or orphaned key. */
export function verifyMcpApiKey(token: string): McpPrincipal | null {
  const match = KEY_PATTERNS.map((pattern) => pattern.exec(token)).find(Boolean);
  if (!match) return null;
  const [, id, secret] = match;
  const db = getDb();
  const now = Date.now();
  const row = db.prepare(`
    SELECT ${ROW_COLUMNS} FROM mcp_api_keys
    WHERE id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
  `).get(id, now) as Row | undefined;
  const expected = Buffer.from(row?.secret_hash ?? "0".repeat(64), "hex");
  const presented = Buffer.from(digest(secret), "hex");
  if (!timingSafeEqual(expected, presented) || !row) return null;
  const user = findUser(row.user_id);
  if (!user) return null;
  const scopes = parseScopes(row.scopes);
  if (!scopes.length) return null;
  if (row.last_used_at === null || now - row.last_used_at >= LAST_USED_RESOLUTION_MS) {
    try {
      db.prepare("UPDATE mcp_api_keys SET last_used_at = ? WHERE id = ?").run(now, row.id);
    } catch {
      // A busy database must not fail the call; the next request records the use.
    }
  }
  return { user: { id: user.id, email: user.email }, scopes, credentialId: row.id, kind: "api_key" };
}
