/**
 * The docs' MCP tool reference (`oma-docs/content/docs/developer/mcp/tools.mdx`) lists exactly the registered tools,
 * each under its own area with its access level, so adding, renaming or removing a tool updates the page too.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { toolAreas } from "../lib/server/mcp/tools";

const page = join(process.cwd(), "..", "oma-docs", "content", "docs", "developer", "mcp", "tools.mdx");
const areaHeadings: Record<string, string> = {
  chat: "Chat", campaigns: "Campaigns", approvals: "Approvals, publications and tasks",
  workspace: "Workspace", settings: "Settings", onboarding: "Onboarding",
};

test("the MCP tool reference lists every registered tool under its area, and nothing else", { skip: !existsSync(page) && "oma-docs isn't checked out" }, () => {
  const text = readFileSync(page, "utf8");
  const sections = new Map(text.split(/^## /m).slice(1).map((section) => [section.slice(0, section.indexOf("\n")).trim(), section]));
  assert.deepEqual([...sections.keys()], Object.keys(toolAreas).map((area) => areaHeadings[area] ?? area));

  for (const [area, { tools }] of Object.entries(toolAreas)) {
    const section = sections.get(areaHeadings[area]) ?? "";
    const listed = [...section.matchAll(/^\| `([a-z0-9_]+)` \| (Read|Write)/gm)].map((match) => ({ name: match[1], access: match[2].toLowerCase() }));
    assert.deepEqual(listed, tools.map((tool) => ({ name: tool.name, access: tool.access })), `${area}: update ${page}`);
  }
});
