/**
 * A task's comments as the task page lists them: who wrote each, when, and what they said. A blocked task's card uses
 * the same list in its "Task and comments" fold, with the task's original description above it.
 */

import Link from "next/link";

import { KanbanBody } from "@/components/kanban-body";
import { agentDisplayName, agentInitials } from "@/lib/agent-name";
import type { TaskComment, TaskThread as Thread } from "@/lib/tasks";

const dateFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** A task timestamp in seconds as a short date, the same on the server and in the browser. */
export function TaskDate({ at }: { at: number }) {
  const date = new Date(at * 1000);
  return <time dateTime={date.toISOString()}>{dateFormat.format(date)}</time>;
}

/**
 * Each comment with its author and date. Folded, a comment shows its plain summary and keeps the full text behind
 * "Original comment"; `expanded` shows both at once, for a list that already sits inside a fold.
 */
export function TaskComments({ comments, expanded }: { comments: TaskComment[]; expanded?: boolean }) {
  return <ol className="task-comments">
    {comments.map((comment) => {
      const author = comment.author ? agentDisplayName({ id: comment.author, name: comment.author }) : "Unknown author";
      return <li key={comment.id}>
        <div className="task-comment-heading">
          <span className="task-comment-avatar" aria-hidden="true">{agentInitials(author)}</span>
          <strong title={comment.author || undefined}>{author}</strong>
          {comment.at && <TaskDate at={comment.at} />}
        </div>
        <KanbanBody body={comment.body} userSummary={comment.userSummary} className="doc-compact task-detail-text"
          originalLabel="Original comment" plain expanded={expanded} />
      </li>;
    })}
  </ol>;
}

/** How many comments a thread holds, counting the older ones it left out. */
export const threadSize = ({ comments, commentsOmitted }: Thread) => comments.length + commentsOmitted;

/**
 * A blocked task's whole story inside its card's fold: the task as it was written, then every comment, oldest first,
 * each with its summary and its full text. Older comments left out are counted, with a link to the task.
 */
export function TaskThread({ thread, href }: { thread: Thread; href: string }) {
  const { body = "", bodySummary, comments, commentsOmitted } = thread;
  return <div className="task-thread">
    {(body.trim() || bodySummary?.trim()) && <section aria-label="Original task description">
      <h4>Task</h4>
      <KanbanBody body={body} userSummary={bodySummary} className="doc-compact task-detail-text"
        originalLabel="Original task description" expanded />
    </section>}
    <section aria-label="Comments">
      <h4>Comments</h4>
      {commentsOmitted > 0 && <p className="task-thread-note">
        {commentsOmitted} older {commentsOmitted === 1 ? "comment isn’t" : "comments aren’t"} shown here.{" "}
        <Link href={href} prefetch={false}>Open the task</Link> to read the rest.
      </p>}
      {comments.length ? <TaskComments comments={comments} expanded /> : <p className="task-thread-note">No comments yet.</p>}
    </section>
  </div>;
}
