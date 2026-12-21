/** Helpers the chat area's MCP tools share: the agent-setup guard and waiting for a chat turn's reply. */

import type { AgentRun } from "../../../agent-chat";
import { getDb } from "../../../db";
import { workspaceConfigured } from "../../agent-workspace";
import { McpToolError } from "../registry";

/** How long a tool waits for a reply by default, and at most, in seconds. */
export const defaultWaitSeconds = 120;
export const maxWaitSeconds = 600;
/** How often a waiting tool reads the run, as Console's chat polls it. */
export const pollMs = 1500;

/**
 * `requireAgentSetup` without its browser redirect: the same check (`needsAgentSetup`), answered with words the
 * MCP client can act on. Read inline so this file does not import the `server-only` marker module.
 */
export function ensureAgentSetup(userId: string, message = "Finish connecting oma-agent in Console (Agent setup) first.") {
  const row = getDb().prepare("SELECT agent_setup_complete FROM users WHERE id = ?").get(userId) as { agent_setup_complete?: number } | undefined;
  if (workspaceConfigured() && row?.agent_setup_complete !== 1) throw new McpToolError(message, { code: "agent_setup_required" });
}

/** Resolve after `ms`, or as soon as `signal` aborts (never rejects). */
export function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted || ms <= 0) return resolve();
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

type Waitable = { status: string; phase?: string; prompt?: unknown };

/** A run that needs nothing more from the waiting tool: it finished, or it asks the owner something. */
export function settled(run: Waitable) {
  return run.status !== "running" || Boolean(run.prompt) || run.phase === "waiting_for_answer" || run.phase === "waiting_for_approval";
}

/** Read `read` until the run settles, `seconds` pass, or the client cancels; returns the last state read. */
export async function waitForRun<T extends Waitable>(read: () => Promise<T>, seconds: number, signal: AbortSignal, interval = pollMs): Promise<T> {
  const deadline = Date.now() + Math.max(0, Math.min(seconds, maxWaitSeconds)) * 1000;
  for (;;) {
    const run = await read();
    const left = deadline - Date.now();
    if (settled(run) || left <= 0 || signal.aborted) return run;
    await pause(Math.min(interval, left), signal);
  }
}

/** Steering the turn did not use comes back without the campaign context line, as Console puts it back in the composer. */
function unusedSteer(text: string | undefined, campaignId?: string) {
  if (!text) return undefined;
  const suffix = campaignId ? "\n\nCampaign ID: " + campaignId : "";
  const words = suffix && text.endsWith(suffix) ? text.slice(0, -suffix.length) : text;
  return words.trim() || undefined;
}

/** A chat run as an MCP client reads it: the reply, the question the agent asks, or that it is still working. */
export function describeTurn(handle: string, run: AgentRun | { status: "cancelled" }, campaignId?: string) {
  if (run.status === "completed") {
    const steer = unusedSteer(run.pendingSteer, campaignId);
    return {
      handle, status: "completed" as const, reply: run.answer,
      ...(steer && { unused_guidance: steer, note: "The turn finished before using your guidance. You can send it as a follow-up." }),
    };
  }
  if (run.status === "failed") {
    const steer = unusedSteer(run.pendingSteer, campaignId);
    return {
      handle, status: "failed" as const, error: run.failureReason ?? "This turn didn’t finish. Try again.",
      ...(steer && { unused_guidance: steer }),
    };
  }
  if (run.status === "cancelled") return { handle, status: "cancelled" as const };
  if (run.prompt || run.phase === "waiting_for_answer" || run.phase === "waiting_for_approval") {
    return {
      handle, status: "needs_input" as const, phase: run.phase, ...(run.prompt && { prompt: run.prompt }),
      next: run.prompt?.kind === "approval"
        ? "Call answer_chat_prompt with this handle, the prompt's id and generation, kind \"approval\" and answer \"once\" (allow) or \"deny\"."
        : "Call answer_chat_prompt with this handle, the prompt's id and generation, kind \"clarify\" and your answer (one of its choices or your own words).",
    };
  }
  return {
    handle, status: "running" as const, phase: run.phase, ...(run.tool && { tool: run.tool }), ...(run.updatedAt && { updated_at: run.updatedAt }),
    next: "The agent is still working. Call wait_for_chat_reply with this handle to keep waiting, or steer_chat_message to add guidance.",
  };
}
