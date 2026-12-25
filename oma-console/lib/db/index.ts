/** Opens the installation's SQLite database and migrates local identity and integration storage. */

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const processScope = globalThis as typeof globalThis & { omaDatabase?: DatabaseSync; omaDatabaseVersion?: number };

export const sqliteSchemaVersion = 16;
export const legacyToolSelectionsSchemaVersion = 3;

export function writeTransaction<T>(db: DatabaseSync, write: () => T): T {
  // Acquire the write lock before reading anything that influences the update.
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = write();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Version 13: API keys that MCP clients use to reach every Console feature as tools. Only a digest is stored.
 * Version 14: a key can expire (`expires_at`, null for never); keys from version 13 never expire.
 */
function createMcpApiKeysTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mcp_api_keys (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      secret_hash TEXT NOT NULL CHECK (length(secret_hash) = 64),
      scopes TEXT NOT NULL CHECK (json_valid(scopes)),
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      revoked_at INTEGER,
      expires_at INTEGER
    ) STRICT;

    -- The MCP server is off until the owner turns it on; no row means off.
    CREATE TABLE IF NOT EXISTS mcp_server (
      id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      changed_at INTEGER NOT NULL
    ) STRICT;
  `);
  if (!db.prepare("SELECT 1 FROM pragma_table_info('mcp_api_keys') WHERE name = 'expires_at'").get()) {
    db.exec("ALTER TABLE mcp_api_keys ADD COLUMN expires_at INTEGER");
  }
}

/**
 * Version 15: AI clients that sign in with OAuth instead of a key. A grant is one connection the owner approved; codes and
 * tokens are stored as digests only. A client that names itself by a metadata document URL has no row in mcp_oauth_clients.
 */
function createMcpOAuthTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT,
      redirect_uris TEXT NOT NULL CHECK (json_valid(redirect_uris)),
      created_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS mcp_oauth_grants (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL,
      client_name TEXT NOT NULL,
      scopes TEXT NOT NULL CHECK (json_valid(scopes)),
      resource TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_used_at INTEGER,
      -- When its newest refresh token runs out; each refresh moves it.
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER
    ) STRICT;

    CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
      code_hash TEXT PRIMARY KEY NOT NULL CHECK (length(code_hash) = 64),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL,
      client_name TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      code_challenge TEXT NOT NULL,
      scopes TEXT NOT NULL CHECK (json_valid(scopes)),
      resource TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      -- Set once redeemed, so a second use can end the grant the first one made.
      grant_id TEXT REFERENCES mcp_oauth_grants(id) ON DELETE CASCADE
    ) STRICT;

    CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
      token_hash TEXT PRIMARY KEY NOT NULL CHECK (length(token_hash) = 64),
      grant_id TEXT NOT NULL REFERENCES mcp_oauth_grants(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
      expires_at INTEGER NOT NULL,
      -- When a refresh token was exchanged for the next one.
      used_at INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS mcp_oauth_tokens_grant ON mcp_oauth_tokens (grant_id);
  `);
}

/** Version 16: a row here means the hosting service supplies the agents' keys (`lib/server/host-keys.ts`); none means the owner does. */
function createHostKeysTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS host_keys (
      id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
      recorded_at INTEGER NOT NULL
    ) STRICT;
  `);
}

function createAnalyticsTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_analytics (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK (scope IN ('campaigns', 'playbooks')),
      target_id TEXT NOT NULL,
      layout TEXT CHECK (layout IS NULL OR json_valid(layout)),
      generated_at INTEGER,
      attempt TEXT,
      lease_until INTEGER,
      PRIMARY KEY (user_id, scope, target_id)
    ) STRICT;

    CREATE TABLE IF NOT EXISTS document_layouts (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
      source TEXT,
      system_prompt TEXT,
      user_message TEXT,
      evidence TEXT CHECK (evidence IS NULL OR json_valid(evidence)),
      generated_at INTEGER,
      attempt TEXT,
      lease_until INTEGER,
      PRIMARY KEY (user_id, content_hash)
    ) STRICT;
  `);
  createMcpApiKeysTable(db);
  createMcpOAuthTables(db);
  createHostKeysTable(db);
  // Version 9 created document_layouts before generation details were saved; version 11 before brand evidence.
  for (const column of ["system_prompt", "user_message", "evidence"]) {
    if (!db.prepare("SELECT 1 FROM pragma_table_info('document_layouts') WHERE name = ?").get(column)) {
      db.exec(`ALTER TABLE document_layouts ADD COLUMN ${column} TEXT`);
    }
  }
}

function initializeSchema(db: DatabaseSync): void {
  writeTransaction(db, () => {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === sqliteSchemaVersion) return;
    if (version === 5 || version === 6 || version === 7 || version === 8 || version === 9 || version === 10 || version === 11 || version === 12 || version === 13 || version === 14 || version === 15) {
      // Existing transcript copies are left intact. Only legacy session IDs are used to reopen chats.
      createAnalyticsTable(db);
      // Sessions are long-lived access tokens now, so refresh tokens are no longer stored.
      db.exec("DROP TABLE IF EXISTS refresh_tokens");
      db.exec(`PRAGMA user_version = ${sqliteSchemaVersion}`);
      return;
    }
    if (version === 4 || version === legacyToolSelectionsSchemaVersion) {
      if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'agent_setup_complete'").get()) {
        db.exec("ALTER TABLE users ADD COLUMN agent_setup_complete INTEGER NOT NULL DEFAULT 0 CHECK (agent_setup_complete IN (0, 1))");
      }
      createAnalyticsTable(db);
      db.exec("DROP TABLE IF EXISTS refresh_tokens");
      // Keep version 3 until the workspace acknowledges the legacy tool selection import.
      if (version === 4) db.exec(`PRAGMA user_version = ${sqliteSchemaVersion}`);
      return;
    }
    if (version !== 0) throw new Error("This SQLite database uses a different schema. Start OMA with a fresh data directory.");

    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY NOT NULL,
        slot INTEGER NOT NULL DEFAULT 1 UNIQUE CHECK (slot = 1),
        email TEXT NOT NULL,
        hashed_password TEXT NOT NULL,
        session_version INTEGER NOT NULL DEFAULT 0,
        agent_setup_complete INTEGER NOT NULL DEFAULT 0 CHECK (agent_setup_complete IN (0, 1)),
        onboarding_state TEXT CHECK (onboarding_state IS NULL OR json_valid(onboarding_state))
      ) STRICT;

      CREATE TABLE mcp_integrations (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        transport TEXT NOT NULL,
        is_enabled INTEGER NOT NULL CHECK (is_enabled IN (0, 1)),
        auth_type TEXT NOT NULL,
        auth_credentials_encrypted TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE (user_id, url)
      ) STRICT;
    `);
    createAnalyticsTable(db);
    db.exec(`PRAGMA user_version = ${sqliteSchemaVersion}`);
  });
}

export function consoleDatabasePath(): string {
  return join(process.env.OMA_DATA_DIR || "data", "oma.sqlite");
}

export function getDb(): DatabaseSync {
  if (processScope.omaDatabase) {
    // A dev server keeps its connection across hot reloads, so apply a newer schema to it as well.
    if (processScope.omaDatabaseVersion !== sqliteSchemaVersion) {
      initializeSchema(processScope.omaDatabase);
      processScope.omaDatabaseVersion = sqliteSchemaVersion;
    }
    return processScope.omaDatabase;
  }

  const path = consoleDatabasePath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path, { timeout: 5000, enableForeignKeyConstraints: true });

  try {
    // On macOS file shares, SQLite's WAL shared-memory locking is not reliable.
    // Never downgrade a WAL file at startup: an operator must do it offline.
    if (process.env.OMA_CONSOLE_DB_ROLLBACK === "1") {
      if (db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "delete") {
        throw new Error("Console bind mounts require an offline SQLite conversion to DELETE journal mode before startup.");
      }
    } else {
      db.exec("PRAGMA journal_mode = WAL");
    }
    initializeSchema(db);
  } catch (error) {
    db.close();
    throw error;
  }
  processScope.omaDatabaseVersion = sqliteSchemaVersion;
  return processScope.omaDatabase = db;
}
