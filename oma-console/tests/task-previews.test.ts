/** A blocked task's linked previews: which links count, and a kit (profile kit, reply notes) read per item with signed files. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test, type TestContext } from "node:test";

import { previewLinks, type TaskPreview } from "../lib/server/task-previews";

test("finds Console links and workspace paths to previews, versioned ones first, at most three", () => {
  assert.deepEqual(previewLinks([
    "Kit: http://localhost:3000/previews/social/profile-kit?version=2 and again /previews/social/profile-kit",
    "Slides in oma/previews/social/statcard-carousel/v3/slide-1.jpg", null,
    "/previews/social/one /previews/social/two",
  ]), [
    { campaign: "social", name: "profile-kit", version: 2 },
    { campaign: "social", name: "statcard-carousel", version: 3 },
    { campaign: "social", name: "one", version: undefined },
  ]);
  assert.deepEqual(previewLinks(["/previews/Bad/../x", "no link"]), []);
});

function stub(t: TestContext, file: string, exports: object) {
  const require = createRequire(import.meta.url);
  const previous = require.cache[file];
  const replacement = new Module(file);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[file] = replacement;
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
}

test("reads a profile kit per platform, with copyable fields and its pictures as signed downloads", async (t) => {
  const require = createRequire(import.meta.url);
  const workspace = require.resolve("../lib/server/agent-workspace");
  const real = require(workspace);
  const kit = { platforms: [
    { platform: "instagram", account: "@precertly2026", where: "Instagram app → Edit profile",
      fields: { Name: "Precertly | Prior auth", Bio: "Prior auth for 2-20 provider practices.", Link: "https://www.precertly.site/", Pronouns: " " },
      avatar: "instagram-avatar.png", banner: "missing.png" },
    { platform: "producthunt", account: "Ana Costa (@ana)", fields: { Headline: "Prior auth, signed by a clinician" } },
    { platform: "Clinic Directory", fields: { Listing: "Precertly" } },
  ] };
  const files = ["index.html", "kit.json", "instagram-avatar.png", "extra-shot.jpg", "brand-sheet.pdf", "fonts/a.woff2"];
  stub(t, workspace, {
    ...real,
    workspaceRequest: async (path: string) => {
      const url = new URL(path, "http://agent");
      if (url.pathname === "/workspace/previews") {
        return { previews: [{ campaign: "social", name: "profile-kit", title: "Profile kit", versions: [
          { version: 2, title: "Profile kit", entry: "index.html", createdAt: "2035-01-01", files: files.length },
          { version: 1, title: "Profile kit", entry: "index.html", createdAt: "2034-12-31", files: 1 }] }] };
      }
      if (url.pathname === "/workspace/previews/social/profile-kit/2") {
        return { campaign: "social", name: "profile-kit", version: 2, title: "Profile kit", entry: "index.html", createdAt: "",
          editedBy: "", files: files.map((path) => ({ path, size: 10, editable: false })) };
      }
      if (url.pathname === "/workspace/previews/social/profile-kit/2/files/kit.json") {
        return { mediaType: "application/json", size: 10, content: Buffer.from(JSON.stringify(kit)).toString("base64") };
      }
      throw new real.WorkspaceRequestError(404, "Not found.");
    },
  });
  for (const file of ["../lib/server/previews", "../lib/server/task-previews"]) delete require.cache[require.resolve(file)];
  const { readTaskPreviews } = require("../lib/server/task-previews") as typeof import("../lib/server/task-previews");

  const [preview, ...rest] = await readTaskPreviews(["See /previews/social/profile-kit", "and /previews/social/gone?version=1"]);
  assert.equal(rest.length, 0, "a preview that is gone is left out");
  assert.equal(preview.version, 2, "an unversioned link opens the newest version");
  assert.equal(preview.open, "/previews/social/profile-kit?version=2");
  const [instagram, ...others] = preview.kit ?? [];
  assert.deepEqual(others.map(({ platform }) => platform), ["product-hunt", "Clinic Directory"],
    "a platform the console knows goes by its own slug, so it gets its name, mark and profile; another keeps its words");
  assert.equal(instagram.account, "@precertly2026");
  assert.deepEqual(instagram.fields.map(({ label }) => label), ["Name", "Bio", "Link"], "in the kit's order, blank fields left out");
  assert.match(instagram.avatar?.url ?? "", /^\/preview-files\/[^/]+\/instagram-avatar\.png$/);
  assert.equal(instagram.banner, undefined, "a picture the preview doesn't hold is left out");
  assert.deepEqual(preview.pictures.map(({ name }) => name), ["extra-shot.jpg"], "the kit's own pictures aren't repeated");
  assert.deepEqual(preview.files.map(({ name }) => name), ["brand-sheet.pdf"], "the page, records and fonts stay on the asset page");
});

async function draw(preview: Partial<TaskPreview>) {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { TaskPreviews } = await import("../app/(console)/(workspace)/approvals/task-previews");
  return renderToStaticMarkup(createElement(TaskPreviews, { previews: [{
    campaign: "launch", name: "profile-kit", title: "Profile kit", version: 1, open: "/previews/launch/profile-kit?version=1", pictures: [], files: [], ...preview,
  }] }));
}

test("draws a profile kit as the profile on each platform, with each part to copy and the pictures to download", async () => {
  const html = await draw({
    campaign: "social", version: 2, open: "/previews/social/profile-kit?version=2",
    files: [{ name: "brand-sheet.pdf", url: "/preview-files/t/brand-sheet.pdf" }],
    kit: [{ platform: "instagram", account: "@precertly2026", where: "Instagram app → Edit profile",
      fields: [{ label: "Name", value: "Precertly | Prior auth" }, { label: "Bio", value: "Prior auth for 2-20 provider practices." }],
      avatar: { name: "instagram-avatar.png", url: "/preview-files/t/instagram-avatar.png" } }],
  });
  assert.match(html, /<strong>Profile kit<\/strong><span class="kit-acts"><a [^>]*download="[^"]+\.txt">[^]*?Download text<\/a><a href="\/previews\/social\/profile-kit\?version=2"[^>]*>Open v2/,
    "its words as one text file, and the page it came from");
  assert.match(html, /<section class="kit-card"[^>]*aria-label="Instagram profile">[^]*class="pk pk-ig"/, "Instagram's own look, not a list of its fields");
  assert.doesNotMatch(html, /kit-fields/);
  assert.match(html, /Set this up yourself<\/b>OMA can’t edit your Instagram profile\. Download the photo, then click any part to copy it\.<small>Instagram app → Edit profile<\/small>/);
  assert.match(html, /class="pk-ig-user">precertly2026</, "the account it is for, where Instagram shows it");
  assert.match(html, /aria-label="Copy bio"><span class="pk-copy-words">Prior auth for 2-20 provider practices\.</);
  assert.match(html, /<img src="\/preview-files\/t\/instagram-avatar\.png" alt="New profile photo"/);
  assert.match(html, /aria-label="Download the profile photo" title="Download precertly2026-photo\.png"/);
  assert.match(html, /download="brand-sheet\.pdf">.*brand-sheet\.pdf<\/a>/);
});

test("draws a launch's kit as the Product Hunt profile and the YouTube channel, with what can't be pasted there to read", async () => {
  const fields = (values: Record<string, string>) => Object.entries(values).map(([label, value]) => ({ label, value }));
  const html = await draw({ kit: [
    { platform: "product-hunt", account: "Ana Costa (@ana)", where: "Product Hunt → your profile → Edit profile", url: "https://www.producthunt.com/@ana",
      fields: fields({ Name: "Ana Costa", Headline: "Building Tidewell", Username: "ana", About: "I build Tidewell.",
        Website: "https://tidewell.example/?ref=producthunt", LinkedIn: "https://linkedin.com/in/ana", Photo: "Add your own real photo." }) },
    { platform: "youtube", account: "@tidewell", where: "", fields: fields({ "Phone verification": "Verify this channel at youtube.com/verify." }) },
  ] });
  const [hunt, youtube] = html.split(/(?=<section class="kit-card")/).slice(1);
  assert.match(hunt, /<header><span[^>]*data-tone="product-hunt"[^>]*>.*?<\/span><strong>Product Hunt<\/strong><a class="kit-open"/,
    "its mark and name; the profile under it says whose it is");
  assert.match(hunt, /class="pk pk-ph"/);
  assert.match(hunt, /<b aria-hidden="true">A<\/b>/, "no photo yet, so its first letter");
  assert.deepEqual([...hunt.matchAll(/aria-label="Copy ([^"]+)"/g)].map(([, part]) => part), ["name", "headline", "username", "about", "website", "linkedin"]);
  assert.match(hunt, /<h4>Links<\/h4>.*Website.*linkedin\.com\/in\/ana/, "a link named after its site stands with the other links");
  assert.match(hunt, /<dt>Photo<\/dt><dd>Add your own real photo\.<\/dd>/, "a photo is added, not pasted");
  assert.match(youtube, /aria-label="YouTube channel"[^]*class="pk pk-yt"/, "the channel too, though the kit changes none of its words");
  assert.match(youtube, /@tidewell/);
  assert.match(youtube, /<dt>Phone verification<\/dt><dd>Verify this channel/);
});

test("a profile kit's head names the account only where the profile itself shows another", async () => {
  const head = async (account: string, fields: { label: string; value: string }[]) =>
    (await draw({ kit: [{ platform: "x", account, where: "", fields: [...fields, { label: "Bio", value: "Linen shirts." }] }] })).match(/<header>.*?<\/header>/)?.[0] ?? "";
  assert.doesNotMatch(await head("Driftwood (@driftwood)", []), /driftwood/i, "the profile under it says both");
  assert.doesNotMatch(await head("@driftwood", [{ label: "Username", value: "@driftwood" }]), /driftwood/);
  assert.match(await head("@driftwood", [{ label: "Username", value: "driftwoodstudio" }]), /<span>@driftwood<\/span>/, "a new handle: this is the account to change");
});

test("a kit without a name that holds no part of a profile stays a list of words to copy", async () => {
  const html = await draw({ kit: [{ platform: "product-hunt", account: "Dana Ortiz", where: "", fields: [{ label: "Your comment", value: "Does it work with Teams?" }] }] });
  assert.match(html, /<dt>Your comment<button type="button" class="kit-copy" aria-label="Copy Product Hunt your comment">.*<\/dt><dd>Does it work with Teams\?<\/dd>/);
  assert.doesNotMatch(html, /class="pk /);
});

test("reads a kit that names itself, such as reply notes, with each item's link and a bad link left out", async (t) => {
  const require = createRequire(import.meta.url);
  const workspace = require.resolve("../lib/server/agent-workspace");
  const real = require(workspace);
  const kit = { title: "Reply notes", platforms: [
    { platform: "product-hunt", account: "Dana Ortiz", where: "Reply under Dana's comment, in your own words",
      url: "https://www.producthunt.com/products/tidewell/launches/tidewell?comment=4821",
      fields: { Comment: "Does it work with Teams?", "Points to answer": "Zoom and Google Meet today; Teams is not supported." } },
    { platform: "product-hunt", account: "Sam Lee", url: "javascript:alert(1)", fields: { Comment: "Love the summaries." } },
  ] };
  const files = ["index.html", "kit.json"];
  stub(t, workspace, {
    ...real,
    workspaceRequest: async (path: string) => {
      const url = new URL(path, "http://agent");
      if (url.pathname === "/workspace/previews") {
        return { previews: [{ campaign: "launch", name: "ph-reply-notes", title: "Reply notes", versions: [
          { version: 4, title: "Reply notes", entry: "index.html", createdAt: "2035-01-01", files: files.length }] }] };
      }
      if (url.pathname === "/workspace/previews/launch/ph-reply-notes/4") {
        return { campaign: "launch", name: "ph-reply-notes", version: 4, title: "Reply notes", entry: "index.html", createdAt: "",
          editedBy: "", files: files.map((path) => ({ path, size: 10, editable: false })) };
      }
      if (url.pathname === "/workspace/previews/launch/ph-reply-notes/4/files/kit.json") {
        return { mediaType: "application/json", size: 10, content: Buffer.from(JSON.stringify(kit)).toString("base64") };
      }
      throw new real.WorkspaceRequestError(404, "Not found.");
    },
  });
  for (const file of ["../lib/server/previews", "../lib/server/task-previews"]) delete require.cache[require.resolve(file)];
  const { readTaskPreviews } = require("../lib/server/task-previews") as typeof import("../lib/server/task-previews");

  const [preview] = await readTaskPreviews(["Reply to 2 new Product Hunt comments: /previews/launch/ph-reply-notes?version=4"]);
  assert.equal(preview.kitTitle, "Reply notes");
  const [dana, sam] = preview.kit ?? [];
  assert.equal(dana.url, "https://www.producthunt.com/products/tidewell/launches/tidewell?comment=4821");
  assert.deepEqual(dana.fields.map(({ label }) => label), ["Comment", "Points to answer"]);
  assert.equal(sam.url, undefined, "only an https link is kept, and a bad one doesn't drop the item");
  assert.equal(sam.account, "Sam Lee");
});

test("draws a titled kit under its own heading, with a link to each item's place", async () => {
  const html = await draw({
    name: "ph-reply-notes", title: "Reply notes", version: 4, open: "/previews/launch/ph-reply-notes?version=4", kitTitle: "Reply notes",
    kit: [{ platform: "product-hunt", account: "Dana Ortiz", where: "Reply under Dana's comment, in your own words",
      url: "https://www.producthunt.com/products/tidewell/launches/tidewell?comment=4821",
      fields: [{ label: "Comment", value: "Does it work with Teams?" }] }],
  });
  assert.match(html, /<strong>Reply notes<\/strong>/);
  assert.doesNotMatch(html, /Profile kit/);
  assert.match(html, /aria-label="Product Hunt · Dana Ortiz"/);
  assert.match(html, /<a class="kit-open" href="https:\/\/www\.producthunt\.com\/products\/tidewell\/launches\/tidewell\?comment=4821" target="_blank" rel="noopener noreferrer">Open on Product Hunt/);
  assert.match(html, /<p class="kit-where">Reply under Dana&#x27;s comment, in your own words<\/p>/);
});
