/** A version 13 Console database gains key expiry on upgrade; its existing keys keep working and never expire. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";

import { getDb, sqliteSchemaVersion } from "../lib/db";
import { listMcpApiKeys, verifyMcpApiKey } from "../lib/server/mcp/keys";

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-expiry-migration-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";

after(() => {
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

test("upgrading from version 13 adds expires_at and keeps existing oma_mcp_ keys working", () => {
  const owner = "7f0c6a52-31d2-4c3e-9a55-3e0f7f9d1a10";
  const id = "abcdefghij012345";
  const secret = "A".repeat(43);
  const old = new DatabaseSync(join(directory, "oma.sqlite"));
  old.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE users (
      id TEXT PRIMARY KEY NOT NULL, slot INTEGER NOT NULL DEFAULT 1 UNIQUE CHECK (slot = 1), email TEXT NOT NULL,
      hashed_password TEXT NOT NULL, session_version INTEGER NOT NULL DEFAULT 0,
      agent_setup_complete INTEGER NOT NULL DEFAULT 0 CHECK (agent_setup_complete IN (0, 1)),
      onboarding_state TEXT CHECK (onboarding_state IS NULL OR json_valid(onboarding_state))
    ) STRICT;
    CREATE TABLE mcp_api_keys (
      id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
      secret_hash TEXT NOT NULL CHECK (length(secret_hash) = 64), scopes TEXT NOT NULL CHECK (json_valid(scopes)),
      created_at INTEGER NOT NULL, last_used_at INTEGER, revoked_at INTEGER
    ) STRICT;
    CREATE TABLE mcp_server (
      id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1), enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)), changed_at INTEGER NOT NULL
    ) STRICT;
    INSERT INTO users (id, email, hashed_password) VALUES ('${owner}', 'owner@example.test', 'x');
    PRAGMA user_version = 13;
  `);
  old.prepare("INSERT INTO mcp_api_keys (id, user_id, name, secret_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, owner, "Before expiry", createHash("sha256").update(secret).digest("hex"), JSON.stringify(["oma:read"]), Date.now());
  old.close();

  const db = getDb();
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, sqliteSchemaVersion);
  assert.ok(db.prepare("SELECT 1 FROM pragma_table_info('mcp_api_keys') WHERE name = 'expires_at'").get());
  assert.equal(verifyMcpApiKey(`oma_mcp_${id}_${secret}`)?.user.email, "owner@example.test");
  assert.equal(listMcpApiKeys(owner)[0]?.expiresAt, null);
});
