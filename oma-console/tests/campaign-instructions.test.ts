/**
 * The Instructions tab: the owner's standing instructions, saved through the workspace for the team lead, the history
 * of versions with what each changed in the instructions and in each teammate's, and undo / redo / restore.
 */

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  cardStatus, changeCopy, changeCounts, changeNotice, diffRows, hunkCounts, instructionsStatus, textPreview, versionMeta,
  versionState, wordDiff, type DiffLine,
} from "../lib/campaign-instructions";
import {
  applyCampaignInstructions, readCampaignInstructions, readInstructionsVersion, saveCampaignInstructions, undoCampaignInstructions,
  type CampaignInstructions, type DiffHunk, type InstructionsVersion, type InstructionsVersionDetail,
} from "../lib/server/agent-workspace";

const revision = "a".repeat(64);
const now = Date.parse("2026-12-17T10:05:00+00:00");

function version(fields: Partial<InstructionsVersion> & Pick<InstructionsVersion, "version">): InstructionsVersion {
  return {
    savedAt: "2026-12-17T10:00:00+00:00", source: "owner", restores: null, base: null, text: "Never mention pricing.",
    state: "applied", appliedAt: null, undoneAt: null, summary: null, card: null, edits: [], canUndo: false, applyMode: null,
    ...fields,
  };
}

const v4 = version({ version: 4, base: 3, text: "Never mention pricing.\nPost daily.", state: "undone",
  appliedAt: "2026-12-17T09:30:00+00:00", undoneAt: "2026-12-17T10:04:00+00:00", applyMode: "redo",
  edits: [{ agentId: "demo__writer", role: "writer", added: 1, removed: 0 }] });
const v3 = version({ version: 3, base: 2, appliedAt: "2026-12-17T08:05:00+00:00", savedAt: "2026-12-17T08:00:00+00:00",
  summary: "Told the writer to keep prices out of posts.", canUndo: true, card: { id: "t_1", status: "done" },
  edits: [{ agentId: "demo__writer", role: "writer", added: 2, removed: 1 }, { agentId: "demo__seo-specialist", role: "seo-specialist", added: 1, removed: 0 }] });
const v2 = version({ version: 2, base: 1, text: "Mention pricing only on the pricing page.", source: "restore", restores: 1,
  appliedAt: "2026-12-16T10:00:00+00:00", savedAt: "2026-12-16T09:00:00+00:00", applyMode: "restore" });
const v1 = version({ version: 1, text: "", state: "superseded", savedAt: "2026-12-15T09:00:00+00:00", applyMode: "restore" });

const saved: CampaignInstructions = {
  text: "Never mention pricing.", revision, savedAt: "2026-12-17T10:00:00+00:00", started: true, maxLength: 4000,
  current: 3, versions: [v4, v3, v2, v1],
};

test("the status says which version is in effect, who is applying it, or that it waits for the campaign to start", () => {
  // Never written: nothing to say. Everything undone: say so.
  assert.equal(instructionsStatus({ ...saved, text: "  ", current: null, versions: [] }, now), null);
  assert.deepEqual(instructionsStatus({ ...saved, text: "", current: null }, now),
    { label: "No instructions in effect", tone: "idle", note: null, summary: null });
  assert.deepEqual(instructionsStatus(saved, now), { label: "Version 3 in effect", tone: "good", note: "Applied 2 h ago",
    summary: "Told the writer to keep prices out of posts." });

  const pending = { ...v3, state: "pending" as const, appliedAt: null, summary: null, card: { id: "t_2", status: "running" } };
  assert.deepEqual(instructionsStatus({ ...saved, versions: [pending] }, now),
    { label: "The team lead is applying version 3", tone: "working", note: "Saved 2 h ago · card in progress", summary: null });
  assert.deepEqual(instructionsStatus({ ...saved, versions: [{ ...pending, card: { id: "t_2", status: "blocked" } }] }, now),
    { label: "Version 3 is waiting on you", tone: "attention", note: "The team lead’s card has a question for you", summary: null });
  assert.deepEqual(instructionsStatus({ ...saved, started: false, versions: [{ ...pending, card: null }] }, now),
    { label: "Applied when the campaign starts", tone: "idle", note: "Saved 2 h ago", summary: null });
  // Text saved before versions were kept.
  assert.deepEqual(instructionsStatus({ ...saved, current: null, versions: [], savedAt: null }, now),
    { label: "With the team lead", tone: "idle", note: null, summary: null });
});

test("each version says where it stands, where it came from and what it holds", () => {
  const where = { current: 3, started: true };
  assert.deepEqual([v4, v3, v2, v1].map((item) => versionState(item, where).label), ["Undone", "In effect", "Replaced", "Not applied"]);
  assert.equal(versionState({ ...v3, state: "pending" }, where).label, "Applying");
  assert.equal(versionState({ ...v3, state: "pending" }, { current: 3, started: false }).label, "Applies at start");
  assert.equal(versionState({ ...v3, state: "pending", card: { id: "t", status: "blocked" } }, where).tone, "attention");

  assert.equal(versionMeta(v4, now), "Saved 5 min ago · applied 35 min ago · undone 1 min ago");
  assert.equal(versionMeta(v2, now), "Restored version 1 · Saved 1 day ago · applied 1 day ago");
  assert.equal(versionMeta(v1, now), "Saved 2 days ago · saved over before it was applied");

  assert.equal(textPreview("  Never\n\n mention   pricing. "), "Never mention pricing.");
  assert.equal(textPreview("\n \n"), null);
  assert.equal(textPreview("word ".repeat(50), 20), "word word word word…");

  assert.deepEqual(changeCounts({ added: 3, removed: 1 }), { short: "+3 −1", spoken: "3 lines added, 1 line removed" });
  assert.deepEqual(changeCounts({ added: 0, removed: 2 }), { short: "−2", spoken: "2 lines removed" });
  assert.deepEqual(changeCounts({ added: 0, removed: 0 }), { short: "±0", spoken: "no lines changed" });
  assert.deepEqual(["triage", "ready", "running", "blocked", "review", "done", "on_hold"].map(cardStatus),
    ["queued", "queued", "in progress", "needs you", "in review", "done", "on hold"]);
});

const text = (line: DiffLine | { kind: "skip" }) => "segments" in line ? line.segments.map(({ text }) => text).join("") : "…";
const marked = (line: DiffLine) => line.segments.filter(({ changed }) => changed).map(({ text }) => text);

test("a replaced line marks only the words that changed, and a rewrite marks none", () => {
  const edit = wordDiff(["Post on LinkedIn on weekdays only."], ["Post on LinkedIn and X on weekdays only."]);
  assert.equal(edit.highlight, true);
  assert.deepEqual(edit.before, [[{ text: "Post on LinkedIn on weekdays only.", changed: false }]]);
  assert.deepEqual(edit.after, [[{ text: "Post on LinkedIn ", changed: false }, { text: "and X", changed: true },
    { text: " on weekdays only.", changed: false }]]);

  // Lines keep their own words when the block changes length, and an empty line stays an empty line.
  const lines = wordDiff(["Keep it short.", "", "No emoji."], ["Keep it short and warm.", "No emoji ever."]);
  assert.equal(lines.before.length, 3);
  assert.equal(lines.after.length, 2);
  assert.deepEqual(lines.before[1], []);
  assert.deepEqual(lines.after[0].filter(({ changed }) => changed).map(({ text }) => text), ["and warm"]);

  const rewrite = wordDiff(["Never mention pricing."], ["Write in a playful voice for students."]);
  assert.equal(rewrite.highlight, false);
  assert.deepEqual(rewrite.after, [[{ text: "Write in a playful voice for students.", changed: false }]]);
});

test("a diff shows its changes with two lines of context and folds longer unchanged stretches", () => {
  const same = (start: number, count: number): DiffHunk => {
    const lines = Array.from({ length: count }, (_, index) => `line ${start + index}`);
    return { op: "equal", beforeStart: start, afterStart: start, before: lines, after: lines };
  };
  const hunks: DiffHunk[] = [
    same(1, 6),
    { op: "replace", beforeStart: 7, afterStart: 7, before: ["Post weekly."], after: ["Post daily."] },
    same(8, 3),
    { op: "delete", beforeStart: 11, afterStart: 11, before: ["Old rule."], after: [] },
    same(12, 8),
    { op: "insert", beforeStart: 20, afterStart: 19, before: [], after: ["New rule."] },
  ];
  const rows = diffRows(hunks);
  assert.deepEqual(rows.map((row) => `${row.kind}:${row.kind === "skip" ? row.lines.length : text(row)}`), [
    "skip:4", "same:line 5", "same:line 6",
    "removed:Post weekly.", "added:Post daily.",
    "same:line 8", "same:line 9", "same:line 10",
    "removed:Old rule.",
    "same:line 12", "same:line 13", "skip:4", "same:line 18", "same:line 19",
    "added:New rule.",
  ]);
  const replaced = rows.filter((row): row is DiffLine => row.kind === "removed" || row.kind === "added");
  assert.deepEqual(marked(replaced[0]), ["weekly"]);
  assert.deepEqual(marked(replaced[1]), ["daily"]);
  assert.equal(new Set(rows.map(({ key }) => key)).size, rows.length);
  assert.deepEqual(hunkCounts(hunks), { added: 2, removed: 2 });

  assert.deepEqual(diffRows([same(1, 3)]), []);
  assert.deepEqual(diffRows([]), []);
});

test("undo, redo and restore say plainly what they will do", () => {
  const undo = changeCopy("undo", v3, true);
  assert.equal(undo.title, "Undo version 3?");
  assert.match(undo.body, /^Your instructions go back to version 2, and the teammates listed below get back exactly/);
  assert.match(undo.body, /doesn’t get a card/);
  assert.match(changeCopy("undo", { ...v3, base: null, edits: [], state: "pending" }, true).body,
    /^Your instructions will be empty again\. The team lead hasn’t changed any teammate’s instructions for it yet\./);
  const redo = changeCopy("redo", v4, true);
  assert.equal(redo.confirm, "Redo version 4");
  assert.match(redo.body, /put back exactly\. No new work for the team lead\./);
  assert.match(changeCopy("redo", { ...v4, appliedAt: null }, true).body, /never finished, so the team lead gets a card/);
  const restore = changeCopy("restore", v2, true);
  assert.match(restore.body, /saves version 2’s text again, as a new version\. The team lead gets a card to apply it/);
  assert.match(restore.body, /may not come out exactly as before/);

  assert.equal(changeNotice("undo", 3, { current: 2, versions: [] }), "Version 3 undone. Version 2 is in effect again.");
  assert.equal(changeNotice("undo", 1, { current: null, versions: [] }), "Version 1 undone. No instructions are in effect.");
  assert.equal(changeNotice("redo", 4, saved), "Version 4 is back in effect.");
  assert.equal(changeNotice("restore", 2, { current: 5, versions: [{ ...v2, version: 5 }] }), "Version 2’s text is saved again as version 5.");
});

const detail: InstructionsVersionDetail = {
  version: 3,
  instructions: { before: "Mention pricing only on the pricing page.", after: "Never mention pricing.", hunks: [
    { op: "replace", beforeStart: 1, afterStart: 1, before: ["Mention pricing only on the pricing page."], after: ["Never mention pricing."] },
  ] },
  edits: [{ agentId: "demo__writer", role: "writer", before: "", after: "", hunks: [
    { op: "equal", beforeStart: 1, afterStart: 1, before: ["# Writer", "", "a", "b", "c", "d"], after: ["# Writer", "", "a", "b", "c", "d"] },
    { op: "replace", beforeStart: 7, afterStart: 7, before: ["Post on LinkedIn on weekdays only."], after: ["Post on LinkedIn and X on weekdays only."] },
    { op: "insert", beforeStart: 8, afterStart: 8, before: [], after: ["Keep prices out of posts."] },
  ] }],
};

async function workspace(t: TestContext, replies: (url: string) => { status: number; body: unknown }) {
  const requests: [string | undefined, string | undefined, unknown][] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    requests.push([req.method, req.url, body ? JSON.parse(body) : undefined]);
    const reply = replies(req.url ?? "");
    res.writeHead(reply.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply.body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const previous = { url: process.env.OMA_WORKSPACE_URL, key: process.env.OMA_WORKSPACE_API_KEY };
  t.after(() => {
    server.close();
    if (previous.url === undefined) delete process.env.OMA_WORKSPACE_URL; else process.env.OMA_WORKSPACE_URL = previous.url;
    if (previous.key === undefined) delete process.env.OMA_WORKSPACE_API_KEY; else process.env.OMA_WORKSPACE_API_KEY = previous.key;
  });
  process.env.OMA_WORKSPACE_URL = `http://127.0.0.1:${address.port}`;
  process.env.OMA_WORKSPACE_API_KEY = "c".repeat(64);
  return requests;
}

test("reads and saves the instructions with their revision, passing conflicts through", async (t) => {
  let reply: { status: number; body: unknown } = { status: 200, body: saved };
  const requests = await workspace(t, () => reply);

  assert.deepEqual(await readCampaignInstructions("demo"), saved);
  assert.deepEqual(await saveCampaignInstructions("demo", { revision, text: "Post weekly." }), saved);
  assert.deepEqual(requests, [
    ["GET", "/workspace/campaigns/demo/instructions", undefined],
    ["PUT", "/workspace/campaigns/demo/instructions", { revision, text: "Post weekly." }],
  ]);

  // Nothing reaches the agent without a revision, past the limit, or for a bad campaign ID.
  await assert.rejects(saveCampaignInstructions("demo", { text: "x" }), { status: 422 });
  await assert.rejects(saveCampaignInstructions("demo", { revision, text: "x".repeat(4001) }), { status: 422 });
  await assert.rejects(saveCampaignInstructions("../x", { revision, text: "x" }), { status: 422 });
  assert.equal(requests.length, 2);

  reply = { status: 409, body: { message: "The instructions changed since you opened them. Reload them and try again." } };
  await assert.rejects(saveCampaignInstructions("demo", { revision, text: "x" }), { status: 409, message: /changed since you opened them/ });
  reply = { status: 422, body: { message: "This looks like it holds a password, API key, token or private key." } };
  await assert.rejects(saveCampaignInstructions("demo", { revision, text: "password: x" }), { status: 422, message: /password/ });
  reply = { status: 404, body: { message: "Unknown workspace request." } };
  await assert.rejects(readCampaignInstructions("demo"), { status: 404, message: /Update oma-agent/ });
  reply = { status: 200, body: { ...saved, revision: "not-a-revision" } };
  await assert.rejects(readCampaignInstructions("demo"), { status: 502 });
});

test("undoes, applies and loads a version, passing 409s through with their reason", async (t) => {
  let conflict = false;
  const requests = await workspace(t, (url) => conflict
    ? { status: 409, body: { message: "The writer’s instructions changed since version 3. Undo can’t put them back." } }
    : { status: 200, body: url.includes("/versions/") ? detail : saved });

  assert.deepEqual(await undoCampaignInstructions("demo", 3), saved);
  assert.deepEqual(await applyCampaignInstructions("demo", 4), saved);
  assert.deepEqual(await readInstructionsVersion("demo", 3), detail);
  assert.deepEqual(requests, [
    ["POST", "/workspace/campaigns/demo/instructions/undo", { version: 3 }],
    ["POST", "/workspace/campaigns/demo/instructions/apply", { version: 4 }],
    ["GET", "/workspace/campaigns/demo/instructions/versions/3", undefined],
  ]);
  await assert.rejects(undoCampaignInstructions("demo", 0), { status: 422 });
  await assert.rejects(applyCampaignInstructions("demo", "4"), { status: 422 });
  assert.equal(requests.length, 3);

  conflict = true;
  await assert.rejects(undoCampaignInstructions("demo", 3), { status: 409, message: /changed since version 3/ });
});

/** Loads a component with the workspace actions stubbed and stylesheets ignored. */
function load<T>(t: TestContext, path: string): T {
  const require = createRequire(import.meta.url);
  const actionsPath = require.resolve("../app/actions/workspace.ts");
  const original = require.cache[actionsPath];
  const actions = new Module(actionsPath);
  const never = () => { assert.fail("Rendering must not call the agent"); };
  actions.exports = { saveCampaignInstructionsAction: never, undoCampaignInstructionsAction: never,
    applyCampaignInstructionsAction: never, loadInstructionsVersionAction: never };
  actions.loaded = true;
  require.cache[actionsPath] = actions;
  const css = require.extensions[".css"];
  require.extensions[".css"] = () => {};
  const components = ["../components/campaign-instructions.tsx", "../components/instructions-history.tsx",
    "../components/instructions-diff.tsx"].map((file) => require.resolve(file));
  t.after(() => {
    if (original) require.cache[actionsPath] = original;
    else delete require.cache[actionsPath];
    if (css) require.extensions[".css"] = css; else delete require.extensions[".css"];
    for (const file of components) delete require.cache[file];
  });
  return require(require.resolve(path)) as T;
}

test("the tab says the team lead gets the text as written, shows the version in effect and the history", (t) => {
  const { CampaignInstructions } = load<typeof import("../components/campaign-instructions")>(t, "../components/campaign-instructions.tsx");

  const html = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo", instructions: saved, team: [
    { name: "Team lead", role: "lead", lead: true }, { name: "Scout", role: "scout", lead: false },
    { name: "Social writer", role: "writer", lead: false }, { name: "Analyst", role: "analyst", lead: false },
  ] }));
  assert.match(html, /<textarea[^>]*name="text"[^>]*>Never mention pricing\.<\/textarea>/);
  assert.match(html, new RegExp(`<input type="hidden" name="revision" value="${revision}"/>`));
  assert.match(html, /22 \/ 4,000<\/p>/);
  assert.match(html, /Tell OMA how you want this campaign run\. These win over the playbook’s rules\./);
  assert.doesNotMatch(html, /every agent/);
  assert.match(html, /The team lead reads this first, then updates Scout, Social writer and Analyst\./);
  assert.match(html, /data-state="connected"><i aria-hidden="true"><\/i>Version 3 in effect/);
  assert.match(html, /<b>Team lead’s note<\/b>Told the writer to keep prices out of posts\./);
  assert.match(html, /Don’t put passwords, API keys or other secrets here/);

  // History: newest first, each with its state, and only the actions the agent allows.
  assert.match(html, /<h2 id="set-instructions-history" class="cmp-h2">History<\/h2>/);
  assert.deepEqual([...html.matchAll(/<h3[^>]*>Version (\d+)<\/h3><span class="ins-pill" data-tone="(\w+)">([^<]+)</g)]
    .map(([, n, tone, label]) => `${n} ${tone} ${label}`), ["4 idle Undone", "3 good In effect", "2 idle Replaced", "1 idle Not applied"]);
  assert.deepEqual([...html.matchAll(/aria-label="((?:Undo|Redo|Restore) version \d+)"/g)].map(([, label]) => label),
    ["Redo version 4", "Undo version 3", "Restore version 2", "Restore version 1"]);
  assert.match(html, /Restored version 1 · Saved/);
  assert.match(html, /<p class="ins-preview" data-empty="">Cleared the instructions<\/p>/);
  assert.match(html, /<li>SEO specialist <span class="ins-counts"><span aria-hidden="true"><span data-kind="added">\+1<\/span><\/span><span class="sr-only">1 line added<\/span>/);
  assert.match(html, /<li>Writer <span class="ins-counts"><span aria-hidden="true"><span data-kind="added">\+2<\/span><span data-kind="removed">−1<\/span>/);
  // Changes load when a version is opened, not before.
  assert.equal([...html.matchAll(/class="ins-toggle" aria-expanded="false"/g)].length, 4);
  assert.doesNotMatch(html, /ins-diff/);

  const draft = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo", instructions: {
    ...saved, started: false, current: 1, versions: [version({ version: 1, state: "pending", canUndo: true })] } }));
  assert.match(draft, /Applied when the campaign starts/);
  assert.match(draft, /data-tone="idle">Applies at start</);

  const fresh = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo",
    instructions: { ...saved, text: "", savedAt: null, current: null, versions: [] } }));
  assert.doesNotMatch(fresh, /set-status/);
  assert.match(fresh, /Nothing saved yet\. Each save becomes a version you can open later\./);

  const failed = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo", error: "Update oma-agent to write campaign instructions." }));
  assert.match(failed, /role="alert">Update oma-agent to write campaign instructions\./);
});

test("a version's changes show the owner's text and each teammate's, marked without relying on colour", (t) => {
  const { VersionChanges } = load<typeof import("../components/instructions-diff")>(t, "../components/instructions-diff.tsx");
  const html = renderToStaticMarkup(createElement(VersionChanges, { detail, summary: "Updated the writer.", pending: false }));

  assert.match(html, /<h4 class="ins-block-h"><span class="ins-block-title">Your instructions<\/span>/);
  assert.match(html, /<span class="sr-only">Removed: <\/span><span>Mention pricing only on the pricing page\.<\/span>/);
  assert.match(html, /<span class="ins-mark" aria-hidden="true">\+<\/span><span class="ins-text"><span class="sr-only">Added: <\/span>/);
  assert.match(html, /<b>Team lead’s note<\/b>Updated the writer\./);
  // The teammate's diff opens under a heading button, with its counts spoken.
  assert.match(html, /<h4[^>]*><button type="button" class="ins-agent" aria-expanded="true"[^>]*>.*Writer’s instructions<\/span>/);
  assert.match(html, /<span class="sr-only">2 lines added, 1 line removed<\/span>/);
  assert.match(html, /Post on LinkedIn <\/span><ins>and X<\/ins><span> on weekdays only\./);
  assert.match(html, /<button type="button" class="ins-skip" aria-expanded="false"[^>]*>.*?Show 4 unchanged lines<\/button>/);

  const none = renderToStaticMarkup(createElement(VersionChanges, { detail: { ...detail, edits: [] }, summary: null, pending: true }));
  assert.match(none, /hasn’t changed any teammate’s instructions for this version yet/);
});
