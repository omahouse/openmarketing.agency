/** Verifies that a draft's editor takes the screen beside its chat: no sidebar, and a chat that can't be closed or expanded. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { createElement, useContext, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import { CampaignChatContext } from "../components/campaign-chat-context";
import { isDraftEditorPath } from "../lib/console-links";

// The shell's sign-out is a server action and its Approvals count asks the server; these tests render without either.
const require = createRequire(import.meta.url);
// Stylesheets the shell imports load as nothing here.
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = {}; };
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/auth.ts": { logoutAction: async () => undefined },
  "../components/use-approvals-waiting.ts": { useApprovalsWaiting: () => 0 },
})) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const { ConsoleShell } = require("../components/console-shell.tsx") as typeof import("../components/console-shell");

const noop = () => undefined;
const router = { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop };

/** Stands in for the chat: says what the shell hands it to draw in its header. */
function Chat() {
  const side = useContext(CampaignChatContext)?.side;
  return createElement("p", { id: "chat" }, `close=${Boolean(side?.close)} expand=${Boolean(side?.expandHref)}`);
}

const shell = (pathname: string, chatMinimized = false) => renderToStaticMarkup(
  createElement(AppRouterContext.Provider, { value: router as never },
    createElement(PathnameContext.Provider, { value: pathname },
      createElement(SearchParamsContext.Provider, { value: new URLSearchParams("from=approvals") as never },
        createElement(ConsoleShell, { email: "owner@example.com", conversation: createElement(Chat), chatMinimized, railOpen: true } as
          ComponentProps<typeof ConsoleShell>, createElement("div", { id: "page" }, "The page"))))));

test("a draft's editor is told apart from the campaign pages around it", () => {
  assert.ok(isDraftEditorPath("/campaigns/launch/drafts/x1"));
  assert.ok(isDraftEditorPath("/campaigns/launch/drafts/x1/"));
  for (const path of ["/campaigns/launch", "/campaigns/launch/drafts", "/campaigns", "/approvals", "/campaigns/launch/drafts/x1/more"]) {
    assert.ok(!isDraftEditorPath(path), path);
  }
});

test("a draft's editor has no sidebar, and its chat is open and can't be closed or taken to its own page", () => {
  const editor = shell("/campaigns/launch/drafts/x1", true);
  assert.match(editor, /class="workbench"[^>]*data-editor="true"/);
  assert.match(editor, /data-chat-minimized="false"/, "a chat folded away elsewhere is open again in the editor");
  assert.doesNotMatch(editor, /class="rail"|class="rail-handle"|Open navigation/, "no sidebar, its handle or the phone's menu");
  assert.doesNotMatch(editor, /class="workbench-chat-fold"/, "no launcher to bring a folded chat back");
  assert.match(editor, /close=false expand=false/);
  assert.match(editor, /The page/);

  const campaign = shell("/campaigns/launch");
  assert.doesNotMatch(campaign, /data-editor/);
  assert.match(campaign, /<nav class="rail" aria-label="Main">/);
  assert.match(campaign, /class="rail-handle"/);
  assert.match(campaign, /close=true expand=true/, "every other page keeps the chat's close and full screen");
});
