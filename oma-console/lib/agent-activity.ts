/** Describes the live gateway counts and saved onboarding run state shown in workspace chat. */

import type { AgentPrompt } from "./agent-chat";

export type AgentRunProgress = {
  status: "queued" | "running" | "waiting_for_answer" | "waiting_for_approval" | "stopping"
    | "completed" | "failed" | "cancelled" | "unknown";
  tool?: string;
  updatedAt?: string;
  message?: string;
  failureReason?: string;
  prompt?: AgentPrompt;
  outputTokens?: number;
  reasoningTokens?: number;
};

export type AgentActivity = {
  gateway: { activeRuns: number; activeAgents: number } | null;
  setup: AgentRunProgress | { status: "not_sent" | "unavailable" | "connection_lost" } | null;
};

/** What an OMA command in the agent's terminal does, so the chat can say it. The command itself never leaves the server. */
export const omaSteps = ["brand", "campaign", "post", "task", "team", "overview", "analytics", "settings", "tools", "preview", "read"] as const;
export type OmaStep = (typeof omaSteps)[number];

/**
 * One tool step. `app` marks a call oma-agent kept an MCP App view for (`lib/server/mcp-apps.ts`); a saved step names
 * the visible message that came after it in `before`, so its view shows ahead of that reply.
 */
export type ChatToolCall = {
  id?: string;
  name: string;
  status: "running" | "completed" | "failed" | "recorded";
  step?: OmaStep;
  app?: true;
  before?: string;
};

export type AgentActivityUpdate = { seq?: number } & (
  | { phase: "writing" | "update"; message?: string }
  | { phase: "delegation"; child: { id: string; status: "started" | "completed" | "failed" | "stopped"; label?: string } }
  | { phase: "tool"; tool: ChatToolCall }
  | { phase: "reasoning" }
);
