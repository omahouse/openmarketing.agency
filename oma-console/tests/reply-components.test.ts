/** Checks the team lead's replies in the Console: words and one OpenUI program, its components, and the notes that ask for it. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createParser, type LibrarySpec } from "@openuidev/lang-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ReplyBlocksProvider, ReplyCard, sourceLink } from "../components/reply-blocks";
import { replyAction, ReplyView } from "../components/reply-view";
import {
  campaignWeek, comingUp, mayMiss, needsYou, periodRange, reviewKind, waitingForOk, wentOut, youtubeId, type ReplyData, type ReplyPublication,
} from "../lib/reply-blocks";
import type { CampaignPublication } from "../lib/server/agent-publications";
import { replyLibrary } from "../lib/reply-library";
import { splitReply } from "../lib/reply-program";
import { chatInstructions, replyExamples } from "../lib/server/chat-instructions";
import spec from "../lib/server/reply-library.spec.json";

const parser = createParser((spec as LibrarySpec).schema!, (spec as LibrarySpec).root);

test("A reply splits into its words and its one program", async (t) => {
  await t.test("words only", () => {
    assert.deepEqual(splitReply("Nothing went out yesterday."), { words: "Nothing went out yesterday.", program: null, open: false });
  });
  await t.test("words, then a program", () => {
    const parts = splitReply("6 things went out.\n\n```openui\nroot = Card([went])\nwent = WentOut(\"yesterday\")\n```");
    assert.deepEqual(parts, { words: "6 things went out.", program: "root = Card([went])\nwent = WentOut(\"yesterday\")", open: false });
  });
  await t.test("a program still coming in", () => {
    assert.deepEqual(splitReply("Here's the week.\n```openui\nroot = Card([a"), { words: "Here's the week.", program: "root = Card([a", open: true });
  });
  await t.test("words after the program stay, a second program doesn't", () => {
    const parts = splitReply("Before.\n```openui\nroot = Card([a])\n```\nAfter.\n```openui\nroot = Card([b])\n```");
    assert.equal(parts.words, "Before.\n\nAfter.");
    assert.equal(parts.program, "root = Card([a])");
  });
  await t.test("another code block is only words", () => {
    const text = "Run this:\n```bash\nls\n```";
    assert.deepEqual(splitReply(text), { words: text, program: null, open: false });
  });
});

test("The Console's notes ask for the reply components, and their examples parse with the library", () => {
  for (const { reply } of replyExamples) {
    const { words, program } = splitReply(reply);
    assert.ok(words, "an example starts with words");
    assert.ok(program, "an example carries a program");
    const { root, meta } = parser.parse(program);
    assert.equal(root?.typeName, "Card");
    assert.deepEqual(meta.errors, []);
    assert.deepEqual(meta.unresolved, []);
    assert.deepEqual(meta.orphaned, []);
  }
  assert.match(chatInstructions, /```openui/);
  assert.match(chatInstructions, /WentOut\(period: "today" \| "yesterday" \| "last-7-days", campaign\?: string\)/);
  assert.doesNotMatch(chatInstructions, /charts for trends|forms for input/, "only components the library has");
  assert.doesNotMatch(chatInstructions, /SegmentedBar|Scatter|compare is on/, "the dashboard parts' notes fit the chat");
  assert.match(chatInstructions, /GoodWhen is "up", "down" or "neutral"/, "the number types are explained");
  assert.match(chatInstructions, /replaces the emoji status layout/);
});

test("The reply library's spec is up to date", () => {
  assert.deepEqual(spec, JSON.parse(JSON.stringify(replyLibrary.toSpec())));
});

const item = (fields: Partial<ReplyPublication> & Pick<ReplyPublication, "id" | "status">): ReplyPublication => ({
  campaignId: "buying-intent", campaignName: "Buying-Intent Listening", platform: "reddit", title: "Reply in r/selfhosted", at: null, url: null,
  ...fields,
});
// Noon on Wed 10 Jan 2035, in the test's own time zone.
const now = new Date(2035, 0, 10, 12, 0);
const at = (day: number, hour: number) => new Date(2035, 0, day, hour, 0).toISOString();
const data: ReplyData = {
  campaigns: [{ id: "buying-intent", name: "Buying-Intent Listening", state: "running" }],
  publications: [
    item({ id: "a", status: "published", at: at(9, 10), url: "https://reddit.com/r/selfhosted/1" }),
    item({ id: "b", status: "published", at: at(9, 20) }),
    item({ id: "c", status: "published", at: at(10, 9) }),
    item({ id: "d", status: "published", at: at(4, 9) }),
    item({ id: "e", status: "approved", at: at(10, 20) }),
    item({ id: "f", status: "approved", at: at(11, 9) }),
    item({ id: "g", status: "approved", at: at(10, 8) }),
    item({ id: "h", status: "pending_approval", at: null }),
    item({ id: "i", status: "pending_approval", at: at(12, 9) }),
    item({ id: "j", status: "published", at: at(9, 11), campaignId: "presentation-pulse", campaignName: "Presentation Pulse" }),
  ],
  tasks: [
    { board: "campaign-buying-intent", id: "t1", title: "Which subreddits may we post in?", campaignId: "buying-intent", campaignName: "Buying-Intent Listening", blocked: true },
    { board: "growth", id: "t2", title: "Connect Search Console", campaignId: null, campaignName: "Growth", blocked: false },
  ],
  unreadCampaigns: ["authority"],
  incomplete: false,
};
const ids = (items: ReplyPublication[]) => items.map(({ id }) => id);

test("The OMA blocks list the workspace's publications for the person's own days", () => {
  assert.deepEqual(ids(wentOut(data, "yesterday", now)), ["b", "j", "a"], "newest first");
  assert.deepEqual(ids(wentOut(data, "today", now)), ["c"]);
  assert.deepEqual(ids(wentOut(data, "last-7-days", now)), ["c", "b", "j", "a", "d"]);
  assert.deepEqual(ids(wentOut(data, "yesterday", now, "presentation-pulse")), ["j"]);
  assert.deepEqual(ids(comingUp(data, "today", now)), ["e"], "not what already went this morning");
  assert.deepEqual(ids(comingUp(data, "tomorrow", now)), ["f"]);
  assert.deepEqual(ids(comingUp(data, "next-7-days", now)), ["e", "f"]);
  assert.deepEqual(ids(waitingForOk(data)), ["i", "h"], "a draft with a time comes before one without");
  const [start, end] = periodRange("yesterday", now, false);
  assert.equal(end - start, 86_400_000);
  assert.equal(mayMiss(data), true, "a campaign couldn't be read");
  assert.equal(mayMiss(data, "authority"), true);
  assert.equal(mayMiss(data, "presentation-pulse"), false, "this one was read");
  assert.equal(mayMiss({ ...data, unreadCampaigns: [], incomplete: true }, "presentation-pulse"), true);
  assert.deepEqual(needsYou(data).map(({ id }) => id), ["t1", "t2"]);
  assert.deepEqual(needsYou(data, "buying-intent").map(({ id }) => id), ["t1"]);
  assert.deepEqual(needsYou({ ...data, tasks: null }), [], "no tasks when the boards couldn't be read");
  const week = campaignWeek(data, "buying-intent", now);
  assert.deepEqual([week.wentOut, week.next?.id, week.waiting], [4, "e", 3], "4 went out, e is next, 2 drafts and 1 task wait");
});

test("Only a YouTube video link gives a still", () => {
  assert.equal(youtubeId("https://www.youtube.com/watch?v=Aa1Bb2Cc3Dd&t=30"), "Aa1Bb2Cc3Dd");
  assert.equal(youtubeId("https://youtu.be/Aa1Bb2Cc3Dd"), "Aa1Bb2Cc3Dd");
  assert.equal(youtubeId("https://www.youtube.com/shorts/Aa1Bb2Cc3Dd"), "Aa1Bb2Cc3Dd");
  assert.equal(youtubeId("http://www.youtube.com/watch?v=Aa1Bb2Cc3Dd"), null, "https only");
  assert.equal(youtubeId("https://youtube.com.evil.example/watch?v=Aa1Bb2Cc3Dd"), null);
  assert.equal(youtubeId("https://www.youtube.com/watch?v=short"), null);
  assert.equal(youtubeId("https://vimeo.com/123"), null);
  assert.equal(youtubeId(null), null);
});

test("A reply's program draws as Harbor components, and the OMA blocks wait for the workspace", () => {
  const program = splitReply(replyExamples[2].reply).program!;
  const html = renderToStaticMarkup(createElement(ReplyBlocksProvider,
    { ask: () => {}, read: async () => ({ ok: true as const, data }), version: 1 },
    createElement(ReplyView, { source: program, streaming: false })));
  assert.match(html, /class="rb-chart"/);
  assert.match(html, /Signups by day/);
  assert.match(html, /<ol class="rb-list"><li><span><strong>Google stopped finding the blog archive<\/strong><small>Search visits fell by a third/,
    "reasons of equal weight have nothing in front");
  assert.match(html, /class="rb-callout" data-tone="success"/);
  assert.match(html, /<button type="button">Approve the tutorial for tomorrow/);
  assert.match(html, /<span class="rb-eyebrow">Sources<\/span>/);
  assert.match(html, /Signups, last 14 days<em> · Google Analytics<\/em>/);

  const facts = renderToStaticMarkup(createElement(ReplyBlocksProvider,
    { read: async () => ({ ok: true as const, data }), version: 1 },
    createElement(ReplyView, { source: splitReply(replyExamples[0].reply).program!, streaming: false })));
  assert.match(facts, /aria-label="Went out yesterday" aria-busy="true"/);
  assert.match(facts, /Loading…/);
  assert.match(facts, /<h4 class="rb-eyebrow">Went out yesterday<\/h4>/, "the block says what it lists");
  assert.match(facts, /<button type="button" disabled="">Why did r\/selfhosted do best\?/, "no chips to click while the chat can't send");

  const groups = renderToStaticMarkup(createElement(ReplyView, { source: splitReply(replyExamples[3].reply).program!, streaming: false }));
  assert.match(groups, /<section class="rb-section"><h4>What works<\/h4>/, "each group has its heading");
  assert.match(groups, /<h4>What needs work<\/h4>/);
  assert.doesNotMatch(groups, /data-numbered/, "points of equal weight get dots, not numbers");
  assert.match(groups, /class="rb-icon" data-tone="good"/, "a check marks what works");
  assert.match(groups, /class="rb-icon" data-tone="warning"/);
  assert.match(groups, /class="rb-icon" data-tone="bad"/);

  const videos = renderToStaticMarkup(createElement(ReplyView, { source: splitReply(replyExamples[4].reply).program!, streaming: false }));
  assert.match(videos, /class="rb-gallery"/);
  assert.match(videos, /<a class="rb-video" href="https:\/\/www.youtube.com\/watch\?v=Aa1Bb2Cc3Dd" target="_blank" rel="noopener noreferrer">/);
  assert.match(videos, /src="https:\/\/i.ytimg.com\/vi\/Aa1Bb2Cc3Dd\/hqdefault.jpg"/);
  assert.match(videos, /New subscribers/);
});

/** Every part the library offers, as the model would write it. */
const catalog = `root = Card([head, said, code, nums, charts, tabs, media, facts])
head = CardHeader("Launch week", "What happened and what's next")
said = Quote("This saved me a weekend of setup.", "u/selfhoster", "Reddit", "https://reddit.com/r/selfhosted/1")
code = CodeBlock("html", "<meta name=\\"robots\\" content=\\"index\\">")
nums = Kpis([k1, k2])
k1 = Kpi("Visits", 4210, "compact", 3900, "up", null, Trend([3, 4, 5, 4, 6, 7, 8]))
k2 = Kpi("Signups", 31, "number", 40, "up", null, Progress(50))
charts = SectionBlock([s1, s2], false)
s1 = SectionItem("where", "Where visits came from", [c1, c2])
c1 = Chart("Visits by channel", [Bars(["Search", "Reddit", "Email"], [Series("Visits", [2100, 1300, 810])])])
c2 = Chart("From visit to paid plan", [Funnel(["Visits", "Signups", "Paid"], [4210, 31, 4])])
s2 = SectionItem("goals", "Goals", [c3, c4])
c3 = Chart("This month", [Goal("Signups", 31, 50), Goal("Posts", 18, 20)])
c4 = Chart("Top pages", [Leaderboard(["/docs", "/pricing"], [1200, 640], "number")], "Last 7 days")
tabs = Tabs([t1, t2])
t1 = TabItem("a", "Subject A", [TextContent("Your first campaign, in 10 minutes")])
t2 = TabItem("b", "Subject B", [TextContent("Self-host your marketing team")])
media = Gallery([Video("https://vimeo.com/1", "Launch teaser"), Asset("launch-week", "hero-image")])
facts = SectionBlock([f1, f2])
f1 = SectionItem("needs", "Needs you", [NeedsYou(), Campaign("buying-intent")])
f2 = SectionItem("post", "Tomorrow's post", [Publication("buying-intent", "pub_123")])`;

test("Every part of the library parses, and draws without a picture from the model", () => {
  const { root, meta } = parser.parse(catalog);
  assert.equal(root?.typeName, "Card");
  assert.deepEqual(meta.errors, []);
  assert.deepEqual(meta.unresolved, []);
  const html = renderToStaticMarkup(createElement(ReplyBlocksProvider,
    { read: async () => ({ ok: true as const, data }), readPublication: async () => ({ ok: false as const, message: "x" }), version: 1 },
    createElement(ReplyView, { source: catalog, streaming: false })));
  assert.match(html, /<figure class="rb-quote"><blockquote>This saved me a weekend of setup.<\/blockquote>/);
  assert.match(html, /<pre><code>&lt;meta name=&quot;robots&quot;/);
  assert.match(html, /role="tablist"/);
  assert.match(html, /<a class="rb-video" href="https:\/\/vimeo.com\/1"[^>]*><span class="rb-still" data-empty="">/, "no still for a video YouTube doesn't host");
  assert.match(html, /aria-label="Tasks that need you"/);
  assert.doesNotMatch(html, /<img[^>]+src="(?!https:\/\/i\.ytimg\.com\/)/, "no picture from an address the model wrote");
  assert.doesNotMatch(html, /couldn’t be shown/);

  const unsafe = renderToStaticMarkup(createElement(ReplyView, {
    source: 'root = Card([v])\nv = Video("javascript:alert(1)", "Bad link")', streaming: false,
  }));
  assert.doesNotMatch(unsafe, /href="javascript/);
});

test("A draft that waits for the person gets Approvals' card in the chat, and the rows open it", () => {
  const draft = (fields: Record<string, unknown>) => ({ status: "pending_approval", ...fields }) as unknown as CampaignPublication;
  assert.equal(reviewKind(draft({})), "approve");
  assert.equal(reviewKind(draft({ needsPassword: { message: "x" } })), "blocker", "held on them for a password");
  assert.equal(reviewKind(draft({ status: "failed", deliveryIssue: { error: "Token expired" } })), "blocker");
  assert.equal(reviewKind(draft({ status: "published" })), "look");
  assert.equal(reviewKind(draft({ status: "approved" })), "look");

  const source = "root = Card([w, n])\nw = Waiting()\nn = NeedsYou()";
  const read = async () => ({ ok: true as const, data });
  const inChat = renderToStaticMarkup(createElement(ReplyBlocksProvider, {
    read, version: 1, readPublication: async () => ({ ok: false as const, message: "x" }), readTask: async () => ({ ok: false as const, message: "x" }),
  }, createElement(ReplyView, { source, streaming: false })));
  assert.match(inChat, /aria-label="Waiting for your OK" aria-busy="true"/, "the rows wait for the workspace's read");
});

test("a platform to connect shows as a card with Connect to the campaign's Tools, in the platform's colour", () => {
  const source = 'root = Card([c, s])\nc = ConnectChannel("instagram", "social-community")\ns = TextContent("Your post is saved as a draft, so nothing is lost.", "small")';
  const html = renderToStaticMarkup(createElement(ReplyView, { source, streaming: false }));
  assert.match(html, /<section class="rb-connect" style="--rb-accent:#f00276" aria-label="Connect Instagram">/);
  assert.match(html, /<p><strong>Connect Instagram<\/strong> — so OMA can post for you\.<\/p>/);
  assert.match(html, /aria-label="Not now: hide Connect Instagram"/);
  assert.match(html, /<a class="rb-connect-go" href="\/campaigns\/social-community\?view=tools">Connect<\/a>/);
  assert.match(html, /Your post is saved as a draft, so nothing is lost\./);
});

test("a source opens its Console page or its web page, and one with no link is plain text", () => {
  assert.deepEqual(sourceLink("/brand/playbook"), { href: "/brand/playbook", inside: true });
  assert.deepEqual(sourceLink("https://example.com/a"), { href: "https://example.com/a", inside: false });
  for (const unsafe of ["//evil.example", "javascript:alert(1)", "/brand?x=1", "brand", undefined]) assert.equal(sourceLink(unsafe), null);
  // ReplyCard holds no state, so the test draws it by calling it.
  const markup = renderToStaticMarkup(ReplyCard({ sources: [
    { url: "/brand/playbook", title: "Campaign priorities", sourceName: "Playbook" },
    { title: "Audience size", sourceName: "Brand research" },
  ], children: null }));
  assert.match(markup, /<a title="Campaign priorities · Playbook" href="\/brand\/playbook">/);
  assert.doesNotMatch(markup, /href="\/brand\/playbook"[^>]*target=/);
  assert.match(markup, /<span title="Audience size · Brand research"><b>2<\/b>/);
});

test("A card leaves out a part it couldn't build, and draws nothing when that was all it had", () => {
  const render = (source: string) => renderToStaticMarkup(createElement(ReplyView, { source, streaming: false }));
  const mixed = render('root = Card([bad-name, ok])\nok = TextContent("Both fixes are ready.")\nbad-name = TextContent("Lost")');
  assert.match(mixed, /Both fixes are ready\./);
  assert.doesNotMatch(mixed, />(0|NaN)</, "no bare value shows");
  assert.doesNotMatch(render('root = Card([at-risk])\nat-risk = TextContent("Lost")'), /rb-card/);
});

/** The OpenUI chat parts the OMA Chat library draws, with the copy of its docs. */
const openuiParts = `root = Card([head, sub, md, note, quiet, tags, tag, list, steps, receipt, numbers, metric, who, acts, more, rows, slides, row])
head = CardHeader("Reddit plan", "Runs Mon, Wed and Fri")
sub = InlineHeader("This week", "3 jobs, 1 waiting on you")
md = MarkDownRenderer("### Why these communities?\nThey allow vendor replies when you say who you are.", "sunk")
note = Callout("danger", "Two replies are waiting", "Approve them so they go out today.")
quiet = TextCallout("info", "Heads up", "Reddit limits new accounts to 2 posts a day.")
tags = TagBlock(["Runs every day", "Reddit and X"])
tag = Tag("Posted", null, "md", "success")
list = ListBlock([ListItem("Answer the question first", "Then say who you are"), ListItem("Scout", "Finds people asking", "search", @ToAssistant("Tell me about Scout"))], "number")
steps = Steps([StepsItem("Connect and learn the rules", "Connect Reddit, X and your blog", "done"), StepsItem("Find people asking", "Mon, Wed and Fri", "current"), StepsItem("You approve, then it posts", "Nothing posts without your OK")])
receipt = EntityList([{left: "Search for threads", right: "Mon, Wed, Fri"}, {left: "Draft replies", right: "Every day"}], "default", {left: "Step", right: "When"}, {left: "Total", right: "3 jobs"})
numbers = Stack([Text("17", "replies", "md", true, "number"), Separator("vertical", false), Text("4", "pages", "md", true)], "row", "s")
metric = Metric("1,284", "1,102", {direction: "up", value: "12%"}, "replies this month")
who = IconText("Five agents", "Working on your plan", "users", "info", "m", "horizontal")
acts = Buttons([Button("Approve plan"), Button("Ask for changes", null, "secondary"), Button("Delete reply", null, "tertiary", "destructive")])
more = IconButton("Edit draft", "pencil", null, "secondary", "medium", "circle")
rows = Accordion([AccordionItem("why", "Why these communities?", [TextContent("They allow vendor replies.")]), AccordionItem("limits", "Posting limits", [TextContent("Two a day.")])])
slides = Carousel([[CardHeader("r/selfhosted", "12 threads this week"), Tag("Hot", null, "sm", "warning")], [CardHeader("r/opensource", "5 threads this week"), Tag("Steady", null, "sm", "info")]], "sunk")
row = Separator()`;

test("OpenUI's chat parts parse and draw as the OMA Chat library", () => {
  const { root, meta } = parser.parse(openuiParts);
  assert.equal(root?.typeName, "Card");
  assert.deepEqual(meta.errors, []);
  assert.deepEqual(meta.unresolved, []);
  const html = renderToStaticMarkup(createElement(ReplyBlocksProvider, { ask: () => {}, read: async () => ({ ok: true as const, data }), version: 1 },
    createElement(ReplyView, { source: openuiParts, streaming: false })));
  assert.doesNotMatch(html, /couldn’t be shown/);
  assert.match(html, /<div class="rb-inline-header"><h4>This week<\/h4><p>3 jobs, 1 waiting on you<\/p><\/div>/);
  assert.match(html, /class="rb-md" data-variant="sunk"/);
  assert.match(html, /class="rb-callout" data-tone="danger"/);
  assert.match(html, /class="rb-text-callout" data-tone="info"/);
  assert.match(html, /<span class="rb-tag" data-size="md" data-variant="success">Posted<\/span>/);
  assert.match(html, /<ol class="rb-list" data-numbered="true"><li><b aria-hidden="true">1<\/b>/);
  assert.match(html, /<li><button type="button"><b aria-hidden="true">2<\/b><span><strong>Scout<\/strong>/, "a row with an action is a button");
  assert.match(html, /<li data-state="done">/);
  assert.match(html, /<li data-state="current">/);
  assert.match(html, /<li data-state="upcoming">/, "a step with no state is still to come");
  assert.match(html, /<dl class="rb-entities" data-size="default"><div class="rb-entity" data-kind="header"><dt>Step<\/dt><dd>When<\/dd>/);
  assert.match(html, /data-kind="footer"><dt>Total<\/dt><dd>3 jobs<\/dd>/);
  assert.match(html, /class="rb-separator" data-orientation="vertical" role="separator" aria-orientation="vertical"/);
  assert.match(html, /<s>1,102<\/s><span class="rb-trend" data-direction="up" aria-label="up 12 percent">/);
  assert.match(html, /class="rb-tile" data-variant="info"/);
  assert.match(html, /<button type="button" class="rb-button" data-variant="primary" data-type="normal" data-size="medium">Approve plan<\/button>/);
  assert.match(html, /data-variant="tertiary" data-type="destructive" data-size="medium">Delete reply<span aria-hidden="true">→<\/span>/);
  assert.match(html, /class="rb-icon-button" data-variant="secondary" data-size="medium" data-shape="circle" aria-label="Edit draft"/);
  assert.match(html, /aria-expanded="false"[^>]*><span>Why these communities\?<\/span>/, "accordion rows start closed");
  assert.match(html, /class="rb-carousel" data-variant="sunk"/);
  assert.match(html, /aria-label="Next"/);

  const streaming = renderToStaticMarkup(createElement(ReplyView, { source: 'root = Card([b])\nb = Buttons([Button("Approve plan")])', streaming: true }));
  assert.match(streaming, /data-size="medium" disabled="">Approve plan/, "no acting on half an answer");
});

test("A press in a reply sends the person's next message, with a form's values, or opens a safe link", () => {
  assert.deepEqual(replyAction({ type: "continue_conversation", params: {}, humanFriendlyMessage: "Approve plan" }), { kind: "say", text: "Approve plan" });
  assert.deepEqual(replyAction({
    type: "continue_conversation", params: {}, humanFriendlyMessage: "Add community", formName: "add",
    formState: { add: { community: { value: "r/selfhosted" }, perDay: { value: "2" }, channels: { value: { reddit: true, x: false } } } },
  }), { kind: "say", text: "Add community\n\n- community: r/selfhosted\n- perDay: 2\n- channels: reddit" });
  assert.deepEqual(replyAction({ type: "open_url", params: { url: "/approvals" }, humanFriendlyMessage: "" }), { kind: "open", href: "/approvals", inside: true });
  assert.deepEqual(replyAction({ type: "open_url", params: { url: "https://example.com/a" }, humanFriendlyMessage: "" }),
    { kind: "open", href: "https://example.com/a", inside: false });
  assert.equal(replyAction({ type: "open_url", params: { url: "javascript:alert(1)" }, humanFriendlyMessage: "" }), null);
  assert.equal(replyAction({ type: "continue_conversation", params: {}, humanFriendlyMessage: "  " }), null);
  assert.equal(replyAction({ type: "delete_everything", params: {}, humanFriendlyMessage: "Go" }), null);
});
