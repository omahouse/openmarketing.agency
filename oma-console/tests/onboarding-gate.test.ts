/** Checks where a console page sends someone in the middle of onboarding, and when the console is theirs. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test, type TestContext } from "node:test";

import type { OnboardingPhase } from "../lib/onboarding-progress";

const require = createRequire(import.meta.url);
const real = { workspace: require("../lib/server/agent-workspace.ts") as typeof import("../lib/server/agent-workspace") };

function stub(t: TestContext, path: string, exports: object) {
  const file = require.resolve(path);
  const previous = require.cache[file];
  const replacement = new Module(file);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[file] = replacement;
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
}

function fresh<T>(t: TestContext, path: string): T {
  const file = require.resolve(path);
  const previous = require.cache[file];
  delete require.cache[file];
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
  return require(file) as T;
}

type World = { configured?: boolean; setup?: "done" | "skipped" | null; delivered?: boolean; marks?: Record<string, string> };

/** The gate over a stubbed world; `marked` collects the marks it writes. */
function gate(t: TestContext, { configured = true, setup = "done", delivered = true, marks = {} }: World = {}) {
  const marked: string[] = [];
  stub(t, "../lib/server/agent-workspace.ts", { ...real.workspace, workspaceConfigured: () => configured });
  stub(t, "../lib/server/project-setup.ts", {
    readProjectSetup: () => setup === null ? undefined
      : { setup: { status: setup }, ...(delivered && setup === "done" ? { delivery: { boardStarted: true } } : {}) },
    isProjectSetupComplete: (project?: { setup: { status: string }; delivery?: object }) =>
      project?.setup.status === "skipped" || Boolean(project?.delivery),
  });
  stub(t, "../lib/server/user-marks.ts", { readUserMarks: () => marks, setUserMark: (_: string, mark: string) => marked.push(mark) });
  stub(t, "../lib/server/onboarding-progress.ts", { readOnboarding: async () => { throw new Error("pass a reader"); } });
  const { onboardingStep } = fresh<typeof import("../lib/server/onboarding-gate")>(t, "../lib/server/onboarding-gate.ts");
  return { marked, step: (read: (id: string) => Promise<unknown>) => onboardingStep("owner", read as never) };
}

const phase = (value: OnboardingPhase) => async () => ({ progress: { phase: value } });

test("a console page sends someone mid-onboarding back to their step", async (t) => {
  for (const [value, to] of [["starting", "/onboarding/progress"], ["researching", "/onboarding/progress"], ["review", "/onboarding/progress"]] as const) {
    await t.test(value, async (t) => {
      const { step, marked } = gate(t);
      assert.equal(await step(phase(value)), to);
      assert.deepEqual(marked, []);
    });
  }
  await t.test("no link given yet: the first screen", async (t) => {
    assert.equal(await gate(t, { setup: null }).step(phase("starting")), "/onboarding");
    assert.equal(await gate(t, { delivered: false }).step(phase("starting")), "/onboarding");
  });
});

test("the console is theirs once the plan is confirmed, setup was skipped, or there is no agent workspace", async (t) => {
  await t.test("confirmed: open, and remembered so later pages don't ask oma-agent", async (t) => {
    for (const value of ["launching", "saved"] as const) {
      const { step, marked } = gate(t);
      assert.equal(await step(phase(value)), null);
      assert.deepEqual(marked, ["plan-confirmed"]);
    }
    let asked = false;
    assert.equal(await gate(t, { marks: { "plan-confirmed": "1" } }).step(async () => { asked = true; return phase("review")(); }), null);
    assert.equal(asked, false);
  });
  await t.test("skipped or no workspace", async (t) => {
    assert.equal(await gate(t, { setup: "skipped" }).step(phase("starting")), null);
    assert.equal(await gate(t, { configured: false, setup: null }).step(phase("starting")), null);
  });
  await t.test("oma-agent unreachable: the page says so itself instead of bouncing", async (t) => {
    const { step } = gate(t);
    assert.equal(await step(async () => { throw new real.workspace.WorkspaceRequestError(503, "down"); }), null);
    await assert.rejects(step(async () => { throw new TypeError("bug"); }), TypeError);
  });
});
