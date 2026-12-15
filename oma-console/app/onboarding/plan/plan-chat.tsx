/**
 * Step 3's thread with the team lead, down the left of the campaign ideas. Each message asks oma-agent to revise the
 * plan; while a revision runs, a message guides it instead. Once the revision lands, the team lead's reply says what
 * changed, read from the plan itself. The conversation, the campaigns taken out and the ticks live in this tab's
 * session, so a reload keeps them.
 */

"use client";

import { ArrowRight, ArrowUp, FileText, MessageSquare, Minus, Paperclip, Plus, Ship, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";

import { Cushion } from "@/components/design-system";
import { fileSize, maxAttachmentBytes, maxAttachments, uploadAttachment, type ChatAttachment } from "@/lib/chat-attachments";
import type { CampaignPreview } from "@/lib/onboarding-findings";

import { planDiff, revisionReply, type PlanChange } from "./plan-diff";

/** A file a message carried, as its bubble shows it. */
export type SentFile = { name: string; size: number };
export type PlanMessage = {
  id: number; from: "you" | "lead"; text: string; changes?: PlanChange[]; steer?: true; files?: SentFile[];
};
export type PlanChatState = {
  messages: PlanMessage[];
  /** Campaigns a revision took out, kept so they can be ticked back in. */
  removed: CampaignPreview[];
  /** Campaigns a revision added or changed, by name. */
  marks: Record<string, "added" | "updated">;
  /** The plan as it was when the last request went out, until its revision lands. */
  pending: { before: CampaignPreview[]; sent: boolean } | null;
  /** Every campaign name in the order it first appeared, so a card keeps its place and colour across revisions. */
  order?: string[];
  /** IDs of campaigns the user unticked. They stay in the plan until Confirm, which leaves them out. */
  left?: string[];
  /** The team lead's first line, as the plan stood when the conversation began. */
  opening?: string;
  folded?: boolean;
};

const empty: PlanChatState = { messages: [], removed: [], marks: {}, pending: null };
const changed = "oma:plan-chat";
const storeKey = (site: string) => `oma:plan-chat:${site}`;

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(changed, notify);
  };
}

function readRaw(site: string) {
  try {
    return window.sessionStorage.getItem(storeKey(site));
  } catch {
    return null;
  }
}

const parsed = new Map<string, PlanChatState>();
function parse(raw: string | null): PlanChatState {
  if (!raw) return empty;
  const known = parsed.get(raw);
  if (known) return known;
  let state = empty;
  try {
    const value = JSON.parse(raw) as Partial<PlanChatState>;
    if (Array.isArray(value.messages) && Array.isArray(value.removed)) state = { ...empty, ...value } as PlanChatState;
  } catch {
    // A damaged entry starts the conversation over.
  }
  parsed.set(raw, state);
  return state;
}

export function usePlanChat(site: string) {
  const raw = useSyncExternalStore(subscribe, () => readRaw(site), () => null);
  const state = parse(raw);
  const update = (change: (state: PlanChatState) => PlanChatState) => {
    try {
      window.sessionStorage.setItem(storeKey(site), JSON.stringify(change(parse(readRaw(site)))));
    } catch {
      // Without storage the conversation can't be kept; the plan itself is unaffected.
    }
    window.dispatchEvent(new Event(changed));
  };
  return { state, update };
}

const nextId = (messages: PlanMessage[]) => (messages.at(-1)?.id ?? 0) + 1;
const sentFiles = (files?: SentFile[]) => files?.length ? { files: files.map(({ name, size }) => ({ name, size })) } : {};

/** The names in first-seen order, with any new campaign after the ones already placed. */
export function placed(order: string[] | undefined, campaigns: CampaignPreview[]) {
  const known = order ?? [];
  return [...known, ...campaigns.map(({ name }) => name).filter((name) => !known.includes(name))];
}

/** Ticks a campaign back in, or unticks it. Nothing leaves the plan until Confirm. */
export function toggled(state: PlanChatState, id: string): PlanChatState {
  const left = state.left ?? [];
  return { ...state, left: left.includes(id) ? left.filter((other) => other !== id) : [...left, id] };
}

/** The unticked campaigns still in the plan; one a revision took out or renamed no longer counts. */
export function leftOut(state: PlanChatState, campaigns: CampaignPreview[]) {
  return campaigns.map(({ id }) => id).filter((id) => state.left?.includes(id));
}

/** Records the user's message, any files it carries, and the plan it applies to, before the request goes out. */
export function asked(state: PlanChatState, text: string, campaigns: CampaignPreview[], opening?: string, files?: SentFile[]): PlanChatState {
  return { ...state, messages: [...state.messages, { id: nextId(state.messages), from: "you", text, ...sentFiles(files) }],
    pending: { before: campaigns, sent: false }, order: placed(state.order, campaigns), opening: state.opening ?? opening };
}

/**
 * Guidance for the running revision, shown where it was sent: before the team lead's reply even when the revision
 * lands while the guidance is still on its way. The request it guides stays pending.
 */
export function steered(state: PlanChatState, text: string, files?: SentFile[]): PlanChatState {
  return { ...state, messages: [...state.messages,
    { id: nextId(state.messages), from: "you", text, steer: true, ...sentFiles(files) }] };
}

/** Takes back guidance the revision didn't take, so it goes back in the box instead. */
export function unsteered(state: PlanChatState, text: string): PlanChatState {
  const index = state.messages.findLastIndex((message) => message.steer && message.text === text);
  return index < 0 ? state : { ...state, messages: state.messages.toSpliced(index, 1) };
}

/** Once the revision lands: the team lead's reply, and the cards' marks and removed campaigns brought up to date. */
export function landed(state: PlanChatState, campaigns: CampaignPreview[]): PlanChatState {
  if (!state.pending) return state;
  const changes = planDiff(state.pending.before, campaigns);
  const marks = { ...state.marks };
  const inPlan = new Set(campaigns.map(({ name }) => name.toLowerCase()));
  const removed = state.removed.filter(({ name }) => !inPlan.has(name.toLowerCase()));
  for (const change of changes) {
    if (change.kind === "removed") {
      delete marks[change.name];
      const campaign = state.pending.before.find(({ name }) => name === change.name);
      if (campaign && !removed.some(({ name }) => name === campaign.name)) removed.push(campaign);
    } else if (!(change.kind === "updated" && marks[change.name] === "added")) marks[change.name] = change.kind;
  }
  return { ...state, marks, removed, pending: null, order: placed(state.order, campaigns),
    messages: [...state.messages, { id: nextId(state.messages), from: "lead", text: revisionReply(changes), changes }] };
}

const changeIcons = { added: Plus, removed: Minus, updated: MessageSquare } as const;

function Changes({ changes }: { changes: PlanChange[] }) {
  if (!changes.length) return null;
  return <ul className="flow-thread-changes" aria-label="What changed">
    {changes.map((change) => {
      const Icon = changeIcons[change.kind];
      return <li key={`${change.kind}-${change.name}`} data-kind={change.kind}>
        <Icon size={12} strokeWidth={3} aria-hidden="true" /><span className="sr-only">{change.kind}: </span>{change.name}
      </li>;
    })}
  </ul>;
}

function Bubble({ message }: { message: PlanMessage }) {
  return (
    <li className="flow-thread-bubble" data-from={message.from} data-steer={message.steer || undefined}>
      {message.steer && <span className="flow-thread-who">While revising</span>}
      {message.text && <p>{message.text}</p>}
      {message.files && (
        <ul className="flow-thread-files" aria-label="Attached files">
          {message.files.map(({ name, size }, index) => (
            <li key={`${index}-${name}`}><FileText size={13} aria-hidden="true" /><span>{name}</span><em>{fileSize(size)}</em></li>
          ))}
        </ul>
      )}
      {message.changes && <Changes changes={message.changes} />}
    </li>
  );
}

/** A file in the box: being saved with the onboarding files, saved, or refused. */
type Upload = { key: string; name: string; size: number; status: "uploading" | "ready" | "failed"; error?: string; saved?: ChatAttachment };
const uploadRoute = "/api/onboarding/files";

/**
 * The files attached in the box. Each is saved with the onboarding files as soon as it's picked, so a message waits
 * only for files still on their way.
 */
function useAttachments() {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const update = (key: string, change: Partial<Upload>) =>
    setUploads((current) => current.map((item) => item.key === key ? { ...item, ...change } : item));
  const attach = (list: FileList | File[]) => {
    for (const file of [...list].slice(0, Math.max(0, maxAttachments - uploads.length))) {
      const key = crypto.randomUUID();
      const tooBig = file.size > maxAttachmentBytes;
      setUploads((current) => [...current, { key, name: file.name, size: file.size, status: tooBig ? "failed" : "uploading",
        error: tooBig ? `Larger than ${fileSize(maxAttachmentBytes)}` : undefined }]);
      if (tooBig) continue;
      uploadAttachment(file, uploadRoute).then(
        (saved) => update(key, { status: "ready", saved }),
        (failure: unknown) => update(key, { status: "failed",
          error: failure instanceof Error ? failure.message : "Couldn’t attach this file." }),
      );
    }
  };
  return {
    uploads, attach, setUploads,
    saved: uploads.flatMap(({ status, saved }) => status === "ready" && saved ? [saved] : []),
    uploading: uploads.some(({ status }) => status === "uploading"),
    remove: (key: string) => setUploads((current) => current.filter((item) => item.key !== key)),
  };
}

/**
 * The thread: where the ideas stand, the team lead's opening and how-to, the conversation, a box to ask for changes
 * with the ticked campaigns as chips and any attached files, and the button that drafts them.
 */
export function PlanThread({ total, ticked, opening, messages, revising, sending, steering, error, adding, draft, onSend, onSteer, onUntick }: {
  total: number; ticked: CampaignPreview[]; opening: string; messages: PlanMessage[];
  revising: boolean; sending: boolean; steering: boolean; error?: string;
  /** Counts presses of Custom campaign: each one calls the box, whose next message asks for that campaign. */
  adding: number;
  /** The Draft button, inside the form that confirms the plan. */
  draft: ReactNode;
  onSend: (text: string, files: ChatAttachment[]) => void;
  /** Guides the running revision; false when it didn't take, so the text and files go back in the box. */
  onSteer: (text: string, files: ChatAttachment[]) => Promise<boolean>;
  onUntick: (id: string) => void;
}) {
  const [text, setText] = useState("");
  const files = useAttachments();
  const id = useId();
  const list = useRef<HTMLOListElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const busy = revising || sending;
  // While a revision runs, a message guides it rather than waiting for it to finish.
  const steers = revising && !sending;
  // Custom campaign was pressed and the box is waiting for the campaign; it lets go once sent, or left empty.
  const [addingSeen, setAddingSeen] = useState(adding);
  const [toAdd, setToAdd] = useState(false);
  if (adding !== addingSeen) {
    setAddingSeen(adding);
    setToAdd(true);
  }
  const addsCampaign = toAdd && !steers;
  useEffect(() => {
    if (adding) box.current?.focus();
  }, [adding]);
  const ready = (text.trim().length > 0 || files.saved.length > 0) && !files.uploading && !sending && !steering;
  const canAttach = !sending && !steering && files.uploads.length < maxAttachments;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, busy]);
  const submit = () => {
    if (!ready) return;
    const value = text.trim();
    const kept = files.uploads;
    const saved = files.saved;
    setText("");
    files.setUploads([]);
    setToAdd(false);
    if (steers) {
      void onSteer(value, saved).then((taken) => {
        if (taken) return;
        setText((current) => current || value);
        files.setUploads((current) => current.length ? current : kept);
      });
    } else onSend(addsCampaign && value ? `Add a campaign: ${value}` : value, saved);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape" && toAdd) {
      event.preventDefault();
      setToAdd(false);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };
  return (
    <aside className="flow-thread" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="flow-thread-head">
        <span className="flow-thread-dot" aria-hidden="true" />Campaign ideas&nbsp;&nbsp;·&nbsp;&nbsp;{ticked.length} of {total} to draft
      </h2>
      <ol ref={list} className="flow-thread-list" aria-live="polite">
        <li className="flow-thread-bubble" data-from="lead"><p>{opening}</p></li>
        <li className="flow-thread-bubble" data-from="lead">
          <ol className="flow-thread-steps">
            <li>Tick the campaigns you want drafted</li>
            <li>Ask me to change one, or add your own</li>
            <li>Press Draft. You’ll land in your dashboard while the drafts get ready</li>
          </ol>
        </li>
        {messages.map((message) => <Bubble key={message.id} message={message} />)}
        {busy && (
          <li className="flow-thread-bubble" data-from="lead" data-live="" role="status">
            <p>Revising your plan. It updates here when it’s done. You can keep guiding it.</p>
            <span className="flow-typing" aria-hidden="true"><i /><i /><i /></span>
          </li>
        )}
      </ol>
      <form className="flow-thread-compose" data-adding={addsCampaign ? adding % 2 : undefined}
        onSubmit={(event) => { event.preventDefault(); submit(); }}
        onDragOver={(event) => { if (canAttach && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
        onDrop={(event) => {
          if (!canAttach || !event.dataTransfer.files.length) return;
          event.preventDefault();
          files.attach(event.dataTransfer.files);
        }}>
        {ticked.length > 0 && (
          <ul className="flow-thread-chips" aria-label="Campaigns to draft">
            {ticked.map((campaign) => (
              <li key={campaign.id}>
                <Ship size={13} strokeWidth={2} aria-hidden="true" />
                <span>{campaign.name}</span>
                <button type="button" aria-label={`Don’t draft ${campaign.name}`} title="Untick" onClick={() => onUntick(campaign.id)}>
                  <X size={11} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.uploads.length > 0 && (
          <ul className="flow-thread-attached" aria-label="Attached files">
            {files.uploads.map(({ key, name, size, status, error: problem }) => (
              <li key={key} data-status={status} title={problem}>
                {status === "uploading" ? <span className="flow-spinner" aria-hidden="true" /> : <FileText size={13} aria-hidden="true" />}
                <span>{name}</span>
                <em role={status === "failed" ? "alert" : undefined}>
                  {status === "uploading" ? "Attaching…" : status === "failed" ? problem : fileSize(size)}
                </em>
                <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={() => files.remove(key)}>
                  <X size={11} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <label htmlFor={`${id}-box`} className="sr-only">
          {steers ? "Guide the revision" : addsCampaign ? "Describe the campaign to add" : "Ask OMA to change a campaign"}
        </label>
        <textarea id={`${id}-box`} ref={box} rows={2} maxLength={3900} value={text} disabled={sending} readOnly={steering} onKeyDown={onKeyDown}
          onChange={(event) => setText(event.target.value)}
          onBlur={() => { if (!text.trim()) setToAdd(false); }}
          onPaste={(event) => {
            if (!canAttach || !event.clipboardData.files.length) return;
            event.preventDefault();
            files.attach(event.clipboardData.files);
          }}
          placeholder={sending ? "Sending your change…" : steers ? "Guide the revision while it runs…"
            : addsCampaign ? "Describe the campaign to add, e.g. win more demos…" : "Ask OMA to change a campaign…"} />
        <input ref={picker} type="file" multiple hidden tabIndex={-1} onChange={(event) => {
          if (event.target.files) files.attach(event.target.files);
          event.target.value = "";
        }} />
        <button type="button" className="flow-thread-attach" aria-label="Attach files" title="Attach files"
          disabled={!canAttach} onClick={() => picker.current?.click()}>
          <Paperclip size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        <button type="submit" className="flow-thread-send" aria-label={steers ? "Guide the revision" : "Send to the team lead"}
          aria-disabled={!ready || undefined} data-ready={ready || undefined}
          title={files.uploading ? "Wait for your files to attach" : undefined}>
          {sending || steering ? <span className="flow-spinner" aria-hidden="true" /> : <ArrowUp size={14} strokeWidth={2.4} aria-hidden="true" />}
        </button>
      </form>
      {error && <p className="ds-problem" role="alert">{error}</p>}
      {draft}
    </aside>
  );
}

/** The Draft button, the submit of the form that confirms the plan. */
export function DraftButton({ count, revising, confirming }: { count: number; revising: boolean; confirming: boolean }) {
  const blocked = revising || !count;
  return (
    <Cushion type="submit" tone="coal" size="control" className="flow-thread-draft" disabled={confirming}
      aria-disabled={blocked || undefined}
      title={revising ? "Draft once oma-agent finishes revising the plan" : !count ? "Tick at least one campaign" : undefined}
      onClick={(event) => { if (blocked) event.preventDefault(); }}>
      {revising ? "Revising the plan…" : `Draft ${count} ${count === 1 ? "campaign" : "campaigns"}`}
      <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
    </Cushion>
  );
}
