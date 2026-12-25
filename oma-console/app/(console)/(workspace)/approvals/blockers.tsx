/**
 * What the agents can't finish without the reviewer, opened in Approvals. A blocked task asks its question with the
 * answers its agent offered and a box for the person's own instructions, beside the work or the post it is about. A
 * publication shows the post itself, as its card does, and beside it what it needs: a password, brand details, one step
 * in the publisher's browser, or a decision on a post that didn't go out.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ArrowRight, CalendarClock, Check, ChevronDown, Coins, KeyRound, Plug, RotateCcw, SkipForward, Upload, X } from "lucide-react";

import { answerBlockedTask, operateTask } from "@/app/actions/tasks";
import { updateAppLoginAction, updateCampaignPublicationAction } from "@/app/actions/workspace";
import { AppLoginAsk } from "@/components/app-login";
import { BlockQuestionsForm } from "@/components/block-questions-form";
import { SiteCode } from "@/components/code-block";
import { TaskThread, threadSize } from "@/components/task-thread";
import { MarkdownContent } from "@/components/workspace-document";
import { agentDisplayName } from "@/lib/agent-name";
import { dontPublishFields, dontPublishQuestion } from "@/lib/campaign-overview";
import { campaignToolsPath } from "@/lib/console-links";
import { asksAboutMail } from "@/lib/directory-mail";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import type { BlockedTask } from "@/lib/server/blocked-tasks";
import { maxTaskComment, type TaskActionResult } from "@/lib/tasks";

import { AskBox, Technical } from "./detail-parts";
import { ListingPassword, ListingSignIn } from "./listing-account";
import { ListingQuestions } from "./listing-questions";
import { LiveBrowser } from "./live-browser";
import { markAsked } from "./asked";
import { BlockedDelivery } from "./blocked-delivery";
import { canDelete, DeletePublication } from "./delete-publication";
import { MailFacts, MailQuestion } from "./mail-question";
import { OpenItem, PostSheet } from "./open-item";
import { canUnapprove, entryKey, isSubmission, issueTitle, type Entry } from "./queue";
import { sendDraftNote } from "./send-note";
import { TaskPreviews } from "./task-previews";
import { quickReplies } from "./task-answer";
import { UndoApproval } from "./undo-approval";

/** The person's answer when they try a paused task again without saying what to change. */
const retryNote = "Try again from where the last run stopped.";

// Routed directories without a username and password: their routes keep no sign-in to show.
export const keylessRoutes = new Set(["toolfound-mcp", "another-directory", "curlship", "nowfound", "awesome-tools", "saas-page",
  "shapeless-directory", "feedmystartup", "indielineup", "theaitoolsdir", "thedevtoolsdir", "product-hunt", "tinylaunch"]);

const nextSteps: Record<string, string> = {
  manual: "A person can still send it from the platform’s own app.",
  wait_for_message: "It can go out once the person sends a new message.",
  revise: "The platform refused the words or the media, so it needs a new version.",
  reconnect: "The account, its permissions or the app’s access need fixing in the campaign’s Tools.",
  // The owner chose to add directory badges themselves; the code is on the card.
  add_badge: "Add the code below to your site, then press Try again now. OMA checks it is there before it submits.",
};

/** A picture for an answer, from what it says, as the design gives each choice its own. */
function answerIcon(text: string) {
  const size = 22;
  if (/sign ?in|log ?in|password|key/i.test(text)) return <KeyRound size={size} aria-hidden="true" />;
  if (/^I confirmed\b/i.test(text)) return <Check size={size} aria-hidden="true" />;
  // Doing it yourself comes first: "I'll upload the mu-plugin files myself" is an upload, not a plugin to connect.
  if (/\bupload|\bmyself\b/i.test(text)) return <Upload size={size} aria-hidden="true" />;
  if (/connect|plug|install/i.test(text)) return <Plug size={size} aria-hidden="true" />;
  if (/budget|raise|spend|\$|€|£|pay/i.test(text)) return <Coins size={size} aria-hidden="true" />;
  if (/wait|later|until|tomorrow|next week|month/i.test(text)) return <CalendarClock size={size} aria-hidden="true" />;
  if (/skip|drop|ignore/i.test(text)) return <SkipForward size={size} aria-hidden="true" />;
  if (/^(no|don[’']t|stop|cancel)\b/i.test(text)) return <X size={size} aria-hidden="true" />;
  if (/^(yes|ok|approve|go ahead|continue|do it)\b/i.test(text)) return <Check size={size} aria-hidden="true" />;
  return <ArrowRight size={size} aria-hidden="true" />;
}
const answerTones = ["lemon", "mint", "sand"] as const;

/**
 * A task that stopped until someone answers it. The card says in plain words what the agent asks, or why OMA paused
 * it. The task as written and its whole comment thread fold away below; a worker's error output and ids stay in the
 * technical details.
 */
export function TaskBlocker({ task, head, by, onDone, fix, page, about }: {
  task: BlockedTask; head: ReactNode; onDone: (message: string) => void;
  /** Who asks, and since when. */
  by?: ReactNode;
  /** A form that answers the task by fixing its cause, such as a new account for a failed sign-in. */
  fix?: ReactNode;
  /** The publisher's live page, where the person's step is one in its browser. */
  page?: ReactNode;
  /** The post the task delivers. */
  about?: { campaignId: string; publication: CampaignPublication };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  const { board, id, title, summary, stopped, reason, details, previews, block, assignee, delivery } = task;
  const options = stopped ? [] : block?.options ?? [];
  const questions = stopped ? [] : block?.questions ?? [];
  // Tools the task waits for the person to connect: OMA resumes it once they are, so connecting is the whole answer.
  const tools = stopped || !task.campaign ? [] : block?.tools ?? [];
  const toolNames = new Intl.ListFormat("en-GB", { type: "conjunction" }).format(tools.map(({ name }) => name));
  const agent = assignee ? agentDisplayName({ id: assignee, name: assignee }) : "the agent";
  const quick = block ? quickReplies(task) : [];

  async function settle(key: string, send: () => Promise<TaskActionResult>, done: string) {
    setBusy(key);
    setError("");
    const outcome = await send().catch((): TaskActionResult => ({ error: "Couldn’t reach OMA. Try again." }));
    setBusy(undefined);
    if (!outcome.message) {
      setError(outcome.error ?? "Couldn’t send the answer. Try again.");
      return false;
    }
    onDone(done);
    router.refresh();
    return true;
  }
  const answer = (key: string, choice: { option: number } | { body: string }, done: string) => block
    ? settle(key, () => answerBlockedTask(board, id, block.event, choice), done)
    : (setError("Refresh the page, then answer this task."), Promise.resolve(false));
  // A delivery card the publisher blocked to ask the owner: whatever it offers, the owner can choose not to publish it.
  const dontPublish = () => {
    if (!delivery || !block || !window.confirm(dontPublishQuestion)) return;
    const form = new FormData();
    for (const [key, value] of Object.entries(dontPublishFields(delivery, block.event))) form.set(key, value);
    void settle("drop", () => updateCampaignPublicationAction(delivery.campaignId, delivery.id, {}, form),
      `“${title}” won’t go out. History shows you stopped it.`);
  };

  return <OpenItem head={head}
    sheet={(page || previews?.length || about) && <>
      {page}
      {previews && previews.length > 0 && <TaskPreviews previews={previews} />}
      {about && <PostSheet campaignId={about.campaignId} item={about.publication} />}
    </>}
    dock={(stopped || (delivery && block) || error) && <>
      {stopped && <div className="ap-acts">
        <button type="button" className="cb pri q-cush" disabled={Boolean(busy)}
          onClick={() => void answer("retry", { body: retryNote }, `${agent} tries “${title}” again.`)}>
          <RotateCcw size={16} strokeWidth={2.6} aria-hidden="true" />{busy === "retry" ? "Starting…" : "Try again"}</button>
        <button type="button" className="cb wh q-cush" disabled={Boolean(busy)}
          onClick={() => void settle("close", () => operateTask(board, id, "archive"), `Closed “${title}”.`)}>
          {busy === "close" ? "Closing…" : "Close task"}</button>
      </div>}
      {delivery && block && <div className="ap-acts">
        <button type="button" className="cb wh q-cush" disabled={Boolean(busy)} onClick={dontPublish}>
          <SkipForward size={15} aria-hidden="true" />{busy === "drop" ? "Stopping…" : "Don’t publish it"}</button>
      </div>}
      {error && <p className="ds-problem" role="alert">{error}</p>}
    </>}>
    {by}
    <h2 className="q-h">{title}</h2>
    {/* What it waits on, in the warm box the design gives a blocker. Agents write Markdown: links, bold and numbered
        steps read as such, not as raw syntax. */}
    <div className="ap-waiting">
      <b>{stopped ? "WHY IT STOPPED" : "WAITING ON YOU"}</b>
      <MarkdownContent className="q-p" text={summary} />
      {details && <MarkdownContent className="q-details" text={details} />}
    </div>
    <details className="q-thread">
      <summary><ChevronDown size={15} strokeWidth={2.6} aria-hidden="true" />Task and comments ({threadSize(task)})</summary>
      <TaskThread thread={task} />
    </details>
    {fix}
    {task.appLogin && task.campaign && <AppLoginAsk campaignId={task.campaign.id} login={task.appLogin} update={updateAppLoginAction}
      onDone={(message) => { onDone(message); router.refresh(); }} />}
    {tools.length > 0 && task.campaign && <div className="ap-acts">
      <Link className="cb pri q-cush" href={campaignToolsPath(task.campaign.id, tools.map(({ id }) => id))} prefetch={false}>
        <Plug size={16} strokeWidth={2.6} aria-hidden="true" />{tools.length > 2 ? "Connect in Tools" : `Connect ${toolNames}`}</Link>
      <span className="q-closes">This closes by itself once {toolNames} {tools.length === 1 ? "is" : "are"} connected.</span>
    </div>}
    {options.length > 0 && <div className="q-c" role="group" aria-label="Answers the agent offered">
      {options.map((option, index) => <button key={option} type="button" className="q-o" disabled={Boolean(busy)}
        onClick={() => void answer(`option-${index}`, { option: index }, `Answered “${option}”. ${agent} carries on.`)}>
        <span className="qi" data-tone={answerTones[index % answerTones.length]}>{answerIcon(option)}</span>
        <strong>{option}</strong>
        <em>{busy === `option-${index}` ? "Sending…" : "Choose this →"}</em>
      </button>)}
    </div>}
    {questions.length > 0 && <BlockQuestionsForm questions={questions} busy={Boolean(busy)}
      onSend={(body, skipped) => answer("form", { body }, skipped ? `Skipped. ${agent} carries on without the answers.`
        : `Sent your answers to ${agent}.`)} />}
    {quick.length > 0 && <div className="apx-choices" role="group" aria-label="Quick replies">
      {quick.map(({ label, body, done: said }) => <button key={label} type="button" className="apx-choice" data-quick="" disabled={Boolean(busy)}
        onClick={() => void answer(`quick-${label}`, { body }, said)}>{busy === `quick-${label}` ? "Sending…" : label}</button>)}
    </div>}
    <AskBox label={`Tell ${agent} something else`} placeholder={stopped ? `Or tell ${agent} what to do differently`
      : options.length || questions.length || tools.length || task.appLogin ? `Or tell ${agent} something else` : `How should ${agent} unblock this?`}
      busy={Boolean(busy)} maxLength={maxTaskComment}
      onSend={(body) => answer("note", { body }, `Sent to ${agent}. It’s off your list until they reply.`)} />
    <Technical lines={[`Task ${board}/${id}`, assignee ? `Assigned to ${assignee}` : "",
      block ? `Open question: event ${block.event}, ${block.options.length} ${block.options.length === 1 ? "answer" : "answers"} offered`
        : "The open question couldn’t be read.",
      reason && reason !== summary && !details ? `\n${stopped ? "Last error" : "Reason"}:\n${reason}` : ""]}>
    </Technical>
  </OpenItem>;
}

/** A publication held on the reviewer: a password, brand details, a step in the browser, a delivery the publisher
 * couldn't finish (try it again, now or later, or drop it), or a post that failed. The post stays in view beside it. */
export function PublicationBlocker({ entry, head, by, onDone }: {
  entry: Entry; head: ReactNode; by?: ReactNode; onDone: (message: string) => void;
}) {
  const { campaignId, publication } = entry;
  const { id, revision, needsPassword, needsInput, personStep, deliveryIssue, blocked, platform } = publication;
  const directory = platformName(platform);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const explain = needsPassword ? `OMA can’t open the ${directory} account it needs to finish the listing.`
    : needsInput ? `The ${directory} form asks for details about your brand that nobody has given yet.`
      : personStep ? "The publisher is stuck on a check in its browser tab. Do that one step here and it carries on."
        : deliveryIssue ? [deliveryIssue.error, deliveryIssue.nextStep && nextSteps[deliveryIssue.nextStep]].filter(Boolean).join(" ")
          : blocked?.nextStep === "add_badge" ? nextSteps.add_badge
            : blocked?.error ?? "";
  const aboutMail = asksAboutMail(blocked);
  const signIn = isSubmission(publication) && !needsPassword && !keylessRoutes.has(platform)
    && <ListingSignIn key={id} campaignId={campaignId} publicationId={id} />;
  const undo = canUnapprove({ status: publication.status, human: publication.approval?.source === "human", delivery: publication.delivery,
    deliveryState: publication.deliveryState })
    && <UndoApproval campaignId={campaignId} id={id} revision={revision} scheduleVersion={publication.scheduleVersion} onDone={onDone} />;
  const remove = canDelete(publication)
    && <DeletePublication campaignId={campaignId} publication={publication} onDone={onDone} onError={setError} />;
  const retry = blocked && !aboutMail;
  return <OpenItem head={head}
    sheet={<>
      {personStep && <LiveBrowser key={personStep.askedAt} campaignId={campaignId} publicationId={id} revision={revision}
        reason={personStep.reason} url={personStep.url} />}
      <PostSheet campaignId={campaignId} item={publication} />
    </>}
    dock={(retry || remove || (undo && !aboutMail) || error) && <>
      {/* With a form above that saves and tries again, trying again as it is steps back. */}
      {retry ? <BlockedDelivery key={revision} campaignId={campaignId} id={id} revision={revision} blocked={blocked} onDone={onDone}
        quiet={Boolean(needsPassword || needsInput)}>{undo}{remove}</BlockedDelivery>
        : (remove || (undo && !aboutMail)) && <div className="ap-acts">{!aboutMail && undo}{remove}</div>}
      {error && <p className="ds-problem" role="alert">{error}</p>}
    </>}>
    {by}
    <h2 className="q-h">{issueTitle(publication)}</h2>
    {/* A blocked card's words are its agent's own, in Markdown: they read as such, not as raw syntax. */}
    {explain && <div className="ap-waiting"><b>WAITING ON YOU</b>
      {!blocked ? <p className="q-p">{explain}</p> : aboutMail ? <MailFacts blocked={blocked} inbox={publication.account.id} />
        : <MarkdownContent className="q-p" text={explain} />}</div>}
    {/* Siblings need keys of their own: with one key for two of them, React adds a second form on each redraw. */}
    {needsPassword && <ListingPassword key={`password-${revision}`} campaignId={campaignId} publicationId={id} revision={revision}
      message={needsPassword.message} directory={directory} />}
    {needsInput && <ListingQuestions key={`questions-${revision}`} campaignId={campaignId} publicationId={id} revision={revision}
      message={needsInput.message} questions={needsInput.questions} />}
    {blocked?.nextStep === "add_badge" && publication.content.code && <SiteCode code={publication.content.code} />}
    {blocked && aboutMail && <MailQuestion key={revision} campaignId={campaignId} id={id} revision={revision} blocked={blocked} onDone={onDone} />}
    {deliveryIssue && !isSubmission(publication) && !blocked
      && <AskBox label="Tell the team lead what to do" placeholder="Tell the team lead what to do with it" busy={busy}
        onSend={async (note) => {
          setBusy(true);
          setError("");
          const problem = await sendDraftNote(campaignId, publication, note, deliveryIssue.error);
          setBusy(false);
          if (problem) {
            setError(problem);
            return false;
          }
          markAsked(entryKey(campaignId, id), revision);
          onDone("Sent to the team lead. They take it from here.");
          return true;
        }} />}
    {!aboutMail && signIn}
    {/* A question about a mail has its own answers; the rest folds away below them. */}
    {aboutMail && (signIn || undo) && <details className="q-thread">
      <summary><ChevronDown size={15} strokeWidth={2.6} aria-hidden="true" />More</summary>
      {signIn}{undo && <div className="ap-acts">{undo}</div>}
    </details>}
    <Technical lines={[`Publication ${id}, revision ${revision}, on ${directory}`,
      publication.account.id ? `Account ${publication.account.id}` : "",
      aboutMail && blocked ? `The publisher said: ${blocked.error}` : "",
      deliveryIssue ? `Platform said: ${deliveryIssue.error}` : "", deliveryIssue?.nextStep ? `Next step: ${deliveryIssue.nextStep}` : ""]} />
  </OpenItem>;
}
