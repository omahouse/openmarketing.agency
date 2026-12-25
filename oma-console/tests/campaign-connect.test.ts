/** Verifies the connect step: which tools count as connected, and what each card offers until they are. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AppLoginAlert, AppLoginFix, AppLoginSettings } from "../components/app-login";
import { CampaignConnect } from "../components/campaign-connect";
import { appLoginProblem, toolConnected, unconnectedTools } from "../lib/campaign-tools-view";
import { readToolsLaterCookie, toolsLaterCampaigns, toolsLaterCookieValue } from "../lib/tools-later";
import type { CampaignToolConnections, ToolIntegration } from "../lib/server/agent-workspace";

const binding = { source: "oma-managed", instance_id: "inst_0123456789ab", app_id: "wordpress",
  deployment_id: "74f98ef1-888f-4fb8-ad4e-89eb1c38ff1c" } as const;
const deployment = { instance_id: binding.instance_id, app_id: binding.app_id, deployment_id: binding.deployment_id,
  state: "running", url: "http://blog.local/" };
const base = {
  local: false, binding: null, explicit: false, effective_source: null, deployments: [], local_status: "unsupported",
  external_endpoints: [], applied: true,
};
const youtube: ToolIntegration = { ...base, id: "youtube", name: "YouTube", composio: "youtube" };
const wordpress: ToolIntegration = { ...base, id: "wordpress", name: "WordPress", composio: "wordpress_com", local: true,
  binding, explicit: true, effective_source: "oma-managed", deployments: [deployment], local_status: "ready" };
const ghost: ToolIntegration = { ...base, id: "ghost", name: "Ghost", composio: null, local: true, local_status: "missing" };
const status = (integrations: ToolIntegration[], connections: Record<string, boolean | null> = {}): CampaignToolConnections =>
  ({ configured: true, connections, revision: "a".repeat(64), integrations });

test("a tool counts as connected only when its saved source works now", () => {
  assert.equal(toolConnected(wordpress, status([wordpress])), true);
  assert.equal(toolConnected({ ...wordpress, deployments: [{ ...deployment, state: "stopped" }] }, status([])), false);
  assert.equal(toolConnected(youtube, status([], { youtube: true })), false, "a signed-in account still needs choosing");
  const viaComposio = { ...youtube, binding: { source: "composio" as const } };
  assert.equal(toolConnected(viaComposio, status([], { youtube: true })), true);
  assert.equal(toolConnected(viaComposio, status([], { youtube: false })), false);
  assert.equal(toolConnected({ ...viaComposio, composio_instant: true }, status([])), true);
  assert.equal(toolConnected(viaComposio, { ...status([], { youtube: true }), configured: false }), false);
  const viaEndpoint = { ...youtube, binding: { source: "external-mcp" as const, endpoint_id: "approved-1" } };
  assert.equal(toolConnected({ ...viaEndpoint, external_endpoints: [{ id: "approved-1", name: "Hub" }] }, status([])), true);
  assert.equal(toolConnected(viaEndpoint, status([])), false);
  assert.deepEqual(unconnectedTools(status([wordpress, youtube, ghost])).map(({ id }) => id), ["youtube", "ghost"]);
});

function renderConnect(props: Partial<ComponentProps<typeof CampaignConnect>> & { initial?: CampaignToolConnections }) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, createElement(CampaignConnect, {
    campaign: { id: "launch", name: "Feature Tutorials", revision: "a".repeat(64), installed: false, running: false },
    save: async () => ({ staged: true }), signIn: async () => ({ url: "https://connect.composio.dev/link/lk_fixture" }),
    remove: async () => ({ staged: true }), startRun: async () => ({}),
    updateAppLogin: async () => ({ done: true }), ...props,
  })));
}

test("shows each needed tool with one way to connect it, and keeps Start shut until all are connected", () => {
  const html = renderConnect({ initial: status([youtube, wordpress, ghost]) });
  assert.match(html, /<span class="cnx-campaign">Feature Tutorials<\/span><h1>Connect these to start<\/h1>/);
  assert.match(html, /<h2 id="cnx-needed">Needed to start<\/h2>/);
  assert.equal(html.match(/<article class="cnx-card"/g)?.length, 3);
  // YouTube signs in through Composio; WordPress is already running on the user's server; Ghost installs there.
  assert.match(html, /YouTube<\/strong><p class="cnx-caption">Composio opens the YouTube sign-in\. Sign in to the account OMA should use, then come back here\.<\/p><button[^>]*>Sign in with YouTube</);
  assert.doesNotMatch(html, /composio-wallet/, "no Instant tool, no wallet note");
  assert.match(html, /data-on="true"[^]*?WordPress<\/strong><p class="cnx-caption">Runs on your server · blog\.local<\/p><span class="cnx-done ds-cushion" data-tone="white">/);
  assert.match(html, /Ghost<\/strong><p class="cnx-caption">We set up Ghost on your own server\.<\/p><a [^>]*href="\/apps\?app=ghost&amp;intent=install&amp;campaign=launch"[^>]*>Install Ghost</);
  assert.doesNotMatch(html, /How to connect/, "a connected tool or a one-way tool has no switch");
  assert.match(html, /<span>1 of 3 connected<\/span>/);
  assert.match(html, /<span class="cnx-start-idle" aria-disabled="true">Start campaign<\/span><button type="button" class="cnx-later">Set up later<\/button>/);
  assert.match(html, /src="\/design-system\/logos\/youtube\.svg"/);
  // Every card, connected or not, can take its tool off the campaign.
  assert.equal(html.match(/<button type="button" class="cnx-remove">Remove from campaign<\/button>/g)?.length, 3);

  // A tool that works both ways starts on Connect; Self-host would use the app already running on the server.
  const both = renderConnect({ initial: status([{ ...wordpress, binding: null, explicit: false }]) });
  assert.match(both, /role="radiogroup" aria-label="How to connect WordPress"><button type="button" role="radio" aria-checked="true" data-on="true">Connect<\/button><button type="button" role="radio" aria-checked="false">Self-host<\/button>/);
});

test("sends a missing Composio setup to Settings, and offers Start once every tool is connected", () => {
  const unset = renderConnect({ initial: { ...status([youtube]), configured: false } });
  assert.match(unset, /Add your Composio key in Settings to connect YouTube\.[^]*href="\/settings#composio-url"[^>]*>Open Settings</);

  const ready = renderConnect({ initial: status([wordpress]) });
  assert.match(ready, /<span>All set<\/span>/);
  assert.doesNotMatch(ready, /cnx-later/, "nothing to continue without");
  assert.match(ready, /<input type="hidden" name="state" value="resumed"\/><button[^>]*class="ds-cushion cnx-start ds-pop"[^>]*>Start campaign/);

  const resume = renderConnect({ initial: status([wordpress]),
    campaign: { id: "launch", name: "Launch", revision: "a".repeat(64), installed: true, running: false } });
  assert.match(resume, />Resume campaign</);
});

test("an Instant tool's card says it runs on the Composio wallet, with links to turn Instant on and add credits", () => {
  const search: ToolIntegration = { ...base, id: "composio-search", name: "Composio Search", composio: "composio_search", composio_instant: true };
  const html = renderConnect({ initial: status([search], { composio_search: false }) });
  assert.match(html, /<p class="cnx-caption">Composio Search runs on Composio Instant: no account needed, each call is paid from your Composio wallet\.<\/p><div class="composio-wallet cnx-wallet" data-tint="lemon" role="note">/);
  assert.match(html, /href="https:\/\/dashboard\.composio\.dev\/~\/project\/settings\/general"[^>]*>Turn on Instant</);
  assert.match(html, /href="https:\/\/dashboard\.composio\.dev\/~\/org\/settings\/billing"[^>]*>Check wallet &amp; add credits</);
  const signedIn = renderConnect({ initial: status([search], { composio_search: true }) });
  assert.doesNotMatch(signedIn, /composio-wallet/, "the person's own account runs it");
});

test("on a hosting service's Composio, no card asks the owner to set Composio up or pay for it", () => {
  const search: ToolIntegration = { ...base, id: "composio-search", name: "Composio Search", composio: "composio_search", composio_instant: true };
  const x: ToolIntegration = { ...base, id: "x", name: "X (Twitter)", composio: "twitter", connectable: false };
  const html = renderConnect({ initial: { ...status([search, x, youtube]), hostKeys: true } });
  assert.match(html, /<p class="cnx-caption">Composio Search needs no account\.<\/p><button[^>]*>Use Composio Search<\/button>/);
  // Nothing the owner does connects X here, so its card offers only to remove it.
  assert.match(html, /<p class="cnx-caption">X \(Twitter\) can’t be connected here yet\. Remove it to run this campaign without it\.<\/p><button type="button" class="cnx-remove"/);
  assert.match(html, />Sign in with YouTube<\/button>/);
  assert.doesNotMatch(html, /wallet|Instant|credentials|(dashboard|docs)\.composio\.dev/);
});

test("remembers each campaign the user continued without its tools", () => {
  assert.deepEqual(toolsLaterCampaigns(undefined), []);
  const first = toolsLaterCookieValue(undefined, "launch");
  assert.equal(first, "oma-tools-later=launch; Path=/; Max-Age=31536000; SameSite=Lax");
  const value = readToolsLaterCookie(`oma-chat-minimized=1; ${first.split(";")[0]}`);
  assert.equal(value, "launch");
  const both = toolsLaterCookieValue(value, "social").split(";")[0].split("=")[1];
  assert.deepEqual(toolsLaterCampaigns(both), ["launch", "social"]);
  assert.deepEqual(toolsLaterCampaigns(toolsLaterCookieValue(both, "launch").split(";")[0].split("=")[1]), ["social", "launch"]);
  assert.deepEqual(toolsLaterCampaigns("launch.Bad!.<x>.social"), ["launch", "social"], "only campaign IDs are read back");
});

const product = { url: "https://app.tallyloop.example/dashboard", why: "The tutorials record your app.", noSignIn: false, saved: null };
const account = { id: "vault_1", origin: "https://app.tallyloop.example", identifier: "demo@tallyloop.example", state: "pending", note: "" } as const;

test("asks for the product's test account beside the tools, and keeps Start shut until it has one", () => {
  const html = renderConnect({ initial: status([wordpress]), appLogin: product });
  assert.match(html, /app\.tallyloop\.example<\/strong><p class="cnx-caption">The tutorials record your app\. Give it a test account with sample data, not your own\.<\/p>/);
  assert.match(html, /type="url"[^>]*name="url" value="https:\/\/app\.tallyloop\.example\/dashboard"/);
  assert.match(html, /type="password"[^>]*autoComplete="new-password" name="password"/);
  assert.match(html, />It opens without a sign-in<\/button>/);
  assert.match(html, /<span>1 of 2 ready<\/span>/);
  assert.match(html, /cnx-start-idle/);

  for (const appLogin of [{ ...product, saved: account }, { ...product, noSignIn: true }]) {
    const ready = renderConnect({ initial: status([wordpress]), appLogin });
    assert.match(ready, /<span>All set<\/span>/);
    assert.doesNotMatch(ready, /type="password"/);
    assert.match(ready, />Start campaign/);
  }
  // A campaign that needs no tools still asks for the account.
  assert.match(renderConnect({ initial: status([]), appLogin: product }), /<span>0 of 1 ready<\/span>/);
});

test("the Setup tab shows whether the account works, and never its password", () => {
  const render = (login: ComponentProps<typeof AppLoginSettings>["login"]) => renderToStaticMarkup(
    createElement(AppLoginSettings, { campaignId: "launch", login, update: async () => ({}) }));
  const missing = render(product);
  assert.match(missing, /<section class="set-section" id="app-sign-in"/, "OMA's chat links to this section");
  assert.match(missing, /name="password"/, "open on the form while the account is missing");
  const works = render({ ...product, saved: { ...account, state: "works" } });
  assert.match(works, /demo@tallyloop\.example · OMA signed in with it/);
  assert.doesNotMatch(works, /name="password"/);
  assert.match(render({ ...product, saved: { ...account, state: "failed", note: "It asks for a code by email." } }),
    /role="alert">demo@tallyloop\.example · OMA couldn’t sign in: It asks for a code by email\./);
  assert.match(render({ ...product, noSignIn: true }), /Opens without a sign-in<\/span>/);
});

test("the Overview warns while the account is missing or failed, and Approvals offers the form to fix it", () => {
  const failed = { ...product, saved: { ...account, state: "failed" as const, note: "It asks for a code by email." } };
  assert.equal(appLoginProblem(product), "missing");
  assert.equal(appLoginProblem(failed), "failed");
  assert.equal(appLoginProblem({ ...product, saved: account }), undefined, "a saved account waits for its check quietly");
  assert.equal(appLoginProblem({ ...product, noSignIn: true }), undefined);

  const alert = (login: ComponentProps<typeof AppLoginAlert>["login"]) =>
    renderToStaticMarkup(createElement(AppLoginAlert, { login, href: "/campaigns/launch?view=settings#app-sign-in" }));
  assert.match(alert(product), /<strong>app\.tallyloop\.example needs a test account<\/strong>[^]*>Add account<\/a>/);
  assert.match(alert(failed), /<strong>OMA couldn’t sign in to app\.tallyloop\.example<\/strong><span>It asks for a code by email\. Save another account, and OMA tries again\.<\/span>[^]*href="\/campaigns\/launch\?view=settings#app-sign-in"[^>]*>Fix account</);
  assert.equal(alert({ ...product, saved: { ...account, state: "works" } }), "");

  const fix = renderToStaticMarkup(createElement(AppLoginFix, { campaignId: "launch", login: failed, update: async () => ({}), onSaved: () => {} }));
  assert.match(fix, /OMA closes this question and tries the new one\./);
  assert.match(fix, /name="identifier" value="demo@tallyloop\.example"/, "the saved email is filled in");
  assert.match(fix, /type="password"[^>]*name="password"/);
  assert.doesNotMatch(fix, /value="[^"]*w0rd/);
  assert.match(fix, />Save and try again</);
});
