/** Older Console databases gain the MCP API key table (version 13) and key expiry (version 14) and keep their account. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";

import { getDb, sqliteSchemaVersion } from "../lib/db";
import { createMcpApiKey, verifyMcpApiKey } from "../lib/server/mcp/keys";

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-migration-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";

after(() => {
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

test("upgrading from version 12 adds mcp_api_keys and keeps the owner", () => {
  const old = new DatabaseSync(join(directory, "oma.sqlite"));
  old.exec(`
    PRAGMA journal_mode = DELETE;
    CREATE TABLE users (
      id TEXT PRIMARY KEY NOT NULL, slot INTEGER NOT NULL DEFAULT 1 UNIQUE CHECK (slot = 1), email TEXT NOT NULL,
      hashed_password TEXT NOT NULL, session_version INTEGER NOT NULL DEFAULT 0,
      agent_setup_complete INTEGER NOT NULL DEFAULT 0 CHECK (agent_setup_complete IN (0, 1)),
      onboarding_state TEXT CHECK (onboarding_state IS NULL OR json_valid(onboarding_state))
    ) STRICT;
    INSERT INTO users (id, email, hashed_password) VALUES ('7f0c6a52-31d2-4c3e-9a55-3e0f7f9d1a10', 'owner@example.test', 'x');
    PRAGMA user_version = 12;
  `);
  old.close();

  const db = getDb();
  assert.equal(sqliteSchemaVersion, 16);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'mcp_oauth_grants'").get());
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, sqliteSchemaVersion);
  assert.equal((db.prepare("SELECT email FROM users").get() as { email: string }).email, "owner@example.test");
  const { key } = createMcpApiKey("7f0c6a52-31d2-4c3e-9a55-3e0f7f9d1a10", { name: "Upgraded" });
  assert.equal(verifyMcpApiKey(key)?.user.email, "owner@example.test");
});
