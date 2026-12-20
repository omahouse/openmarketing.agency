import { z } from "zod";

export const taskKey = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const maxTaskComment = 4000;
export const taskComment = z.string().trim().min(1).max(maxTaskComment);
const timestamp = z.number().int().positive().max(253402300799).nullable();
const task = z.object({
  id: taskKey, title: z.string(), status: taskKey, assignee: z.string(),
  createdAt: timestamp, summary: z.string(), failure: z.string(),
});
const board = z.object({
  slug: taskKey, name: z.string(), unavailable: z.boolean(),
  tasks: z.array(task.extend({ commentCount: z.number().int().nonnegative() })),
});
export const workspaceTasks = z.object({ boards: z.array(board) });
export const taskDetail = z.object({
  task, body: z.string(), userSummary: z.string().nullish(), blockReason: z.string(),
  /** The open blocker an answer must still match, and the answers its agent offered. */
  block: z.object({
    event: z.number().int(), options: z.array(z.string().max(80)).max(5),
    /** The form the agent asks the person to fill in; older agents leave it out. */
    questions: z.array(z.object({ label: z.string().min(1).max(200),
      // A kind this Console doesn't know yet shows as a text field.
      type: z.enum(["text", "yes_no", "link", "files", "app_settings"]).catch("text"),
      hint: z.string().max(200), optional: z.boolean(),
      /** app_settings only: the OMA app whose settings form the card shows, and the values its agent filled in. */
      app: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/).optional().catch(undefined),
      values: z.record(z.string().regex(/^[A-Z][A-Z0-9_]{0,47}$/), z.string().max(512)).optional().catch(undefined),
    }).transform((question) => question.type === "app_settings" && !question.app
      ? { ...question, type: "text" as const } : question)).max(8).optional(),
    /** When the task started waiting, in seconds; older agents leave it out. */
    at: timestamp.optional(),
    /** The campaign tools it waits for the person to connect; OMA resumes it once they are. Older agents leave it out. */
    tools: z.array(z.object({ id: z.string().min(1).max(64), name: z.string().min(1).max(120) })).max(8).optional(),
  }).nullish(),
  /** Why OMA stopped retrying the task, in plain words; only while it holds the task after failed runs. */
  stopSummary: z.string().nullish(),
  commentsOmitted: z.number().int().nonnegative().default(0),
  comments: z.array(z.object({ id: z.number().int(), author: z.string(), body: z.string(), userSummary: z.string().nullish(), at: timestamp })),
});
export type TaskBoard = z.infer<typeof board>;
export type TaskDetail = z.infer<typeof taskDetail>;
export type TaskActionResult = { error?: string; message?: string };
export type TaskComment = TaskDetail["comments"][number];
/**
 * A task's original description and its comments, oldest first, as a blocked task's card shows them. `commentsOmitted`
 * counts the older comments left out, so the card can say they exist and link to the task.
 */
export type TaskThread = {
  /** The task's original description, in the agent's Markdown. */
  body?: string;
  /** The agent's plain summary of the task. */
  bodySummary?: string;
  comments: TaskComment[];
  commentsOmitted: number;
};

/**
 * Why a blocked task stopped, in words a person can read. Kanban records some blocks with a code instead of a reason,
 * such as `initial_status` for a task created blocked; a code is no reason, so it reads as none.
 */
export function blockedReason({ blockReason, failure }: { blockReason: string; failure: string }) {
  return [blockReason, failure].map((value) => value.trim()).find((value) => value && !/^[a-z][a-z0-9_]*$/.test(value)) ?? "";
}

/**
 * A worker's exit or crash record, such as "pid 32586 exited with code 130 …" or a run that ended without reporting its
 * result, rather than words for a person. Such text goes under "Technical details", never into a card's text.
 */
export function isRunFailure(text: string) {
  return /^(?:pid \d+ (?:killed|not alive)|stale_lock=)|\bexited (?:with code -?\d+|cleanly \(rc=0\))|\bprotocol violation\b|Worker's last output:|Traceback \(most recent call last\)/i
    .test(text.trim());
}

/**
 * The agent's own words for why a blocked task waits, such as a question for the owner; "" when it left none. A code
 * or a worker's error is no reason a person can act on.
 */
export function agentBlockReason(blockReason: string) {
  const reason = blockedReason({ blockReason, failure: "" });
  return isRunFailure(reason) ? "" : reason;
}

/** Why OMA stopped a task that has no stop summary of its own, from its last run's error. */
export function stoppedSummary(reason: string) {
  return /exited with code 1(?:30|43)\b|interrupted/i.test(reason)
    ? "Its run was stopped before it finished, for example by a restart, so OMA paused the task."
    : "Its runs kept failing, so OMA paused the task.";
}

/**
 * What a blocked task tells its owner: the agent's own words for why it waits, else why OMA stopped it, in plain
 * words. The last run's error never shows here; the task's runs keep it.
 */
export function ownerBlockText({ blockReason, failure, stopSummary }: { blockReason: string; failure: string; stopSummary?: string | null }) {
  const error = blockedReason({ blockReason, failure });
  return agentBlockReason(blockReason) || stopSummary?.trim() || (error && stoppedSummary(error));
}

export function selectTaskBoard(boards: TaskBoard[], slug: unknown) {
  return taskKey.safeParse(slug).success ? boards.find((board) => board.slug === slug) : undefined;
}

export function selectTaskCard(boards: TaskBoard[], coordinate: unknown, filter?: string | string[]) {
  if (typeof coordinate !== "string") return null;
  const [board, id, ...rest] = coordinate.split("/");
  if (rest.length || !taskKey.safeParse(id).success || (filter !== undefined && filter !== board)) return null;
  return selectTaskBoard(boards, board) ? { board, id } : null;
}

type TaskRow = { board: Pick<TaskBoard, "slug" | "name">; task: TaskBoard["tasks"][number] };
const statuses = new Map([
  ["blocked", "Needs you"], ["review", "In review"], ["running", "In progress"],
  ["ready", "Ready"], ["todo", "To do"], ["scheduled", "Scheduled"],
  ["triage", "Triage"], ["done", "Done"],
]);

export function taskStatusLabel(status: string) {
  return statuses.get(status) ?? status.replaceAll(/[-_]/g, " ");
}

export function groupTasks(boards: TaskBoard[]) {
  const groups = new Map<string, TaskRow[]>();
  for (const { slug, name, tasks } of boards) {
    for (const task of tasks) {
      const rows = groups.get(task.status) ?? [];
      rows.push({ board: { slug, name }, task });
      groups.set(task.status, rows);
    }
  }
  return [...new Set([...statuses.keys(), ...groups.keys()])].flatMap((status) => {
    const rows = groups.get(status);
    return rows ? [{ status, rows }] : [];
  });
}

export function taskHref(filter?: string, selection?: { board: string; id: string }) {
  const params = new URLSearchParams();
  if (filter) params.set("board", filter);
  if (selection) params.set("task", `${selection.board}/${selection.id}`);
  return params.size ? `/tasks?${params}` : "/tasks";
}
