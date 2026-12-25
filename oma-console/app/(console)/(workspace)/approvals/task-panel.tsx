/**
 * What OMA needs from the reviewer, as the warm box on a task's card: whether it needs an answer or a hand, the task, the
 * start of its words, the one page it is about, what finished work it hands over, and the answers to pick or type.
 * Whatever the box leaves out is in the task's open view, one click away.
 */

"use client";

import { useRouter } from "next/navigation";
import { ArrowRight, ArrowUpRight, Files } from "lucide-react";

import { updateAppLoginAction } from "@/app/actions/workspace";
import { AppLoginAsk } from "@/components/app-login";
import { PlatformMark } from "@/components/native-preview";
import { address } from "@/components/native/parts";
import { OmaIcon } from "@/components/oma-icons";
import { MarkdownContent } from "@/components/workspace-document";
import type { BlockedTask } from "@/lib/server/blocked-tasks";

import { askHeading, TaskAnswer, type TaskAnswerState } from "./task-answer";
import { hiddenParts } from "./task-previews";

/** Whether a task's words are long enough that its card shows their start and leaves the rest to its open view. */
export function longWords(text: string) {
  return text.length > 260 || text.split("\n").filter((line) => line.trim()).length > 4;
}

/** The one page a task is about, such as a pull request to merge: only when its words link exactly one. */
export function taskLink({ summary, details }: Pick<BlockedTask, "summary" | "details">) {
  const found = `${summary}\n${details ?? ""}`.match(/https?:\/\/[^\s<>()[\]"'`]+/g) ?? [];
  // OMA's own previews show in the open view, so a link to one isn't the page the task is about.
  const pages = new Set(found.map((url) => url.replace(/[.,;:!?*_]+$/, "")).filter((url) => !url.includes("/previews/")));
  return pages.size === 1 ? URL.parse([...pages][0]) : null;
}

/** What a link's row says: GitHub's page of a website change by what it is for, any other page by its address. */
export function linkName(link: URL) {
  return link.hostname === "github.com" && /\/pull\/\d+\/?$/.test(link.pathname) ? "Open on GitHub" : address(link.href);
}

export function TaskPanel({ task, answer, onOpen, onDone }: {
  task: BlockedTask; answer: TaskAnswerState | null; onOpen: () => void; onDone: (message: string) => void;
}) {
  const router = useRouter();
  const words = task.summary || task.reason;
  const long = longWords(words);
  const parts = hiddenParts(task);
  const link = taskLink(task);
  return (
    <section className="apx-need">
      <p className="apx-need-tag"><i aria-hidden="true" />{askHeading(task)}</p>
      <h3>{task.title}</h3>
      {/* The words are the agent's Markdown: steps, links and bold read as they do in its review, not as raw marks. */}
      {words && words !== task.title && <div className="apx-brief" data-clip={long || undefined}><MarkdownContent text={words} /></div>}
      {(long || (task.details && !link)) && !parts.length && <button type="button" className="apx-viewall" onClick={onOpen}>
        See more<ArrowRight size={12} strokeWidth={2} aria-hidden="true" /></button>}
      {link && <a className="apx-need-row" href={link.href} target="_blank" rel="noopener noreferrer">
        <PlatformMark platform={link.hostname.split(".").at(-2) ?? ""} size={14} />
        <span>{linkName(link)}</span><ArrowUpRight size={14} strokeWidth={1.6} aria-hidden="true" /></a>}
      {parts.length > 0 && <button type="button" className="apx-need-row" onClick={onOpen}>
        <Files size={14} strokeWidth={1.6} aria-hidden="true" /><span>{parts.join(" · ")}</span><OmaIcon name="expand" size={14} /></button>}
      {answer && <TaskAnswer state={answer} />}
      {task.appLogin && task.campaign && <AppLoginAsk campaignId={task.campaign.id} login={task.appLogin} update={updateAppLoginAction}
        onDone={(message) => { onDone(message); router.refresh(); }} />}
    </section>
  );
}
