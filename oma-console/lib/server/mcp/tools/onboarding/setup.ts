/**
 * Setup state for onboarding MCP tools, without the redirects the Console's pages and actions use. `requireAgentSetup`
 * redirects to `/agent-setup`; a tool reports that as an error naming the step instead.
 */

import { McpToolError } from "../../registry";

/**
 * `needsAgentSetup` from `lib/server/agent-setup`. That module is marked `server-only`, so it is loaded when a tool
 * runs, not when the tool list is built (tests and scripts list tools outside the React server runtime).
 */
export async function agentSetupNeeded(userId: string): Promise<boolean> {
  const { needsAgentSetup } = await import("../../../agent-setup");
  return needsAgentSetup(userId);
}

/** What `requireAgentSetup` guards: the model and agents are chosen before onboarding can run. */
export async function requireAgentsReady(userId: string) {
  if (await agentSetupNeeded(userId)) {
    throw new McpToolError("Set up your agents first: choose the model with save_agent_model.", { next: "/agent-setup" });
  }
}
