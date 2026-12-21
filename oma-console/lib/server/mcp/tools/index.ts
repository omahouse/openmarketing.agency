/** Every OMA MCP tool area. Each area owns its own file so tools for separate Console areas never collide. */

import type { ConsoleTool, ToolArea } from "../registry";
import { area as approvals } from "./approvals";
import { area as campaigns } from "./campaigns";
import { area as chat } from "./chat";
import { area as onboarding } from "./onboarding";
import { area as settings } from "./settings";
import { area as workspace } from "./workspace";

export const toolAreas: Record<string, ToolArea> = { chat, campaigns, approvals, workspace, settings, onboarding };

export function allTools(): ConsoleTool[] {
  const tools = Object.values(toolAreas).flatMap((area) => area.tools);
  const names = new Set<string>();
  for (const tool of tools) {
    if (names.has(tool.name)) throw new Error(`Duplicate MCP tool name: ${tool.name}`);
    names.add(tool.name);
  }
  return tools;
}

/** Console entry points no tool stands for, keyed by cover id, with the reason. */
export function excludedEntryPoints(): Record<string, string> {
  return Object.assign({}, ...Object.values(toolAreas).map((area) => area.excluded ?? {}));
}
