/** The launch film's draft: every screen asks "Do you like this film?", a yes uploads it whenever it comes, and a no says
 * what to change or launches without a film. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  approveLabel, approvedLine, approvesOnCard, approvesWithAll, blockedLine, cardWhen, queueRows, rowTimes, scheduleExpired, type Row,
} from "../app/(console)/(workspace)/approvals/queue";
import { missedTime } from "../lib/campaign-overview";
import type { FirstSessionState } from "../lib/first-session";
import { filmApproved, filmConnect, filmQuestion, filmRefused, filmWhen, isLaunchFilm } from "../lib/launch-film";
import { skipChoices } from "../lib/skip-reasons";
import type { CalendarPublication, CampaignPublication } from "../lib/server/agent-publications";
import { widgetHtml } from "../lib/server/mcp/apps";

const require = createRequire(import.meta.url);
let clock: number | null = null;
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/post-media.ts": { postFilesAction: async () => ({}), addPostFileAction: async () => ({}), linkPostFileAction: async () => ({}) },
  "../app/actions/workspace.ts": { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) },
  "../app/actions/tasks.ts": { answerBlockedTask: async () => ({}) },
  "../app/actions/chat.ts": { sendChatMessage: async () => ({ ok: true }) },
  "../components/use-now.ts": { useNow: () => clock },
})) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const React = require("react") as typeof import("react");
const { createElement } = React;
const { ApprovalQueue } = require("../app/(console)/(workspace)/approvals/approval-queue.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/approval-queue");
const { CalendarPopover } = require("../app/(console)/(workspace)/calendar/calendar-popover.tsx") as
  typeof import("../app/(console)/(workspace)/calendar/calendar-popover");
const { ChatBlockContext, DraftPreview } = require("../components/chat-blocks.tsx") as typeof import("../components/chat-blocks");
const { DraftEditor } = require("../components/draft-editor.tsx") as typeof import("../components/draft-editor");
const { SkipDraft, SkipReasons } = require("../components/skip-draft.tsx") as typeof import("../components/skip-draft");

const noop = () => {};
const render = (element: ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, {
  value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
}, element)).replaceAll("<!-- -->", "");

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

/** The buttons and links a piece of a page offers, by their words. */
const offers = (html: string) => [...html.matchAll(/<(button|a)\b[^>]*>([^]*?)<\/\1>/g)]
  .map(([, , inside]) => inside.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
/** The board's first card, from its head to the end of its foot. */
const card = (html: string) => html.slice(html.indexOf("<article class=\"apx-card\""), html.indexOf("</footer>"));

const id = "a".repeat(32);
/** Saved yesterday to go out at once, as the writer saves it: the owner reads it a day later. */
const film: CampaignPublication = {
  id, revision: 1, status: "pending_approval", platform: "youtube", kind: "post", awaitingPublisher: false,
  createdAt: "2035-01-01T08:00:00+00:00", account: { id: "", displayName: "Presenton", handle: "presentonai", avatar: "" },
  accountChoice: null, accountOptions: [],
  content: { title: "Presenton: slides from a prompt", text: "Open-source slides, made on your computer.",
    media: [{ kind: "video", alt: "The launch film", preview: "/api/film.mp4", width: 1920, height: 1080 }] },
  target: null, approval: null, result: null, answers: null, rationale: "It shows the product at work.", checks: [], author: "",
  scheduledAt: "2035-01-01T08:00:00+00:00", scheduleVersion: 1, scheduleEditable: true, scheduledHold: false, canPostNow: true,
  launchFilm: true,
} as unknown as CampaignPublication;
const video: CampaignPublication = { ...film, launchFilm: undefined };
const now = Date.parse("2035-01-02T08:00:00+00:00");
const row = (publication: CampaignPublication): Row =>
  ({ type: "draft", key: `ph/${id}`, campaignId: "ph", entry: { campaignId: "ph", campaignName: "Product Hunt launch", publication } });
const approvals = (publication: CampaignPublication, open = false) => render(createElement(ApprovalQueue, {
  groups: [{ id: "ph", name: "Product Hunt launch", skipped: 0, items: [publication] }],
  ...(open && { initial: { campaignId: "ph", publicationId: id } }) }));

test("a yes to the film has no deadline, and only the film's own yes sends it", () => {
  assert.equal(isLaunchFilm(film), true);
  assert.equal(isLaunchFilm(video), false);
  // The same video that isn't the launch film was due yesterday, so it waits for a new time.
  assert.notEqual(missedTime(video, now), null);
  assert.equal(scheduleExpired(video, now), true);
  assert.equal(missedTime(film, now), null);
  assert.equal(scheduleExpired(film, now), false);
  assert.equal(approvesOnCard(film, now), true, "its card sends the yes");
  assert.equal(approvesWithAll(film, now), false, "Approve all never answers for them");
  assert.equal(approvesWithAll({ ...video, scheduledAt: null }, now), true, "any other draft goes with the rest");
  // It goes out on their yes, so it stands with the drafts that do, however late the writer set it.
  const later = { ...film, scheduledAt: "2035-01-09T08:00:00+00:00" }, soon = { ...video, id: "soon", scheduledAt: "2035-01-02T09:00:00+00:00" };
  assert.deepEqual(queueRows([{ id: "ph", name: "Product Hunt launch", skipped: 0, items: [soon, later] }], []).drafts.map(({ key }) => key),
    [`ph/${id}`, "ph/soon"]);
});

test("a film YouTube keeps refusing comes back with what YouTube said, not with the question again", () => {
  const reason = "YouTube’s uploads for today are used up.";
  const back = { ...film, platformWait: { waits: 4, reason }, scheduledAt: "2035-01-03T08:00:00+00:00" };
  assert.equal(isLaunchFilm(back), false);
  assert.notEqual(approveLabel(back, now), "Yes, upload it");
  clock = now;
  try {
    const open = approvals(back, true);
    const review = open.slice(open.indexOf('role="dialog"'));
    assert.ok(!review.includes(filmQuestion) && review.includes(`Not posted yet. ${reason}`));
    assert.match(review, /Change time<\/button>[^]*?<\/svg>Skip<\/button>/, "with the time it names, and the ordinary answers");
  } finally {
    clock = null;
  }
  const card = widget("publication", { ...back, campaignId: "ph", campaignName: "Product Hunt launch" });
  assert.ok(!card.words().includes(filmQuestion) && card.words().includes(`Not posted yet. ${reason}`));
});

test("the mark reaches the Console's drafts and its calendar", async (t) => {
  const native = { id, revision: 1, approval: null, result: null, task_id: null, created_at: "t", updated_at: "t", status: "pending_approval",
    platform: "youtube", kind: "post", account: { id: "acct", name: "Demo" }, content: { text: "Hi" }, launch_film: true };
  const day = { campaign_id: "ph", campaign_name: "Launch", id, revision: 1, status: "pending_approval", kind: "post", platform: "youtube",
    task_id: null, account: null, title: null, excerpt: "Hi", media_count: 1, approval_source: null, url: null, error: null, schedule_version: 1,
    schedule_editable: true, created_at: "t", updated_at: "t", scheduled_at: null, calendar_at: null, calendar_basis: "unscheduled", launch_film: true };
  const directory = await mkdtemp(join(tmpdir(), "oma-film-")), socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  let answer: unknown;
  const server = createServer((_request, response) => { response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify(answer)); });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;
  const { loadPublicationCalendar, readCampaignPublication } = await import("../lib/server/agent-publications");
  for (const marked of [true, false]) {
    answer = { campaign_id: "ph", mode: "yolo", publications: [{ ...native, launch_film: marked || undefined }], next_cursor: null };
    assert.equal(isLaunchFilm(await readCampaignPublication("ph", id)), marked);
    answer = { start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [{ ...day, launch_film: marked || undefined }] };
    const { publications } = await loadPublicationCalendar({ start: "2035-01-01T00:00:00Z", end: "2035-01-20T00:00:00Z" });
    assert.equal(isLaunchFilm(publications[0]), marked);
  }
});

test("the film's words say what happens, and never that it is late", () => {
  assert.equal(approveLabel(film, now), "Yes, upload it");
  assert.equal(approvedLine(film, now), "Approved. OMA uploads it to YouTube in a few minutes, then adds it to your Product Hunt launch.");
  assert.equal(cardWhen(row(film), now), "Goes on YouTube when you say yes");
  assert.deepEqual(rowTimes(row(film), now), { short: "1 d", long: "drafted 1 day ago" });
  assert.equal(blockedLine(row({ ...film, needsConnection: { platform: "youtube", connect: "composio" } })), filmConnect);
  assert.equal(filmRefused(true), "OMA changes the film and asks you again.");
  assert.equal(filmRefused(false), "Your launch goes on without a film. You can put it back from History.");
  assert.deepEqual(skipChoices({ platform: "youtube", media: 1, film: true }).map(({ key }) => key), ["off_brand", "weak_facts", "too_salesy"]);
});

test("Approvals asks whether they like the film, on its card and in full", () => {
  clock = now;
  try {
    const board = card(approvals(film));
    assert.ok(board.includes(filmQuestion), "the card asks");
    assert.deepEqual(offers(board).slice(-2), ["No, change it", "Yes, upload it"]);
    assert.doesNotMatch(board, /aria-label="Delete"|aria-label="Edit"|>Approve<|Was due/);
    assert.ok(board.includes(filmWhen));

    const open = approvals(film, true);
    const review = open.slice(open.indexOf('role="dialog"'));
    assert.ok(review.includes(filmQuestion), "so does the open view");
    assert.deepEqual(offers(review.slice(review.indexOf("ap-dock"))), ["Yes, upload it", "Edit", "No, change it"]);
    assert.doesNotMatch(review, /ap-time|Post now|Pick a new time|Was due|Its release time has passed/, "no time to pick");

    // Any other video still has its own buttons, and still says it is late.
    const other = approvals(video, true);
    assert.ok(!other.includes(filmQuestion));
    assert.match(other, />Post now<\/button>/);
    assert.match(other, /<\/svg>Skip<\/button>/);
  } finally {
    clock = null;
  }
});

test("while YouTube isn't connected the film asks to connect it, and can still be refused", () => {
  clock = now;
  try {
    const waiting = { ...film, needsConnection: { platform: "youtube", connect: "composio" as const } };
    const board = card(approvals(waiting));
    assert.ok(board.includes(filmConnect));
    assert.deepEqual(offers(board).slice(-2), ["No, change it", "Connect"]);
    const open = approvals(waiting, true);
    const dock = open.slice(open.indexOf("ap-dock"));
    assert.ok(dock.includes(filmConnect));
    assert.deepEqual(offers(dock), ["Connect YouTube to approve", "Edit", "No, change it"]);
  } finally {
    clock = null;
  }
});

test("a no asks what to change, every time, or launches without a film", async () => {
  const draft = { id, revision: 1, platform: "youtube", media: 1, film: true };
  // Made again after an earlier no, it can be changed again: nothing says the idea is left out.
  for (const remade of [false, true]) {
    const html = renderToStaticMarkup(createElement(SkipReasons, { draft: { ...draft, remade }, busy: false, problem: "", onSkip() {} }));
    assert.deepEqual(offers(html), ["Off-brand", "Wrong or weak facts", "Too salesy", "Launch without a film", "Change it"]);
    assert.match(html, /placeholder="Such as: show the product sooner, and use calmer music\."/);
    assert.doesNotMatch(html, /Make a better one|leaves the idea out/);
  }

  const answers: Array<{ sent: string[][]; line: string }> = [];
  for (const answer of [{ why: [] as string[], note: "Show the product sooner.", remake: true }, { why: [], note: "", remake: false }]) {
    const sent: string[][] = [];
    let line = "";
    let running: Promise<unknown> = Promise.resolve();
    const { drawn } = withHooks({
      useState: (initial: unknown) => [initial === false ? true : initial, () => {}],
      useTransition: () => [false, (work: () => Promise<unknown>) => { running = work(); }],
    }, () => watching(() => renderToStaticMarkup(createElement(SkipDraft, { draft, onDone: (message: string) => { line = message; },
      send: async (form: FormData) => { sent.push(...[...form.entries()].map(([key, value]) => [key, String(value)])); return { message: "Skipped." }; } }))));
    const dialog = drawn.find(({ props }) => props.title === "What should change?");
    assert.equal(dialog?.props.description, "OMA changes the film and asks you again.");
    const body = drawn.find(({ type }) => type === SkipReasons);
    (body!.props.onSkip as (why: string[], note: string, remake: boolean) => void)(answer.why, answer.note, answer.remake);
    await running;
    answers.push({ sent, line });
  }
  assert.deepEqual(answers, [
    { sent: [["operation", "skip"], ["revision", "1"], ["note", "Show the product sooner."], ["remake", "true"]], line: filmRefused(true) },
    { sent: [["operation", "skip"], ["revision", "1"]], line: filmRefused(false) },
  ]);
});

/** Just enough of a page to run a chat-app widget: its elements, their words, clicks, and the messages it sends the chat. */
class PageNode {
  children: PageNode[] = []; attributes = new Map<string, string>(); listeners = new Map<string, (event: unknown) => void>();
  nodeType = 1; style = { setProperty: noop }; classList = { add: noop, remove: noop }; className = ""; id = ""; disabled = false; hidden = false;
  isConnected = true; scrollHeight = 0; clientHeight = 0; words = "";
  constructor(readonly tag: string, words = "") { this.words = words; }
  get firstChild() { return this.children[0]; }
  get lastChild() { return this.children.at(-1); }
  get textContent(): string { return this.words + this.children.map((child) => child.textContent).join(""); }
  set textContent(words: string) { this.children = []; this.words = words; }
  appendChild(child: PageNode) { this.children.push(child); return child; }
  removeChild(child: PageNode) { this.children.splice(this.children.indexOf(child), 1); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); if (name === "id") this.id = value; }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, listener: (event: unknown) => void) { this.listeners.set(type, listener); }
  closest() { return null; }
  querySelector() { return null; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
  focus() {}
  all(): PageNode[] { return [this, ...this.children.flatMap((child) => child.all())]; }
}

/** A widget as a chat app runs it, showing `data`. */
function widget(name: "publication" | "calendar", data: object) {
  const [config, ...scripts] = [...widgetHtml(name, { canWrite: true, consoleOrigin: "https://oma.example" })
    .matchAll(/<script(?: type="application\/json" id="oma-config")?>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
  const body = new PageNode("body"), settings = new PageNode("script", config);
  settings.id = "oma-config";
  body.appendChild(settings);
  const calls: Array<{ name: string; arguments: Record<string, unknown> }> = [], errors: unknown[] = [];
  let receive: (event: unknown) => void = noop;
  const parent = { postMessage: (message: { method?: string; params?: never }) => { if (message.method === "tools/call") calls.push(message.params!); } };
  const document = {
    body, documentElement: new PageNode("html"), activeElement: body, addEventListener: noop,
    createElement: (tag: string) => new PageNode(tag), createElementNS: (_: string, tag: string) => new PageNode(tag),
    createTextNode: (words: string) => new PageNode("#text", words),
    getElementById: (key: string) => body.all().find((node) => node.id === key) ?? null, querySelector: () => null,
    querySelectorAll: () => body.all().filter((node) => node.tag === "button" && node.attributes.has("data-busy")),
  };
  const window = { parent, document, console: true, innerWidth: 900, addEventListener: (type: string, listener: (event: unknown) => void) => {
    if (type === "message") receive = listener;
  } };
  const page = createContext({ window, document, URL, setTimeout: noop, console: { error: (error: unknown) => errors.push(error) } });
  for (const script of scripts) runInContext(script, page);
  receive({ source: parent, data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { structuredContent: data } } });
  assert.deepEqual(errors, []);
  const buttons = () => body.all().filter(({ tag }) => tag === "button");
  return {
    words: () => body.children.slice(1).map((node) => node.textContent).join(" "),
    buttons: () => buttons().map((node) => node.textContent.trim()).filter(Boolean),
    click: (label: string) => {
      buttons().find((node) => node.textContent.trim() === label)!.listeners.get("click")!({ target: body, preventDefault: noop });
      assert.deepEqual(errors, []);
    },
    type: (words: string) => body.all().find(({ tag }) => tag === "textarea")!.listeners.get("input")!({ target: { value: words } }),
    calls,
  };
}

test("a chat app's cards ask the same, and send the same answers", () => {
  const listed = { ...film, campaignId: "ph", campaignName: "Product Hunt launch", scheduledAt: "2025-01-01T08:00:00+00:00" };
  const ids = { campaign_id: "ph", publication_id: id, revision: 1 };
  const queue = () => widget("publication", { toApprove: [{ type: "draft", publication: listed }], needsYou: [], campaigns: [] });

  const board = queue();
  assert.ok(board.words().includes(filmQuestion) && board.words().includes(filmWhen));
  assert.doesNotMatch(board.words(), /Was due/);
  assert.ok(!board.buttons().includes("Edit") && !board.buttons().includes("Approve"));
  board.click("Yes, upload it");
  assert.deepEqual(JSON.parse(JSON.stringify(board.calls)), [{ name: "approve_publication", arguments: { ...ids, schedule_version: 1 } }]);

  const refused = queue();
  refused.click("No, change it");
  assert.ok(refused.words().includes("What should change?"));
  assert.doesNotMatch(refused.words(), /Make a better one|Goes out|Change time/);
  refused.type("Show the product sooner.");
  refused.click("Change it");
  assert.deepEqual(JSON.parse(JSON.stringify(refused.calls)),
    [{ name: "skip_publication", arguments: { ...ids, why: [], note: "Show the product sooner.", remake: true } }]);

  const none = widget("publication", listed);
  assert.ok(none.words().includes(filmQuestion));
  none.click("No, change it");
  none.click("Launch without a film");
  assert.deepEqual(JSON.parse(JSON.stringify(none.calls)), [{ name: "skip_publication", arguments: { ...ids, why: [] } }]);

  // Any other late video keeps its own words.
  const plainCard = widget("publication", { ...listed, launchFilm: undefined });
  assert.ok(!plainCard.words().includes(filmQuestion));
  assert.match(plainCard.words(), /Was due/);
  assert.ok(plainCard.buttons().includes("Skip"));

  const at = "2035-01-03T08:00:00+00:00";
  const week = widget("calendar", { start: "2035-01-01T00:00:00+00:00", end: "2035-01-08T00:00:00+00:00", planned: [], publications: [
    { ...listed, title: "Presenton", excerpt: "Slides", mediaCount: 1, account: "", scheduledAt: at, at, basis: "scheduled" }] });
  const openCard = week.buttons().find((label) => label.includes("Presenton"))!;
  week.click(openCard);
  assert.ok(week.words().includes(filmQuestion) && week.words().includes(filmWhen));
  assert.ok(week.buttons().includes("Watch it and answer") && !week.buttons().includes("Save changes"));
});

test("the chat, the calendar and the editor ask the same", () => {
  clock = now;
  try {
    const session = { brand: "Presenton", confirmed: true, phase: "launching", finished: false, started: false,
      setup: { steps: [], running: false, problem: "" }, campaigns: [{ id: "ph", name: "Product Hunt launch", state: "ready", revision: "r",
        mode: "yolo", replies: "approve", tools: [] }], draft: { campaignId: "ph", item: film }, waiting: 1, approved: null,
      rules: { saved: false }, apps: { telegram: false, slack: false, whatsapp: false, discord: false }, tips: [], today: [] } as unknown as FirstSessionState;
    const actions = { saveRules: async () => ({}), closeTip: async () => {}, changeRun: async () => ({}), updatePublication: async () => ({}) };
    const chat = (state: FirstSessionState) => render(createElement(ChatBlockContext.Provider, { value: { session: state, actions, refresh: noop } as never },
      createElement(DraftPreview, { campaignId: "ph", publicationId: id })));
    const asked = chat(session);
    assert.ok(asked.includes(filmQuestion) && asked.includes(filmWhen));
    assert.deepEqual(offers(asked).slice(-2), ["No, change it", "Yes, upload it"]);
    assert.match(asked, /name="operation" value="approve"/, "a late yes is still a plain yes");
    assert.doesNotMatch(asked, /It was due|Ask for changes/);
    const said = chat({ ...session, draft: null, approved: { id, campaignId: "ph", title: "Presenton", platform: "youtube", at: film.scheduledAt!,
      status: "approved", sentAt: null, by: "person", film: true } });
    assert.ok(said.includes(filmApproved));

    const item = { campaignId: "ph", campaignName: "Product Hunt launch", id, revision: 1, status: "pending_approval", kind: "post",
      platform: "youtube", account: "", title: "Presenton", excerpt: "Slides", mediaCount: 1, approvalSource: null, error: "",
      scheduledAt: film.scheduledAt, scheduleVersion: 1, scheduleEditable: true, at: film.scheduledAt, basis: "scheduled", launchFilm: true,
    } as unknown as CalendarPublication;
    const formats = {
      time: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
      weekday: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }),
      monthDay: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
      full: new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }),
    };
    const popover = render(createElement(CalendarPopover, { item, zone: "UTC", formats, anchor: null, onClose: noop }));
    assert.ok(popover.includes(filmQuestion) && popover.includes(filmWhen));
    assert.ok(offers(popover).includes("Watch it and answer") && offers(popover).includes("No, change it"));
    assert.doesNotMatch(popover, /Save changes|type="datetime-local"/, "no time to change");

    const editor = render(createElement(DraftEditor, { item: film, campaign: { id: "ph", name: "Product Hunt launch" }, from: "approvals" } as never));
    assert.match(editor, /class="de-approve"[^>]*>Yes, upload it<\/button>/);
  } finally {
    clock = null;
  }
});
