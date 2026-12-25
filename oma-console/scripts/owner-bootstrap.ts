/** Local administrator entry point, invoked by Docker exec. This is not an HTTP handler. */
import { DatabaseSync } from "node:sqlite";
import { consoleDatabasePath, getDb } from "../lib/db";
import { checkStandaloneModel, loadAgentWorkspace, saveStandaloneModel } from "../lib/server/agent-workspace";
import { ApiError, ErrorCode } from "../lib/server/common/api-error";
import { isPlainObject } from "../lib/server/common/validation";
import { hostSuppliesKeys, recordHostKeys } from "../lib/server/host-keys";
import { parseUserCreate } from "../lib/server/identity/user-input";
import { registerUser, resetOwnerPassword } from "../lib/server/identity/users";
import { createMcpApiKey, listMcpApiKeys, McpKeyError, mcpServerEnabled, revokeMcpApiKey, setMcpServerEnabled } from "../lib/server/mcp/keys";

const maxInputBytes = 4096;
type Reply = "ready" | "empty" | "registered" | "invalid-input" | "already-registered" | "password-reset" | "no-owner"
  | "agents-configured" | "agents-kept" | "agents-failed" | "mcp-on" | "mcp-off" | "mcp-key-revoked" | "mcp-key-missing"
  // One line of JSON after the word: the new key (shown once) and its record, or the active keys.
  | `mcp-key ${string}` | `mcp-keys ${string}`;
const agentSettings = new Set(["provider", "modelId", "baseUrl", "modelKey", "reasoningEffort", "composioUrl", "composioKey", "composioHeader"]);

function ownerStatus(): Reply {
  // A missing or broken database isn't proof that registration is still vacant.
  const db = new DatabaseSync(consoleDatabasePath(), { readOnly: true, timeout: 5000 });
  try {
    const row = db.prepare("SELECT COUNT(*) AS total, COUNT(CASE WHEN slot = 1 THEN 1 END) AS owners FROM users").get();
    if (row?.total === 0) return "empty";
    if (row?.total === 1 && row.owners === 1) return "ready";
    throw new Error("Invalid installation owner slot.");
  } finally {
    db.close();
  }
}

/** Read one bounded JSON document from a pipe; undefined means the input is unusable. */
async function readInput(): Promise<unknown> {
  if (process.stdin.isTTY) return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > maxInputBytes) return undefined;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
  } catch {
    return undefined;
  }
}

const invalidInput = (error: unknown) =>
  error instanceof ApiError && (error.status === 400 || error.status === 422);

async function register(): Promise<Reply> {
  const input = await readInput();
  if (input === undefined) return "invalid-input";
  try {
    await registerUser(parseUserCreate(input));
    return "registered";
  } catch (error) {
    if (invalidInput(error)) return "invalid-input";
    if (error instanceof ApiError && error.detail === ErrorCode.REGISTRATION_CLOSED) return "already-registered";
    throw error;
  }
}

async function resetPassword(): Promise<Reply> {
  const input = await readInput();
  if (!isPlainObject(input) || typeof input.password !== "string" || Object.keys(input).length !== 1) return "invalid-input";
  try {
    return (await resetOwnerPassword(input.password)) ? "password-reset" : "no-owner";
  } catch (error) {
    if (invalidInput(error)) return "invalid-input";
    throw error;
  }
}

/**
 * Hosted installs: give both built-in agents a model (and the default agent Composio) before the owner's first
 * visit, and skip the setup screen. An owner who already finished setup keeps their own settings. With `hostKeys`,
 * the Console also stops asking the owner for keys, and the host can run this again to replace the keys it supplied.
 */
async function configureAgents(): Promise<Reply> {
  const body = await readInput();
  if (!isPlainObject(body)) return "invalid-input";
  const { hostKeys = false, ...input } = body;
  if (typeof hostKeys !== "boolean" || Object.keys(input).some((key) => !agentSettings.has(key))) return "invalid-input";
  const settings: Record<string, unknown> = { reasoningEffort: "", ...input };
  if (checkStandaloneModel({ ...settings, revision: "0".repeat(64) }, { requireKey: true }).error) return "invalid-input";
  const owner = getDb().prepare("SELECT id, agent_setup_complete AS done FROM users WHERE slot = 1").get();
  if (!owner) return "no-owner";
  const models = owner.done === 1 && !hostKeys ? undefined : (await loadAgentWorkspace()).records?.standaloneModels;
  // A finished setup is the host's own when it recorded its keys, or both agents still use the model it names.
  const hosts = hostKeys && (hostSuppliesKeys() || (models && [models.default, models.maintenance].every((saved) =>
    saved.provider === settings.provider && saved.modelId === settings.modelId && saved.baseUrl === settings.baseUrl)));
  if (owner.done === 1 && !hosts) return models || !hostKeys ? "agents-kept" : "agents-failed";
  const revision = models?.revision;
  if (!revision || (await saveStandaloneModel({ ...settings, revision }, { requireKey: true, hostKeys })).error) return "agents-failed";
  if (hostKeys) recordHostKeys();
  getDb().prepare("UPDATE users SET agent_setup_complete = 1 WHERE id = ?").run(owner.id);
  return "agents-configured";
}

function ownerId(): string | undefined {
  return (getDb().prepare("SELECT id FROM users WHERE slot = 1").get() as { id: string } | undefined)?.id;
}

/** `oma mcp key create`: a key for the owner. Input: { name, readOnly?, expiresInDays? }. The key is shown once. */
async function createMcpKey(): Promise<Reply> {
  const input = await readInput();
  const allowed = new Set(["name", "readOnly", "expiresInDays"]);
  if (!isPlainObject(input) || Object.keys(input).some((key) => !allowed.has(key))) return "invalid-input";
  if (input.readOnly !== undefined && typeof input.readOnly !== "boolean") return "invalid-input";
  const owner = ownerId();
  if (!owner) return "no-owner";
  try {
    const { key, record } = createMcpApiKey(owner, {
      name: input.name, scopes: input.readOnly ? ["oma:read"] : ["oma:read", "oma:write"], expiresInDays: input.expiresInDays,
    });
    return `mcp-key ${JSON.stringify({ key, record })}`;
  } catch (error) {
    if (error instanceof McpKeyError) return "invalid-input";
    throw error;
  }
}

/** `oma mcp key revoke`: input { id }. */
async function revokeMcpKey(): Promise<Reply> {
  const input = await readInput();
  if (!isPlainObject(input) || typeof input.id !== "string" || Object.keys(input).length !== 1) return "invalid-input";
  const owner = ownerId();
  if (!owner) return "no-owner";
  return /^[a-z0-9]{16}$/.test(input.id) && revokeMcpApiKey(owner, input.id) ? "mcp-key-revoked" : "mcp-key-missing";
}

const actions: Record<string, () => Reply | Promise<Reply>> = {
  status: ownerStatus, register, "reset-password": resetPassword, "configure-agents": configureAgents,
  "mcp-status": () => mcpServerEnabled() ? "mcp-on" : "mcp-off",
  "mcp-enable": () => setMcpServerEnabled(true) ? "mcp-on" : "mcp-off",
  "mcp-disable": () => setMcpServerEnabled(false) ? "mcp-on" : "mcp-off",
  "mcp-key-create": createMcpKey,
  "mcp-key-list": () => {
    const owner = ownerId();
    return owner ? `mcp-keys ${JSON.stringify(listMcpApiKeys(owner))}` : "no-owner";
  },
  "mcp-key-revoke": revokeMcpKey,
};

async function main() {
  const [action, ...extra] = process.argv.slice(2);
  if (extra.length || !action || !Object.hasOwn(actions, action)) {
    throw new Error("Invalid bootstrap invocation.");
  }
  const result = await actions[action]!();
  process.stdout.write(`oma-owner-bootstrap-v1:${result}\n`);
}

// Do not log exception objects or input; even malformed JSON may include a password.
void main().catch(() => { process.exitCode = 1; });
