/** Verifies the blocked tasks Approvals answers: every board, labelled with its campaign, with the answers offered. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { fileAsk } from "../lib/block-questions";
import { readBlockedTask, readBlockedTasks } from "../lib/server/blocked-tasks";
import type { CampaignPublication } from "../lib/server/agent-publications";
import type { TaskBoard, TaskDetail } from "../lib/tasks";

const task = (id: string, status: string, createdAt = 1, failure = "") => ({
  id, title: `Task ${id}`, status, assignee: "launch__writer", createdAt, summary: "", failure, commentCount: 0,
});
const board = (slug: string, tasks: TaskBoard["tasks"], unavailable = false, name = slug): TaskBoard => ({ slug, name, unavailable, tasks });
const detail = (id: string, extra: Partial<TaskDetail> = {}) =>
  ({ task: task(id, "blocked"), body: "", blockReason: "", comments: [], commentsOmitted: 0, ...extra }) as TaskDetail;
const campaigns = [{ id: "launch", name: "Product Launch", board: "Launch week" }];

test("collects blocked tasks from every board, oldest first, with their campaign and offered answers", async () => {
  const boards = [
    board("campaign-launch", [task("t2", "blocked", 20), task("t3", "running")], false, "Launch week"),
    board("default", [task("t1", "blocked", 10, "Worker exited with code 1")]),
  ];
  const read = async (_board: string, id: string) => {
    if (id === "t1") throw new Error("unreadable");
    return detail(id, {
      blockReason: "Which logo should the launch post use?", block: { event: 7, options: ["Blue", "Green"] },
      comments: [1, 2, 3, 4].map((n) => ({ id: n, author: "launch__writer", body: `note ${n}`, at: n })),
    });
  };
  const { items, more, error } = await readBlockedTasks(campaigns, async () => boards, read);
  assert.equal(more, 0);
  assert.equal(error, undefined);
  assert.deepEqual(items.map(({ id }) => id), ["t1", "t2"], "oldest first, across boards");
  assert.equal(items[0].reason, "Worker exited with code 1", "an unreadable detail falls back to the task's failure");
  assert.equal(items[0].stopped, true, "a worker's exit record is OMA pausing the task, not a question");
  assert.equal(items[0].summary, "Its runs kept failing, so OMA paused the task.");
  assert.equal(items[0].block, undefined, "without its detail the task can only be continued, not answered");
  assert.equal(items[0].campaign, undefined, "a board no campaign owns has no campaign label");
  assert.deepEqual(items[1].campaign, { id: "launch", name: "Product Launch" });
  assert.deepEqual(items[1].block, { event: 7, options: ["Blue", "Green"] });
  assert.equal(items[1].summary, "Which logo should the launch post use?");
  assert.equal(items[1].stopped, false);
  assert.deepEqual(items[1].comments.map(({ body }) => body), ["note 1", "note 2", "note 3", "note 4"], "every comment, oldest first");
  assert.equal(items[1].commentsOmitted, 0);
  assert.ok(!("latest" in items[1]) && !("technical" in items[1]), "the thread replaces Latest and the raw comment");
  assert.deepEqual([items[0].comments, items[0].commentsOmitted, items[0].body], [[], 0, undefined], "an unreadable task has no thread");
});

test("leads a task a restart interrupted with plain words, and keeps the worker's output for the details", async () => {
  const output = "pid 29627 exited with code 130 [owner admission settled interrupted] Worker's last output: 'Session: local-8dbd573ac697 "
    + "Operation interrupted: waiting for model response (314.6s elapsed).'";
  const read = async (_board: string, id: string) => detail(id, { blockReason: output });
  const { items: [paused] } = await readBlockedTasks(campaigns, async () => [board("maintenance", [task("t9", "blocked", 1, output)])], read);
  assert.equal(paused.stopped, true);
  assert.equal(paused.summary, "Its run was stopped before it finished, for example by a restart, so OMA paused the task.");
  assert.equal(paused.reason, output);
});

test("caps the list, counts the rest, and says when a board or the list can't be read", async () => {
  const many = board("campaign-launch", Array.from({ length: 23 }, (_, index) => task(`t${index}`, "blocked")));
  const read = async (_board: string, id: string) => detail(id);
  const shown = await readBlockedTasks(campaigns, async () => [many, board("broken", [], true, "Broken board")], read);
  assert.equal(shown.items.length, 20);
  assert.equal(shown.more, 3);
  assert.match(shown.error ?? "", /Couldn’t read Broken board/);
  const failed = await readBlockedTasks(campaigns, async () => { throw new Error("down"); }, read);
  assert.deepEqual(failed.items, []);
  assert.match(failed.error ?? "", /Couldn’t load the tasks that need you/);
});

test("a person step shows the agent's instructions and the previews it links, read whole", async () => {
  const reason = "Update Precertly's profiles on Instagram and X with the profile kit: http://localhost:3000/previews/social/profile-kit?version=2";
  const read = async (_board: string, id: string) => detail(id, { blockReason: reason, block: { event: 3, options: [] },
    comments: [{ id: 1, author: "social__writer", body: reason, userSummary: "Update the profiles on Instagram and X", at: 1 }] });
  const asked: string[][] = [];
  const kit = [{ campaign: "social", name: "profile-kit", title: "Profile kit", version: 2, open: "/previews/social/profile-kit?version=2",
    pictures: [], files: [], kit: [] }];
  const { items: [step] } = await readBlockedTasks(campaigns, async () => [board("campaign-launch", [task("t4", "blocked")])], read,
    async (texts) => { asked.push(texts.filter((text): text is string => Boolean(text))); return kit; });
  assert.equal(step.summary, "Update the profiles on Instagram and X");
  assert.equal(step.details, reason, "the instructions the summary shortens stay on the card");
  assert.deepEqual(step.previews, kit);
  assert.ok(asked[0].includes(reason), "the block reason and comments are searched for preview links");
});

test("a task whose words ask for pictures or videos gets an upload box, unless its agent asked for files or tools", async () => {
  const read = (blockReason: string, block: TaskDetail["block"]) => async (_board: string, id: string) => detail(id, { blockReason, block });
  const shown = async (blockReason: string, block: TaskDetail["block"]) => (await readBlockedTasks(campaigns,
    async () => [board("campaign-launch", [task("t7", "blocked")])], read(blockReason, block))).items[0].block;
  const asks = "Upload two screenshots of the dashboard so the launch posts can carry them.";
  assert.deepEqual((await shown(asks, { event: 2, options: [] }))?.questions, fileAsk);
  assert.deepEqual(await shown("Which logo should the launch post use?", { event: 2, options: [] }), { event: 2, options: [] });
  const files = [{ label: "Screenshots", type: "files" as const, hint: "", optional: false }];
  assert.deepEqual((await shown(asks, { event: 2, options: [], questions: files }))?.questions, files);
  const tools = [{ id: "youtube", name: "YouTube" }];
  assert.equal((await shown(asks, { event: 2, options: [], tools }))?.questions, undefined, "connecting is the whole answer");
});

test("reads one task for the chat's card while it is still blocked", async () => {
  const boards = [board("campaign-launch", [task("t2", "blocked", 20), task("t3", "running")], false, "Launch week")];
  const read = async (_board: string, id: string) => detail(id, { block: { event: 7, options: ["Blue", "Green"] } });
  const one = await readBlockedTask(campaigns, "campaign-launch", "t2", async () => boards, read, async () => []);
  assert.deepEqual([one?.id, one?.campaign?.name, one?.block?.options], ["t2", "Product Launch", ["Blue", "Green"]]);
  assert.equal(await readBlockedTask(campaigns, "campaign-launch", "t3", async () => boards, read), null, "a running task has no card");
  assert.equal(await readBlockedTask(campaigns, "elsewhere", "t2", async () => boards, read), null);
});

test("carries the task's description and its newest comments to the card, capped, counting every one left out", async () => {
  const comments = Array.from({ length: 30 }, (_, index) => ({ id: index + 1, author: "launch__writer", body: `note ${index + 1}`,
    userSummary: index === 29 ? `note ${index + 1}` : null, at: index + 1 }));
  comments[28] = { ...comments[28], body: "word ".repeat(1000).trim(), userSummary: "A long note." };
  const read = async (_board: string, id: string) => detail(id, { body: "  Write the **launch post**.  ", userSummary: "Write the launch post.",
    comments, commentsOmitted: 5 });
  const { items: [item] } = await readBlockedTasks(campaigns, async () => [board("campaign-launch", [task("t1", "blocked")])], read);
  assert.equal(item.body, "Write the **launch post**.");
  assert.equal(item.bodySummary, "Write the launch post.");
  assert.equal(item.comments.length, 12, "the newest twelve");
  assert.deepEqual([item.comments[0].id, item.comments.at(-1)?.id], [19, 30], "oldest first");
  assert.equal(item.commentsOmitted, 23, "Kanban's five and the eighteen older ones the card left out");
  assert.ok(item.comments[10].body.length <= 1501 && item.comments[10].body.endsWith("…"), "a long comment is clipped");
  assert.deepEqual([item.comments[11].body, item.comments[11].userSummary], ["", "note 30"], "a text that only repeats its summary is sent once");
});

test("Approvals and the chat's card name a delivery card for its post, and keep its ID out of the title", async () => {
  const id = "05ace51f04234c11835e1a36d5fdd483";
  const boards = [board("campaign-launch", [{ ...task("t5", "blocked"), title: `Publish publication ${id}`, assignee: "launch__publisher" }],
    false, "Launch week")];
  const read = async (_board: string, taskId: string) => detail(taskId, { blockReason: "The page is built with Elementor." });
  const post = { id, revision: 3, platform: "wordpress", kind: "post", status: "publishing", target: null,
    content: { title: "Canva Alternative: 7 Tools Compared", text: "…", media: [] } } as unknown as CampaignPublication;
  const { items: [item] } = await readBlockedTasks(campaigns, async () => boards, read, async () => [], async () => null,
    async (campaign, publication) => campaign === "launch" && publication === id ? post : null);
  assert.equal(item.title, "Canva Alternative: 7 Tools Compared");
  assert.deepEqual(item.delivery, { campaignId: "launch", id, revision: 3 }, "the owner can choose not to publish it");
  const unread = await readBlockedTask(campaigns, "campaign-launch", "t5", async () => boards, read, async () => [], async () => null,
    async () => { throw new Error("down"); });
  assert.equal(unread?.title, "Publish an approved post", "the step in words when the post can't be read");
  assert.equal(unread?.delivery, undefined);
  const orphan = await readBlockedTasks([], async () => boards, read, async () => [], async () => null, async () => post);
  assert.equal(orphan.items[0].title, "Publish an approved post", "no campaign owns the board, so no post is read");
});

test("a task that waits for the product's test account carries the form's data and OMA's words, not the agent's steps", async () => {
  const steps = "No test account is saved for app.tallyloop.example.\n\n1. Open the campaign's Setup tab.\n2. Choose Add account.";
  const missing = { url: "https://app.tallyloop.example/login", why: "The tutorials record your app.", noSignIn: false, saved: null };
  const saved = { id: "vault_1", origin: "https://app.tallyloop.example", identifier: "demo", state: "works" as const, note: "" };
  const load = async (appLogin: object | null, title = "Task t1", asks = true) => {
    const boards = [board("campaign-launch", [{ ...task("t1", "blocked"), title }], false, "Launch week")];
    const read = async (_board: string, id: string) =>
      detail(id, { blockReason: steps, block: { event: 7, options: [], questions: [], appLogin: asks } });
    const { items: [card] } = await readBlockedTasks([{ ...campaigns[0], appLogin: appLogin as never }], async () => boards, read);
    return card;
  };
  const card = await load(missing);
  assert.equal(card.summary, "OMA needs a test account for app.tallyloop.example.\n\nUse one with sample data, not your own.");
  assert.deepEqual([card.appLogin, card.details, card.reason], [missing, undefined, steps], "its own words stay in the technical details");
  assert.deepEqual(card.campaign, { id: "launch", name: "Product Launch" });

  const refused = await load({ ...missing, saved: { ...saved, state: "failed", note: "It asks for a code by email." } });
  assert.match(refused.summary, /^OMA couldn’t sign in to app\.tallyloop\.example\. It asks for a code by email\.\n\nSave another/);

  // No form without a problem to fix, for a question about something else, or twice on OMA's own check.
  for (const other of [await load({ ...missing, saved }), await load(missing, "Task t1", false), await load(null),
    await load({ ...missing, saved: { ...saved, state: "failed" } }, "Check the app sign-in")]) {
    assert.equal(other.appLogin, undefined);
    assert.match(other.summary, /^No test account is saved/);
  }
});
