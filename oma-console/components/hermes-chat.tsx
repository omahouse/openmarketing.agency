/** Displays Hermes-native history, live replies, and session-scoped notifications; messages can carry attached files. */

"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, useTransition, type CSSProperties, type Ref } from "react";
import Link from "next/link";
import { AppWindow, FileText, Hash, Maximize2, Minimize2, Paperclip, Pencil, Plus, RefreshCw, Send, X } from "lucide-react";

import {
  answerChatPrompt, readChatTurn, readOlderChatMessages, readReplyBlocks, readReplyPublication, readReplyTask, sendChatMessage, steerChatMessage, syncCompletedCampaignChat,
} from "@/app/actions/chat";
import { maxChatMessageLength, type ActiveAgentRun, type AgentStatus, type ChatHistory, type ChatMessage } from "@/lib/agent-chat";
import {
  chatFileRefusal, fileSize, maxAttachments, splitAttachments, uploadChatFile, withAttachments, type ChatAttachment,
} from "@/lib/chat-attachments";
import { splitAbout } from "@/lib/chat-about";
import { liveChatTimeline } from "@/lib/chat-live-timeline";
import { placeSteps } from "@/lib/first-campaign";
import { splitAppContext, withAppContext, type AppContextEntry } from "@/lib/mcp-app-context";
import { splitReply } from "@/lib/reply-program";
import type { CampaignChanges } from "@/lib/server/agent-workspace";
import { AgentActivity } from "./agent-activity";
import { CampaignChatContext, type ChatGuide } from "./campaign-chat-context";
import { ChatMessageText } from "./chat-message-text";
import { ChatProgress } from "./chat-progress";
import { useChatRunEvents, useChatSessionActivity } from "./chat-session-activity";
import { ChatErrorToastContext } from "./console-shell";
import { HermesPrompt } from "./hermes-prompt";
import { McpAppFrame } from "./mcp-app-frame";
import { ReplyBlocksProvider } from "./reply-blocks";
import { ReplyView } from "./reply-view";
import { OmaIcon } from "./oma-icons";
import { SearchField } from "./search-field";
import { useNow } from "./use-now";
import "./hermes-chat.css";
import "./workspace-document.css";
import "./native-preview.css";
import "./task-thread.css";
// A reply opens Approvals' own cards, so it carries their styles.
import "@/app/(console)/(workspace)/approvals/approvals.css";
import "@/components/app-login.css";
import "./publication-editor.css";
import "./reply-blocks.css";
import { CrewAvatar, CrewStack, Cushion, logos, objects } from "@/components/design-system";

function runKey(threadId: string, campaignId?: string) {
  return "oma:run:" + (campaignId ?? "workspace") + ":" + threadId;
}

function runInTab(key: string | undefined) {
  try {
    return key ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function readCampaignSnapshot(key: string): unknown {
  try {
    return JSON.parse(window.sessionStorage.getItem(key + ":changes") ?? "null");
  } catch {
    return undefined;
  }
}

function rememberRun(key: string, handle: string | null, changes?: CampaignChanges) {
  try {
    if (handle) window.sessionStorage.setItem(key, handle);
    else window.sessionStorage.removeItem(key);
    if (changes) window.sessionStorage.setItem(key + ":changes", JSON.stringify(changes));
    else window.sessionStorage.removeItem(key + ":changes");
  } catch {
    // The conversation remains in Hermes even when browser storage is unavailable.
  }
}

function draftInTab(key: string | undefined) {
  try {
    return key ? window.sessionStorage.getItem(key + ":draft") ?? "" : "";
  } catch {
    return "";
  }
}

function handOffDraft(key: string, draft: string) {
  try {
    if (draft) window.sessionStorage.setItem(key + ":draft", draft);
    else window.sessionStorage.removeItem(key + ":draft");
  } catch {
    // Only unsent text is handed off when the first turn attaches to saved history.
  }
}

/** What scrolls the page around `element`: the nearest ancestor that scrolls, or else the document. */
function scrollingAncestor(element: Element | null): Element | null {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    if (/auto|scroll|overlay/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement;
}

/** A file in the composer: uploading to the agent workspace, saved there, or refused. A big file counts its percent sent. */
type Upload = {
  id: string; name: string; size: number; status: "uploading" | "ready" | "failed"; error?: string; saved?: ChatAttachment; percent?: number;
};

/** A reply: its words, then the components of its OpenUI program, if it has one (`lib/reply-program.ts`). */
function ReplyBody({ text }: { text: string }) {
  const { words, program, open } = splitReply(text);
  return <>
    {words && <ChatMessageText text={words} markdown />}
    {program !== null && <ReplyView source={program} streaming={open} />}
  </>;
}

/** A sent message: what it is about, the person's words, a chip for each file it carried, and the apps it told about. */
function MessageBody({ text, user }: { text: string; user: boolean }) {
  if (!user) return <ReplyBody text={text} />;
  const { text: written, apps } = splitAppContext(text);
  const { text: sent, files } = splitAttachments(written);
  const { about, text: words } = splitAbout(sent);
  return <>
    {about && <span className="runtime-message-about">About <strong>{about}</strong></span>}
    {words && <ChatMessageText text={words} />}
    {files.length > 0 && <ul className="runtime-message-files" aria-label="Attached files">
      {files.map(({ name, size }, index) => <li key={index}><FileText size={14} aria-hidden="true" /><span>{name}</span><em>{size}</em></li>)}
    </ul>}
    {apps.length > 0 && <span className="runtime-message-about">With what {apps.length === 1 ? "an app" : "apps"} showed</span>}
  </>;
}

/** A step the page leads the person through: the words of the press that opened it, then OMA's message. */
function GuideMessage({ step: { said, body }, from }: { step: ChatGuide["thread"][number]; from: string }) {
  return <>
    {said && <div className="runtime-message from-user"><strong>You</strong><ChatMessageText text={said} /></div>}
    <div className="runtime-message chat-guide-step"><strong>{from}</strong>{body}</div>
  </>;
}

/** Requests an empty workspace chat offers to start from, each with its mark; one press sends it. */
export const startingRequests = [
  { text: "Which campaign should I start first?", icon: "play" }, { text: "Summarise this week’s results", icon: "chart" },
  { text: "Draft the next post", icon: "pencil" }, { text: "What needs my approval?", icon: "alert" },
] as const;

/** The same, for a campaign's own chat. */
export const campaignRequests = [
  { text: "What is the team working on?", icon: "play" }, { text: "Summarise this campaign’s results", icon: "chart" },
  { text: "Draft the next post", icon: "pencil" }, { text: "What needs my approval here?", icon: "alert" },
] as const;

/** How long ago a chat last moved, as the history lists it: "Just now", "20m ago", "1h ago", "Yesterday", "2d ago". */
export function chatAge(at: number, now: number) {
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Yesterday" : days < 7 ? `${days}d ago` : new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * The saved chats, newest first, with a search over their titles; the open one is marked "Current". Dropped down on
 * the chat's own page, the list is headed "Open recent" until something is searched for.
 */
function ChatHistoryList({ chats, current, onOpen, searchRef, heading }: {
  chats: ChatHistory["chats"]; current?: string; onOpen: (id: string) => void; searchRef?: Ref<HTMLInputElement>; heading?: string;
}) {
  const [query, setQuery] = useState("");
  const now = useNow();
  const shown = chats.filter(({ title }) => title.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="chat-history">
    <SearchField ref={searchRef} label="Search chats" className="chat-history-search" value={query}
      onChange={(event) => setQuery(event.target.value)} placeholder="Search chats…" />
    {heading && !query.trim() && shown.length > 0 && <p className="chat-history-heading">{heading}</p>}
    {shown.length ? <ul aria-label="Saved chats">
      {shown.map(({ id, title, lastActive }) => <li key={id}>
        <button type="button" onClick={() => onOpen(id)} aria-current={id === current || undefined}>
          <span className="chat-history-title"><span>{title}</span>{id === current && <em>Current</em>}</span>
          {lastActive !== undefined && now !== null && <time dateTime={new Date(lastActive).toISOString()}>{chatAge(lastActive, now)}</time>}
        </button>
      </li>)}
    </ul> : <p className="chat-history-empty">{chats.length ? "No chat matches that." : "No saved chats yet."}</p>}
  </div>;
}

const subscribeToTab = (notify: () => void) => {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
};

export function HermesChat({
  status, history, campaignId, asset, notifyChannels, onboarding,
}: {
  status: AgentStatus;
  history: ChatHistory;
  campaignId?: string;
  /** The generated asset a new chat edits: shown as a tag, and sent ahead of the owner's first message. */
  asset?: { label: string; prefix: string };
  /** No messaging channel is connected yet, so the workspace chat offers to set one up for pings. */
  notifyChannels?: boolean;
  /** Onboarding is still going, so that offer's edge moves to catch the eye; once it is over, the offer stands still. */
  onboarding?: boolean;
}) {
  const router = useRouter();
  const showChatError = useContext(ChatErrorToastContext);
  const headingId = useId();
  const [navigating, startTransition] = useTransition();
  const [draft, setDraft] = useState<string>();
  // On a campaign's Overview the chat is "Ask the agents"; "Ask for changes" there names the draft to talk about. A
  // draft named as the chat opens, as the draft editor does, shows at once.
  const panel = useContext(CampaignChatContext);
  const side = panel?.side;
  // A page may lead the person through steps in here (`ChatGuide`): its messages, and the step's main button in the box.
  const guide = panel?.guide;
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (guide?.focus) box.current?.focus(); }, [guide?.focus]);
  // The saved chats: in the panel they take its place, on the chat page they drop down under their button.
  const [listing, setListing] = useState(false);
  const historySearch = useRef<HTMLInputElement>(null);
  useEffect(() => { if (listing) historySearch.current?.focus(); }, [listing]);
  const [editing, setEditing] = useState(() => asset ?? (panel?.about && { label: panel.about.label, prefix: panel.about.prefix }));
  const [seenAbout, setSeenAbout] = useState(panel?.about?.key);
  // Words a page asked to send at once, such as a request chip in the draft editor: sent once this render is on screen.
  const [queued, setQueued] = useState<string>();
  if (panel?.about && panel.about.key !== seenAbout) {
    setSeenAbout(panel.about.key);
    setEditing({ label: panel.about.label, prefix: panel.about.prefix });
    // Words a page handed over with it, such as the calendar's "How should OMA unblock this?", wait in the box.
    if (panel.about.text) {
      if (panel.about.send) setQueued(panel.about.text);
      else setDraft(panel.about.text);
    }
  }
  // What an editor beside the chat works on stays on its chip after each message, until the person removes it.
  const held = panel?.editing;
  const heldKey = held && held.label + "\n" + held.prefix;
  const [dropped, setDropped] = useState<string>();
  const chip = editing ?? (held && dropped !== heldKey ? held : undefined);
  const compact = Boolean(panel && !panel.expanded);
  const latestDraft = useRef<string | undefined>(undefined);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null | undefined>(undefined);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [steering, setSteering] = useState(false);
  const [guidanceError, setGuidanceError] = useState("");
  const [guidance, setGuidance] = useState<Array<{ id: string; handle: string; text: string; after?: number }>>([]);
  const steeringRequest = useRef(false);
  const recoveredSteer = useRef<string | undefined>(undefined);
  const [pending, setPending] = useState<{ id: string; text: string }>();
  const [currentHandle, setCurrentHandle] = useState<string | null>();
  const [run, setRun] = useState<ActiveAgentRun>();
  const [error, setError] = useState("");
  const [files, setFiles] = useState<Upload[]>([]);
  // What MCP App views asked to tell the agent, by tool call: it goes with the next new message.
  const [appContext, setAppContext] = useState<Record<string, AppContextEntry>>({});
  const keepAppContext = useCallback((id: string, entry: AppContextEntry | null) => setAppContext((current) => {
    if (!entry && !(id in current)) return current;
    const next = { ...current };
    if (entry) next[id] = entry;
    else delete next[id];
    return next;
  }), []);
  // Each running upload, so that removing its chip or leaving the page stops it.
  const uploads = useRef(new Map<string, AbortController>());
  const fileInput = useRef<HTMLInputElement>(null);
  const attached = files.flatMap(({ status, saved }) => status === "ready" && saved ? [saved] : []);
  const uploading = files.some(({ status }) => status === "uploading");
  const [syncStatus, setSyncStatus] = useState("");
  const campaignSnapshot = useRef<CampaignChanges | undefined>(undefined);
  const transcript = useRef<HTMLDivElement>(null);
  const scrollDistanceFromEnd = useRef<number | undefined>(undefined);
  const thread = useRef(history.active?.id);
  const [threadId, setThreadId] = useState(history.active?.id);
  const [finishedHandle, setFinishedHandle] = useState<string>();
  const { snapshot, unavailable } = useChatSessionActivity(threadId, campaignId, status.ready);
  const storageKey = history.active ? runKey(history.active.id, campaignId) : undefined;
  const storedHandle = useSyncExternalStore(subscribeToTab, () => runInTab(storageKey), () => null);
  const handedOffDraft = useSyncExternalStore(subscribeToTab, () => draftInTab(storageKey), () => "");
  const message = draft ?? handedOffDraft;
  const setMessage = useCallback((update: string | ((current: string) => string)) => {
    const key = thread.current ? runKey(thread.current, campaignId) : undefined;
    const current = latestDraft.current ?? draftInTab(key);
    const next = typeof update === "string" ? update : update(current);
    latestDraft.current = next;
    setDraft(next);
    if (key && next !== current) handOffDraft(key, "");
  }, [campaignId]);
  const candidate = currentHandle ?? (snapshot ? snapshot.handle : history.active?.handle)
    ?? (currentHandle === undefined ? storedHandle : null);
  const handle = candidate !== finishedHandle ? candidate : null;
  const feed = useChatRunEvents(handle);
  const live = handle && feed?.handle === handle ? feed : undefined;
  const latestFeed = useRef(feed);
  useEffect(() => { latestFeed.current = feed; }, [feed]);
  const backgroundCount = snapshot?.delegations.reduce((count, item) => count + item.task_count, 0) ?? 0;
  const prompt = run?.prompt;
  const canSend = status.ready && !navigating && !sending && !steering && (Boolean(handle) || !pending);
  const offset = nextOffset === undefined ? (snapshot ? snapshot.nextOffset : history.active?.nextOffset) : nextOffset;
  const recent = snapshot?.messages ?? history.active?.messages;
  const recordedTools = snapshot ? snapshot.recordedTools : history.active?.recordedTools;
  const showRunProgress = status.ready && Boolean(sending || handle);
  const recentIds = new Set(recent?.map(({ id }) => id));
  const timeline = liveChatTimeline([...older.filter(({ id }) => !recentIds.has(id)), ...(recent ?? [])],
    live?.updates ?? [], guidance.filter((item) => item.handle === handle));
  const messages = timeline.messages;
  const steps = placeSteps(guide?.thread ?? [], messages);
  const onItsWay = pending && messages.findLast(({ role }) => role === "user")?.text !== pending.text;
  // A reply's follow-up chips send their words as the next message, only when a new message could be sent now.
  const ask = canSend && !handle && !uploading ? (text: string) => void send(text) : undefined;
  // An app view's `ui/message` goes the same way, and is refused while a turn runs.
  const appMessage = (text: string) => {
    if (!ask || text.length > maxChatMessageLength) return false;
    ask(text);
    return true;
  };
  // App views under their steps: a saved step's view shows ahead of the reply that followed it, a live one at the end.
  const liveApps = (live?.tools ?? []).filter((tool) => tool.app && tool.id);
  const liveAppIds = new Set(liveApps.map(({ id }) => id));
  const savedApps = (recordedTools ?? []).filter((tool) => tool.app && tool.id && !liveAppIds.has(tool.id));
  const shownIds = new Set(messages.map(({ id }) => id));
  const appFrame = ({ id, name }: { id?: string; name: string }) => id && <McpAppFrame key={"app:" + id} toolCallId={id} name={name}
    onMessage={appMessage} onModelContext={keepAppContext} />;
  const trailingApps = [...savedApps.filter(({ before }) => !before || !shownIds.has(before)), ...liveApps];

  // Steps are followed while they wait for something, so a chat with steps stays put until there is something new to read.
  const guided = Boolean(guide);
  const readTo = useRef<string | undefined>(undefined);
  const newest = [older.length, recent?.length, recent?.at(-1)?.id, pending?.id, prompt?.id, guidance.length, live?.updates.length].join(":");
  useEffect(() => {
    const log = transcript.current;
    const same = readTo.current === newest;
    readTo.current = newest;
    if (!log || (guided && same)) return;
    log.scrollTop = log.scrollHeight - (scrollDistanceFromEnd.current ?? 0);
    scrollDistanceFromEnd.current = undefined;
  }, [older, recent, pending, prompt, guidance, live, guided, newest]);

  // A page that is the conversation scrolls itself, not the transcript. It opens at the latest message, as a chat does,
  // then brings each new message into view; a refresh leaves it where it is.
  const agentName = panel?.agentName ?? "OMA";
  const faceSize = panel?.page ? 40 : 28;
  // A step opens at the top of the chat, under the words that led to it when both fit, however short it is.
  const openedStep = guide?.thread.at(-1)?.key;
  const seenStep = useRef<string | undefined>(undefined);
  useEffect(() => {
    const log = transcript.current;
    const step = [...log?.querySelectorAll<HTMLElement>(".chat-guide-step") ?? []].at(-1);
    if (!log || !step || !openedStep) return;
    const opening = seenStep.current === undefined;
    seenStep.current = openedStep;
    // Opened again later, a chat that went on after the step stays at its latest message.
    if (opening && step !== log.lastElementChild) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const top = (element: HTMLElement) => element.offsetTop - (element.offsetParent === log ? 0 : log.offsetTop);
    const show = (still: boolean) => {
      const before = step.previousElementSibling;
      const end = top(step) + step.offsetHeight + 22;
      const said = before instanceof HTMLElement && before.classList.contains("from-user") ? top(before) - 9 : undefined;
      const start = Math.max(0, said !== undefined && end - said <= log.clientHeight ? said : top(step) - 22);
      log.style.setProperty("--chat-room", `${Math.max(0, start + log.clientHeight - end)}px`);
      log.scrollTo({ top: start, behavior: still ? "auto" : "smooth" });
    };
    show(opening || calm);
    // What a step waited for can arrive and make it taller: it stays in view until the person scrolls away themselves.
    const sizes = () => `${step.offsetHeight} ${log.clientHeight}`;
    let size = sizes();
    const observer = new ResizeObserver(() => {
      if (sizes() === size || step !== log.lastElementChild) return;
      size = sizes();
      show(calm);
    });
    observer.observe(step);
    observer.observe(log);
    const away = () => observer.disconnect();
    log.addEventListener("wheel", away, { passive: true });
    log.addEventListener("touchmove", away, { passive: true });
    return () => {
      away();
      log.removeEventListener("wheel", away);
      log.removeEventListener("touchmove", away);
    };
  }, [openedStep]);
  const shown = messages.length + timeline.items.length + (pending ? 1 : 0);
  const shownBefore = useRef<number | null>(null);
  useEffect(() => {
    if (!panel?.page) return;
    const before = shownBefore.current;
    shownBefore.current = shown;
    if (before === null) {
      const page = scrollingAncestor(transcript.current);
      const toEnd = () => { if (page) page.scrollTop = page.scrollHeight; };
      toEnd();
      // Once more after the browser lays out what is still settling, such as fonts and pictures.
      const frame = requestAnimationFrame(toEnd);
      return () => cancelAnimationFrame(frame);
    }
    if (shown <= before) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    transcript.current?.lastElementChild?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
  }, [panel?.page, shown]);

  useEffect(() => {
    const running = uploads.current;
    return () => { for (const upload of running.values()) upload.abort(); };
  }, []);

  useEffect(() => {
    if (!handle || !status.ready) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    async function poll(run: string) {
      try {
        const result = await readChatTurn(run);
        if (cancelled) return;
        if (!result.ok && ![401, 403, 404].includes(result.status)) {
          setError(result.message);
          retry = setTimeout(() => void poll(run), 3000);
          return;
        }
        if (result.ok && result.data.status === "running") {
          setError("");
          const next = result.data;
          setRun((current) => {
            const previous = current?.prompt;
            const samePrompt = previous?.id === next.prompt?.id && previous?.generation === next.prompt?.generation;
            if (current?.phase === next.phase && current.tool === next.tool && current.updatedAt === next.updatedAt && samePrompt) return current;
            return samePrompt && previous ? { ...next, prompt: previous } : next;
          });
          retry = setTimeout(() => void poll(run), 1500);
          return;
        }
        const key = thread.current ? runKey(thread.current, campaignId) : undefined;
        const before = campaignSnapshot.current ?? (key ? readCampaignSnapshot(key) : undefined);
        let syncError: string | undefined;
        setRun(undefined);
        if (campaignId && before && result.ok && result.data.status === "completed") {
          setSyncStatus("Checking for campaign changes…");
          try {
            const change = await syncCompletedCampaignChat(campaignId, run, before);
            syncError = change?.error;
            if (!cancelled) setSyncStatus(change?.synced ? "Campaign changes synced." : change?.staged ? "Campaign changes saved for first start." : "");
          } catch {
            syncError = "Couldn’t confirm the campaign sync. Open Agents to retry.";
            if (!cancelled) setSyncStatus("");
          }
        }
        if (key) rememberRun(key, null);
        if (cancelled) return;
        campaignSnapshot.current = undefined;
        setFinishedHandle(run);
        setCurrentHandle(null);
        setPending(undefined);
        const pendingSteer = result.ok && result.data.status !== "running" ? result.data.pendingSteer : undefined;
        if (pendingSteer) {
          const suffix = campaignId ? "\n\nCampaign ID: " + campaignId : "";
          const text = suffix && pendingSteer.endsWith(suffix) ? pendingSteer.slice(0, -suffix.length) : pendingSteer;
          if (text.trim()) {
            recoveredSteer.current = run;
            setMessage((draft) => !draft.trim() || draft.trim() === text ? text : text + "\n\n" + draft);
            setGuidanceError("The turn finished before using your guidance. You can send it as a follow-up.");
          }
        }
        if (result.ok && result.data.status === "failed" && result.data.failureReason) {
          showChatError(result.data.failureReason);
        }
        setError(syncError ?? (!result.ok ? result.message :
          result.data.status === "failed" && !result.data.failureReason ? "This turn didn’t finish. Try again." : ""));
        // Attaching the first turn to saved history remounts the composer under the native thread ID.
        if (key && key !== storageKey) handOffDraft(key, latestDraft.current ?? "");
        router.refresh();
      } catch {
        if (cancelled) return;
        setError("Reconnecting…");
        retry = setTimeout(() => void poll(run), 3000);
      }
    }
    void poll(handle);
    return () => { cancelled = true; clearTimeout(retry); };
  }, [campaignId, handle, router, setMessage, showChatError, status.ready, storageKey]);

  function openChat(id: string) {
    setListing(false);
    const url = new URL(side?.chatsHref ?? window.location.href, window.location.href);
    url.searchParams.set("chat", id);
    startTransition(() => router.push(url.pathname + url.search + url.hash, { scroll: false }));
  }

  async function sendGuidance(activeHandle: string, text: string) {
    const words = splitAttachments(text).text;
    if (steeringRequest.current) return;
    steeringRequest.current = true;
    setSteering(true);
    setGuidanceError("");
    try {
      const result = await steerChatMessage(activeHandle, text, campaignId);
      if (!result.ok) {
        setGuidanceError(result.message);
        return;
      }
      const id = crypto.randomUUID();
      // Anchor to the reply on screen now; later replies render below the guidance.
      const feedNow = latestFeed.current?.handle === activeHandle ? latestFeed.current : undefined;
      setGuidance((messages) => [...messages, { id, handle: activeHandle, text, after: feedNow?.updates.at(-1)?.key }]);
      setFiles((current) => current.filter(({ saved }) => !saved || !text.includes(saved.path)));
      if (recoveredSteer.current !== activeHandle) {
        // Keep any new draft the user typed while this request was in flight.
        setMessage((draft) => draft.trim() === words ? "" : draft);
      }
    } catch {
      setGuidanceError(`Couldn’t confirm that ${agentName} got your message.`);
    } finally {
      steeringRequest.current = false;
      setSteering(false);
    }
  }

  async function send(text: string, retry = false) {
    if (!text || !status.ready || sending || steeringRequest.current || navigating || (retry ? !pending || !!handle : !canSend)) return;
    if (handle) {
      await sendGuidance(handle, text);
      return;
    }
    thread.current ??= crypto.randomUUID();
    const threadId = thread.current;
    setThreadId(threadId);
    if (!history.active) {
      const url = new URL(window.location.href);
      url.searchParams.set("chat", threadId);
      window.history.replaceState(null, "", url);
    }
    const told = retry ? [] : Object.entries(appContext);
    const about = chip?.prefix ?? guide?.prefix;
    const words = about && !retry ? `${about}\n\n${text}` : text;
    const turn = retry && pending ? pending
      : { id: crypto.randomUUID(), text: withAppContext(words, told.map(([, entry]) => entry), maxChatMessageLength) };
    setEditing(undefined);
    guide?.onSend?.();
    setPending(turn);
    setMessage("");
    const sentFiles = retry ? [] : files;
    if (!retry) setFiles([]);
    setSending(true);
    showChatError("");
    setError("");
    setGuidanceError("");
    setGuidance([]);
    setSyncStatus("");
    try {
      const result = await sendChatMessage(threadId, turn.id, turn.text, campaignId);
      if (!result.ok) {
        setError(result.message);
        if ([401, 403, 404, 409, 422].includes(result.status)) {
          setPending(undefined);
          // The files go back to the composer as files, not as the block naming them; app context stays kept.
          const words = splitAttachments(splitAppContext(turn.text).text).text;
          setMessage((draft) => draft ? words + "\n\n" + draft : words);
          if (sentFiles.length) setFiles(sentFiles);
        }
        return;
      }
      // Only what went with this message is spent; a view may have kept something newer meanwhile.
      if (told.length) {
        setAppContext((current) => Object.fromEntries(Object.entries(current)
          .filter(([id, entry]) => !told.some(([sent, kept]) => sent === id && kept === entry))));
      }
      campaignSnapshot.current = result.data.changes;
      rememberRun(runKey(threadId, campaignId), result.data.handle, result.data.changes);
      setCurrentHandle(result.data.handle);
    } catch {
      setError("The connection was interrupted. Your message is ready to retry.");
    } finally {
      setSending(false);
    }
  }

  /** The composer's words and finished uploads, as one message. */
  function submit() {
    const text = withAttachments(message.trim(), attached);
    if (text && !uploading) void send(text);
  }

  // A page's request goes out as a message of its own; when the chat can't send yet, it waits in the box instead.
  useEffect(() => {
    if (queued === undefined) return;
    const timer = window.setTimeout(() => {
      setQueued(undefined);
      if (canSend && !handle && !uploading) void send(queued);
      else setMessage(queued);
    });
    return () => window.clearTimeout(timer);
    // Only a new request starts this; `send` reads the rest when it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued]);

  function attach(list: FileList | File[]) {
    const room = maxAttachments - files.length;
    const chosen = [...list];
    if (chosen.length > room) setError(`Attach up to ${maxAttachments} files to one message.`);
    for (const file of chosen.slice(0, Math.max(0, room))) {
      const id = crypto.randomUUID();
      const refusal = chatFileRefusal(file);
      setFiles((current) => [...current, { id, name: file.name, size: file.size, status: refusal ? "failed" : "uploading", error: refusal }]);
      if (refusal) continue;
      const upload = new AbortController();
      uploads.current.set(id, upload);
      const update = (change: Partial<Upload>) => setFiles((current) => current.map((item) => item.id === id ? { ...item, ...change } : item));
      void uploadChatFile(file, {
        signal: upload.signal, onProgress: (received) => update({ percent: Math.floor(received * 100 / file.size) }),
      }).then(
        (saved) => update({ status: "ready", saved }),
        (failure: unknown) => {
          if (!upload.signal.aborted) update({ status: "failed", error: failure instanceof Error ? failure.message : "Couldn’t attach this file." });
        },
      ).finally(() => uploads.current.delete(id));
    }
  }

  /** Takes a file off the message, and stops its upload if it is still running. */
  function removeFile(id: string) {
    uploads.current.get(id)?.abort();
    setFiles((current) => current.filter((item) => item.id !== id));
  }

  async function loadOlder() {
    if (!history.active || offset == null || loadingOlder) return;
    setLoadingOlder(true);
    setError("");
    try {
      const result = await readOlderChatMessages(history.active.id, offset, campaignId);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const log = transcript.current;
      if (log) scrollDistanceFromEnd.current = log.scrollHeight - log.scrollTop;
      setOlder((previous) => {
        const seen = new Set(previous.map(({ id }) => id));
        return [...result.data.messages.filter(({ id }) => !seen.has(id)), ...previous];
      });
      setNextOffset(result.data.nextOffset);
    } catch {
      setError("Couldn’t load older messages. Try again.");
    } finally {
      setLoadingOlder(false);
    }
  }

  const selectionListed = history.chats.some(({ id }) => id === history.active?.id);
  const canStartNew = !(navigating || sending || !(history.active || pending));
  const historyList = <ChatHistoryList chats={history.chats} current={selectionListed ? history.active?.id : undefined}
    onOpen={openChat} searchRef={historySearch} heading={side?.mode === "page" ? "Open recent" : undefined} />;
  return (
    <section className="runtime-chat" aria-labelledby={headingId} aria-busy={navigating || undefined} data-panel={panel ? "" : undefined}
      data-page={panel?.page ? "" : undefined} data-compact={compact || undefined}
      data-side={side?.mode} data-listing={side?.mode === "panel" && listing || undefined}
      data-setup={history.active?.isProjectSetup ? "" : undefined}>
      {side ? <header className="chat-side-heading">
        {/* OMA's mark and name, then New chat, Chat history, and beside a page Expand and Close, as one row. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- a decorative object from public/ */}
        <img src={objects.askOma.src ?? undefined} alt="" aria-hidden="true" className="chat-side-art" />
        <h2 id={headingId}>{side.mode === "panel" && listing ? "Chat history" : panel.heading ?? "Ask OMA"}</h2>
        <span className="sr-only" role="status">{status.ready ? "Connected" : "Offline"}</span>
        <span className="chat-side-actions">
          {guide?.aside}
          {!(side.mode === "panel" && listing) && side.chatsHref !== "" && <>
            {!guide && <button type="button" className="chat-side-button" aria-label="New chat" title="New chat" disabled={!canStartNew}
              onClick={() => openChat("new")}><OmaIcon name="newChat" /></button>}
            <button type="button" className="chat-side-button" aria-label="Chat history" title="Chat history"
              aria-expanded={listing} aria-controls={headingId + "-history"} onClick={() => setListing((open) => !open)}>
              <OmaIcon name="history" /></button>
          </>}
          {side.expandHref && <Link className="chat-side-button" href={side.expandHref} aria-label="Expand chat" title="Open the chat on its own page">
            <OmaIcon name="expand" /></Link>}
          {/* Closing the history list stays, even where the chat itself can't be closed, such as beside a draft's editor. */}
          {(side.close || (side.mode === "panel" && listing)) && <button type="button" className="chat-side-button" aria-label={listing ? "Close chat history" : "Close chat"}
            title={listing ? "Close chat history" : "Close chat"} onClick={() => listing ? setListing(false) : side.close?.()}>
            <OmaIcon name="close" /></button>}
        </span>
        {side.mode === "page" && listing && <div id={headingId + "-history"} className="chat-history-dropdown" role="dialog" aria-label="Chat history"
          onKeyDown={(event) => { if (event.key === "Escape") setListing(false); }}>{historyList}</div>}
      </header> : panel ? <header className="chat-page-heading chat-ask-heading">
        {/* Beside the page: the megaphone, the title, four faces and a button to take the page. Taking the page: a big
            title, the whole crew and "Back to overview", as the full-page design draws it. */}
        {panel.face ? <CrewAvatar role={panel.face} size={32} title="" className="chat-ask-face" /> : compact && (
          // eslint-disable-next-line @next/next/no-img-element -- a decorative object from public/
          <img src={objects.posts.src ?? undefined} alt="" aria-hidden="true" className="chat-ask-art" />
        )}
        {compact ? <h2 id={headingId}>{panel.heading ?? "Ask the agents"}{panel.subheading && <small>{panel.subheading}</small>}</h2>
          : <h1 id={headingId}>{panel.heading ?? "Ask the agents"}</h1>}
        <span className="chat-ask-status sr-only" role="status">{status.ready ? "Connected" : "Offline"}</span>
        {panel.crew.length > 0 && <span className="chat-ask-crew">
          <CrewStack roles={panel.crew.slice(0, compact ? 4 : 5)} size={compact ? 24 : 28} label={panel.crew.join(", ")} />
        </span>}
        {panel.fixed ? null : compact
          ? <button type="button" className="chat-ask-expand" onClick={panel.toggleExpanded} aria-label="Open the chat as a full page"
            title="Open full page"><Maximize2 size={16} strokeWidth={2.2} aria-hidden="true" /></button>
          : <button type="button" className="chat-ask-back" onClick={panel.toggleExpanded}>
            <Minimize2 size={15} strokeWidth={2.4} aria-hidden="true" />Back to overview</button>}
      </header> : <header className="chat-page-heading">
        <div className="chat-identity">
          <CrewAvatar role="lead" size={44} title={agentName} />
          <div>
            <h2 id={headingId}>{campaignId ? "Campaign chat" : "Workspace chat"}</h2>
            <p className="chat-subtitle">
              <span className="chat-status" role="status" data-ready={status.ready}>
                <span className={status.ready ? "ds-live" : "chat-status-dot"} aria-hidden="true" />{status.ready ? "Connected" : "Offline"}
              </span>
            </p>
          </div>
        </div>
      </header>}
      {side?.mode === "panel" && listing && <div id={headingId + "-history"} className="chat-history-panel">{historyList}</div>}
      {(!panel || panel.history) && !side && <div className="runtime-chat-history">
        <select className="ds-input" aria-label="Chat history" value={selectionListed ? history.active?.id : ""}
          disabled={navigating || sending || !history.chats.length} onChange={(event) => openChat(event.target.value)}>
          {!selectionListed && <option value="" disabled>{history.chats.length ? "New conversation" : "No saved chats"}</option>}
          {history.chats.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <Cushion type="button" size="sm" disabled={navigating || sending || !(history.active || pending)}
          onClick={() => openChat("new")}><Plus size={16} aria-hidden="true" /> New chat</Cushion>
      </div>}
      <AgentActivity showSetup={Boolean(history.active?.isProjectSetup)}>{({ summary, notices }) => <>
        {summary}
        <ReplyBlocksProvider ask={ask} read={readReplyBlocks} readPublication={readReplyPublication} readTask={readReplyTask} version={messages.length}>
        <div className="runtime-messages" ref={transcript} role="log" aria-label="Conversation">
          {held && <p className="chat-editing-line"><span>{held.line}</span></p>}
          {notices}
          {offset != null && <Cushion type="button" size="sm" className="runtime-load-older" disabled={loadingOlder}
            onClick={() => void loadOlder()}>{loadingOlder ? "Loading…" : "Load older messages"}</Cushion>}
          {panel?.intro?.from && offset == null && !history.error && <div className="runtime-message chat-intro">
            <CrewAvatar role={panel.intro.from.role} size={28} title="" className="runtime-message-face" />
            <strong>{panel.intro.from.name}</strong><MessageBody text={panel.intro.text} user={false} />
          </div>}
          {side && !guide && !messages.length && !pending && !handle && !history.error && !history.active?.isProjectSetup && (
            <div className="chat-greeting">
              <div className="chat-greeting-words">
                <h3>{side.mode === "page" ? `What should we work on${side.name ? `, ${side.name}` : ""}?` : side.name ? `Hi ${side.name}` : "Hi there"}</h3>
                {side.mode === "panel" && <p>{held?.start?.text ?? `What can I help with${side.page ? ` on ${side.page}` : ""}?`}</p>}
              </div>
              <ul className="chat-greeting-requests" aria-label="Start with">
                {(held?.start?.requests ?? (campaignId ? campaignRequests : startingRequests)).map(({ text, icon }) => <li key={text}>
                  <button type="button" disabled={!ask} onClick={() => ask?.(text)}>
                    <OmaIcon name={icon} /><span>{text}</span><OmaIcon name="chevron" className="chat-greeting-go" />
                  </button>
                </li>)}
              </ul>
            </div>
          )}
          {!side && !panel?.intro?.from && !messages.length && !pending && !handle && !history.error && !history.active?.isProjectSetup && (
            <div className="runtime-conversation-empty">
              <span className="ds-wake"><CrewAvatar role="lead" size={72} title={agentName} /></span>
              <h3>{panel?.intro?.title ?? (campaignId ? "What would you like to do with this campaign?" : "What would you like to work on?")}</h3>
              <p>{panel?.intro?.text ?? (campaignId ? `Ask ${agentName} to change the plan, check results or draft the next post.`
                : `Ask ${agentName} to plan a campaign, write something, or check how things are going.`)}</p>
            </div>
          )}
          {messages.map(({ id, role, text }) => <Fragment key={id}>
            {steps.before(id).map((step) => <GuideMessage key={step.key} step={step} from={agentName} />)}
            {savedApps.filter(({ before }) => before === id).map(appFrame)}
            <div className={"runtime-message" + (role === "user" ? " from-user" : role === "notification" ? " from-notification" : "")}>
              {panel && !side && role === "assistant" && <CrewAvatar role="lead" size={faceSize} title={agentName} className="runtime-message-face" />}
              <strong>{role === "user" ? "You" : role === "notification" ? "Update" : agentName}</strong><MessageBody text={text} user={role === "user"} />
            </div>
          </Fragment>)}
          {steps.now.map((step) => <GuideMessage key={step.key} step={step} from={agentName} />)}
          {onItsWay && <div className="runtime-message from-user"><strong>You</strong><MessageBody text={pending.text} user /></div>}
          {timeline.items.map((item) => item.kind === "guidance"
            ? <div key={item.id} className="runtime-message from-user"><strong>You</strong><MessageBody text={item.text} user /></div>
            : item.message && !messages.some(({ text }) => text === item.message) &&
              <div key={item.key} className="runtime-message">
                {panel && !side && <CrewAvatar role="lead" size={faceSize} title={agentName} className="runtime-message-face" />}
                <strong>{agentName}</strong><ReplyBody text={item.message} /></div>)}
          {live?.children.map(({ id, status, label }) => <div key={id} className="runtime-message from-notification">
            <strong>Subagent {status}</strong>{label && <p>{label}</p>}
          </div>)}
          {trailingApps.map(appFrame)}
          {steps.last.map((step) => <GuideMessage key={step.key} step={step} from={agentName} />)}
        </div>
        </ReplyBlocksProvider>
      </>}</AgentActivity>
      {syncStatus ? <div className="runtime-progress">
        <p className="runtime-progress-state" role="status">{syncStatus}</p>
      </div> : (showRunProgress || (history.active?.isProjectSetup && Boolean(recordedTools?.length))) &&
        <ChatProgress active={showRunProgress} run={run} sending={sending} reconnecting={!!handle && !!error}
          tools={live?.tools} reasoning={live?.reasoning} recordedTools={recordedTools} />}
      {backgroundCount > 0 && <p className="runtime-progress" role="status">
        {backgroundCount} background {backgroundCount === 1 ? "task" : "tasks"} running.
        {!handle && " This chat will resume when the results arrive."}
      </p>}
      {unavailable && !error && <p className="runtime-progress" role="status">Couldn’t refresh session activity.</p>}
      {(error || history.error) && <p className="form-error chat-error" role="alert">{error || history.error}</p>}
      {guidanceError && <p className="form-error chat-error" role="status">{guidanceError}</p>}
      {!status.ready ? (
        <div className="runtime-composer runtime-chat-offline">
          <p>{status.message}</p>
          <Cushion size="sm" disabled={navigating} onClick={() => startTransition(() => router.refresh())}>
            <RefreshCw size={16} aria-hidden="true" /> {navigating ? "Checking…" : "Check connection"}
          </Cushion>
        </div>
      ) : <>
        {pending && !handle && !sending && <div className="runtime-composer runtime-chat-offline">
          <Cushion type="button" size="sm" tone="navy" disabled={navigating}
            onClick={() => void send(pending.text, true)}>Retry message</Cushion>
        </div>}
        {prompt && handle && <HermesPrompt key={prompt.id + ":" + prompt.generation} prompt={prompt} onAnswer={async (answer) => {
          const { id, generation, kind } = prompt;
          const result = await answerChatPrompt(handle, { id, generation, kind, answer });
          return result.ok ? undefined : result.message;
        }} />}
        {Object.keys(appContext).length > 0 && <p className="chat-editing-asset chat-about chat-app-context">
          <AppWindow size={13} strokeWidth={2.2} aria-hidden="true" />
          <span>Your next message tells {agentName} what {Object.keys(appContext).length === 1 ? "an app" : "apps"} showed</span>
          <button type="button" onClick={() => setAppContext({})} aria-label="Don’t send what the apps showed"><X size={13} aria-hidden="true" /></button>
        </p>}
        {/* The chat's own scope, such as its campaign, while nothing narrower is named. */}
        {!chip && panel?.scope && <p className="chat-scope"><OmaIcon name="railCampaigns" /><strong>{panel.scope}</strong></p>}
        {/* What an editor beside the chat works on, such as the caption: a quiet chip that stays after each message. */}
        {chip && held && chip.label === held.label
          ? <p className="chat-editing-asset chat-about chat-held"><Hash size={13} strokeWidth={2.2} aria-hidden="true" /><strong>{chip.label}</strong>
            <button type="button" onClick={() => { setEditing(undefined); setDropped(heldKey); }} aria-label={`Stop asking about the ${chip.label.toLowerCase()}`}>
              <X size={13} aria-hidden="true" /></button>
          </p>
          : editing && (panel
          ? <p className="chat-editing-asset chat-about">About: <strong>{editing.label}</strong>
            <button type="button" onClick={() => setEditing(undefined)} aria-label="Remove"><X size={13} aria-hidden="true" /></button>
          </p>
          : <p className="chat-editing-asset">
            <Pencil size={13} aria-hidden="true" /> Editing <strong>{editing.label}</strong>
            <button type="button" onClick={() => setEditing(undefined)} aria-label="Stop editing this asset"><X size={13} aria-hidden="true" /></button>
          </p>)}
        {/* The suggestions and the box, together: a page that is the conversation keeps them at the bottom of the screen. */}
        <div className="chat-dock">
        {/* Until a messaging channel is connected, over the box: on the chat's own page, on Home and in the side chat. */}
        {(side?.mode || panel?.page) && notifyChannels && !handle && (!guide || guide.notify) && <div className="chat-notify">
          <span className="chat-notify-apps" aria-hidden="true">
            {(["discord", "whatsapp", "telegram", "slack"] as const).map((app) => <span key={app} data-app={app}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a channel's mark from public/ */}
              <img src={logos[app].src ?? undefined} alt="" />
            </span>)}
          </span>
          <p>{guide?.notify?.words ?? "Get pinged when something needs your OK"}</p>
          {guide?.notify?.go ?? <Link className="chat-notify-go" href="/channels">Set up Channel →</Link>}
          {/* Until onboarding is over, a comet of the channels' colours runs round the edge, Slack's pink at its head. */}
          {onboarding && <svg className="chat-notify-comet" aria-hidden="true">
            {["discord", "telegram", "whatsapp", "slack"].map((app) => <rect key={app} data-app={app} width="100%" height="100%" rx="12"
              pathLength={1} />)}
          </svg>}
        </div>}
        {panel?.suggestions && panel.suggestions.length > 0 && !handle && <div className="chat-suggestions" role="group" aria-label="Suggested requests">
          {panel.suggestions.map((suggestion) => <button key={suggestion} type="button" disabled={navigating || sending}
            onClick={() => setMessage(suggestion)}>{suggestion}</button>)}
        </div>}
                <form className="runtime-form runtime-composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <label className="sr-only" htmlFor={headingId + "-message"}>Message {agentName}</label>
          {files.length > 0 && <ul className="chat-attachments" aria-label="Attached files">
            {files.map(({ id, name, size, status, error: problem, percent }) => {
              // A big file goes in parts, so its chip can say how far it has got.
              const counting = status === "uploading" && percent !== undefined;
              return <li key={id} data-status={status} style={counting ? { "--percent": `${percent}%` } as CSSProperties : undefined}>
                <FileText size={14} aria-hidden="true" />
                <span className="chat-attachment-name">{name}</span>
                {counting ? <em role="progressbar" aria-label={`Attaching ${name}`} aria-valuemin={0} aria-valuemax={100}
                  aria-valuenow={percent}>{percent}%</em>
                  : <em role={status === "failed" ? "alert" : undefined}>{status === "uploading" ? "Attaching…" : status === "failed" ? problem : fileSize(size)}</em>}
                <button type="button" aria-label={`Remove ${name}`} disabled={sending}
                  onClick={() => removeFile(id)}><X size={13} aria-hidden="true" /></button>
              </li>;
            })}
          </ul>}
          <div className="chat-compose-box" onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
            onDrop={(event) => {
              if (!event.dataTransfer.files.length) return;
              event.preventDefault();
              attach(event.dataTransfer.files);
            }}>
            <input ref={fileInput} type="file" multiple hidden tabIndex={-1} onChange={(event) => {
              if (event.target.files) attach(event.target.files);
              event.target.value = "";
            }} />
            <button type="button" className="chat-compose-attach" aria-label="Attach files" title="Attach files"
              disabled={navigating || sending || files.length >= maxAttachments} onClick={() => fileInput.current?.click()}>
              {side ? <OmaIcon name={side.mode === "page" ? "clipDiagonal" : "clip"} />
                : <Paperclip size={17} strokeWidth={2.2} aria-hidden="true" />}
            </button>
            <textarea id={headingId + "-message"} ref={box} value={message} onChange={(event) => setMessage(event.target.value)}
              onBlur={() => { if (!message.trim()) guide?.onLeave?.(); }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !message.trim()) guide?.onLeave?.();
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submit();
                }
              }}
              onPaste={(event) => {
                if (!event.clipboardData.files.length) return;
                event.preventDefault();
                attach(event.clipboardData.files);
              }}
              placeholder={handle ? "Steer this turn…" : guide?.placeholder ?? (side?.mode === "page" ? "Ask anything, or tell me what to change"
                : panel?.placeholder ?? (held ? held.start?.hint ?? "Tell OMA what to change…" : editing ? "What should change?" : `Ask ${panel?.agentName ?? (panel ? "the agents" : agentName)} anything`))}
              maxLength={maxChatMessageLength} rows={side ? (side.mode === "page" ? 2 : 1) : compact ? 2 : panel?.page ? 1 : panel ? 3 : 1}
              required={!attached.length} disabled={navigating} autoFocus={Boolean(editing || (held?.start && !history.active))} />
            {guide?.action && !message.trim() && !files.length && !handle ? <Cushion key="guide" type="button" tone="navy" className="chat-guide-go"
              disabled={guide.action.disabled || guide.action.busy || sending} aria-busy={guide.action.busy || undefined}
              onClick={() => guide.action?.press(steps.sent + (onItsWay ? 1 : 0))}>
              {guide.action.busy && <span className="ds-ring" style={{ "--ring-size": "16px" } as CSSProperties} aria-hidden="true" />}{guide.action.label}
            </Cushion> : <Cushion key="send" className="chat-compose-send" tone={canSend && !uploading && (message.trim() || attached.length) ? "navy" : "idle"}
              disabled={!canSend || uploading || !(message.trim() || attached.length)}
              aria-label={steering ? "Steering…" : handle ? "Steer" : campaignId ? "Send" : "Send message"}
              title={handle ? "Steer this turn" : "Send"}>
              {steering || sending ? <span className="ds-ring" style={{ "--ring-size": "16px" } as CSSProperties} aria-hidden="true" />
                : side ? <OmaIcon name="send" width={16} height={16} /> : <Send size={17} strokeWidth={2.2} aria-hidden="true" />}
            </Cushion>}
          </div>
          {!side && <p className="chat-compose-hint"><kbd className="ds-kbd">Enter</kbd> to send · <kbd className="ds-kbd">Shift</kbd> + <kbd className="ds-kbd">Enter</kbd> for a new line · drop or paste files to attach them</p>}
        </form>
        </div>
      </>}
    </section>
  );
}
