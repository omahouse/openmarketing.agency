/** The Workspace MCP tools: brand, playbook, research, brand files, edits, generated assets and page designs, against a stub oma-agent. */

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { z } from "zod";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import type { ConsoleTool, ToolContext } from "../lib/server/mcp/registry";
import { area, MAX_INLINE_FILE_BYTES } from "../lib/server/mcp/tools/workspace";

// `uploads` is `server-only`; the tools load it on use, as Next.js does on the server.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.exports = {};
serverOnly.loaded = true;
require.cache[require.resolve("server-only")] = serverOnly;
let toolFailure!: typeof import("../lib/server/mcp/server").toolFailure;

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-workspace-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";

const hex = (character: string) => character.repeat(64);
const assetId = "b".repeat(32);
const bigAssetId = "e".repeat(32);
const documentId = "c".repeat(16);
const pixel = Buffer.from("89504e470d0a1a0a", "hex");
const brand = {
  id: "acme", name: "Acme", description: "Rockets for developers.", revision: hex("1"),
  knowledge: "# Acme\n\n## Audience\n\n- **Developers**: shipping apps fast.\n\n## Positioning\n\n- Cheapest rockets.\n",
  knowledgeRevision: hex("2"), palette: { primary: "#112233", bad: "blue" }, logos: { mark: "logos/mark.png" }, assets: {},
  assetFiles: [
    { id: assetId, category: "logos", label: "mark", file: "logos/mark.png", sourceUrl: "https://acme.test/mark.png", mediaType: "image/png" },
    { id: bigAssetId, category: "screenshots", label: "home", file: "screens/home.png", sourceUrl: "", mediaType: "image/png" },
  ],
  channels: [{ label: "Website", status: "verified", url: "https://acme.test/", feedUrl: "", signupUrl: "" }],
  documents: [{ id: documentId, title: "Competitors", path: "research/competitors.md" }],
};
const playbook = { id: "acme-playbook", name: "Acme playbook", description: "", revision: hex("3"), brandId: "acme", strategy: "# Strategy\n\nShip." };
const campaign = {
  id: "launch", name: "Launch", description: "", playbookId: "acme-playbook", version: "1", orchestrator: "lead", agentIds: [],
  goals: [], plans: [], board: "", mode: "yolo",
};
const blank = { ...playbook, id: "blank-playbook", strategy: "  " };

type Call = { method?: string; path: string; body?: Record<string, unknown> };
const calls: Call[] = [];
const server = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const path = request.url ?? "";
  const body = text ? JSON.parse(text) as Record<string, unknown> : undefined;
  calls.push({ method: request.method, path, body });
  const json = (value: unknown, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  if (path === "/workspace") return json({ brands: [brand], playbooks: [playbook, blank], campaigns: [campaign], agents: [], skipped: 0 });
  if (path === `/workspace/brands/acme/assets/${assetId}`) return json({ filename: "mark.png", mediaType: "image/png", content: pixel.toString("base64") });
  if (path === `/workspace/brands/acme/assets/${bigAssetId}`) {
    return json({ filename: "home.png", mediaType: "image/png", content: Buffer.alloc(MAX_INLINE_FILE_BYTES + 1).toString("base64") });
  }
  if (path === "/workspace/brands/acme/logos/mark") return json({ mediaType: "image/png", content: pixel.toString("base64") });
  if (path === `/workspace/brands/acme/documents/${documentId}`) {
    return json({ id: documentId, title: "Competitors", path: "research/competitors.md", content: "# Competitors\n\nBeta Corp." });
  }
  if (path === "/workspace/uploads") return json({ uploads: [{ id: "f".repeat(16), name: "deck.pdf", size: 10, type: "application/pdf", createdAt: "t" }] });
  if (path === "/workspace/previews") {
    return json({ previews: [{ campaign: "launch", name: "newsletter", title: "Newsletter", versions: [
      { version: 1, title: "v1", entry: "index.html", createdAt: "t", files: 1 }, { version: 2, title: "v2", entry: "index.html", createdAt: "t", files: 1 },
    ] }] });
  }
  if (path === "/workspace/brands/acme" && request.method === "PUT") {
    return body?.revision === brand.revision ? json({ revision: hex("4") }) : json({ message: "This brand changed. Reload it and try again." }, 409);
  }
  if (path === "/workspace/brands/acme/knowledge" || path === "/workspace/playbooks/acme-playbook") return json({ revision: hex("5") });
  if (path === "/workspace/previews/launch/newsletter") return json({ versions: body?.version ? [1] : [] });
  if (path === "/workspace/previews/launch/gone") return json({ message: "This asset was already deleted." }, 404);
  if (path === "/workspace/previews/launch/broken") return json({ message: "Disk failure details" }, 500);
  return json({ message: "Not found" }, 404);
});

const user = { id: "", email: "owner@example.test" };
const context = (): ToolContext => ({ user, principal: { credentialId: "k", scopes: ["oma:read", "oma:write"], user } as never, signal: new AbortController().signal });

function tool(name: string) {
  const found = area.tools.find((item) => item.name === name);
  assert.ok(found, name);
  return found as ConsoleTool;
}

/** Validate the input against the tool's published schema, then run it as the MCP server does. */
async function call(name: string, input: Record<string, unknown> = {}) {
  const found = tool(name);
  return found.run(z.object(found.input).parse(input) as never, context()) as Promise<Record<string, unknown>>;
}

async function failure(name: string, input: Record<string, unknown> = {}) {
  try {
    await call(name, input);
  } catch (error) {
    return (toolFailure(error).content[0] as { text: string }).text;
  }
  assert.fail(`${name} should fail`);
}

before(async () => {
  ({ toolFailure } = await import("../lib/server/mcp/server"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  process.env.OMA_WORKSPACE_URL = `http://127.0.0.1:${address.port}`;
  process.env.OMA_WORKSPACE_API_KEY = hex("a");
  user.id = (await registerUser({ email: user.email, password: "Test-Passw0rd!" })).id;
});

after(() => {
  server.close();
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

test("every workspace tool has a described schema and honest annotations", () => {
  for (const item of area.tools) {
    for (const [field, schema] of Object.entries(item.input)) assert.ok((schema as z.ZodType).description, `${item.name}.${field} needs a description`);
    if (item.access === "read") assert.ok(!item.destructive, item.name);
  }
  assert.equal(tool("delete_generated_asset").destructive, true);
  assert.deepEqual(area.tools.filter((item) => item.access === "write").map((item) => item.name).sort(),
    ["delete_generated_asset", "design_page", "update_brand", "update_brand_knowledge", "update_playbook"]);
});

test("read_brand returns the shared brand, its profile, playbooks and campaigns without asset bytes", async () => {
  const result = await call("read_brand") as { brand: Record<string, unknown>; profile: { audience: unknown[]; difference: unknown[]; website: unknown };
    playbooks: Array<{ id: string }>; campaigns: Array<{ id: string }>; consolePath: string };
  assert.equal(result.brand.id, "acme");
  assert.equal(result.brand.knowledgeRevision, hex("2"));
  assert.ok(!("assetFiles" in result.brand));
  assert.deepEqual(result.profile.audience, [{ lead: "Developers", text: "shipping apps fast." }]);
  assert.deepEqual(result.profile.difference, [{ text: "Cheapest rockets." }]);
  assert.deepEqual(result.profile.website, { href: "https://acme.test/", host: "acme.test" });
  assert.deepEqual(result.playbooks.map(({ id }) => id), ["acme-playbook", "blank-playbook"]);
  assert.deepEqual(result.campaigns.map(({ id }) => id), ["launch"]);
  assert.equal(result.consolePath, "/workspace/brands/acme");
  assert.match(await failure("read_brand", { brand_id: "other" }), /brand was not found/);
  assert.throws(() => z.object(tool("read_brand").input).parse({ brand_id: "../etc" }));
});

test("read_playbook and read_brand_document read what the brand pages show", async () => {
  const result = await call("read_playbook") as { playbook: { strategy: string }; brand: { id: string }; campaigns: Array<{ approval: string }> };
  assert.equal(result.playbook.strategy, playbook.strategy);
  assert.deepEqual(result.brand, { id: "acme", name: "Acme" });
  assert.deepEqual(result.campaigns, [{ id: "launch", name: "Launch", approval: "Sends on its own", approvalDetail: "New drafts go out without a review." }]);
  const document = await call("read_brand_document", { brand_id: "acme", document_id: documentId });
  assert.equal(document.content, "# Competitors\n\nBeta Corp.");
  assert.match(await failure("read_brand_document", { brand_id: "acme", document_id: "d".repeat(16) }), /Not found/);
});

test("read_brand_assets lists files with Console paths, onboarding files and generated assets", async () => {
  const result = await call("read_brand_assets") as { palette: object; files: Array<Record<string, unknown>>; uploads: unknown[]; generatedAssets: unknown[] };
  assert.deepEqual(result.palette, { primary: "#112233" });
  assert.deepEqual(result.files[0], { category: "logos", label: "mark", file: "logos/mark.png", mediaType: "image/png",
    sourceUrl: "https://acme.test/mark.png", assetId, consolePath: `/api/workspace/brands/acme/assets/${assetId}` });
  assert.equal(result.uploads.length, 1);
  assert.deepEqual(result.generatedAssets, [{ campaign: "launch", name: "newsletter", title: "Newsletter", versions: [1, 2] }]);
});

test("read_brand_file returns metadata, small files inline and only a path for big ones", async () => {
  const meta = await call("read_brand_file", { brand_id: "acme", asset_id: assetId });
  assert.deepEqual(meta, { filename: "mark.png", mediaType: "image/png", size: pixel.length, consolePath: `/api/workspace/brands/acme/assets/${assetId}` });
  const inline = await call("read_brand_file", { brand_id: "acme", asset_id: assetId, include_content: true });
  assert.equal(inline.contentBase64, pixel.toString("base64"));
  const big = await call("read_brand_file", { brand_id: "acme", asset_id: bigAssetId, include_content: true });
  assert.equal(big.size, MAX_INLINE_FILE_BYTES + 1);
  assert.ok(!("contentBase64" in big));
  assert.match(String(big.note), /larger than/);
  const logo = await call("read_brand_file", { brand_id: "acme", logo: "mark", include_content: true });
  assert.equal(logo.consolePath, "/api/workspace/brands/acme/logos/mark");
  assert.equal(logo.contentBase64, pixel.toString("base64"));
  assert.match(await failure("read_brand_file", { brand_id: "acme" }), /either asset_id or logo/);
  assert.match(await failure("read_brand_file", { brand_id: "acme", logo: "missing" }), /not found/);
});

test("brand, knowledge and playbook edits send the action's checked update, with revision conflicts shown as written", async () => {
  calls.length = 0;
  const saved = await call("update_brand", { brand_id: "acme", revision: brand.revision, name: " Acme Rockets ", description: "Rockets." });
  assert.equal(saved.consolePath, "/workspace/brands/acme");
  assert.deepEqual(calls.at(-1), { method: "PUT", path: "/workspace/brands/acme", body: { revision: brand.revision, name: "Acme Rockets", description: "Rockets." } });
  assert.match(await failure("update_brand", { brand_id: "acme", revision: hex("9"), name: "Acme", description: "" }), /This brand changed/);
  assert.match(await failure("update_brand", { brand_id: "acme", revision: brand.revision, name: "   ", description: "" }), /required fields/);

  await call("update_brand_knowledge", { brand_id: "acme", revision: hex("2"), knowledge_base: "# New" });
  assert.deepEqual(calls.at(-1), { method: "PUT", path: "/workspace/brands/acme/knowledge", body: { revision: hex("2"), knowledge_base: "# New" } });
  await call("update_playbook", { playbook_id: "acme-playbook", revision: hex("3"), strategy: "# Strategy 2" });
  assert.deepEqual(calls.at(-1), { method: "PUT", path: "/workspace/playbooks/acme-playbook", body: { revision: hex("3"), strategy: "# Strategy 2" } });
  assert.throws(() => z.object(tool("update_playbook").input).parse({ playbook_id: "acme-playbook", revision: "old", strategy: "" }));
});

test("delete_generated_asset deletes a version or the asset and keeps server failures generic", async () => {
  calls.length = 0;
  assert.deepEqual(await call("delete_generated_asset", { campaign: "launch", name: "newsletter", version: 2 }), { versions: [1] });
  assert.deepEqual(calls.at(-1), { method: "POST", path: "/workspace/previews/launch/newsletter", body: { action: "delete", version: 2 } });
  assert.deepEqual(await call("delete_generated_asset", { campaign: "launch", name: "newsletter" }), { versions: [] });
  assert.deepEqual(calls.at(-1)?.body, { action: "delete" });
  assert.match(await failure("delete_generated_asset", { campaign: "launch", name: "gone" }), /already deleted/);
  const broken = await failure("delete_generated_asset", { campaign: "launch", name: "broken" });
  assert.match(broken, /Couldn’t delete this asset/);
  assert.doesNotMatch(broken, /Disk failure/);
  const before = calls.length;
  assert.match(await failure("delete_generated_asset", { campaign: "Launch!", name: "x" }), /Unknown asset/);
  assert.equal(calls.length, before);
});

test("page designs read the saved Markdown again and refuse a changed or empty document", async () => {
  const state = await call("read_page_design", { kind: "brand", id: "acme" });
  assert.equal(typeof state.contentHash, "string");
  assert.equal(state.generating, false);
  assert.equal(state.layout, null);
  assert.match(await failure("read_page_design", { kind: "playbook", id: "acme-playbook", content_hash: hex("0") }), /The document changed/);
  assert.match(await failure("read_page_design", { kind: "research", id: "acme" }), /not found/);
  assert.match(await failure("design_page", { kind: "playbook", id: "blank-playbook" }), /Save some content/);
  assert.match(await failure("design_page", { kind: "plan", id: "launch" }), /not found/);
});
