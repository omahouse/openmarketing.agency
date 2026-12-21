/** Chat-area MCP tools for Incidents: the host incident journal, the Maintenance switch and board, and the Maintenance chat. */

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { maxChatMessageLength } from "../../../agent-chat";
import { incidentCursor, incidentId, incidentState, maxIncidentPage } from "../../../incidents";
import { maintenanceResponse, readMaintenance } from "../../apps-http";
import { incidentsResponse } from "../../incidents-http";
import { maintenanceChatResponse } from "../../maintenance-chat";
import { maintenanceTasks } from "../../workspace-tasks";
import { callConsoleHandler, defineTool, refreshConsole, type ConsoleTool, type ToolContext } from "../registry";
import { defaultWaitSeconds, describeTurn, maxWaitSeconds, waitForRun } from "./chat-shared";

type Owner = () => Promise<{ id: string; email: string } | null>;
const incidentList = (request: Request, owner: Owner) => incidentsResponse(request, undefined, owner);
const incidentArg = z.string().describe("An incident id, from list_incidents.");

const listIncidents = defineTool({
  name: "list_incidents",
  title: "List incidents",
  description: "List the host's incidents (apps or services that went unhealthy), newest first, as Console's Incidents page "
    + "shows them, with whether the Maintenance agent receives incidents. Filter by state open or recovered; pass "
    + "`next_cursor` as cursor for the next page. Ids are for read_incident and the Maintenance chat.",
  access: "read",
  input: {
    state: incidentState.optional().describe("open or recovered. Omit for all."),
    cursor: incidentCursor.optional().describe("`next_cursor` from the previous page."),
    limit: z.number().int().min(1).max(maxIncidentPage).optional().describe(`Rows per page (default 30, at most ${maxIncidentPage}).`),
  },
  covers: ["route:app/api/incidents/route.ts#GET", "page:app/incidents/page.tsx"],
  run: async (input, context) => {
    const [page, maintenance] = await Promise.all([
      callConsoleHandler(incidentList, context, { path: "/api/incidents", query: { state: input.state, cursor: input.cursor, limit: input.limit } }),
      readMaintenance(),
    ]);
    return { ...(page as object), maintenance: maintenance ?? { enabled: null, note: "The host can’t say whether Maintenance is enabled." } };
  },
});

const readIncident = defineTool({
  name: "read_incident",
  title: "Read incident",
  description: "One host incident with its evidence (what failed, where, when, how often), as Incidents' detail panel shows it.",
  access: "read",
  input: { id: incidentArg },
  covers: ["route:app/api/incidents/[id]/route.ts#GET", "page:app/incidents/page.tsx"],
  run: (input, context) => callConsoleHandler((request, owner) => incidentsResponse(request, input.id, owner), context,
    { path: `/api/incidents/${encodeURIComponent(input.id)}` }),
});

const readMaintenanceBoard = defineTool({
  name: "read_maintenance_board",
  title: "Read Maintenance board",
  description: "The Maintenance agent's task board on the Incidents page: what it is investigating or fixing. state is "
    + "ready (with board), missing (no board yet) or unavailable.",
  access: "read",
  input: {},
  covers: ["page:app/incidents/page.tsx"],
  run: () => maintenanceTasks(),
});

const readMaintenanceSetting = defineTool({
  name: "read_maintenance",
  title: "Read Maintenance switch",
  description: "Whether the host sends incidents to the Maintenance agent (Incidents page switch). The Maintenance chat is "
    + "offered only while it is enabled.",
  access: "read",
  input: {},
  covers: ["route:app/api/incidents/maintenance/route.ts#GET"],
  run: (_input, context) => callConsoleHandler(maintenanceResponse, context, { path: "/api/incidents/maintenance" }),
});

const setMaintenance = defineTool({
  name: "set_maintenance",
  title: "Turn Maintenance on or off",
  description: "Turn the Maintenance agent on or off: whether the host assigns incidents to it (the Incidents page switch).",
  access: "write",
  idempotent: true,
  input: { enabled: z.boolean().describe("true to send incidents to the Maintenance agent, false to stop.") },
  covers: ["route:app/api/incidents/maintenance/route.ts#POST"],
  run: async (input, context) => {
    const result = await callConsoleHandler(maintenanceResponse, context, { path: "/api/incidents/maintenance", body: { enabled: input.enabled } });
    refreshConsole("/incidents");
    return result;
  },
});

const thread = incidentId.optional().describe("Discuss this incident (an id from list_incidents). Omit for the general Maintenance chat.");
const chatPath = "/api/incidents/chat";

function maintenanceTurn(context: ToolContext, handle: string, incident?: string) {
  return async () => await callConsoleHandler(maintenanceChatResponse, context,
    { path: chatPath, body: { action: "run", handle, ...(incident && { incidentId: incident }) } }) as Parameters<typeof describeTurn>[1];
}

const maintenanceHandle = z.string().min(1).max(180).describe("The Maintenance turn's handle, from send_maintenance_message or read_maintenance_chat.");
const waitSeconds = z.number().int().min(0).max(maxWaitSeconds).optional()
  .describe(`How long to wait for the reply, in seconds (default ${defaultWaitSeconds}, at most ${maxWaitSeconds}). 0 returns at once.`);

const readMaintenanceChat = defineTool({
  name: "read_maintenance_chat",
  title: "Read Maintenance chat",
  description: "Read the Maintenance chat on the Incidents page: the general one, or the discussion of one incident. "
    + "Returns its connection state, messages (latest page), `handle` of a running turn, and nextOffset for older messages.",
  access: "read",
  input: { incident_id: thread, offset: z.number().int().min(0).max(999_999).optional().describe("`nextOffset` from the previous page.") },
  covers: ["route:app/api/incidents/chat/route.ts#GET", "page:app/incidents/page.tsx"],
  run: (input, context) => callConsoleHandler(maintenanceChatResponse, context,
    { path: chatPath, query: { incidentId: input.incident_id, offset: input.offset } }),
});

const sendMaintenanceMessage = defineTool({
  name: "send_maintenance_message",
  title: "Chat with Maintenance",
  description: "Send a message to the Maintenance agent (the Incidents page chat) and wait for its reply. With incident_id "
    + "the incident's evidence travels with the message. Maintenance must be enabled (set_maintenance). Returns status "
    + "completed with reply, running (call wait_for_maintenance_reply with handle), cancelled or failed.",
  access: "write",
  input: {
    message: z.string().trim().min(1).max(maxChatMessageLength).describe("What to ask or tell the Maintenance agent."),
    incident_id: thread,
    turn_id: z.uuid().optional().describe("Optional idempotency key; reuse it to retry the same message safely."),
    wait_seconds: waitSeconds,
  },
  covers: ["route:app/api/incidents/chat/route.ts#POST"],
  run: async (input, context) => {
    const turnId = input.turn_id ?? randomUUID();
    const { handle } = await callConsoleHandler(maintenanceChatResponse, context, {
      path: chatPath, body: { action: "send", turnId, message: input.message, ...(input.incident_id && { incidentId: input.incident_id }) },
    }) as { handle: string };
    const run = await waitForRun(maintenanceTurn(context, handle, input.incident_id), input.wait_seconds ?? defaultWaitSeconds, context.signal);
    const turn = describeTurn(handle, run);
    return { turn_id: turnId, ...(input.incident_id && { incident_id: input.incident_id }), ...turn,
      ...(turn.status === "running" && { next: "Call wait_for_maintenance_reply with this handle (and the incident_id) to keep waiting." }) };
  },
});

const waitForMaintenanceReply = defineTool({
  name: "wait_for_maintenance_reply",
  title: "Wait for Maintenance reply",
  description: "Read a Maintenance chat turn by handle and wait (up to wait_seconds) for the reply. Pass the same incident_id "
    + "the turn was sent with. wait_seconds 0 reads the current status.",
  access: "read",
  input: { handle: maintenanceHandle, incident_id: thread, wait_seconds: waitSeconds },
  covers: ["route:app/api/incidents/chat/route.ts#POST"],
  run: async (input, context) => {
    const run = await waitForRun(maintenanceTurn(context, input.handle, input.incident_id), input.wait_seconds ?? defaultWaitSeconds, context.signal);
    const turn = describeTurn(input.handle, run);
    return turn.status === "running" ? { ...turn, next: "Call wait_for_maintenance_reply again to keep waiting." } : turn;
  },
});

const stopMaintenanceTurn = defineTool({
  name: "stop_maintenance_turn",
  title: "Stop Maintenance turn",
  description: "Stop a running Maintenance chat turn (the chat's Stop button). Pass the same incident_id the turn was sent with.",
  access: "write",
  input: { handle: maintenanceHandle, incident_id: thread },
  covers: ["route:app/api/incidents/chat/route.ts#POST"],
  run: async (input, context) => {
    await callConsoleHandler(maintenanceChatResponse, context,
      { path: chatPath, body: { action: "stop", handle: input.handle, ...(input.incident_id && { incidentId: input.incident_id }) } });
    return { stopped: true, handle: input.handle };
  },
});

export const incidentTools: ConsoleTool[] = [
  listIncidents, readIncident, readMaintenanceBoard, readMaintenanceSetting, setMaintenance,
  readMaintenanceChat, sendMaintenanceMessage, waitForMaintenanceReply, stopMaintenanceTurn,
] as ConsoleTool[];
