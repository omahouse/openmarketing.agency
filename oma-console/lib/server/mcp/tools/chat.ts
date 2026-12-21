/**
 * MCP tools for chat with OMA's agent: the workspace chat and each campaign's chat (the Console's `@conversation`
 * slot), the reply blocks a chat answer shows, Home, History, chat attachments, agent activity, and Incidents with
 * the Maintenance chat. They call the same `lib/server` functions as `app/actions/chat.ts` and the chat routes.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";

import { maxChatMessageLength } from "../../../agent-chat";
import { maxAttachments, withAttachments } from "../../../chat-attachments";
import { taskKey } from "../../../tasks";
import { AgentChatError, agentStatus, answerAgentPrompt, getAgentRun, steerAgentRun } from "../../agent-chat";
import { readCampaignPublication } from "../../agent-publications";
import { loadAgentWorkspace, readCampaignChanges, syncCampaignChatChanges, WorkspaceRequestError, workspaceId } from "../../agent-workspace";
import { readBlockedTask } from "../../blocked-tasks";
import { loadChatHistory, loadOlderChatMessages, readChatSession, sendNativeChatTurn } from "../../chat-history";
import { readReplyData } from "../../reply-data";
import { defineTool, McpToolError, refreshConsole, type ToolArea, type ToolContext } from "../registry";
import { incidentTools } from "./chat-incidents";
import { pageTools } from "./chat-pages";
import { defaultWaitSeconds, describeTurn, ensureAgentSetup, maxWaitSeconds, waitForRun } from "./chat-shared";

/** Every tool that renders or drives the workspace/campaign chat stands for the `@conversation` slot pages. */
const conversation = "page:app/(console)/@conversation/**";

const threadId = z.uuid().describe("The conversation's id: `id` of a chat from list_chats, or `thread_id` returned by send_chat_message.");
const campaignId = workspaceId.optional()
  .describe("The campaign whose chat this is (an id from list_campaigns). Omit for the workspace chat with OMA's team lead.");
const handle = z.string().min(1).max(256)
  .describe("The run handle of a chat turn, as send_chat_message or read_chat_messages returned it.");
const waitSeconds = z.number().int().min(0).max(maxWaitSeconds).optional()
  .describe(`How long to wait for the agent's reply, in seconds (default ${defaultWaitSeconds}, at most ${maxWaitSeconds}). 0 returns at once.`);
const campaignSnapshot = z.object({ revision: z.string(), integrations: z.string() }).passthrough()
  .describe("`campaign_snapshot` as send_chat_message returned it: the campaign's change revisions before the turn.");

/** Run a chat operation with the Console action's own error copy for unexpected failures. */
async function chatCall<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AgentChatError || error instanceof McpToolError || error instanceof WorkspaceRequestError) throw error;
    console.error("Agent chat failed", error instanceof Error ? error.name : "Unknown error");
    throw new McpToolError("The chat request failed. Try again.");
  }
}

/** `syncCompletedCampaignChat` without its session: sync a completed campaign chat's authored changes. */
async function syncCampaignChat(context: ToolContext, id: string, runHandle: string, previous: unknown) {
  ensureAgentSetup(context.user.id);
  if (!workspaceId.safeParse(id).success) return { error: "Campaign not found." };
  try {
    if ((await getAgentRun(context.user.id, runHandle, "default")).status !== "completed") return { synced: false, note: "The turn hasn’t completed, so there is nothing to sync yet." };
    return await syncCampaignChatChanges(id, previous) ?? { synced: false, note: "The turn didn’t change the campaign." };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t sync the agent’s changes. Open Agents to retry." };
  } finally {
    refreshConsole("/campaigns/" + id, "/campaigns");
  }
}

function syncSummary(result: Awaited<ReturnType<typeof syncCampaignChat>>) {
  if ("error" in result && result.error) return { error: result.error };
  const value = result as { synced?: boolean; staged?: boolean; note?: string };
  return { synced: Boolean(value.synced), ...(value.staged && { staged: true, note: "Campaign changes saved for first start." }),
    ...(value.synced && { note: "Campaign changes synced." }), ...(!value.synced && !value.staged && value.note && { note: value.note }) };
}

const listChats = defineTool({
  name: "list_chats",
  title: "List chats",
  description: "List the saved conversations with OMA's agent, newest first, as Console's chat list shows them: the workspace "
    + "chat with the team lead, or one campaign's chat when campaign_id is given. Each chat's `id` is the thread_id for "
    + "read_chat_messages and send_chat_message. Also says whether the agent is reachable.",
  access: "read",
  input: { campaign_id: campaignId },
  covers: [conversation],
  run: async (input, context) => {
    ensureAgentSetup(context.user.id);
    const [status, history] = await Promise.all([agentStatus("default"), loadChatHistory(context.user.id, input.campaign_id, "new")]);
    return { agent: status, chats: history.chats.map((chat) => ({ ...chat, ...(chat.lastActive && { lastActive: new Date(chat.lastActive).toISOString() }) })),
      ...(history.error && { error: history.error }) };
  },
});

const readChatMessages = defineTool({
  name: "read_chat_messages",
  title: "Read chat messages",
  description: "Read a conversation's messages (oldest first within the page). With offset 0 (default) you get the latest "
    + "page plus `handle` when a turn is still running (pass it to wait_for_chat_reply or steer_chat_message) and the "
    + "tools the agent recorded. Pass the returned `nextOffset` as offset to read older messages; null means there are no more. "
    + "Omit thread_id to open the most recent chat.",
  access: "read",
  input: {
    thread_id: threadId.optional(),
    campaign_id: campaignId,
    offset: z.number().int().min(0).max(1_000_000).optional().describe("`nextOffset` from a previous page, for older messages. Default 0, the latest."),
  },
  covers: [conversation, "route:app/api/chat/activity/route.ts#GET", "action:app/actions/chat.ts#readOlderChatMessages"],
  run: (input, context) => chatCall(async () => {
    ensureAgentSetup(context.user.id);
    const userId = context.user.id;
    let thread = input.thread_id;
    if (!thread) {
      const history = await loadChatHistory(userId, input.campaign_id, "new");
      if (history.error) throw new McpToolError(history.error);
      thread = history.chats[0]?.id;
      if (!thread) return { thread_id: null, messages: [], nextOffset: null, note: "No conversations yet. Start one with send_chat_message." };
    }
    if (input.offset) return { thread_id: thread, ...await loadOlderChatMessages(userId, thread, input.offset, input.campaign_id) };
    const session = await readChatSession(userId, thread, input.campaign_id);
    return { thread_id: thread, ...session };
  }),
});

const attachment = z.object({
  name: z.string().min(1).max(255).describe("File name, as attach_chat_file returned it."),
  type: z.string().max(255).describe("Media type, as attach_chat_file returned it (\"\" when unknown)."),
  size: z.number().int().positive().describe("Size in bytes, as attach_chat_file returned it."),
  path: z.string().min(1).max(1024).describe("`path` where the agent workspace saved the file, from attach_chat_file."),
});

const sendChatMessage = defineTool({
  name: "send_chat_message",
  title: "Chat with OMA",
  description: "Send a message to OMA's agent and, by default, wait for its reply, exactly as typing in Console's chat. "
    + "Omit thread_id to start a new conversation (the returned thread_id continues it); pass campaign_id to talk in "
    + "that campaign's chat. Returns `status`: completed (with `reply`), needs_input (the agent asks a question or "
    + "approval: answer with answer_chat_prompt), running (wait_seconds passed: call wait_for_chat_reply with `handle`) "
    + "or failed. While a turn is running, add to it with steer_chat_message instead. A completed campaign chat syncs "
    + "the campaign changes it made, as Console does. Attach files with attach_chat_file first and pass them in attachments.",
  access: "write",
  input: {
    message: z.string().trim().min(1).max(maxChatMessageLength).describe("What to say to the agent."),
    thread_id: threadId.optional(),
    campaign_id: campaignId,
    turn_id: z.uuid().optional().describe("Optional idempotency key for this message. Reuse the same turn_id to retry a send safely; omit for a new one."),
    attachments: z.array(attachment).max(maxAttachments).optional().describe(`Files saved with attach_chat_file (up to ${maxAttachments}).`),
    wait_seconds: waitSeconds,
  },
  covers: [conversation, "action:app/actions/chat.ts#sendChatMessage", "action:app/actions/chat.ts#readChatTurn",
    "action:app/actions/chat.ts#syncCompletedCampaignChat"],
  run: (input, context) => chatCall(async () => {
    const userId = context.user.id;
    ensureAgentSetup(userId);
    const thread = input.thread_id ?? randomUUID();
    const turnId = input.turn_id ?? randomUUID();
    const message = withAttachments(input.message, input.attachments ?? []);
    const changes = input.campaign_id ? await readCampaignChanges(input.campaign_id) : undefined;
    const { handle: runHandle } = await sendNativeChatTurn(userId, { threadId: thread, turnId, message, campaignId: input.campaign_id });
    const run = await waitForRun(() => getAgentRun(userId, runHandle, "default"), input.wait_seconds ?? defaultWaitSeconds, context.signal);
    const turn = describeTurn(runHandle, run, input.campaign_id);
    const sync = input.campaign_id && changes && run.status === "completed"
      ? syncSummary(await syncCampaignChat(context, input.campaign_id, runHandle, changes)) : undefined;
    return {
      thread_id: thread, turn_id: turnId, ...(input.campaign_id && { campaign_id: input.campaign_id }), ...turn,
      ...(sync && { campaign_sync: sync }),
      // Needed to sync the campaign later when the reply arrives after this call returns.
      ...(changes && run.status === "running" && { campaign_snapshot: changes,
        sync_hint: "When the turn completes, call sync_campaign_chat_changes with campaign_id, handle and this campaign_snapshot." }),
    };
  }),
});

const waitForChatReply = defineTool({
  name: "wait_for_chat_reply",
  title: "Wait for chat reply",
  description: "Read a chat turn by its handle and wait (up to wait_seconds) until the agent replies, asks something, or "
    + "fails. Use it after send_chat_message returned status running, after answer_chat_prompt, or with the `handle` "
    + "read_chat_messages shows for a running turn. wait_seconds 0 just reads the current status. Does not sync a "
    + "campaign's changes; for a campaign chat call sync_campaign_chat_changes after it completes.",
  access: "read",
  input: { handle, campaign_id: campaignId, wait_seconds: waitSeconds },
  covers: [conversation, "action:app/actions/chat.ts#readChatTurn"],
  run: (input, context) => chatCall(async () => {
    const run = await waitForRun(() => getAgentRun(context.user.id, input.handle, "default"), input.wait_seconds ?? defaultWaitSeconds, context.signal);
    return describeTurn(input.handle, run, input.campaign_id);
  }),
});

const steerChat = defineTool({
  name: "steer_chat_message",
  title: "Steer running chat turn",
  description: "Add guidance to a chat turn that is still running (status running); the agent reads it at its next step, as "
    + "typing while Console's chat is working does. `handle` comes from send_chat_message or read_chat_messages. If the "
    + "turn finishes first, wait_for_chat_reply reports the unused guidance so you can send it as a new message.",
  access: "write",
  input: {
    handle,
    message: z.string().trim().min(1).max(maxChatMessageLength).describe("The guidance to give the running turn."),
    campaign_id: campaignId,
  },
  covers: [conversation, "action:app/actions/chat.ts#steerChatMessage"],
  run: (input, context) => chatCall(async () => {
    await steerAgentRun(context.user.id, input.handle, { message: input.message, campaignId: input.campaign_id });
    return { ok: true, handle: input.handle, note: "Guidance sent. Call wait_for_chat_reply with this handle for the reply." };
  }),
});

const answerPrompt = defineTool({
  name: "answer_chat_prompt",
  title: "Answer chat question",
  description: "Answer the question or approval request a running chat turn waits on (status needs_input). Take id, "
    + "generation and kind from the turn's `prompt`. A clarify prompt takes one of its choices or your own words; an "
    + "approval takes \"once\" (allow this command once) or \"deny\". Then waits for the reply like send_chat_message.",
  access: "write",
  input: {
    handle,
    prompt_id: z.string().min(1).max(256).describe("`prompt.id` from the turn."),
    generation: z.number().int().nonnegative().describe("`prompt.generation` from the turn."),
    kind: z.enum(["clarify", "approval"]).describe("`prompt.kind` from the turn."),
    answer: z.string().max(16_384).describe("For clarify: the answer text. For approval: \"once\" or \"deny\"."),
    campaign_id: campaignId,
    wait_seconds: waitSeconds,
  },
  covers: [conversation, "action:app/actions/chat.ts#answerChatPrompt"],
  run: (input, context) => chatCall(async () => {
    const userId = context.user.id;
    await answerAgentPrompt(userId, input.handle, { id: input.prompt_id, generation: input.generation, kind: input.kind, answer: input.answer }, "default");
    // The answered prompt can linger for a moment; give the run a beat before the first read decides it still waits.
    const seconds = input.wait_seconds ?? defaultWaitSeconds;
    let first = true;
    const run = await waitForRun(async () => {
      const current = await getAgentRun(userId, input.handle, "default");
      if (first && current.status === "running" && current.prompt?.id === input.prompt_id && current.prompt.generation === input.generation && seconds > 0) {
        first = false;
        return { ...current, prompt: undefined, phase: "running" as const };
      }
      first = false;
      return current;
    }, seconds, context.signal);
    return { answered: true, ...describeTurn(input.handle, run, input.campaign_id) };
  }),
});

const syncCampaignChanges = defineTool({
  name: "sync_campaign_chat_changes",
  title: "Sync campaign chat changes",
  description: "After a campaign chat turn completed, apply the campaign records the agent changed in it (Console does this "
    + "when the reply lands). send_chat_message already does it when it waits for the reply; call this only when its "
    + "result had campaign_snapshot and the turn completed later.",
  access: "write",
  input: { campaign_id: workspaceId.describe("The campaign whose chat ran the turn."), handle, campaign_snapshot: campaignSnapshot },
  covers: ["action:app/actions/chat.ts#syncCompletedCampaignChat"],
  run: async (input, context) => {
    const result = syncSummary(await syncCampaignChat(context, input.campaign_id, input.handle, input.campaign_snapshot));
    if ("error" in result && result.error) throw new McpToolError(result.error);
    return result;
  },
});

const readReplyBlocks = defineTool({
  name: "read_reply_blocks",
  title: "Read chat reply blocks",
  description: "What the team lead's OMA blocks in chat replies show: the campaigns with their state, publications from a "
    + "week before to a week after now, and the tasks waiting for the owner (board and id for read_reply_task).",
  access: "read",
  input: {},
  covers: ["action:app/actions/chat.ts#readReplyBlocks"],
  run: () => chatCall(() => readReplyData()),
});

const readReplyTask = defineTool({
  name: "read_reply_task",
  title: "Read waiting task",
  description: "One task that waits for the owner, as a chat reply's task card and Approvals show it, with the answers its "
    + "agent offered. board and id come from read_reply_blocks `tasks`.",
  access: "read",
  input: {
    board: z.string().describe("The task's board slug (`board` in read_reply_blocks tasks)."),
    id: z.string().describe("The task id (`id` in read_reply_blocks tasks)."),
  },
  covers: ["action:app/actions/chat.ts#readReplyTask"],
  run: (input) => chatCall(async () => {
    if (!taskKey.safeParse(input.board).success || !taskKey.safeParse(input.id).success) throw new AgentChatError(404, "This task isn’t on its board any more.");
    try {
      const { records } = await loadAgentWorkspace();
      const task = await readBlockedTask(records?.campaigns ?? [], input.board, input.id);
      if (!task) throw new AgentChatError(404, "This task doesn’t wait for you any more.");
      return task;
    } catch (error) {
      if (error instanceof WorkspaceRequestError) throw new AgentChatError(502, "Couldn’t read this task. Try again.");
      throw error;
    }
  }),
});

const readReplyPublication = defineTool({
  name: "read_reply_publication",
  title: "Read reply publication",
  app: "publication",
  description: "One publication as a chat reply's Publication block shows it, with what Approvals shows of it. campaign and "
    + "id come from read_reply_blocks `publications` (campaignId and id).",
  access: "read",
  input: {
    campaign: z.string().describe("The publication's campaign id."),
    id: z.string().describe("The publication id (32 hex characters)."),
  },
  covers: ["action:app/actions/chat.ts#readReplyPublication"],
  run: (input) => chatCall(async () => {
    try {
      const item = await readCampaignPublication(input.campaign, input.id);
      if (!item) throw new AgentChatError(404, "This item isn’t in the campaign any more.");
      return item;
    } catch (error) {
      if (error instanceof WorkspaceRequestError) throw new AgentChatError(502, "Couldn’t read this item. Try again.");
      throw error;
    }
  }),
});

export const area: ToolArea = {
  tools: [
    listChats, readChatMessages, sendChatMessage, waitForChatReply, steerChat, answerPrompt, syncCampaignChanges,
    readReplyBlocks, readReplyTask, readReplyPublication, ...pageTools, ...incidentTools,
  ],
  excluded: {
    "route:app/api/chat/mcp-apps/**":
      "Console chat's MCP Apps host: it shows a widget an agent tool call recorded and relays that widget's tool calls and resource reads to the agent's app server. An MCP client renders its own widgets and calls OMA's tools and ui:// resources directly.",
  },
};
