/** Skip on a draft that waits for approval: the reasons it offers, the "Why skip it?" dialog, the button on the calendar,
 * and the request the Console sends oma-agent (its reviewer's no, `delete`, with `skip`). */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { remadeLine, remakeByDefault, skipChoices, skipForm, skippedLine } from "../lib/skip-reasons";
import type { CalendarPublication } from "../lib/server/agent-publications";

const require = createRequire(import.meta.url);
const React = require("react") as typeof import("react");
const { createElement } = React;
const { SkipDraft, SkipReasons } = require("../components/skip-draft.tsx") as typeof import("../components/skip-draft");

const id = "a".repeat(32);
const draft = { id, revision: 2, platform: "linkedin", media: 1 };

/** Puts `exports` in place of the module at `path` until the test ends. */
function stub(t: TestContext, path: string, exports: object) {
  const file = require.resolve(path);
  const previous = require.cache[file];
  const replacement = new Module(file);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[file] = replacement;
  t.after(() => {
    if (previous) require.cache[file] = previous;
    else delete require.cache[file];
  });
}

/** Runs `draw` with some of React's hooks replaced, then puts them back. */
function withHooks<T>(hooks: Record<string, unknown>, draw: () => T): T {
  const react = React as unknown as Record<string, unknown>;
  const kept = Object.fromEntries(Object.keys(hooks).map((name) => [name, react[name]]));
  Object.assign(react, hooks);
  try {
    return draw();
  } finally {
    Object.assign(react, kept);
  }
}

type Drawn = { type: unknown; props: Record<string, unknown> };
type Create = (type: unknown, props: Record<string, unknown>, key?: unknown) => unknown;
const runtime = require("react/jsx-runtime") as Record<"jsx" | "jsxs", Create>;

/** Every element created while `draw` runs, with its props, as the browser would get them. */
function watching(draw: () => string) {
  const drawn: Drawn[] = [];
  const { jsx, jsxs } = runtime;
  const watch = (create: Create): Create => (type, props, key) => {
    drawn.push({ type, props });
    return create(type, props, key);
  };
  runtime.jsx = watch(jsx);
  runtime.jsxs = watch(jsxs);
  try {
    return { html: draw(), drawn };
  } finally {
    runtime.jsx = jsx;
    runtime.jsxs = jsxs;
  }
}

const render = (element: ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, {
  value: { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {}, bfcacheId: "test" } as never,
}, element));

test("the reasons a draft offers: where it goes by name, and the picture one only when it has a picture or video", () => {
  assert.deepEqual(skipChoices({ platform: "linkedin", media: 1 }).map(({ label }) => label), [
    "Off-brand", "Wrong or weak facts", "The picture or video is weak", "Not for LinkedIn", "Bad timing", "Too salesy", "Other",
  ]);
  assert.deepEqual(skipChoices({ platform: "reddit", media: 0 }).map(({ key }) => key),
    ["off_brand", "weak_facts", "wrong_place", "bad_timing", "too_salesy", "other"]);
  assert.equal(skipChoices({ platform: "", media: 0 }).find(({ key }) => key === "wrong_place")?.label, "Not for this network");

  const form = skipForm(2, ["too_salesy", "off_brand"], "  Feels like an ad. ");
  assert.deepEqual([...form.entries()], [["operation", "skip"], ["revision", "2"], ["why", "off_brand"], ["why", "too_salesy"],
    ["note", "Feels like an ad."]], "the reasons in their fixed order, the words trimmed");
  assert.deepEqual([...skipForm(3, [], "  ").entries()], [["operation", "skip"], ["revision", "3"]], "nothing said, nothing sent");
  assert.equal(skippedLine(true), "Skipped. OMA tells the team why, so the next drafts change.");
  assert.equal(skippedLine(false), "Skipped. It won’t go out. You can put it back from History.");
});

test("Why skip it? offers the reasons to pick, a line for the owner's words, and Skip without a reason in one click", () => {
  const html = renderToStaticMarkup(createElement(SkipReasons, { draft, busy: false, problem: "", onSkip() {} }));
  assert.deepEqual([...html.matchAll(/<button type="button" class="ds-toggle" aria-pressed="false">([^<]+)<\/button>/g)].map(([, label]) => label),
    ["Off-brand", "Wrong or weak facts", "The picture or video is weak", "Not for LinkedIn", "Bad timing", "Too salesy", "Other"]);
  assert.match(html, /<div class="ds-toggles" role="group" aria-label="Reasons">/);
  assert.match(html, /<label for="[^"]+">In your words \(optional\)<\/label><textarea id="[^"]+" class="ds-input" rows="3" maxLength="500" placeholder="What would make it right\?">/);
  assert.match(html, /<button data-tone="white" data-size="control" class="ds-cushion" type="button">Skip without a reason<\/button>/,
    "skipping without a reason is one click");
  assert.match(html, /<button data-tone="navy" data-size="control" class="ds-cushion" type="button" disabled="">Skip<\/button>/,
    "Skip waits for a reason or the owner's words");
  assert.doesNotMatch(html, /[a-f0-9]{32}|off_brand|wrong_place/, "no ids or keys on the card");

  // A reason picked and words written: both go with Skip.
  let picks = 0;
  const said: unknown[] = [];
  const { html: picked, drawn } = withHooks({
    useState: (initial: unknown) => [picks++ === 0 ? ["too_salesy"] : initial === "" ? "Feels like an ad." : initial, () => {}],
  }, () => watching(() => renderToStaticMarkup(createElement(SkipReasons, { draft, busy: false, problem: "",
    onSkip: (...args: unknown[]) => { said.push(args); } }))));
  assert.match(picked, /aria-pressed="true">Too salesy<\/button>/);
  assert.match(picked, /data-tone="navy" data-size="control" class="ds-cushion" type="button">Skip<\/button>/, "now Skip can go");
  const buttons = drawn.filter(({ props }) => typeof props.onClick === "function" && typeof props.children !== "object");
  const click = (label: string) => (buttons.find(({ props }) => props.children === label)!.props.onClick as () => void)();
  click("Skip");
  click("Skip without a reason");
  assert.deepEqual(said, [[["too_salesy"], "Feels like an ad.", true], [[], "", false]],
    "Too salesy ticks Make a better one; skipping without a reason never asks for one");

  const refused = renderToStaticMarkup(createElement(SkipReasons, { draft, busy: true,
    problem: "This OMA can’t skip drafts yet. Update OMA, then try again.", onSkip() {} }));
  assert.match(refused, /<p class="ds-problem" role="alert">This OMA can’t skip drafts yet\. Update OMA, then try again\.<\/p>/);
  assert.match(refused, />Skipping…<\/button>/);
});

test("Skip opens the dialog, sends the draft's revision with the reasons, and says it is skipped", async () => {
  const closed = renderToStaticMarkup(createElement(SkipDraft, { draft, send: async () => ({}), onDone() {} }));
  assert.equal(closed, `<button type="button" class="qb ap-reject"><svg${closed.split("<svg")[1].split("</svg>")[0]}</svg>Skip</button>`,
    "a quiet button until it is clicked");
  assert.match(renderToStaticMarkup(createElement(SkipDraft, { draft, cushion: "sm", send: async () => ({}), onDone() {} })),
    /^<button data-tone="white" data-size="sm" class="ds-cushion" type="button"><svg[^]*?<\/svg>Skip<\/button>$/);

  const sent: FormData[] = [];
  const done: string[] = [];
  let running: Promise<unknown> = Promise.resolve();
  // Opened, as after a click: the dialog draws its body with what Skip sends.
  const { drawn } = withHooks({
    useState: (initial: unknown) => [initial === false ? true : initial, () => {}],
    useTransition: () => [false, (work: () => Promise<unknown>) => { running = work(); }],
  }, () => watching(() => renderToStaticMarkup(createElement(SkipDraft, { draft, onDone: (line: string) => { done.push(line); },
    send: async (form: FormData) => { sent.push(form); return { message: "Skipped. OMA tells the team why, so the next drafts change." }; },
  }))));
  const body = drawn.find(({ type }) => type === SkipReasons);
  assert.ok(body, "the dialog holds the reasons");
  (body.props.onSkip as (why: string[], note: string) => void)(["too_salesy"], "Feels like an ad.");
  await running;
  assert.deepEqual([...sent[0].entries()], [["operation", "skip"], ["revision", "2"], ["why", "too_salesy"], ["note", "Feels like an ad."]]);
  assert.deepEqual(done, ["Skipped. OMA tells the team why, so the next drafts change."]);
});

/** The calendar card's popover formats, in UTC. */
const popoverFormats = () => ({
  time: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
  weekday: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }),
  monthDay: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
  full: new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }),
});

test("the calendar card's popover skips a draft that waits for approval, and cancels an approved one", (t) => {
  stub(t, "../app/actions/workspace.ts", { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) });
  stub(t, "../app/actions/tasks.ts", { answerBlockedTask: async () => ({}) });
  const view = require.resolve("../app/(console)/(workspace)/calendar/calendar-popover.tsx");
  t.after(() => { delete require.cache[view]; });
  const { CalendarPopover } = require(view) as typeof import("../app/(console)/(workspace)/calendar/calendar-popover");
  const item: CalendarPublication = {
    campaignId: "demo", campaignName: "Demo", id, revision: 2, status: "pending_approval", kind: "post", platform: "linkedin",
    account: "", title: "", excerpt: "Hello", mediaCount: 0, approvalSource: null, url: undefined, error: "", scheduledAt: null,
    scheduleVersion: 0, scheduleEditable: false, at: null, basis: "unscheduled",
  } as unknown as CalendarPublication;
  const formats = popoverFormats();
  const waiting = render(createElement(CalendarPopover, { item, zone: "UTC", formats, anchor: null, onClose() {} }));
  assert.match(waiting, /<button type="button" class="cal-menu-item"><svg[^]*?<\/svg>Skip<\/button>/);
  assert.doesNotMatch(waiting, />(?:Reject|Cancel)</);
  const approved = render(createElement(CalendarPopover, { item: { ...item, status: "approved", approvalSource: "automatic" },
    zone: "UTC", formats, anchor: null, onClose() {} }));
  assert.match(approved, /<button type="button" class="cal-menu-item"><svg[^]*?<\/svg>Cancel<\/button>/);
  assert.doesNotMatch(approved, />Skip</, "only a draft that waits for approval is skipped");
});

/** A fake oma-agent on the workspace socket that answers every request with `reply`, and the requests it got. */
async function agent(t: TestContext, reply: (body: Record<string, unknown>) => [number, unknown]) {
  const directory = await mkdtemp(join(tmpdir(), "oma-skip-"));
  const socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  const calls: Array<{ method?: string; path?: string; body: Record<string, unknown> }> = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = text ? JSON.parse(text) as Record<string, unknown> : {};
    calls.push({ method: request.method, path: request.url, body });
    const [status, answer] = reply(body);
    response.statusCode = status;
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(answer));
  });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;
  return calls;
}

test("Skip asks oma-agent to delete the draft with the owner's reasons and words", async (t) => {
  stub(t, "../lib/dal.ts", { requireUser: async () => ({ id: "owner" }) });
  stub(t, "../lib/server/agent-setup.ts", { requireAgentSetup: () => {}, completeAgentSetup: () => {}, needsAgentSetup: () => false });
  stub(t, "../lib/server/project-setup.ts", { isProjectSetupComplete: () => true, readProjectSetup: () => null });
  stub(t, "../lib/server/analytics.ts", { prepareCampaignDashboard: async () => ({}) });
  const revalidated: string[] = [];
  stub(t, require.resolve("next/cache"), { revalidatePath: (path: string) => { revalidated.push(path); } });
  const actions = require.resolve("../app/actions/workspace.ts");
  delete require.cache[actions];
  t.after(() => { delete require.cache[actions]; });
  const { updateCampaignPublicationAction } = require(actions) as typeof import("../app/actions/workspace");
  const { skipCampaignPublication } = await import("../lib/server/agent-publications");
  const { WorkspaceRequestError } = await import("../lib/server/agent-workspace");

  let old = false;
  const calls = await agent(t, (body) => old && "skip" in body ? [422, { message: "Invalid publication update request." }]
    : [200, { id, revision: body.revision, deleted: true, stopped: "skipped" }]);

  const said = await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["too_salesy", "off_brand"], " Feels like an ad. "));
  assert.deepEqual(said, { message: "Skipped. OMA tells the team why, so the next drafts change." });
  const quiet = await updateCampaignPublicationAction("demo", id, {}, skipForm(2, [], ""));
  assert.deepEqual(quiet, { message: "Skipped. It won’t go out. You can put it back from History." });
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [`POST /workspace/campaigns/demo/publications/${id}/delete`,
    `POST /workspace/campaigns/demo/publications/${id}/delete`], "the reviewer's no, as before: no new request");
  assert.deepEqual(calls[0].body, { revision: 2, approver: "owner", skip: { why: ["off_brand", "too_salesy"], note: "Feels like an ad." } });
  assert.deepEqual(calls[1].body, { revision: 2, approver: "owner", skip: {} }, "a skip without a reason is still a skip");
  assert.ok(revalidated.includes("/approvals"));

  // Refused before it reaches oma-agent: an unknown reason, the same reason twice, or words that are too long.
  for (const input of [{ why: ["boring"] }, { why: ["off_brand", "off_brand"] }, { why: [], note: "x".repeat(501) },
    { why: [], reason: "Skip: no time" }]) {
    await assert.rejects(skipCampaignPublication("demo", id, { revision: 2, approver: "owner", ...input }),
      (error: unknown) => error instanceof WorkspaceRequestError && error.status === 422);
  }
  assert.equal(calls.length, 2);

  // An oma-agent from before Skip refuses the field: the owner reads that OMA needs an update, not a raw error.
  old = true;
  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["bad_timing"], "")),
    { error: "This OMA can’t skip drafts yet. Update OMA, then try again." });
  // Its plain no (Cancel) still works there.
  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, (() => {
    const form = new FormData();
    form.set("operation", "delete");
    form.set("revision", "2");
    return form;
  })()), { message: "It won’t go out. You can put it back from History." });
  assert.deepEqual(calls.at(-1)?.body, { revision: 2, approver: "owner" });
});

// "Make a better one": the team makes the same work again, once, fixing what the owner said.

test("Make a better one starts ticked for a reason about the draft itself, and the owner can untick it", () => {
  for (const key of ["off_brand", "weak_facts", "weak_media", "too_salesy", "wrong_place", "bad_timing"] as const) {
    assert.equal(remakeByDefault([key]), true, key);
  }
  assert.equal(remakeByDefault([]), false, "no reason, no remake");
  assert.equal(remakeByDefault(["other"]), false, "Other alone says nothing to fix");
  assert.equal(remakeByDefault(["other", "too_salesy"]), true);
  assert.equal(remakeByDefault([], "very basic video, why the black background?"), true, "the owner's words: the team lead decides");
  assert.equal(remakeByDefault(["other"], "the picture is blurry"), true);
  assert.equal(remakeByDefault([], "   "), false, "blank words are no words");

  /** The dialog's body with its state (reasons, words, the owner's own tick or null), what it draws and what Skip says. */
  function body(state: unknown[], remade = false) {
    let call = 0;
    const said: unknown[] = [];
    const ticked: unknown[] = [];
    const { html, drawn } = withHooks({
      useState: (initial: unknown) => {
        const index = call++;
        return [index < state.length ? state[index] : initial, (value: unknown) => { if (index === 2) ticked.push(value); }];
      },
    }, () => watching(() => renderToStaticMarkup(createElement(SkipReasons, { draft: { ...draft, remade }, busy: false,
      problem: "", onSkip: (...args: unknown[]) => { said.push(args); } }))));
    const skip = drawn.find(({ props }) => props.children === "Skip" && typeof props.onClick === "function");
    (skip!.props.onClick as () => void)();
    return { html, said: said[0], drawn, ticked };
  }
  const box = (html: string) => html.match(/<label class="ds-check"><input type="checkbox"[^>]*\/>Make a better one<\/label>/)?.[0];

  assert.equal(box(body([[], "", null]).html), '<label class="ds-check"><input type="checkbox"/>Make a better one</label>',
    "shown from the start, unticked until a reason is picked");
  const salesy = body([["too_salesy"], "", null]);
  assert.equal(box(salesy.html), '<label class="ds-check"><input type="checkbox" checked=""/>Make a better one</label>');
  assert.deepEqual(salesy.said, [["too_salesy"], "", true]);
  const input = salesy.drawn.find(({ type, props }) => type === "input" && props.type === "checkbox");
  (input!.props.onChange as (event: unknown) => void)({ target: { checked: false } });
  assert.deepEqual(salesy.ticked, [false], "unticking is the owner's choice, kept whatever they pick next");

  assert.deepEqual(body([["too_salesy"], "", false]).said, [["too_salesy"], "", false], "unticked: nothing is made again");
  assert.deepEqual(body([["other"], "", null]).said, [["other"], "", false], "Other alone: nothing to fix");
  assert.deepEqual(body([["other"], "Use our new logo.", null]).said, [["other"], "Use our new logo.", true],
    "the owner's words tick it; the team lead reads them");
  assert.deepEqual(body([[], "Very basic video. Why the black background?", null]).said,
    [[], "Very basic video. Why the black background?", true], "words alone tick it too");
  assert.deepEqual(body([["other"], "Use our new logo.", false]).said, [["other"], "Use our new logo.", false],
    "the owner may untick it");
  assert.deepEqual(body([[], "", true]).said, [[], "", false], "a tick with nothing said asks for nothing");

  // A draft OMA already made again: no third one, and the owner reads why.
  const again = body([["off_brand"], "", null], true);
  assert.equal(box(again.html), undefined);
  assert.match(again.html, /<p class="ds-hint">OMA already made this one again after your last skip\. Skip it, and OMA leaves the idea out\.<\/p>/);
  assert.deepEqual(again.said, [["off_brand"], "", false]);
  assert.doesNotMatch(again.html, /[a-f0-9]{32}/, "no ids in the dialog");
});

test("the Skip form carries remake only when it is ticked and the owner said why", () => {
  assert.deepEqual([...skipForm(2, ["too_salesy"], " Feels like an ad. ", true).entries()], [["operation", "skip"],
    ["revision", "2"], ["why", "too_salesy"], ["note", "Feels like an ad."], ["remake", "true"]]);
  assert.deepEqual([...skipForm(2, ["too_salesy"], "", false).entries()], [["operation", "skip"], ["revision", "2"],
    ["why", "too_salesy"]], "unticked, the field stays out, as from a Console before it");
  assert.deepEqual([...skipForm(2, [], " ", true).entries()], [["operation", "skip"], ["revision", "2"]]);
  assert.equal(skippedLine(true, true), "Skipped. OMA makes a better one and sends it to you to approve.");
  assert.equal(skippedLine(true, false), "Skipped. OMA tells the team why, so the next drafts change.");
  assert.equal(skippedLine(false, true), "Skipped. It won’t go out. You can put it back from History.");
});

test("Skip sends remake: true to oma-agent, and says a better one comes only when oma-agent makes one", async (t) => {
  stub(t, "../lib/dal.ts", { requireUser: async () => ({ id: "owner" }) });
  stub(t, "../lib/server/agent-setup.ts", { requireAgentSetup: () => {}, completeAgentSetup: () => {}, needsAgentSetup: () => false });
  stub(t, "../lib/server/project-setup.ts", { isProjectSetupComplete: () => true, readProjectSetup: () => null });
  stub(t, "../lib/server/analytics.ts", { prepareCampaignDashboard: async () => ({}) });
  stub(t, require.resolve("next/cache"), { revalidatePath: () => {} });
  const actions = require.resolve("../app/actions/workspace.ts");
  delete require.cache[actions];
  t.after(() => { delete require.cache[actions]; });
  const { updateCampaignPublicationAction } = require(actions) as typeof import("../app/actions/workspace");
  const { skipCampaignPublication } = await import("../lib/server/agent-publications");

  // This oma-agent makes it again unless the draft was a remake already; `old` is one from before "Make a better one".
  let remade = false;
  let old = false;
  const calls = await agent(t, (body) => {
    const skip = body.skip as Record<string, unknown>;
    if (old && "remake" in skip) return [422, { message: 'Send the skip as {"why": [...], "note": "..."}; both are optional.' }];
    return [200, { id, revision: body.revision, deleted: true, stopped: "skipped", remake: skip.remake === true && !remade }];
  });

  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["too_salesy"], "Feels like an ad.", true)),
    { message: "Skipped. OMA makes a better one and sends it to you to approve." });
  assert.deepEqual(calls[0].body, { revision: 2, approver: "owner",
    skip: { why: ["too_salesy"], note: "Feels like an ad.", remake: true } });
  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["too_salesy"], "", false)),
    { message: "Skipped. OMA tells the team why, so the next drafts change." });
  assert.deepEqual(calls[1].body, { revision: 2, approver: "owner", skip: { why: ["too_salesy"] } });
  remade = true;
  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["off_brand"], "", true)),
    { message: "Skipped. OMA tells the team why, so the next drafts change." }, "oma-agent's answer decides the line");
  // Nothing said: remake never goes, whatever the caller sends.
  await skipCampaignPublication("demo", id, { revision: 2, approver: "owner", why: [], remake: true });
  assert.deepEqual(calls.at(-1)?.body, { revision: 2, approver: "owner", skip: {} });

  // An oma-agent from before "Make a better one" refuses the field: the owner reads what to do.
  old = true;
  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["bad_timing"], "", true)),
    { error: "This OMA can’t make a better one yet. Untick “Make a better one”, or update OMA." });
  assert.deepEqual(await updateCampaignPublicationAction("demo", id, {}, skipForm(2, ["bad_timing"], "", false)),
    { message: "Skipped. OMA tells the team why, so the next drafts change." }, "unticked, it still skips there");
});

test("a draft made again after a skip says so, in the owner's reasons", async (t) => {
  assert.equal(remadeLine({ why: ["too_salesy"], note: "Feels like an ad." }), "Remade after your skip: Too salesy");
  assert.equal(remadeLine({ why: ["off_brand", "weak_facts"], note: "" }), "Remade after your skip: Off-brand, Wrong or weak facts");
  assert.equal(remadeLine({ why: ["other"], note: "Use our new logo." }), "Remade after your skip: “Use our new logo.”",
    "Other gives way to the owner's own words");
  assert.equal(remadeLine({ why: [], note: "x".repeat(100) }), `Remade after your skip: “${"x".repeat(79)}…”`);
  assert.equal(remadeLine({ why: [], note: "" }), "Remade after your skip");

  // oma-agent's `remade_after` reaches the draft and the calendar; a reason a newer oma-agent adds is left out.
  const remadeAfter = { why: ["too_salesy", "too_long"], note: "Feels like an ad." };
  const native = { id, revision: 1, approval: null, result: null, task_id: null, created_at: "t", updated_at: "t",
    status: "pending_approval", platform: "x", kind: "post", account: { id: "acct", name: "Demo" }, content: { text: "Hi" },
    remake_of: "b".repeat(32), remade_after: remadeAfter };
  const calendar = { campaign_id: "demo", campaign_name: "Demo", id, revision: 1, status: "pending_approval", kind: "post",
    platform: "x", task_id: null, account: null, title: null, excerpt: "Hi", media_count: 0, approval_source: null, url: null,
    error: null, schedule_version: 1, schedule_editable: true, created_at: "t", updated_at: "t", scheduled_at: null,
    calendar_at: null, calendar_basis: "unscheduled", remade_after: remadeAfter };
  let answer: unknown = { campaign_id: "demo", mode: "approve", publications: [native], next_cursor: null };
  await agent(t, () => [200, answer]);
  const { loadPublicationCalendar, readCampaignPublication } = await import("../lib/server/agent-publications");
  const read = await readCampaignPublication("demo", id);
  assert.deepEqual(read?.remadeAfter, { why: ["too_salesy"], note: "Feels like an ad." });
  answer = { start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [calendar] };
  const [day] = (await loadPublicationCalendar({ start: "2035-01-01T00:00:00Z", end: "2035-01-20T00:00:00Z" })).publications;
  assert.deepEqual(day.remadeAfter, { why: ["too_salesy"], note: "Feels like an ad." });

  // The calendar card's popover says so too, and Skip there offers no third one.
  stub(t, "../app/actions/workspace.ts", { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) });
  stub(t, "../app/actions/tasks.ts", { answerBlockedTask: async () => ({}) });
  const view = require.resolve("../app/(console)/(workspace)/calendar/calendar-popover.tsx");
  t.after(() => { delete require.cache[view]; });
  const { CalendarPopover } = require(view) as typeof import("../app/(console)/(workspace)/calendar/calendar-popover");
  const { html, drawn } = watching(() => render(createElement(CalendarPopover, { item: day, zone: "UTC", formats: popoverFormats(),
    anchor: null, onClose() {} })));
  assert.match(html, /<p>Hi<\/p><div class="cal-peek-foot">[^]*?<\/div><\/div><p class="cal-pop-note">Remade after your skip: Too salesy<\/p>/);
  assert.equal((drawn.find(({ type }) => type === SkipDraft)?.props.draft as { remade?: boolean }).remade, true);
  assert.doesNotMatch(html.replace(/href="[^"]*"/g, ""), /[a-f0-9]{32}/, "no ids on the card");
});
