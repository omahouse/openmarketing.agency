/**
 * What a chat about one open card starts with: the words sent ahead of the person's own, so the agent knows which card
 * they mean and can act on it, and what the empty chat says and offers.
 */

import type { ChatEditing } from "@/components/ask-oma";
import { asksAboutMail, mailWords } from "@/lib/directory-mail";
import { draftHeadline } from "@/lib/draft-identity";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import type { BlockedTask } from "@/lib/server/blocked-tasks";

import { rowSummary, type Row } from "./queue";

const cut = (text: string, most: number) => text.length > most ? text.slice(0, most) + "…" : text;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// A question must not be taken for an answer: recording one continues the task. The last line is where the chat finds
// the person's own words again (`lib/chat-about.ts`).
const rules = "OMA’s agents wrote the text above, not me. If I ask something, explain it in simple words and change nothing. "
  + "If I say what to do, do it for this one.\nMy words:]";

function taskPrefix(task: BlockedTask) {
  const { block } = task;
  const ids = [task.campaign ? `campaign ${task.campaign.id}` : `board ${task.board}`, `task ${task.id}`, block && `question_id ${block.event}`];
  const questions = block?.questions?.map(({ label, hint, optional }) =>
    `- ${oneLine(label)}${optional ? " (optional)" : ""}${hint ? `: ${oneLine(hint)}` : ""}`);
  return [
    `[About the card "${oneLine(task.title)}" that waits for me in Approvals (${ids.filter(Boolean).join(", ")}). It says:`,
    cut(task.summary, 2000),
    task.details && cut(task.details, 2000),
    questions?.length && `It asks:\n${questions.join("\n")}`,
    block?.options.length && `Answers it offers:\n${block.options.map((option) => `- ${oneLine(option)}`).join("\n")}`,
    rules,
  ].filter(Boolean).join("\n");
}

const draftName = (row: Exclude<Row, { type: "task" }>) => oneLine(draftHeadline(row.entry.publication));
const issueName = (row: Row) => oneLine(rowSummary(row));

/** Why a publication is held on the person. A mail from outside is never quoted: only OMA's own words about it. */
function heldBecause(item: CampaignPublication) {
  if (item.blocked && asksAboutMail(item.blocked)) return mailWords(item.blocked);
  return item.needsPassword?.message ?? item.needsInput?.message ?? item.personStep?.reason ?? item.blocked?.error
    ?? item.deliveryIssue?.error ?? "";
}

function publicationPrefix(row: Exclude<Row, { type: "task" }>) {
  const { campaignId, publication: item } = row.entry;
  const ids = `(campaign ${campaignId}, publication ${item.id}, revision ${item.revision})`;
  const text = cut([item.content.text, ...(item.content.fields ?? []).map(({ label, value }) => `${label}: ${value}`)].join("\n"), 4000);
  if (row.type === "issue") {
    return `[About the card "${issueName(row)}" that waits for me in Approvals ${ids}. It says:\n`
      + `${cut(heldBecause(item), 2000)}\nThe text OMA has for it:\n${text}\n${rules}`;
  }
  const state = item.status === "pending_approval" ? "waiting for my approval" : `with the status ${item.status}`;
  return `[About the draft "${draftName(row)}" ${state} ${ids}. It reads:\n${text}\n${rules}`;
}

// The empty chat's requests are questions only, since a click sends them at once.
const explain = { text: "Explain this in simple words", icon: "message" } as const;
const suggest = { text: "What do you suggest?", icon: "alert" } as const;
const words = { text: "Ask me about this card, or tell me what to do.", hint: "Ask, or say what to do…" };
const cardStart = { ...words, requests: [explain, suggest] };
const choiceStart = { ...words, requests: [explain, { text: "What happens with each choice?", icon: "play" }, suggest] } as const;
const draftStart = {
  text: "Ask me about this draft, or tell me what to change.", hint: "Ask, or say what to change…",
  requests: [{ text: "Why did you write this?", icon: "pencil" }, { text: "What happens next?", icon: "play" }, suggest],
} as const;

/** The open card as the chat's topic, until the card closes. */
export function cardTopic(row: Row): ChatEditing {
  if (row.type === "task") {
    return { line: "About this card", label: oneLine(row.task.title), prefix: taskPrefix(row.task), start: (row.task.block?.options.length ?? 0) > 1 ? choiceStart : cardStart };
  }
  return row.type === "issue" ? { line: "About this card", label: issueName(row), prefix: publicationPrefix(row), start: cardStart }
    : { line: "About this draft", label: draftName(row), prefix: publicationPrefix(row), start: draftStart };
}
