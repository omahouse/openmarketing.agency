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

import { skipChoices, skipForm, skippedLine } from "../lib/skip-reasons";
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
  assert.deepEqual(said, [[["too_salesy"], "Feels like an ad."], [[], ""]]);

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

test("the calendar's side panel skips a draft that waits for approval, and cancels an approved one", (t) => {
  stub(t, "../app/actions/workspace.ts", { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) });
  stub(t, "../app/actions/tasks.ts", { answerBlockedTask: async () => ({}) });
  const view = require.resolve("../app/(console)/(workspace)/calendar/calendar-view.tsx");
  t.after(() => { delete require.cache[view]; });
  const { PublicationDetail } = require(view) as typeof import("../app/(console)/(workspace)/calendar/calendar-view");
  const item: CalendarPublication = {
    campaignId: "demo", campaignName: "Demo", id, revision: 2, status: "pending_approval", kind: "post", platform: "linkedin",
    account: "", title: "", excerpt: "Hello", mediaCount: 0, approvalSource: null, url: undefined, error: "", scheduledAt: null,
    scheduleVersion: 0, scheduleEditable: false, at: null, basis: "unscheduled",
  } as unknown as CalendarPublication;
  const full = new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
  const waiting = render(createElement(PublicationDetail, { item, zone: "UTC", full, onClose() {} }));
  assert.match(waiting, /<button type="button" class="cb wh"><svg[^]*?<\/svg>Skip<\/button>/);
  assert.doesNotMatch(waiting, />(?:Reject|Cancel)</);
  const approved = render(createElement(PublicationDetail, { item: { ...item, status: "approved", approvalSource: "automatic" },
    zone: "UTC", full, onClose() {} }));
  assert.match(approved, /<button type="button" class="cb wh"><svg[^]*?<\/svg>Cancel<\/button>/);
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
