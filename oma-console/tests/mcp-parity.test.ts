/**
 * "Everything Console can do is an MCP tool": every server action, route handler method and page must be
 * covered by a tool's `covers` or listed with a reason in an area's `excluded` map. A new Console feature
 * without a tool fails here.
 */

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

import { allTools, excludedEntryPoints } from "../lib/server/mcp/tools";

const root = join(import.meta.dirname, "..");
const app = join(root, "app");

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

/** Every Console entry point, as cover ids. */
function consoleEntryPoints(): string[] {
  const ids: string[] = [];
  for (const path of walk(app)) {
    const file = relative(root, path).split("\\").join("/");
    const source = readFileSync(path, "utf8");
    if (/\.(ts|tsx)$/.test(file) && /^\s*(?:\/\*[\s\S]*?\*\/\s*)?["']use server["']/.test(source)) {
      for (const [, name] of source.matchAll(/export\s+async\s+function\s+(\w+)/g)) ids.push(`action:${file}#${name}`);
    }
    if (/\/route\.ts$/.test(file)) {
      const methods = new Set<string>();
      for (const [, method] of source.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)) methods.add(method);
      for (const [, list] of source.matchAll(/export\s*\{([^}]*)\}/g)) {
        for (const part of list.split(",")) {
          const exported = part.trim().split(/\s+as\s+/).at(-1)?.trim();
          if (exported && METHODS.includes(exported)) methods.add(exported);
        }
      }
      for (const method of methods) ids.push(`route:${file}#${method}`);
    }
    if (/\/page\.tsx$/.test(file)) ids.push(`page:${file}`);
  }
  return ids.sort();
}

function matches(id: string, pattern: string) {
  return pattern.endsWith("**") ? id.startsWith(pattern.slice(0, -2)) : id === pattern;
}

test("every Console server action, route handler and page is an MCP tool or excluded with a reason", () => {
  const tools = allTools();
  const covers = tools.flatMap((tool) => tool.covers);
  const excluded = excludedEntryPoints();
  for (const [id, reason] of Object.entries(excluded)) assert.ok(reason.trim().length >= 10, `${id} needs a reason`);
  const missing = consoleEntryPoints().filter((id) => !covers.some((pattern) => matches(id, pattern))
    && !Object.keys(excluded).some((pattern) => matches(id, pattern)));
  assert.deepEqual(missing, [], "Add an MCP tool (or an excluded reason) for these Console entry points");
});

test("tool covers and exclusions point at Console entry points that exist", () => {
  const entryPoints = consoleEntryPoints();
  const patterns = [...allTools().flatMap((tool) => tool.covers), ...Object.keys(excludedEntryPoints())];
  const stale = patterns.filter((pattern) => !entryPoints.some((id) => matches(id, pattern)));
  assert.deepEqual(stale, []);
});

test("tools are uniquely named, described and scoped", () => {
  const tools = allTools();
  assert.equal(new Set(tools.map((tool) => tool.name)).size, tools.length);
  for (const tool of tools) {
    assert.match(tool.name, /^[a-z][a-z0-9_]{2,63}$/, tool.name);
    assert.ok(tool.description.length >= 20, `${tool.name} needs a description`);
    assert.ok(tool.covers.length > 0, `${tool.name} covers no Console entry point`);
    assert.ok(tool.access === "read" || tool.access === "write");
  }
});
