/** Verifies Approvals: what waits on the reviewer up front, drafts drawn as their platforms show them, and a draft's own editor. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  approveLabel, approvedLine, approvesOnCard, boardTabs, cardWhen, headLine, heldOnReviewer, missedTimeLine, openRow, plainWords, queueRows,
  replyItems, rowSummary, rowTimes, sameTimeAhead, taskKey, type Row,
} from "../app/(console)/(workspace)/approvals/queue";
import { AskOmaContext, StartChatContext } from "../components/ask-oma";
import { fileAsk } from "../lib/block-questions";
import { missedTime } from "../lib/campaign-overview";
import { draftEditorPath } from "../lib/console-links";
import { draftAboutPrefix, draftThreadId } from "../lib/draft-chat";
import { draftHeadline, shapeLabel } from "../lib/draft-identity";
import type { CampaignPublication } from "../lib/server/agent-publications";
import type { BlockedTask } from "../lib/server/blocked-tasks";
import type { TaskPreview } from "../lib/server/task-previews";

// The pages' server actions need a request, and these tests render without one.
const require = createRequire(import.meta.url);
// The reader's clock: null as on the server, unless a test sets the minute it reads the page at.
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
const { PublicationBlocker } = require("../app/(console)/(workspace)/approvals/blockers.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/blockers");
const { ApprovalQueue } = require("../app/(console)/(workspace)/approvals/approval-queue.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/approval-queue");
const { DraftEditor } = require("../components/draft-editor.tsx") as typeof import("../components/draft-editor");
const { CampaignOverviewPanel } = require("../components/campaign-overview.tsx") as typeof import("../components/campaign-overview");
const { videoShape } = require("../components/native/parts.tsx") as typeof import("../components/native/parts");
const { hiddenParts, kitText, previewTexts } = require("../app/(console)/(workspace)/approvals/task-previews.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/task-previews");
const { askHeading } = require("../app/(console)/(workspace)/approvals/task-answer.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/task-answer");
const { cutsOnCard } = require("../components/post-shell.tsx") as typeof import("../components/post-shell");
const { PublicationReview } = require("../components/reply-review.tsx") as typeof import("../components/reply-review");
const { longWords, taskLink } = require("../app/(console)/(workspace)/approvals/task-panel.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/task-panel");

/** The panes refresh the page after an action, so they render inside the app router. */
function render(element: ReactElement) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, element));
}

type Target = NonNullable<CampaignPublication["target"]>;
const target = (fields: Partial<Target>): Target => ({
  providerId: "1", url: "", text: "", author: "", authorName: "", handle: "", avatar: "", title: "", community: "", postedAt: null,
  stats: {}, parent: null, ...fields,
});

function publication(id: string, status: CampaignPublication["status"], text: string, extra: Partial<CampaignPublication> = {}): CampaignPublication {
  return {
    id, revision: 2, status, platform: "linkedin", kind: "post", awaitingPublisher: false, createdAt: "2035-01-01T08:00:00+00:00",
    account: { id: "acct-1", displayName: "Presenton", handle: "presentonai", avatar: "" }, accountChoice: null, accountOptions: [],
    content: { text, media: [] }, target: null, approval: null, result: null, answers: null, rationale: "", checks: [], author: "",
    scheduledAt: null, scheduleVersion: 0, scheduleEditable: false, scheduledHold: false, canPostNow: false, ...extra,
  };
}

const xReply = publication("x1", "pending_approval", "Self-hosting guide: https://presenton.ai/docs/self-host/a-very-long-path", {
  platform: "x", kind: "reply", answers: "post", author: "launch__responder",
  rationale: "Dana asked for exactly this, so naming Presenton fits.", checks: ["Says it’s our account"],
  target: target({ url: "https://x.com/dana_ships/status/9", text: "is there an AI slide generator?", handle: "dana_ships", authorName: "Dana",
    postedAt: "2035-01-01T03:00:00+00:00" }),
});
const redditReply = publication("r1", "pending_approval", "Depends how much AI you want in the loop.", {
  platform: "reddit", kind: "reply", createdAt: "2035-01-01T07:30:00+00:00",
  target: target({ url: "https://www.reddit.com/r/selfhosted/comments/abc/x/", text: "Self-hosted alternative to Gamma?", author: "kdelta",
    community: "r/selfhosted" }),
});
const failedPost = publication("f1", "failed", "Our launch is live", { platform: "x", createdAt: "2035-01-01T07:00:00+00:00",
  deliveryIssue: { error: "X refused the post: it repeats an earlier one.", nextStep: "revise" } });
const blockedTask = (id: string, createdAt: string, options: string[]): BlockedTask => ({
  board: "campaign-launch", boardName: "Launch week", id, title: `Pick a logo for ${id}`, assignee: "launch__writer",
  summary: "Which logo should the launch post use?", stopped: false, reason: "Which logo should the launch post use?",
  createdAt: Date.parse(createdAt) / 1000, comments: [], commentsOmitted: 0,
  campaign: { id: "launch", name: "Product Launch" }, block: { event: 4, options },
});

test("an open card has a chat icon where the page has a chat, and leaves the chat free once it is about the card", () => {
  const blocked = { items: [blockedTask("t9", "2035-01-01T06:00:00+00:00", ["Blue", "Red"])], more: 0 };
  const groups = [{ id: "launch", name: "Product Launch", skipped: 0, items: [xReply, publication("p1", "pending_approval", "Our launch is live")] }];
  const card = (props: Partial<Parameters<typeof ApprovalQueue>[0]>, chat = true) => render(createElement(StartChatContext.Provider,
    { value: chat ? () => {} : null }, createElement(ApprovalQueue, { groups, blocked, ...props }))).match(/<aside[^]*<\/aside>/)?.[0] ?? "";
  const task = { focusTask: "campaign-launch/t9" };
  for (const opened of [task, ...["x1", "p1"].map((publicationId) => ({ initial: { campaignId: "launch", publicationId } }))]) {
    assert.match(card(opened), /aria-label="Ask OMA about this"/);
    assert.doesNotMatch(card(opened, false), /Ask OMA about this/);
  }
  assert.match(card(task), /aria-modal="true"/);
  assert.match(card({ ...task, chat: true }), /data-beside="true" role="dialog" aria-modal="false"/);
});

test("a blocked task's card reads its words as its review does, offers the files it hands over, and takes uploads it asks for", () => {
  const task: BlockedTask = {
    ...blockedTask("t6", "2035-01-01T06:00:00+00:00", []), title: "Add the launch screenshots",
    summary: "Both posts need their media.\n\n1. Open [the post](https://example.com/p/1) — click **Unapprove**.\n2. Upload two screenshots of the dashboard.",
    block: { event: 7, options: [], questions: fileAsk },
    previews: [{ campaign: "launch", name: "launch-kit", title: "Launch kit", version: 2, open: "/previews/launch/launch-kit?version=2",
      pictures: [{ name: "hero.png", url: "/api/previews/launch/launch-kit/2/hero.png" }],
      files: [{ name: "film.mp4", url: "/api/previews/launch/launch-kit/2/film.mp4" }] }],
  };
  const board = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [task], more: 0 } }));
  const card = board.match(/<article class="apx-card"[^]*?<\/article>/)?.[0] ?? "";
  assert.match(card, /<div class="apx-brief"><div class="doc-prose"><p>Both posts need their media\.<\/p>/,
    "the agent's Markdown as plain text under the title, not a boxed note: short words aren't clipped");
  assert.doesNotMatch(card, /#fdeeee|data-tone="red"|data-clip/, "nothing red");
  assert.match(card, /<a href="https:\/\/example\.com\/p\/1"[^>]*>the post<\/a>/);
  assert.match(card, /<strong>Unapprove<\/strong>/);
  assert.doesNotMatch(card, /\*\*|\]\(/, "no raw Markdown left");
  assert.match(card, /<button type="button" class="apx-need-row"><svg[^]*?<\/svg><span>2 files<\/span>/, "one row says what else the open view holds");
  assert.doesNotMatch(card, /apx-files|download="/, "no downloads on the card: they're in its open view");
  assert.match(card, /<form class="bqf" id="([^"]+)" data-compact="">[^]*?The files it asks for[^]*?Add files[^]*?<\/form>[^]*<footer class="apx-foot">[^]*?>Skip<\/button><button type="submit" form="\1" class="apx-ink">Send answers<\/button>/,
    "an upload box right on the card, sent from the card's foot");
  assert.doesNotMatch(card, />(Answer|Open)<\/button>/, "the answer box is the action: no button opens a sheet to answer in");
});

test("a task's card shows the start of long words and one row for its files, and its open view holds them all", () => {
  const kit: TaskPreview = { campaign: "launch", name: "product-hunt-profile", title: "Product Hunt profile", version: 1,
    open: "/previews/launch/product-hunt-profile?version=1", files: [],
    pictures: ["slide-01.png", "slide-02.png", "thumbnail.png"].map((name) => ({ name, url: `/api/previews/launch/product-hunt-profile/1/${name}` })),
    kit: [{ platform: "product-hunt", account: "useadlume", where: "Your profile → Edit", url: "https://www.producthunt.com/@useadlume",
      fields: [{ label: "Headline", value: "Building Adlume" }, { label: "About", value: "I build Adlume, & more." }],
      avatar: { name: "logo-512.png", url: "/api/previews/launch/product-hunt-profile/1/logo-512.png" } }] };
  assert.equal(kitText(kit), "Profile kit\n\nProduct Hunt · useadlume\n\nYour profile → Edit\n\nhttps://www.producthunt.com/@useadlume"
    + "\n\nHeadline:\nBuilding Adlume\n\nAbout:\nI build Adlume, & more.\n");
  const [text] = previewTexts([kit]);
  assert.equal(text.name, "product-hunt-profile.txt");
  assert.equal(decodeURIComponent(text.url.replace("data:text/plain;charset=utf-8,", "")), kitText(kit));

  const long = "Set up your Product Hunt profile with the images in the kit, then reply here so OMA closes this card.\n\n"
    + "1. Open your profile.\n2. Upload the logo.\n3. Paste the headline.\n4. Paste the about text.";
  assert.equal(longWords(long), true);
  assert.equal(longWords("Which logo should the launch post use?"), false);
  const task: BlockedTask = { ...blockedTask("t7", "2035-01-01T06:00:00+00:00", []), title: "Set up your Product Hunt profile",
    summary: long, previews: [kit] };
  assert.deepEqual(hiddenParts(task), ["Profile kit", "4 files"]);
  const board = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [task], more: 0 } }));
  const card = board.match(/<article class="apx-card"[^]*?<\/article>/)?.[0] ?? "";
  assert.match(card, /class="apx-brief" data-clip="true"/, "long words fade out on the card");
  assert.match(card, /<button type="button" class="apx-need-row"><svg[^]*?<\/svg><span>Profile kit · 4 files<\/span>/);
  assert.doesNotMatch(card, />See more</, "the row opens the same view, so there is no second way to it");
  assert.doesNotMatch(card, /download="|apx-files/, "the card says what's there; the files download in its open view");
  // A step the person does themselves ends "reply here": "Done" is there to pick, and Skip is in the foot.
  assert.match(card, /<p class="apx-need-tag"><i aria-hidden="true"><\/i>OMA needs you<\/p>/);
  assert.match(card, /aria-label="Answers to pick"><button type="button" class="apx-choice" aria-pressed="false">Done<\/button><\/div>/);
  assert.match(card, /<button type="button" class="apx-soft">Skip<\/button><button type="submit" form="[^"]+" class="apx-ink" disabled="">Send answer<\/button>/);
  assert.match(card, /placeholder="Or type your own answer…"/);

  // Opened, it holds the whole kit: the profile with each part to copy, each picture to download, and its words as a text file.
  const open = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [task], more: 0 }, focusTask: "campaign-launch/t7" }));
  const view = open.match(/<aside[^]*<\/aside>/)?.[0] ?? "";
  assert.match(view, /class="pk pk-ph"[^]*Building Adlume[^]*I build Adlume, &amp; more\./);
  assert.deepEqual([...view.matchAll(/aria-label="Copy ([^"]+)"/g)].map(([, part]) => part), ["headline", "about"]);
  assert.match(view, /download="product-hunt-profile\.txt"><svg[^]*?<\/svg>Download text<\/a>/);
  assert.match(view, /aria-label="Download the profile photo"[^]*download="slide-01\.png"[^]*download="thumbnail\.png"/);
  assert.match(view, /aria-label="Quick replies"[^]*>Done<\/button>/, "the same quick replies in the open view");
});

test("a card is cut only when its post hides more than a little, and opens in full from its icon", () => {
  assert.equal(cutsOnCard(481), false);
  assert.equal(cutsOnCard(521), false, "40 pixels aren't worth hiding: it is shown whole");
  assert.equal(cutsOnCard(522), true);
  assert.equal(cutsOnCard(470, 423), true, "a card with a note under its post has less room for the post");

  const post = publication("w1", "pending_approval", "One good jacket.", { platform: "x", rationale: "It answers what buyers ask most." });
  const card = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Launch", skipped: 0, items: [post] }] }))
    .match(/<article class="apx-card"[^]*<\/footer>/)?.[0] ?? "";
  assert.match(card, /<header class="apx-meta">[^]*?<button type="button" class="apx-expand" aria-label="Open in full"[^]*?<\/header>/);
  assert.match(card, /^<article class="apx-card" data-state="approval"[^>]*aria-label="X · [^"]*Needs approval"/, "its state is in its label");
  assert.doesNotMatch(card, /apx-status|It answers what buyers ask most/, "no chip for what the whole page is for, and why OMA wrote it is in the open view");
  assert.match(card, /<button type="button" class="apx-icon" aria-label="Delete" title="Delete">[^]*?<a class="apx-icon" aria-label="Edit" title="Edit"[^]*?>Approve<\/button>/,
    "Delete and Edit are icons with their words as labels");
});

test("a task's box says whether OMA needs an answer or a hand, and links the one page it is about", () => {
  const ask = (options: string[], extra: Partial<BlockedTask> = {}) => ({ ...blockedTask("t9", "2035-01-01T06:00:00+00:00", options), ...extra });
  const html = (task: BlockedTask) => render(createElement(ApprovalQueue, { groups: [], blocked: { items: [task], more: 0 } })).match(/<article class="apx-card"[^]*<\/footer>/)?.[0] ?? "";
  assert.equal(askHeading(ask(["Missa", "Someone else"])), "OMA needs an answer");
  assert.equal(askHeading(ask(["Done", "I don't want this"])), "OMA needs you", "answers in their own voice are about a step of theirs");
  assert.equal(askHeading(ask([], { summary: "Add the badge, then reply here." })), "OMA needs you");
  assert.equal(askHeading(ask([], { stopped: true })), "OMA paused this");

  assert.match(html(ask(["Missa", "Someone else"])), />Skip<\/button><button type="submit"/, "a question can be skipped");
  assert.doesNotMatch(html(ask(["Done", "I don't want this"])), />Skip<\/button>/, "a step has its own way out");
  assert.doesNotMatch(html(ask(["Use /pricing", "Skip the comparison"])), />Skip<\/button>/, "and so has a question that offers one");

  const pull = "https://github.com/acme/site/pull/15";
  assert.equal(taskLink({ summary: "Review it and merge it.", details: `Merge ${pull}.` })?.href, pull, "without the full stop after it");
  assert.equal(taskLink({ summary: `See ${pull} and https://acme.com/a` }), null, "two pages: neither is the one it is about");
  assert.equal(taskLink({ summary: "See https://oma.example/previews/launch/kit?version=1" }), null, "OMA's own previews show in the open view");
  assert.match(html(ask([], { summary: `Merge ${pull}` })), /<a class="apx-need-row" href="https:\/\/github\.com\/acme\/site\/pull\/15"[^]*?<span>Open on GitHub<\/span>/);
  assert.match(html(ask([], { summary: "See https://github.com/acme/site/issues/4" })), /<span>github\.com\/acme\/site\/issues\/4<\/span>/, "any other page by its address");

  const step = { ...ask([]), browserStep: { reason: "Solve the check.", url: "https://acme.com", askedAt: "2035-01-01T06:00:00+00:00" } } as unknown as BlockedTask;
  assert.match(html(step), />Open browser<\/button>/, "a step in the publisher's browser opens it");
  assert.doesNotMatch(html(step), /apx-say|Send answer/, "rather than asking for words");
});

test("a post is in the same state, with the same buttons, on its campaign's page as in Approvals", () => {
  const form = { platform: "g2", kind: "directory-listing" } as const;
  const kinds: [string, CampaignPublication["status"], Partial<CampaignPublication>, string, string[]][] = [
    ["a post to approve", "pending_approval", {}, "approval", ["Delete", "Edit", "Approve"]],
    ["a listing to approve", "pending_approval", form, "approval", ["Delete", "Edit", "Approve"]],
    ["a launch to approve", "pending_approval", { platform: "product-hunt", kind: "product-launch" }, "approval", ["Delete", "Edit", "Approve"]],
    ["a pull request to approve", "pending_approval", { platform: "github", kind: "pull-request" }, "approval", ["Delete", "Edit", "Approve"]],
    ["an approved post the owner publishes", "approved", { delivery: "person" }, "ready", ["Post it"]],
    ["a post whose platform isn't connected", "pending_approval", { needsConnection: { platform: "linkedin", connect: "composio" } }, "blocked", ["Skip", "Connect"]],
    ["a post that failed", "failed", { deliveryIssue: { error: "LinkedIn refused it.", nextStep: null } }, "blocked", ["See what happened"]],
    ["a listing that needs a password", "failed", { ...form, needsPassword: { message: "It was refused." } }, "blocked", ["Add password"]],
  ];
  const card = (html: string) => {
    const [, state, foot] = html.match(/<article class="apx-card" data-state="(\w+)"[^]*?<footer class="apx-foot">([^]*?)<\/footer>/) ?? [];
    return [state, [...(foot ?? "").matchAll(/<(?:button|a)\b([^>]*)>(?:<svg[^]*?<\/svg>)?([^<]*)/g)]
      .map(([, attributes, words]) => words || attributes.match(/aria-label="([^"]+)"/)?.[1])];
  };
  for (const [what, status, extra, state, buttons] of kinds) {
    const item = publication("k1", status, "One good jacket.", extra);
    assert.deepEqual(card(render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Launch", skipped: 0, items: [item] }] }))), [state, buttons],
      `${what} in Approvals`);
    assert.deepEqual(card(render(createElement(CampaignOverviewPanel, { campaignId: "launch", campaignName: "Launch", publications: [item], missingTools: [],
      agents: {}, update: async () => ({}), blockers: { items: [], more: 0 }, running: false }))), [state, buttons], `${what} on its campaign's page`);
  }
});

test("opened in the chat, what needs the reviewer is marked like its card, and a draft that waits for an OK is not", () => {
  const review = (item: CampaignPublication) => render(createElement(PublicationReview, { campaign: "launch", campaignName: "Launch", item, onDone: () => {} }));
  assert.match(review(failedPost), /<section class="ap-d rb-review" data-state="blocked" aria-label="Needs you">/, "the dashed edge goes by this state");
  assert.match(review(publication("p1", "pending_approval", "One good jacket.")), /<section class="ap-d rb-review" aria-label="Waiting for your OK">/);
});

test("puts blockers on the board as warm cards, oldest first, and answers a task with the answers its agent offered", () => {
  const groups = [{ id: "launch", name: "Product Launch", skipped: 0, items: [xReply, failedPost, publication("p0", "published", "Already live")] }];
  const blocked = { items: [blockedTask("t1", "2035-01-01T06:00:00+00:00", ["Use the blue logo", "Use the green logo"])], more: 0 };
  const board = render(createElement(ApprovalQueue, { groups, blocked }));
  assert.match(board, /<h1><svg[^]*?<\/svg>Approvals<\/h1><p>Posts and replies OMA drafted\. Nothing goes out until you say so\.<\/p>/);
  assert.match(board, /aria-selected="true">Posts<em>2<\/em><\/button><button[^>]*aria-selected="false">Replies<em>1<\/em>/,
    "the reply waits on its own tab");
  assert.match(board, />All<em>2<\/em><\/button>[^]*>Needs approval<em>0<\/em><\/button>[^]*>Waiting for you<em>2<\/em><\/button>/);
  assert.doesNotMatch(board, /Already live/, "what went out waits on nobody");
  assert.equal(board.match(/class="apx-card" data-state="blocked"/g)?.length, 2, "each waits on the reviewer");
  assert.equal(board.match(/<span class="apx-status" data-state="blocked"><i aria-hidden="true"><\/i>Needs you<\/span>/g)?.length, 2,
    "said calmly: it needs you, nothing is broken");
  assert.match(board, /Pick a logo for t1[^]*X refused the post: it repeats an earlier one\./, "oldest first: the task stopped before the post failed");
  assert.match(board, /<button type="button" class="apx-ink">See what happened<\/button>/, "each card's button names what fixes it");
  assert.doesNotMatch(board, />Answer<\/button>/, "a task answered on its card has no button that opens a sheet to answer in");
  assert.doesNotMatch(board, /role="dialog"/, "nothing opens until the reviewer picks it");
  // The card takes the answer itself: the offered answers as buttons, then a field for the person's own.
  assert.match(board, new RegExp(/<div class="apx-answer"><div class="apx-choices" role="group" aria-label="Answers to pick">/.source
    + /<button type="button" class="apx-choice" aria-pressed="false">Use the blue logo<\/button><button type="button" class="apx-choice" aria-pressed="false">Use the green logo<\/button>/.source));
  assert.match(board, /<form id="([^"]+)">[^]*?class="apx-say"[^>]*placeholder="Or type your own answer…"[^]*?<button type="submit" form="\1" class="apx-ink" disabled="">Send answer<\/button>/,
    "Send answer waits until there is one");
  const open = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [blockedTask("t4", "2035-01-01T06:00:00+00:00", [])] } }));
  assert.match(open, /placeholder="Type your answer…"[^]*?<button type="button" class="apx-soft">Skip<\/button>/,
    "a question with no answers offered gets a field, and a way to carry on without one");
  assert.doesNotMatch(open, />Done<\/button>/, "Done only where the task asks the person to do something and reply");

  // The task opened from its link: its question, and each answer as a card to choose.
  const html = render(createElement(ApprovalQueue, { groups, blocked, focusTask: "campaign-launch/t1" }));
  assert.match(html, /<aside tabindex="-1" class="apx-drawer" role="dialog"/);
  assert.match(html, /<h2 class="q-h">Pick a logo for t1<\/h2><div class="ap-waiting"><b>WAITING ON YOU<\/b><div class="doc-prose q-p"><p>Which logo should the launch post use\?<\/p><\/div><\/div>/);
  assert.match(html, /role="group" aria-label="Answers the agent offered">[^]*?<strong>Use the blue logo<\/strong><em>Choose this →<\/em>[^]*?<strong>Use the green logo<\/strong>/);
  assert.match(html, /placeholder="Or tell Writer something else"/, "or the person's own instructions");
  assert.match(html, /<div class="ap-dh"><svg[^]*?<\/svg><strong>Needs you<\/strong><span class="cp">Product Launch<\/span>/,
    "a task's head says its state and campaign, not its agent");
  assert.match(html, /<div class="ap-by">[^]*?<b>Writer<\/b>/, "the agent is named once, on the line below");
  assert.doesNotMatch(html, />(Continue|Unblock)</, "a task carries on only with an answer");
  assert.doesNotMatch(html, /href="\/tasks|Open the task/, "Tasks has no page of its own");

  // A post the platform refused: what happened, the post itself, and a word to the team lead.
  const failed = render(createElement(ApprovalQueue, { groups, blocked, initial: { campaignId: "launch", publicationId: "f1" } }));
  assert.match(failed, /<h2 class="q-h">The post for [^<]+ didn’t go out<\/h2><div class="ap-waiting"><b>WAITING ON YOU<\/b><p class="q-p">X refused the post: it repeats an earlier one\. The platform refused the words or the media, so it needs a new version\.<\/p>/);
  assert.match(failed, /aria-label="Preview on X"/);
  assert.match(failed, /placeholder="Tell the team lead what to do with it"/);
  assert.match(failed, /Platform said: X refused the post/);

  // A task OMA paused after its run was cut short: plain words on the card, the worker's output only in the details.
  const output = "pid 29627 exited with code 130 [owner admission settled interrupted] Worker's last output: 'Session: local-8dbd573ac697'";
  const paused = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [{ ...blockedTask("t9", "2035-01-01T06:00:00+00:00", []),
    board: "maintenance", boardName: "Maintenance", title: "OMA incident: tunnel", assignee: "maintenance", campaign: undefined, stopped: true,
    summary: "Its run was stopped before it finished, for example by a restart, so OMA paused the task.", reason: output }] } , focusTask: "maintenance/t9" }));
  assert.match(paused, /<span class="apx-where"><\/span><span class="apx-status" data-state="blocked"><i aria-hidden="true"><\/i>Paused<\/span>/,
    "a board named as its agent isn't named twice");
  assert.match(paused, /<div class="ap-dh"><svg[^]*?<\/svg><strong>Paused by OMA<\/strong><span class="pg">/);
  assert.match(paused, /<div class="ap-by">[^]*?<b>Maintenance<\/b>/);
  assert.equal(paused.match(/>Maintenance</g)?.length, 2, "the agent's name shows once on the card and once in its review");
  assert.match(paused, /<h2 class="q-h">OMA incident: tunnel<\/h2><div class="ap-waiting"><b>WHY IT STOPPED<\/b><div class="doc-prose q-p"><p>Its run was stopped before it finished, for example by a restart, so OMA paused the task\.<\/p><\/div>/);
  assert.match(paused, /<svg[^]*?<\/svg>Try again<\/button><button type="button" class="cb wh q-cush">Close task<\/button>/);
  assert.match(paused, /placeholder="Or tell Maintenance what to do differently"/);
  assert.equal(paused.split("pid 29627").length, 2, "the worker's output shows once");
  assert.match(paused, /<pre>[^<]*Last error:\npid 29627 exited with code 130/, "and only in the technical details");

  const more = render(createElement(ApprovalQueue, { groups: [], blocked: { ...blocked, more: 2 } }));
  assert.match(more, />Waiting for you<em>3<\/em><\/button>/);
  assert.match(more, /2 more tasks need you\. Answer these first and the rest show up here\./);

  // Clicking a card opens it in full over the board; a card has no button that hands it to the chat.
  const withChat = render(createElement(AskOmaContext.Provider, { value: () => undefined }, createElement(ApprovalQueue, { groups, blocked })));
  assert.doesNotMatch(withChat, /apx-ask|Ask OMA about this/, "no chat button on the cards, even beside a chat");
  const opened = render(createElement(ApprovalQueue, { groups, blocked, focusTask: "campaign-launch/t1" }));
  assert.match(opened, /<div class="apx-scrim" aria-hidden="true"><\/div><aside tabindex="-1" class="apx-drawer" role="dialog" aria-modal="true"/,
    "the open item sits over the board on a scrim that closes it");
});

test("a task that waits for tools to be connected sends the person to the campaign's Tools, and closes by itself", () => {
  const waiting = (tools: { id: string; name: string }[]): BlockedTask => ({
    ...blockedTask("t3", "2035-01-01T06:00:00+00:00", []), title: "Connect the YouTube channel",
    summary: "Connect YouTube so the approved films can go to the channel.", block: { event: 5, options: [], tools },
  });
  const one = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [waiting([{ id: "youtube", name: "YouTube" }])] },
    focusTask: "campaign-launch/t3" }));
  assert.match(one, /<a class="apx-ink" href="\/campaigns\/launch\?view=tools&amp;connect=youtube">Connect<\/a>/,
    "the card's button goes straight to the campaign's Tools");
  // The link names the tools, so Tools can offer one the campaign doesn't have yet.
  assert.match(one, /<a class="cb pri q-cush" href="\/campaigns\/launch\?view=tools&amp;connect=youtube">[^]*?<\/svg>Connect YouTube<\/a>/);
  assert.match(one, /This closes by itself once YouTube is connected\./);
  assert.match(one, /placeholder="Or tell [^"]+ something else"/, "connecting is the answer; a note is only an extra");

  const two = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [waiting([
    { id: "youtube", name: "YouTube" }, { id: "github", name: "GitHub" }])] }, focusTask: "campaign-launch/t3" }));
  assert.match(two, /Connect YouTube and GitHub<\/a>/);
  assert.match(two, /once YouTube and GitHub are connected\./);

  // A task that isn't a campaign's has no Tools to send the person to.
  const loose = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [
    { ...waiting([{ id: "youtube", name: "YouTube" }]), campaign: undefined }] }, focusTask: "campaign-launch/t3" }));
  assert.match(loose, /<h2 class="q-h">Connect the YouTube channel<\/h2>/);
  assert.doesNotMatch(loose, /Connect YouTube<\/a>|closes by itself/);
});

test("draws a blocked task's Markdown as links, bold and numbered steps, not as raw syntax", () => {
  const summary = "Verify the Journal in [Search Console](https://search.google.com/search-console) so OMA can read its reporting.";
  const details = "Open the **Journal property in Search Console**, then:\n\n1. Choose **Verify ownership → HTML tag**.\n2. Copy the tag.\n3. Paste it below.";
  const task = { ...blockedTask("t2", "2035-01-01T06:00:00+00:00", []), title: "Verify the Journal in Google Search Console",
    summary, reason: details, details };
  const html = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [task], more: 0 }, focusTask: "campaign-launch/t2" }));
  assert.match(html, /<div class="doc-prose q-p"><p>Verify the Journal in <a href="https:\/\/search\.google\.com\/search-console" target="_blank" rel="noopener noreferrer nofollow">Search Console<\/a>/,
    "a link opens safely in a new tab");
  assert.match(html, /<div class="doc-prose q-details"><p class="doc-lead-in">Open the <strong>Journal property in Search Console<\/strong>, then:<\/p><ol class="doc-steps" start="1">(?:<li><div>[^]*?<\/div><\/li>){3}<\/ol><\/div>/,
    "numbered steps are a list, one step per item");
  assert.match(html, /<li><div>Choose <strong>Verify ownership → HTML tag<\/strong>\.<\/div><\/li>/);
  assert.doesNotMatch(html.replace(/<pre>[^]*?<\/pre>/g, ""), /\]\(https:|\*\*/, "no raw Markdown on the card");

  // The publisher's own step in its browser reads the same way.
  const { LiveBrowser } = require("../app/(console)/(workspace)/approvals/live-browser.tsx") as
    typeof import("../app/(console)/(workspace)/approvals/live-browser");
  const step = render(createElement(LiveBrowser, { campaignId: "launch", publicationId: "l1", revision: 1, url: "https://saas.test",
    reason: "Tick **I'm not a robot** on [the form](https://saas.test/submit)." }));
  assert.match(step, /<div role="status"><strong>Needs you:<\/strong> Tick <strong>I&#x27;m not a robot<\/strong> on <a href="https:\/\/saas\.test\/submit" target="_blank" rel="noopener noreferrer nofollow">the form<\/a>\.<\/div>/);
});

test("a card whose closed page OMA opens again keeps its window until OMA asks again", () => {
  const row = (event: number): Row => queueRows([], [{ ...blockedTask("t4", "2035-01-01T06:00:00+00:00", []), block: { event, options: [] } }]).blockers[0];
  const [first, again] = [row(1), row(2)];
  assert.deepEqual(openRow([first], first.key, undefined), { row: first, waits: false });
  // OMA got the answer "open it again", so the card left the list: without this the window closes on the person.
  assert.deepEqual(openRow([], first.key, first), { row: first, waits: true });
  assert.deepEqual(openRow([again], first.key, first), { row: again, waits: false }, "back with a new question, it shows that one");
  // Any other card that leaves the list, and a window the person closed, stay closed.
  assert.deepEqual(openRow([], first.key, undefined), { row: undefined, waits: false });
  assert.deepEqual(openRow([], undefined, first), { row: undefined, waits: false });
});

test("folds the task as written and its whole thread under the question, each comment's summary and full text visible", () => {
  const task: BlockedTask = { ...blockedTask("t3", "2035-01-01T06:00:00+00:00", ["Use the blue logo"]),
    body: "Pick a logo for the **launch post**.", bodySummary: "Choose the launch post's logo.",
    comments: [
      { id: 1, author: "launch__writer", body: "Two logos fit: see [the brief](https://example.com/brief).", userSummary: "Two logos fit.", at: Date.UTC(2035, 0, 1) / 1000 },
      { id: 2, author: "launch__lead", body: "Same as the summary.", userSummary: "Same as the summary.", at: Date.UTC(2035, 0, 2) / 1000 },
      { id: 3, author: "", body: "Still waiting.", userSummary: null, at: null },
    ],
    commentsOmitted: 1 };
  const html = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [task], more: 0 }, focusTask: "campaign-launch/t3" }));
  assert.match(html, /<h2 class="q-h">Pick a logo for t3<\/h2><div class="ap-waiting"><b>WAITING ON YOU<\/b><div class="doc-prose q-p"><p>Which logo should the launch post use\?<\/p><\/div><\/div><details class="q-thread"><summary><svg[^]*?<\/svg>Task and comments \(4\)<\/summary>/,
    "the title and plain summary up front; the thread folded, counting the comment left out");
  const thread = html.match(/<details class="q-thread">[^]*?<\/details>/)?.[0] ?? "";
  assert.doesNotMatch(thread, /<details [^>]*open/, "closed until the reviewer opens it");
  assert.match(thread, /<p class="kanban-summary doc-compact task-detail-text">Choose the launch post&#x27;s logo\.<\/p><div class="doc-prose doc-compact task-detail-text"><p>Pick a logo for the <strong>launch post<\/strong>\.<\/p><\/div>/);
  assert.match(thread, /1 older comment isn’t shown here\.<\/p>/);
  const comments = [...thread.matchAll(/<li><div class="task-comment-heading">([^]*?)<\/li>/g)].map(([, item]) => item);
  assert.equal(comments.length, 3, "every comment comes through");
  assert.match(comments[0], /<strong title="launch__writer">Writer<\/strong><time dateTime="2035-01-01T00:00:00\.000Z">Jan 1<\/time><\/div><p class="kanban-summary[^"]*">Two logos fit\.<\/p><div class="doc-prose[^"]*"><p>Two logos fit: see <a href="https:\/\/example\.com\/brief"[^>]*>the brief<\/a>\.<\/p><\/div>/,
    "a comment's summary, then its full text as Markdown");
  assert.equal(comments[1].split("Same as the summary.").length, 2, "a text that only repeats its summary shows once");
  assert.match(comments[2], /<strong>Unknown author<\/strong><\/div><div class="doc-prose[^"]*"><p>Still waiting\.<\/p><\/div>/);
  assert.doesNotMatch(thread, /Original comment|Original task description<\/summary>/, "no fold inside the fold");
  assert.doesNotMatch(html, /q-latest|>Latest<|Latest comment/, "the thread replaces Latest, on the card and in the technical details");
});

test("opens a draft's own link drawn as its platform shows it, with its checks, Edit and Approve", () => {
  const groups = [{ id: "launch", name: "Product Launch", skipped: 0, items: [redditReply, xReply] }];
  const html = render(createElement(ApprovalQueue, { groups, initial: { campaignId: "launch", publicationId: "x1" } }));
  assert.match(html, /aria-selected="true">Replies<em>2<\/em>/, "a reply's link opens the Replies tab");
  assert.match(html, /<article class="apx-reply" data-selected="true"[^>]*>[^]*?<strong>@dana_ships<\/strong>/, "the linked draft is the open one");
  assert.match(html, /<strong>u\/kdelta<\/strong><span>in r\/selfhosted<\/span>/, "a Reddit reply names who it answers and where");
  assert.match(html, /<span class="k">Reply to a post<\/span>/, "the system names what the draft is");
  assert.match(html, /<b>Responder<\/b>/, "and which agent wrote it");
  assert.match(html, /aria-label="Preview on X"/);
  assert.match(html, /<span class="nck">43 \/ 280 characters<\/span>/, "X counts a link as 23 characters");
  assert.doesNotMatch(html, /Says it’s our account/, "the review leaves out OMA's checks");
  assert.match(html, /<p class="apx-note"><svg[^]*?<\/svg><span>[^<]+<\/span><\/p>/, "why OMA wrote it, in full and in plain view");
  assert.doesNotMatch(html, /Why this one\?/, "not hidden behind a button");
  assert.match(html, /href="\/campaigns\/launch\/drafts\/x1\?from=approvals"><svg[^]*?<\/svg>Edit<\/a>/);
  assert.doesNotMatch(html, /Ask for changes/, "changes are made in Edit");
  assert.match(html, /<div class="ap-dock"><div class="ap-time">[^]*?<\/div><div class="ap-acts">[^]*?Approve<\/button>[^]*?Edit<\/a>[^]*?Delete<\/button>[^]*?Skip<\/button><\/div>/,
    "when it goes out, then the main action and the others beside each other, pinned below");
  assert.match(html, /class="cb pri q-cush"><svg[^]*?<\/svg>Approve<\/button>/);
  assert.doesNotMatch(html, /Remade after/);
  // Made again after the owner skipped an earlier one: the draft says so, in their reasons.
  const remade = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Product Launch", skipped: 0,
    items: [{ ...xReply, remadeAfter: { why: ["too_salesy"], note: "Feels like an ad." } }] }], initial: { campaignId: "launch", publicationId: "x1" } }));
  assert.match(remade, /<p class="ap-note">Remade after your skip: Too salesy<\/p>/);

  const long = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Product Launch", skipped: 0,
    items: [{ ...xReply, content: { text: "word ".repeat(70), media: [] } }] }], initial: { campaignId: "launch", publicationId: "x1" } }));
  assert.match(long, /<span class="nck" data-bad="true">349 \/ 280 characters<\/span>/);
  assert.match(long, /X allows 280 characters and this is 349\./);

  // A draft that waits on nobody still opens from its link, with where it stands.
  const posted = { ...xReply, status: "published" as const, result: { providerId: "9", url: "https://x.com/presentonai/status/10", publishedAt: "2035-01-01T09:00:00+00:00" } };
  const done = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Product Launch", skipped: 0, items: [posted] }],
    initial: { campaignId: "launch", publicationId: "x1" } }));
  assert.match(done, /<article class="apx-reply" data-selected="true"[^>]*>[^]*?>Open<\/button>/, "nothing to approve on its row");
  assert.match(done, /href="https:\/\/x\.com\/presentonai\/status\/10"[^>]*>View it on X/);
  assert.doesNotMatch(done, />Approve</);
  assert.doesNotMatch(done, />(?:Skip|Cancel)</, "what went out can't be cancelled from here");
  const queued = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Product Launch", skipped: 0,
    items: [{ ...xReply, status: "approved" as const }] }], initial: { campaignId: "launch", publicationId: "x1" } }));
  assert.match(queued, /<div class="ap-acts"><button type="button" class="cb wh q-cush"><svg[^]*?<\/svg>Cancel<\/button><\/div>/,
    "an approved post that hasn't gone out can still be taken back");
});

test("a held publication's parts have keys of their own, so a redraw never adds a second form", () => {
  const item = publication("listing", "approved", "Listing copy", { platform: "toolhub", kind: "directory-listing",
    needsPassword: { message: "Toolhub already has an account." },
    needsInput: { message: "Toolhub needs the funding facts.", questions: ["Total funding", "Funding rounds"] },
    blocked: { digest: "d1", nextStep: "needs_input", error: "The form asks for the funding." } });
  let drawn: ReactElement<{ children: ReactNode; dock: ReactNode }> | undefined;
  // Static rendering never redraws, so this reads the keys React would match the parts by.
  const Probe = () => drawn = PublicationBlocker({ entry: { campaignId: "seo", campaignName: "Listings", publication: item },
    head: null, onDone: () => {} });
  render(createElement(Probe));
  const keysOf = (parts: ReactNode) => [parts].flat().filter(isValidElement).map(({ key }) => key).filter((key) => key !== null);
  const keys = keysOf(drawn!.props.children);
  assert.ok(keys.length >= 2, "the password and the questions");
  assert.deepEqual(keys, [...new Set(keys)]);
  const dock = drawn!.props.dock as ReactElement<{ children: ReactNode }>;
  assert.equal(keysOf(dock.props.children).length, 1, "and the retry row, in the dock");
});

test("asks for what a held publication needs: answers, a browser step, a password or an account", () => {
  const listing = publication("listing", "failed", "Listing copy", { platform: "tracxn-com", kind: "directory-listing",
    account: { id: "listings@product.example", displayName: "", handle: "", avatar: "" } });
  const open = (item: CampaignPublication) => render(createElement(ApprovalQueue, {
    groups: [{ id: "seo", name: "Listings", skipped: 0, items: [item] }], initial: { campaignId: "seo", publicationId: item.id } }));

  const questions = open({ ...listing, needsInput: { message: "Tracxn needs the founding date.", questions: ["Founding date (month and year)"] } });
  assert.match(questions, /aria-selected="true">Waiting for you<em>1<\/em><\/button>/);
  assert.match(questions, /has questions about your brand<\/h2>/);
  assert.match(questions, /<label[^>]*>Founding date \(month and year\)<\/label>/);
  assert.match(questions, /name="operation" value="answer"/);
  assert.match(questions, /<svg[^]*?<\/svg>Cancel<\/button>/, "a failed listing can be dropped");

  const browser = open({ ...listing, status: "publishing", directoryCaptcha: "reCAPTCHA",
    personStep: { url: "https://tracxn.com/submit", reason: "Solve the CAPTCHA on Tracxn, then press Done", askedAt: "2035-01-01T08:10:00+00:00" } });
  assert.match(browser, /needs you in the publisher’s browser<\/h2>/);
  assert.match(browser, /Solve the CAPTCHA on Tracxn, then press Done/);
  assert.match(browser, /name="operation" value="person-done"/);
  assert.doesNotMatch(browser, />Delete</, "one the publisher is sending stays");

  const locked = open({ ...listing, platform: "azn8",
    needsPassword: { message: "AZN8 already has an account for maker@gmail.com, and OMA doesn't know its password." } });
  assert.match(locked, /AZN8 needs its password<\/h2>/);
  assert.match(locked, /AZN8 password/);

  // A mail OMA didn't open: one short question with the owner's answers as buttons. What the agent wrote stays in the
  // technical details, and a mail that looks fake can't be opened from here.
  const aboutMail = (why?: string, where: { inbox?: string; link?: string } = {}) => open({ ...listing, status: "approved", platform: "toolhub", blocked: { digest: "d1",
    nextStep: "sender_mismatch", error: "**Toolhub**: DMARC failed for hello@mailbrand.io.",
    ...(why && { mail: { from: "hello@mailbrand.io", receivedAt: "2035-01-01T08:20:00.000Z", why, ...where } }) } });
  const answers = (html: string) => [...html.matchAll(/class="q-o"[^]*?<strong>([^<]*)<\/strong>/g)].map(([, label]) => label);
  const mismatch = aboutMail("other_sender");
  assert.match(mismatch, /Is this mail really from Toolhub\?<\/h2>/);
  assert.match(mismatch, /OMA is not sure who sent it, so OMA did not open it\.<\/p>[^]*?From <b>hello@mailbrand\.io<\/b>/);
  assert.deepEqual(answers(mismatch), ["Yes, open it", "No, stop this listing", "I confirmed it myself"]);
  assert.doesNotMatch(mismatch.slice(0, mismatch.indexOf("Technical details")), /DMARC|Try again|Drop it/);
  assert.match(aboutMail("fake"), /This mail looks fake\. OMA did not open it\./);
  assert.deepEqual(answers(aboutMail("fake")), ["No, stop this listing", "I confirmed it myself"]);
  assert.match(aboutMail("no_link"), /Please confirm your Toolhub account<\/h2>/);
  assert.deepEqual(answers(aboutMail("no_link")), ["I confirmed it myself", "Stop this listing"]);
  assert.deepEqual(answers(aboutMail()), ["Look again", "No, stop this listing", "I confirmed it myself"], "an older card");
  // The owner can look at the mail first: one link on Gmail, else the mailbox to look in, also on an older card.
  const gmail = "https://mail.google.com/mail/?authuser=maker%40gmail.com#search/in%3Aanywhere+rfc822msgid%3Aa%40mailbrand.io";
  const linked = aboutMail("other_sender", { inbox: "maker@gmail.com", link: gmail });
  assert.ok(linked.includes(`href="${gmail}" target="_blank" rel="noopener noreferrer">See this mail in Gmail<svg`));
  assert.doesNotMatch(linked, /Look for it in/);
  assert.match(aboutMail("other_sender", { inbox: "listings@demo.example" }), /Look for it in listings@demo\.example\. Look in Spam too\./);
  assert.match(aboutMail(), /Look for it in listings@product\.example\. Look in Spam too\./);

  // Agents write Markdown: a blocked delivery shows it as such.
  assert.match(open({ ...listing, status: "approved", platform: "toolhub", blocked: { digest: "d1", nextStep: "manual",
    error: "**Sign in** to Toolhub first." } }), /<strong>Sign in<\/strong> to Toolhub first\./);

  // The owner chose to add directory badges themselves: the card shows the code, ready to copy, and asks for a retry.
  const code = [{ label: "presenton.ai footer", code: '<a href="https://toolhub.example/t/demo">Featured on Toolhub</a>' }];
  const badge = open({ ...listing, status: "approved", platform: "toolhub", content: { ...listing.content, code },
    blocked: { digest: "d2", nextStep: "add_badge", error: "Add the Toolhub badge to presenton.ai first: its code is on this listing's card" } });
  assert.match(badge, /Add the Toolhub badge to your site<\/h2>/);
  assert.match(badge, /Add the code below to your site, then press Try again now\./);
  assert.match(badge, /<figcaption><span>presenton\.ai footer<\/span><button type="button" aria-label="Copy the code for presenton\.ai footer">[^]*?Copy<\/button><\/figcaption><pre><code>&lt;a href=&quot;https:\/\/toolhub\.example\/t\/demo&quot;&gt;Featured on Toolhub&lt;\/a&gt;<\/code><\/pre>/);

  const choosing = open(publication("ig", "pending_approval", "New colours are here", { platform: "instagram",
    account: { id: "", displayName: "", handle: "", avatar: "" }, accountChoice: "choose", accountOptions: [
      { id: "17841", displayName: "Shiva", handle: "shiva.r", avatar: "" },
      { id: "17842", displayName: "Sneaker Lab", handle: "sneakerlab", avatar: "" },
    ] }));
  assert.match(choosing, /<label for="[^"]+">Post from<\/label><select[^>]*required/);
  assert.match(choosing, /<option value="17842">Sneaker Lab · @sneakerlab<\/option>/);
  assert.match(choosing, /class="cb pri q-cush" disabled=""><svg[^]*?<\/svg>Approve<\/button>/, "Approve waits for the account");
});

test("filters by campaign and channel, and says all caught up when nothing waits", () => {
  const groups = [
    { id: "social", name: "Social & Community", skipped: 0, items: [xReply, redditReply] },
    { id: "seo", name: "Retail search", skipped: 0, items: [publication("l1", "pending_approval", "Spring sale starts today")] },
  ];
  const html = render(createElement(ApprovalQueue, { groups, campaign: "social" }));
  assert.match(html, /<option value="social" selected="">Social &amp; Community<\/option>/);
  assert.match(html, /aria-selected="true">Replies<em>2<\/em>/, "with only replies waiting, the page opens on them");
  assert.match(html, /aria-pressed="true">All<\/button>/);
  assert.match(html, /aria-pressed="false"><img[^>]*x\.svg[^>]*\/>X<em>1<\/em>/);
  assert.match(html, /aria-pressed="false"><img[^>]*reddit\.svg[^>]*\/>Reddit<em>1<\/em>/);
  assert.doesNotMatch(html, /Spring sale/, "another campaign's drafts stay out of the chosen campaign's list");

  const quiet = render(createElement(ApprovalQueue, { groups: [
    { id: "social", name: "Social", skipped: 0, items: [publication("p0", "published", "Already live")] },
    { id: "seo", name: "Search", skipped: 0, items: [] },
  ] }));
  assert.match(quiet, /<strong>All caught up<\/strong><span>Nothing needs you across your 2 campaigns\./);
  assert.doesNotMatch(quiet, /role="tablist"/);
});

test("orders the queue and says what Approve does and when", () => {
  const now = Date.parse("2035-01-01T08:00:00+00:00");
  const later = { ...xReply, id: "later", scheduledAt: "2035-01-01T15:00:00+00:00" };
  const sooner = { ...xReply, id: "sooner", scheduledAt: "2035-01-01T10:00:00+00:00" };
  const skipped = { ...failedPost, id: "skip", skipped: { reason: "broken" as const, message: "The directory is down." } };
  const posted = publication("done", "published", "Already live");
  const { drafts, blockers } = queueRows([{ id: "c", name: "C", skipped: 0, items: [later, xReply, sooner, redditReply, failedPost, skipped, posted] }],
    [blockedTask("t1", "2035-01-01T07:30:00+00:00", [])], { campaignId: "c", publicationId: "done" });
  const keys = (rows: Row[]) => rows.map(({ key }) => key);
  assert.deepEqual(keys(drafts), ["c/done", "c/r1", "c/x1", "c/sooner", "c/later"],
    "the linked draft first, then what goes out on approval (oldest first), then by when it goes out");
  assert.deepEqual(keys(blockers), ["c/f1", "task:campaign-launch/t1"], "blockers oldest first; a skipped one waits on nobody");
  assert.equal(heldOnReviewer(skipped), false);

  assert.equal(headLine(0, 0), "Nothing waiting for you.");
  assert.equal(headLine(1, 0), "1 draft to approve. Nothing goes out without you.");
  assert.equal(headLine(3, 1), "3 drafts to approve and 1 thing that needs you. Nothing goes out without you.");

  assert.equal(approveLabel(xReply, now), "Approve");
  assert.match(approveLabel(later, now), /^Approve and post /);
  assert.match(approveLabel({ ...later, platform: "listmonk", kind: "post" }, now), /^Approve and send /);
  assert.equal(approveLabel({ ...xReply, kind: "directory-listing" }, now), "Approve and submit");
  assert.equal(approvedLine(xReply, now), "Approved. The publisher posts it in a few minutes.");
  assert.match(approvedLine(later, now), /^Approved\. It goes out /);

  // Times say who did what, and how long ago, in words.
  const comment = { ...redditReply, answers: "comment" as const, target: target({ ...redditReply.target, postedAt: "2035-01-01T03:00:00+00:00" }) };
  assert.equal(rowTimes({ type: "draft", key: "c/r1", campaignId: "c", entry: { campaignId: "c", campaignName: "C", publication: comment } }, now).long,
    "u/kdelta commented 5 hours ago");
  const task = blockers[1];
  assert.deepEqual(rowTimes(task, now + 2 * 86_400_000), { short: "2 d", long: "stuck for 2 days" });
  if (task.type !== "task") throw new Error("expected a task row");
  const paused = { ...task, task: { ...task.task, stopped: true, block: { event: 3, options: [], at: Date.parse("2035-01-01T06:00:00+00:00") / 1000 } } };
  assert.deepEqual(rowTimes(paused, now + 3_600_000), { short: "3 h", long: "paused for 3 hours" }, "a paused task waits from when it was paused");
});

test("a draft whose time passed says so: Approve sends it now, or the reviewer picks a new time", () => {
  // A day after it was due, and an hour either side of now stays the same day in every time zone.
  const now = Date.parse("2035-01-02T06:00:00+00:00");
  const issue = (id: string, status: CampaignPublication["status"], extra: Partial<CampaignPublication> = {}) =>
    publication(id, status, "Presentation Pulse", { platform: "listmonk", ...extra });
  const late = issue("n8", "pending_approval", { scheduledAt: "2035-01-01T06:00:00+00:00" });
  assert.equal(missedTime(late, now), Date.parse("2035-01-01T06:00:00+00:00"));
  assert.equal(missedTime({ ...late, status: "approved" }, now), null, "only a draft still waiting for approval is late");
  assert.equal(missedTime({ ...late, kind: "directory-listing" }, now), null);
  assert.equal(approveLabel(late, now), "Approve and send now");
  assert.equal(approveLabel({ ...late, platform: "linkedin" }, now), "Approve and post now");
  assert.match(approvedLine(late, now), /^Approved\. The publisher sends it in a few minutes\.$/);

  assert.match(missedTimeLine(late, [], now), /^It was due yesterday at [^.]+\. Send it now, or pick a new time\.$/);
  assert.match(missedTimeLine({ ...late, scheduledAt: "2035-01-02T05:00:00+00:00" }, [], now), /^It was due today at /);
  assert.match(missedTimeLine({ ...late, platform: "linkedin" }, [], now), /\. Post it now, or pick a new time\.$/);
  assert.equal(missedTimeLine({ ...late, scheduledAt: "2035-01-02T09:00:00+00:00" }, [], now), "", "a time still ahead says nothing");

  // Sending it now would make two in a day, so the line names the other one.
  const tonight = issue("n9", "approved", { scheduledAt: "2035-01-02T07:00:00+00:00" });
  assert.match(missedTimeLine(late, [late, tonight], now), /\. Send it now, or pick a new time\. Another newsletter from this campaign is set for today at [^.]+\.$/);
  const sent = issue("n7", "published", { result: { providerId: "7", url: "", publishedAt: "2035-01-02T05:00:00+00:00" } });
  assert.match(missedTimeLine(late, [tonight, sent], now), /\. Another newsletter from this campaign went out today at [^.]+\.$/);
  const post = issue("p1", "approved", { platform: "linkedin", scheduledAt: "2035-01-02T07:00:00+00:00" });
  assert.doesNotMatch(missedTimeLine(late, [post], now), /Another/, "only the same kind on the same channel counts");
  assert.doesNotMatch(missedTimeLine(late, [{ ...tonight, scheduledAt: "2035-01-03T07:00:00+00:00" }], now), /Another/);

  assert.deepEqual(rowTimes({ type: "draft", key: "c/n8", campaignId: "c", entry: { campaignId: "c", campaignName: "C", publication: late } }, now),
    { short: "1 d late", long: "was due 1 day ago" });
  // A new time starts at its own time of day, on the first day that is still ahead.
  const due = new Date("2035-01-01T14:45:00+00:00");
  assert.equal(sameTimeAhead(due, Date.parse("2035-01-02T04:08:00+00:00")).getTime(), Date.parse("2035-01-02T14:45:00+00:00"));
  assert.equal(sameTimeAhead(due, Date.parse("2035-01-02T15:00:00+00:00")).getTime(), Date.parse("2035-01-03T14:45:00+00:00"));

  // The open card says it above its buttons. Past the grace period OMA refuses to approve it as it is
  // (schedule_expired), so the reviewer picks a new time or chooses Post now; Approve isn't offered.
  const editable = { ...late, scheduleEditable: true, canPostNow: true };
  clock = now;
  try {
    const html = render(createElement(ApprovalQueue, { groups: [{ id: "news", name: "Newsletter", skipped: 0, items: [tonight, editable] }],
      initial: { campaignId: "news", publicationId: "n8" } }));
    assert.match(html, /<p class="ap-note" data-tone="late">It was due yesterday at [^<]+\. Another newsletter from this campaign is set for today at [^<]+\.<\/p><div class="ap-dock">/, "right above the decision it is about");
    assert.match(html, /class="cb pri q-cush"><svg[^]*?<\/svg>Post now<\/button>/);
    assert.doesNotMatch(html, />Approve and send now</);
    assert.match(html, /<div class="ap-time"><span>Was due <time /);
    assert.match(html, />Pick a new time<\/button>/);
    assert.match(html, /<span class="np-chip"><svg[^]*?<\/svg><span>When you approve it<\/span><\/span>/, "the email's send time too");
    assert.match(html, /<footer class="apx-foot">[^]*?<span>Was due [^<]+<\/span>/, "the card says it was due too");

    // The campaign page draws the same card: it says it was due, and Approve opens it in full, where it posts now or
    // gets a new time.
    const page = render(createElement(CampaignOverviewPanel, {
      campaignId: "news", publications: [late], missingTools: [], agents: {}, update: async () => ({}), blockers: { items: [], more: 0 },
      running: false,
    }));
    assert.match(page, /<footer class="apx-foot">[^]*?<span>Was due [^<]+<\/span>/);
    assert.match(page, /<button type="button" class="apx-ink">Approve<\/button>/);
    assert.doesNotMatch(page, /name="operation"/, "nothing is approved as it is from the card");
  } finally {
    clock = null;
  }
});

test("a post its platform told OMA to wait on comes back to Approvals with what the platform said and a new time", () => {
  const now = Date.parse("2035-01-02T06:00:00+00:00");
  const reason = "YouTube’s daily upload limit for this account is used up; it resets at 13:45 your time.";
  const back = publication("y1", "pending_approval", "How to make a template", {
    platform: "youtube", content: { text: "How to make a template", title: "Make a template", media: [] },
    scheduledAt: "2035-01-02T08:00:00+00:00", scheduleEditable: true, platformWait: { waits: 1, reason },
  });
  const row: Row = { type: "draft", key: "t/y1", campaignId: "t", entry: { campaignId: "t", campaignName: "Tutorials", publication: back } };
  assert.match(rowSummary(row), /^Not posted yet · /);
  assert.equal(rowSummary({ ...row, entry: { ...row.entry, publication: { ...back, platformWait: undefined } } }).startsWith("Not posted"), false);
  clock = now;
  try {
    const html = render(createElement(ApprovalQueue, { groups: [{ id: "t", name: "Tutorials", skipped: 0, items: [back] }],
      initial: { campaignId: "t", publicationId: "y1" } }));
    assert.match(html, /<p class="ap-note" data-tone="late">Not posted yet\. YouTube’s daily upload limit[^<]*Approve it to try again (<!-- -->)?at the time below(<!-- -->)?, or pick\s+another time\.<\/p>/);
    assert.match(html, />Change time<\/button>/);
    // Its new time passed before the person came back: Approve tries again now.
    const late = render(createElement(ApprovalQueue, { groups: [{ id: "t", name: "Tutorials", skipped: 0,
      items: [{ ...back, scheduledAt: "2035-01-01T08:00:00+00:00" }] }], initial: { campaignId: "t", publicationId: "y1" } }));
    assert.match(late, /Approve it to try again (<!-- -->)?now(<!-- -->)?, or pick/);
  } finally {
    clock = null;
  }
});

test("names what each draft is, and gives it its own editor and chat thread", () => {
  const reply = (platform: string, answers: CampaignPublication["answers"]) => publication("a", "pending_approval", "Hi", { platform, kind: "reply", answers,
    target: target({ handle: "dana_ships" }) });
  assert.equal(shapeLabel(reply("x", "post")), "Reply to a post");
  assert.equal(shapeLabel(reply("x", "comment")), "Reply to a comment");
  assert.equal(shapeLabel(reply("reddit", null)), "Comment on a post");
  assert.equal(shapeLabel(reply("reddit", "comment")), "Reply to a comment");
  assert.equal(shapeLabel(reply("youtube", null)), "Comment on a video");
  assert.equal(shapeLabel(reply("linkedin", "comment")), "Reply to a comment");
  assert.equal(shapeLabel(reply("discord", null)), "Reply in a chat");
  assert.equal(shapeLabel(reply("google-business-profile", "review")), "Reply to a review");
  assert.equal(shapeLabel(publication("n", "pending_approval", "Issue", { platform: "listmonk" })), "Newsletter issue");
  assert.equal(shapeLabel(publication("b", "pending_approval", "Body", { platform: "ghost" })), "Blog article");
  assert.equal(shapeLabel(publication("t", "pending_approval", "One\n---\nTwo", { platform: "x" })), "Thread");
  assert.equal(shapeLabel(publication("p", "pending_approval", "Pin", { platform: "pinterest" })), "Pin");
  assert.equal(draftHeadline(xReply), "Reply to @dana_ships");

  const thread = draftThreadId("0123456789abcdef0123456789abcdef");
  assert.match(thread, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, "a valid chat thread id");
  assert.equal(draftThreadId("0123456789abcdef0123456789abcdef"), thread, "the same draft keeps its thread");
  assert.notEqual(draftThreadId("fedcba9876543210fedcba9876543210"), thread);

  const about = draftAboutPrefix(xReply);
  assert.match(about, /^\[About the draft "Reply to @dana_ships" waiting for my approval in this campaign \(publication x1, revision 2\)\. It reads:\n/);
  assert.match(about, /What should change:\]$/);
  assert.match(draftAboutPrefix(failedPost, "duplicate"), /that didn’t go out \(the platform said: duplicate\)[^]*What to do:\]$/);

  assert.equal(draftEditorPath("launch", "x1"), "/campaigns/launch/drafts/x1");
  assert.equal(draftEditorPath("launch", "x1", "approvals"), "/campaigns/launch/drafts/x1?from=approvals");
});

test("the draft editor draws the draft as its platform shows it, changed in place, with Save, Approve and where it goes", () => {
  const ask = () => undefined;
  const editor = (item: CampaignPublication, from: "approvals" | "overview" = "approvals", withChat = true) => render(
    createElement(AskOmaContext.Provider, { value: withChat ? ask : null }, createElement(DraftEditor, {
      campaign: { id: "launch", name: "Product Launch" }, item, from, author: { name: "Responder", role: "responder" },
    })));
  const html = editor(xReply);
  assert.match(html, /<a class="de-icon" aria-label="Back to Approvals" title="Back to Approvals" href="\/approvals">/);
  assert.match(html, /aria-label="Undo"[^>]*disabled=""[^]*aria-label="Redo"[^>]*disabled=""/, "nothing to undo yet");
  assert.match(html, /<span class="de-title-name">Reply to @dana_ships<\/span><span class="de-title-kind">X reply<\/span>/);
  assert.match(html, /<button type="button" class="de-save" disabled="">Save<\/button><button type="button" class="de-approve">Approve<\/button>/,
    "nothing to save until the words change; approving is one click");
  assert.match(html, /<strong>Presenton<\/strong><i class="de-dot" data-tint="[a-z]+" aria-hidden="true"><\/i><span>Product Launch<\/span>/);
  // A reply is written in its own box under what it answers, with OMA's rewrites beside "Replying to".
  assert.match(html, /is there an AI slide generator\?/);
  assert.match(html, /Replying to @dana_ships[^]*>Shorter<[^]*>More casual<[^]*>Leave out the link</);
  assert.match(html, /<textarea class="rc-text" aria-label="Change the reply"[^>]*>Self-hosting guide: https:\/\/presenton\.ai\/docs\/self-host\/a-very-long-path<\/textarea>/);
  assert.match(html, /43 \/ 280/);
  assert.match(html, />Ask OMA<\/button>/);
  assert.doesNotMatch(html, /Says it’s our account/, "the editor leaves out OMA's checks");
  assert.doesNotMatch(html, /de-pill|de-strip|Add hashtag/, "a reply waiting for approval has no pill, media or hashtags");
  assert.doesNotMatch(editor(xReply, "approvals", false), />Shorter<|>Ask OMA</, "no chat beside the page, nothing to ask");

  // A listing is changed field by field, in place on the page its directory shows.
  const listing = editor(publication("l1", "pending_approval", "Open-source AI presentations", { platform: "toolfound-mcp", kind: "directory-listing",
    content: { title: "Presenton", text: "Open-source AI presentations", media: [] } }));
  assert.match(listing, /aria-label="Change the name"/);
  assert.match(listing, /aria-label="Change everything sent"/);
  assert.match(listing, /Product listing · /);

  const posted = editor({ ...xReply, status: "published" }, "overview");
  assert.match(posted, /aria-label="Back to Product Launch" title="Back to Product Launch" href="\/campaigns\/launch"/);
  assert.match(posted, /data-status="published">Went out</);
  assert.doesNotMatch(posted, /<textarea|de-save|de-approve|Click to change/, "what went out can't be changed");
});

test("an Instagram carousel's editor changes its caption in place and shows its slides in a strip to pick from", () => {
  const slide = (n: number) => ({ assetId: `ig-${n}`, kind: "image" as const, url: `/preview-files/t/0${n}.jpg`, alt: `Slide ${n}` });
  const post = publication("ig", "pending_approval", "One invitation. Two venues.\n\n#weddingguest #kathmandu", { platform: "instagram",
    content: { text: "One invitation. Two venues.\n\n#weddingguest #kathmandu", media: [1, 2, 3, 4].map(slide) } });
  const html = render(createElement(AskOmaContext.Provider, { value: () => undefined }, createElement(DraftEditor, {
    campaign: { id: "social", name: "Social & community" }, item: post, from: "approvals", author: { name: "Writer", role: "writer" },
    hashtags: ["#weddingguest", "#kathmanduweddings"],
  })));
  assert.match(html, /<span class="de-title-kind">Instagram post<\/span>/);
  assert.match(html, /role="button" tabindex="0" aria-label="Change the caption" title="Click to change"/);
  assert.match(html, /#weddingguest[^]*#kathmandu/, "the hashtags stay in the caption, as Instagram shows them");
  assert.match(html, /<div class="de-strip" role="radiogroup" aria-label="Slides">/);
  assert.match(html, /role="radio" aria-checked="true" class="de-tile" aria-label="Slide 1"/);
  assert.equal(html.match(/class="de-tile"/g)?.length, 4);
  assert.match(html, /class="de-tile de-tile-add" aria-label="Add a picture or video"/, "the strip takes one more slide");
  assert.match(html, /class="de-photo-replace">Replace photo<\/button>/, "the photo's own button opens the picker");
  assert.match(html, /<button type="button">Replace picture<\/button>[^]*?<button type="button">Remove<\/button>/);
  assert.match(html, /<span class="np-slides-count" aria-hidden="true">1\/4<\/span>/);
});

test("a Reel shows as a playable vertical video, and a carousel can mix pictures and videos", () => {
  const reel = publication("reel", "pending_approval", "Thirty seconds on the CMS decision clock", { platform: "instagram",
    content: { text: "Thirty seconds on the CMS decision clock", media: [
      { assetId: "clip", kind: "video", url: "/preview-files/t/reel.mp4", alt: "The decision clock, beat by beat" }] } });
  const html = render(createElement(ApprovalQueue, { groups: [{ id: "social", name: "Social", skipped: 0, items: [reel] }] }));
  assert.match(html, /<video class="np-ig-photo" src="\/preview-files\/t\/reel\.mp4" aria-label="The decision clock, beat by beat" controls=""/);
  assert.match(html, /<span class="np-slides-count" aria-hidden="true">Reel<\/span>/);
  assert.doesNotMatch(html, /has no preview yet/);
});

test("a Facebook post with several slides shows them one at a time, whole and in order, and says the feed shows a grid", () => {
  const slide = (n: number) => ({ assetId: `fb-${n}`, kind: "image" as const, url: `/preview-files/t/0${n}.jpg`, alt: `Slide ${n}` });
  const post = publication("fb", "pending_approval", "Three lengths, one edit.", { platform: "facebook",
    content: { text: "Three lengths, one edit.", media: [1, 2, 3, 4, 5].map(slide) } });
  const html = render(createElement(ApprovalQueue, { groups: [{ id: "social", name: "Social", skipped: 0, items: [post] }] }));
  assert.match(html, /<img class="np-fd-slide" src="\/preview-files\/t\/01\.jpg" alt="Slide 1"/);
  assert.doesNotMatch(html, /02\.jpg/, "one slide at a time, starting with the first");
  assert.match(html, /<span class="np-slides-count" aria-hidden="true">1\/5<\/span>/);
  assert.match(html, /aria-label="Next slide"/);
  assert.doesNotMatch(html, /aria-label="Previous slide"|more picture|class="np-media/, "no cropped grid");
  assert.match(html, /In the feed, Facebook shows these as a grid\. A tap opens them one by one, in this order\./);

  // LinkedIn keeps its grid of pictures.
  const linkedin = render(createElement(ApprovalQueue, { groups: [{ id: "social", name: "Social", skipped: 0,
    items: [{ ...post, platform: "linkedin" }] }] }));
  assert.match(linkedin, /class="np-media np-fd-media" data-count="4"/);
  assert.doesNotMatch(linkedin, /np-slides|Facebook shows/);
});

test("a video is never cropped: YouTube and TikTok play it whole, and its frame takes the video's own shape", () => {
  assert.equal(videoShape(1080, 1920), "vertical");
  assert.equal(videoShape(1920, 1080), "landscape");
  assert.equal(videoShape(1080, 1080), "square");
  assert.equal(videoShape(0, 0), undefined, "before the video loads, each look keeps its own frame");

  const clip = { assetId: "clip", kind: "video" as const, url: "/preview-files/t/clip.mp4", alt: "The decision clock" };
  const short = publication("yt", "pending_approval", "Thirty seconds on the CMS decision clock", { platform: "youtube",
    content: { title: "The CMS decision clock", text: "Thirty seconds on the CMS decision clock", media: [clip] } });
  const youtube = render(createElement(ApprovalQueue, { groups: [{ id: "social", name: "Social", skipped: 0, items: [short] }] }));
  assert.match(youtube, /<div class="np-yt-player" data-film=""><video src="\/preview-files\/t\/clip\.mp4" aria-label="The decision clock" controls=""/);

  const tiktok = render(createElement(ApprovalQueue, { groups: [{ id: "social", name: "Social", skipped: 0,
    items: [{ ...short, id: "tt", platform: "tiktok" }] }] }));
  assert.match(tiktok, /<div class="np-tt-phone" data-film=""><video src="\/preview-files\/t\/clip\.mp4"/, "TikTok plays the video, not only a still");
});

test("a failed sign-in check waits in Blockers with the form that saves another account", () => {
  const login = { url: "https://app.tallyloop.example", why: "The tutorials record your app.", noSignIn: false,
    saved: { id: "vault_1", origin: "https://app.tallyloop.example", identifier: "demo@tallyloop.example", state: "failed" as const,
      note: "It asks for a code by email." } };
  const check = { ...blockedTask("t5", "2035-01-01T06:00:00+00:00", []), title: "Check the app sign-in", assignee: "launch__producer",
    summary: "It asks for a code by email." };
  const html = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [check], more: 0 }, appLogins: { launch: login },
    focusTask: "campaign-launch/t5" }));
  assert.match(html, /<h2 class="q-h">Check the app sign-in<\/h2><div class="ap-waiting"><b>WAITING ON YOU<\/b><div class="doc-prose q-p"><p>It asks for a code by email\.<\/p><\/div><\/div>[^]*?<div class="app-login-fix">/);
  assert.match(html, /name="identifier" value="demo@tallyloop\.example"/);
  assert.match(html, />Save and try again</);
  assert.match(html, /placeholder="How should Producer unblock this\?"/, "the person can still answer in words");

  // Another campaign's product, or another task, gets no form.
  const other = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [check], more: 0 }, appLogins: {}, focusTask: "campaign-launch/t5" }));
  assert.doesNotMatch(other, /app-login-fix/);
  const task = render(createElement(ApprovalQueue, { groups: [], blocked: { items: [blockedTask("t6", "2035-01-01T06:00:00+00:00", [])], more: 0 },
    appLogins: { launch: login }, focusTask: "campaign-launch/t6" }));
  assert.doesNotMatch(task, /app-login-fix/);
});

test("a task that waits for a test account has the form on its card and in its open view", () => {
  const waits: BlockedTask = { ...blockedTask("t7", "2035-01-01T06:00:00+00:00", []), title: "Save a test account",
    summary: "OMA needs a test account for app.tallyloop.example.\n\nUse one with sample data, not your own.",
    block: { event: 7, options: [], appLogin: true },
    appLogin: { url: "https://app.tallyloop.example", why: "", noSignIn: false, saved: null } };
  const queue = { groups: [], blocked: { items: [waits, blockedTask("t8", "2035-01-01T06:00:00+00:00", [])], more: 0 } };
  const forms = (html: string) => html.split('class="app-login-form"').length - 1;
  const card = render(createElement(ApprovalQueue, queue));
  assert.equal(forms(card), 1, "only the card that waits for it");
  assert.match(card, /<p class="apx-need-tag"><i aria-hidden="true"><\/i>OMA needs you<\/p><h3>Save a test account<\/h3>/);
  assert.match(card, /name="url" value="https:\/\/app\.tallyloop\.example"/);
  assert.match(card, />Save account<.*>It opens without a sign-in</);

  const open = render(createElement(ApprovalQueue, { ...queue, focusTask: "campaign-launch/t7" }));
  assert.equal(forms(open), 2);
  const view = open.slice(open.indexOf('<h2 class="q-h">'));
  assert.match(view, /class="app-login-form".*>It opens without a sign-in<.*>Skip it</);
  assert.doesNotMatch(view, />Done</, "saving the account is the done");
});

test("a publisher's delivery card that asks the owner can always be stopped, whatever answers it offers", () => {
  const asking = { ...blockedTask("t5", "2035-01-01T06:00:00+00:00", ["Done — published the rewrite on the live post"]),
    title: "Canva Alternative: 7 Tools Compared", assignee: "launch__publisher",
    delivery: { campaignId: "launch", id: "c".repeat(32), revision: 2 } };
  const html = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [asking] }, focusTask: "campaign-launch/t5" }));
  assert.match(html, /<strong>Done — published the rewrite on the live post<\/strong>[^]*?<div class="ap-acts"><button type="button" class="cb wh q-cush"><svg[^]*?<\/svg>Don’t publish it<\/button><\/div>/);
  const other = render(createElement(ApprovalQueue, { groups: [], blocked: { more: 0, items: [blockedTask("t6", "2035-01-01T06:00:00+00:00", ["Blue"])] },
    focusTask: "campaign-launch/t6" }));
  assert.doesNotMatch(other, /Don’t publish it/, "other tasks have no publication to stop");
});

test("the board splits posts into their tabs, keeps replies apart and folds a busy post's replies together", () => {
  const post = publication("p1", "pending_approval", "Spring is here", { platform: "instagram" });
  const unconnected = publication("p2", "pending_approval", "New pricing", { platform: "website",
    needsConnection: { platform: "website", connect: "own_app" } });
  const onPost = (id: string, post: string) => ({ ...redditReply, id, target: target({ text: "Which size?", author: "kdelta",
    parent: { providerId: post, url: `https://www.reddit.com/${post}`, title: `Post ${post}`, authorName: "", handle: "", text: "", postedAt: null, stats: {} } }) });
  const { drafts, blockers } = queueRows([{ id: "c", name: "C", skipped: 0,
    items: [post, unconnected, failedPost, onPost("a1", "a"), onPost("a2", "a"), onPost("a3", "a"), onPost("b1", "b"), xReply] }], []);
  const board = boardTabs(drafts, blockers);
  const keys = (rows: Row[]) => rows.map(({ key }) => key);
  assert.deepEqual(keys(board.approval), ["c/p1"], "a draft that waits for a yes");
  assert.deepEqual(keys(board.blocked), ["c/p2", "c/f1"], "one whose platform isn't connected is blocked, beside what failed");
  assert.deepEqual(keys(board.all), ["c/p1", "c/p2", "c/f1"]);
  assert.equal(board.replies.length, 5, "replies wait on their own tab");

  const items = replyItems(board.replies);
  assert.deepEqual(items.map((item) => item.type === "row" ? item.row.key : `${item.title}: ${keys(item.rows).join(" ")}`),
    ["Post a: c/a1 c/a2 c/a3", "c/b1", "c/x1"], "three replies on one post fold into it, where the first was");
});

test("a blocked delivery card is not listed again beside the publication it delivers", () => {
  const stuck = publication("pub1", "approved", "Listing copy", { platform: "toolhub", kind: "directory-listing",
    blocked: { digest: "d1", nextStep: "add_badge", error: "Add the Toolhub badge first" } });
  const delivery: BlockedTask = { ...blockedTask("t7", "2035-01-01T06:00:00+00:00", []), board: "campaign-c",
    title: "Listing on Toolhub", publicationId: "pub1", campaign: { id: "c", name: "C" } };
  const other: BlockedTask = { ...blockedTask("t8", "2035-01-01T06:00:00+00:00", []), board: "campaign-c", campaign: { id: "c", name: "C" } };
  const { blockers } = queueRows([{ id: "c", name: "C", skipped: 0, items: [stuck] }], [delivery, other]);
  assert.deepEqual(blockers.map(({ key }) => key).sort(), ["c/pub1", taskKey(other)].sort(), "one row for the problem; other tasks stay");
});

test("a card says when it goes out, and Approve on it only sends a draft that has no question left", () => {
  const now = Date.parse("2035-01-01T08:00:00+00:00");
  const format = (at: Date) => at.toISOString().slice(11, 16);
  const row = (item: CampaignPublication): Row => ({ type: "draft", key: `c/${item.id}`, campaignId: "c",
    entry: { campaignId: "c", campaignName: "C", publication: item } });
  const later = publication("l1", "pending_approval", "Later", { scheduledAt: "2035-01-01T10:00:00+00:00" });
  assert.equal(cardWhen(row(later), now, format), "Goes live 10:00");
  assert.equal(cardWhen(row({ ...later, scheduledAt: "2035-01-01T06:00:00+00:00" }), now, format), "Was due 06:00");
  assert.equal(cardWhen(row(publication("n1", "pending_approval", "Now")), now, format), "Goes out when you approve it");
  assert.equal(cardWhen(row({ ...later, delivery: "person", postBy: "2035-01-01T12:00:00+00:00" }), now, format), "Post it by 12:00");

  assert.equal(approvesOnCard(later, now), true);
  assert.equal(approvesOnCard({ ...later, scheduledAt: "2035-01-01T06:00:00+00:00" }, now), false, "a passed time opens its review");
  assert.equal(approvesOnCard({ ...later, accountChoice: "choose" }, now), false, "so does an account to choose");
  assert.equal(approvesOnCard({ ...later, needsConnection: { platform: "x", connect: "composio" } }, now), false, "and a platform to connect");
  assert.equal(approvesOnCard({ ...later, status: "approved" }, now), false);

  assert.equal(plainWords("Verify in [Search Console](https://x.test) with **care** and `code`."), "Verify in Search Console with care and code.");
});

/** The part of a page between two marks, such as the post inside the open view. */
const between = (html: string, from: string, to: string) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));

test("the open view is for reading and copying on every platform; Edit goes to the edit page", () => {
  const film = { assetId: "film", kind: "video" as const, url: "https://cdn.example/film.mp4", alt: "" };
  const photo = { assetId: "photo", kind: "image" as const, url: "https://cdn.example/photo.png", alt: "" };
  const answers = { kind: "reply" as const, answers: "comment" as const, target: target({ text: "How does it work?", authorName: "Dana", handle: "dana" }) };
  const drafts: Record<string, Partial<CampaignPublication>> = {
    x: {}, threads: {}, bluesky: {}, mastodon: {}, linkedin: {}, facebook: {}, slack: {}, discord: {}, telegram: {}, reddit: {},
    instagram: { content: { text: "A caption", media: [photo] } }, pinterest: { content: { title: "A pin", text: "Words", media: [photo] } },
    youtube: { content: { title: "The film", text: "What it shows", media: [film] } }, tiktok: { content: { text: "A caption", media: [film] } },
    listmonk: { content: { title: "This week", text: "Three things we shipped.", media: [] } }, wordpress: { content: { title: "An article", text: "Its first line.", media: [] } },
    "toolhub.com": { kind: "directory-listing", content: { title: "Presenton", text: JSON.stringify({ description: "Decks from a prompt." }), media: [] } },
    "product-hunt": { kind: "product-launch", content: { title: "Presenton", text: JSON.stringify({ tagline: "Decks from a prompt" }), media: [] } },
  };
  const cases = [...Object.entries(drafts), ...["x", "linkedin", "facebook", "instagram", "reddit", "youtube", "tiktok", "hacker-news", "whatsapp"]
    .map((platform): [string, Partial<CampaignPublication>] => [platform, answers])];
  for (const [platform, extra] of cases) {
    const item = publication("p1", "pending_approval", "Our words", { platform, ...extra });
    const html = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Launch", skipped: 0, items: [item] }],
      initial: { campaignId: "launch", publicationId: "p1" } }));
    const name = `${platform} ${item.kind}`;
    const open = html.slice(html.indexOf('role="dialog"'));
    assert.doesNotMatch(open, /<textarea|contenteditable|np-edit|Click to change|Click the text/i, `${name}: nothing can be changed`);
    assert.match(open, /class="apx-copy"[^]*?>Copy text</, `${name}: its words can be copied`);
    assert.match(open, /href="\/campaigns\/launch\/drafts\/p1\?from=approvals"><svg[^]*?<\/svg>Edit<\/a>/, `${name}: Edit opens the edit page`);
    assert.equal(html.match(/role="dialog"/g)?.length, 1, `${name}: one window`);
    assert.doesNotMatch(open, /full size/, `${name}: with no second one inside`);
  }
});

test("what waits on the reviewer opens with the post its card shows, beside what it needs", () => {
  const listing = publication("l1", "approved", JSON.stringify({ category: "AI Marketing", why_review_it: "It pairs research with a studio." }), {
    platform: "aitoolscapital.com", kind: "directory-listing", account: { id: "listings@product.example", displayName: "", handle: "", avatar: "" },
    content: { title: "Adlume", text: JSON.stringify({ category: "AI Marketing", why_review_it: "It pairs research with a studio." }), media: [] },
    deliveryState: "blocked", blocked: { digest: "d1", nextStep: null, error: "The form answered with an error twice." } });
  const open = (item: CampaignPublication) => render(createElement(ApprovalQueue, {
    groups: [{ id: "launch", name: "Launch", skipped: 0, items: [item] }], initial: { campaignId: "launch", publicationId: item.id } }));
  const cases: [string, Partial<CampaignPublication>, RegExp][] = [
    ["stopped", {}, /Try again now<\/button>[^]*?Try again at…<\/button>[^]*?Drop it<\/button>/],
    ["questions", { needsInput: { message: "It needs a year.", questions: ["Founding year"] } }, /Founding year<\/label>[^]*?Save answers and retry/],
    ["password", { needsPassword: { message: "It has an account." } }, /Save password and retry/],
    ["browser", { status: "publishing", deliveryState: undefined, blocked: undefined,
      personStep: { url: "https://aitoolscapital.com/submit", reason: "Solve the check", askedAt: "2035-01-01T08:10:00+00:00" } }, /name="operation" value="person-done"/],
  ];
  for (const [name, extra, needs] of cases) {
    const html = open({ ...listing, ...extra } as CampaignPublication);
    const sheet = between(html, 'class="apx-open-sheet"', 'class="apx-open-side"');
    assert.match(sheet, /aria-label="Preview on [^"]+"[^]*?Adlume[^]*?It pairs research with a studio\./, `${name}: the listing itself`);
    assert.match(html.slice(html.indexOf('role="dialog"')), needs, `${name}: and what it needs`);
  }
  // A form that saves and tries again is the one main action; trying again as it is steps back.
  const asks = open({ ...listing, needsInput: { message: "It needs a year.", questions: ["Founding year"] } } as CampaignPublication);
  assert.match(asks, /<button type="button" class="cb wh q-cush"><svg[^]*?<\/svg>Try again now<\/button>/);
  assert.match(open(listing), /<button type="button" class="cb pri q-cush"><svg[^]*?<\/svg>Try again now<\/button>/);

  // A post its platform refused shows its post the same way.
  const failed = open(publication("f1", "failed", "Our words", { platform: "x", deliveryIssue: { error: "X refused it.", nextStep: null } }));
  assert.match(between(failed, 'class="apx-open-sheet"', 'class="apx-open-side"'), /aria-label="Preview on X"[^]*?Our words/);

  // A task that delivers a post shows that post; one about nothing to show keeps to one column.
  const post = publication("p9", "approved", "The post it delivers", { platform: "x" });
  const asked = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Launch", skipped: 0, items: [post] }], focusTask: "campaign-launch/t7",
    blocked: { more: 0, items: [{ ...blockedTask("t7", "2035-01-01T06:00:00+00:00", ["I accepted it"]),
      delivery: { campaignId: "launch", id: "p9", revision: 2 } } as BlockedTask] } }));
  assert.match(between(asked, 'class="apx-open-sheet"', 'class="apx-open-side"'), /The post it delivers/);
  assert.match(asked.slice(asked.indexOf('class="apx-open-side"')), /Pick a logo for t7[^]*?I accepted it/, "with the question and its answers together beside it");
});

test("a TikTok reply shows under the comment it answers, not as a video's caption", () => {
  const item = publication("t1", "pending_approval", "Yes, on the free plan too.", { platform: "tiktok", kind: "reply", answers: "comment",
    target: target({ text: "Does it work on the free plan?", authorName: "Dana", handle: "dana_ships",
      parent: { providerId: "v1", url: "", title: "", authorName: "Sam", handle: "samroe", text: "Three hooks that work", postedAt: null, stats: { comments: 18 } } }) });
  const html = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Launch", skipped: 0, items: [item] }],
    initial: { campaignId: "launch", publicationId: "t1" } }));
  const sheet = between(html, 'class="apx-open-sheet"', 'class="apx-open-side"');
  assert.match(sheet, /Three hooks that work[^]*?18 comments[^]*?Does it work on the free plan\?[^]*?Yes, on the free plan too\./);
  assert.doesNotMatch(sheet, /original sound|np-tt-phone/);
});

test("a reply's row opens in full, and its Edit opens the edit page", () => {
  const html = render(createElement(ApprovalQueue, { groups: [{ id: "launch", name: "Product Launch", skipped: 0, items: [redditReply, xReply] }] }));
  const row = between(html, '<article class="apx-reply"', "</article>");
  assert.match(row, /<a class="apx-soft" href="\/campaigns\/launch\/drafts\/[^"]+\?from=approvals">Edit<\/a>/);
  assert.match(row, /aria-label="Open in full"/);
});
