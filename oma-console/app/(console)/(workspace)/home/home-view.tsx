"use client";

/**
 * Home during the first session: the team lead's thread in the middle of the screen, where the chat goes, and the
 * column beside it with what onboarding is doing. Right after the plan is confirmed the thread says where things
 * stand: the campaigns that can wait, and the one to start with, from setup to its first drafts. The workspace chat
 * sits under the thread, docked to the bottom of the screen. Once all five steps are done, Home is the chat.
 */

import { Check, ChevronDown, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";

import { CampaignChatContext, type CampaignChat } from "@/components/campaign-chat-context";
import { Cushion } from "@/components/design-system";
import { useSeconds } from "@/components/use-now";
import {
  firstSessionThread, focusCampaign, sessionDone, type FirstSessionState, type ThreadCampaign, type ThreadMessage,
} from "@/lib/first-session";
import { ago, feedHeading, thinkingFeed } from "@/lib/thinking-feed";

const second = 1_000;
const minute = 60 * second;

/** What Home waits for while it reads the workspace again on its own. */
export type HomeWait = "setup" | "draft";

/** What Home waits for, if anything: the campaigns being set up, or the first draft once a campaign runs. */
export function homeWait(session: FirstSessionState | null): HomeWait | null {
  if (!session?.confirmed || sessionDone(session)) return null;
  if (session.setup.running) return "setup";
  return !session.draft && !session.approved && focusCampaign(session.campaigns)?.state === "running" ? "draft" : null;
}

/**
 * How long Home waits before it reads the workspace again, or null to stop. Every 15 s while setup runs; every 30 s
 * while the first draft is on its way, and every minute once that has been quiet for five minutes. After half an hour
 * without a change it stops.
 */
export function pollDelay(wait: HomeWait | null, quiet: number): number | null {
  if (!wait || quiet >= 30 * minute) return null;
  if (wait === "setup") return 15 * second;
  return quiet < 5 * minute ? 30 * second : minute;
}

/** The first sentence of a paragraph, for a line read aloud. */
function firstSentence(text: string) {
  return /^.+?[.!?](?=\s|$)/s.exec(text)?.[0] ?? text;
}

/** One short line for a screen reader when messages show up in the thread during a visit; empty when none did. */
export function newMessagesLine(added: ThreadMessage[]) {
  const [first] = added;
  if (!first) return "";
  if (added.length === 1) return `${first.from.name}: ${firstSentence(first.paragraphs[0] ?? "") || "new message."}`;
  const one = added.every(({ from }) => from.name === first.from.name);
  return `${one ? `${first.from.name}: ` : ""}${added.length} new messages.`;
}

/**
 * Reads the workspace again while Home waits for something, and only while the tab shows. The quiet time counts from
 * the last change, or from the person's return to the tab; back after a read was due, Home reads at once.
 */
function usePolling(wait: HomeWait | null, change: string, refresh: () => void) {
  useEffect(() => {
    if (!wait) return;
    // A new `change` starts this again, so the quiet time and the last read count from now.
    let since = Date.now();
    let read = since;
    let timer: number | undefined;
    const plan = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const delay = pollDelay(wait, Date.now() - since);
      if (delay === null) return;
      timer = window.setTimeout(() => {
        read = Date.now();
        refresh();
        plan();
      }, Math.max(0, read + delay - Date.now()));
    };
    const shown = () => {
      if (!document.hidden) since = Date.now();
      plan();
    };
    document.addEventListener("visibilitychange", shown);
    plan();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", shown);
    };
  }, [wait, change, refresh]);
}

export function HomeView({ session: read, error, chat }: {
  /** The session just read; null when that read failed. */
  session: FirstSessionState | null;
  /** Why the read failed, in the server's own words, for "Technical details". */
  error?: string;
  /** The workspace chat, rendered on the server. */
  chat: ReactNode;
}) {
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [retrying, startRetry] = useTransition();
  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router]);
  // A read that fails leaves the last good session on screen; the banner says so.
  const [kept, setKept] = useState(read);
  if (read && read !== kept) setKept(read);
  const session = read ?? kept;

  const messages = useMemo(() => session ? firstSessionThread(session) : [], [session]);
  const change = useMemo(() => JSON.stringify(session), [session]);
  usePolling(homeWait(session), change, refresh);

  // What shows when the visit starts isn't news; a message that changes or arrives after is read out in one line.
  const said = (message: ThreadMessage) => `${message.id}:${message.paragraphs.join(" ")}`;
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(() => session && new Set(messages.map(said)));
  const [heard, setHeard] = useState("");
  if (session && !seen) setSeen(new Set(messages.map(said)));
  const added = seen ? messages.filter((message) => !seen.has(said(message))) : [];
  if (seen && added.length) {
    setSeen(new Set([...seen, ...added.map(said)]));
    setHeard(newMessagesLine(added));
  }

  const complete = session !== null && sessionDone(session);
  const panel = useMemo<CampaignChat>(() => ({
    // One conversation: the chat goes on under OMA's messages, as OMA, with no card of its own.
    crew: ["Team lead"], expanded: false, toggleExpanded: () => {}, fixed: true, page: true, agentName: "OMA",
    heading: "Chat with OMA",
    placeholder: session?.confirmed && !complete ? "Ask anything, or tell me what to change" : "Ask about results, or tell the team what to change",
  }), [session, complete]);

  return (
    <div className="hm">
      <div className="hm-main">
        {error && <Unreachable error={error} retrying={retrying} retry={() => startRetry(() => router.refresh())} />}
        {messages.length > 0 && (
          <section className="hm-thread" aria-label="OMA">
            {messages.map((message) => <Message key={message.id} message={message} />)}
          </section>
        )}
        {/* New messages are read out here in one line, so a refresh doesn't read the whole thread. */}
        <p className="sr-only" role="status">{heard}</p>
        <CampaignChatContext.Provider value={panel}>{chat}</CampaignChatContext.Provider>
      </div>
    </div>
  );
}

/** Home's column during the first session: "Thinking", what onboarding did and is doing, then how this works. */
export function HomeStart({ session }: { session: FirstSessionState | null }) {
  if (!session?.confirmed || sessionDone(session)) return null;
  return (
    <aside className="hm-side" aria-label="What OMA is doing">
      <ThinkingFeed session={session} />
      <section className="hm-card">
        <h2 className="ds-eyebrow">How this works</h2>
        <p>Your agents prepare everything. You approve what goes out, here or on the Approvals page. To change the plan, just say so in the chat.</p>
      </section>
    </aside>
  );
}

/** "Thinking": a card for each thing onboarding did or is doing, in the campaign's colour when it is a campaign. */
function ThinkingFeed({ session }: { session: FirstSessionState }) {
  const cards = useMemo(() => thinkingFeed(session), [session]);
  const running = cards.some(({ state }) => state === "running");
  const now = useSeconds(running);
  const heading = feedHeading(cards, now);
  if (!cards.length) return null;
  return (
    <section className="hm-feed" aria-labelledby="hm-feed-title">
      <h2 className="hm-feed-head" id="hm-feed-title" data-state={heading.state}><i aria-hidden="true" />{heading.label}</h2>
      <ol className="hm-feed-list">
        {cards.map((card) => (
          <li key={card.id} className="hm-toast" data-state={card.state} data-tint={card.tone}>
            <span className="hm-toast-icon" aria-hidden="true">
              {card.state === "done" ? <Check size={13} strokeWidth={2.2} />
                : card.state === "blocked" ? <CircleAlert size={14} strokeWidth={2} />
                  : <svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.6" pathLength={24} /></svg>}
            </span>
            <span className="hm-toast-text">
              <span className="hm-toast-top">
                <b>{card.title}</b>
                {card.at !== null && now !== null && <time dateTime={new Date(card.at).toISOString()}>{ago(card.at, now)}</time>}
              </span>
              <span className="hm-toast-line">{card.line}</span>
              {card.state === "running" && <span className="hm-toast-bar" role="progressbar" aria-label={`${card.title}: working`}><i /></span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The workspace couldn't be read: the plain line and Try again, with the server's own words folded away. */
function Unreachable({ error, retrying, retry }: { error: string; retrying: boolean; retry: () => void }) {
  return (
    <div className="ds-warn hm-alert">
      <span role="alert">Couldn’t reach your workspace just now.</span>
      <Cushion type="button" size="xs" tone="white" disabled={retrying} onClick={retry}>{retrying ? "Trying…" : "Try again"}</Cushion>
      <details className="ds-tech">
        <summary>Technical details<ChevronDown size={14} strokeWidth={2.6} aria-hidden="true" /></summary>
        <pre>{error}</pre>
      </details>
    </div>
  );
}

/** A paragraph, with its linked words as a link. */
function Words({ text, link }: { text: string; link?: ThreadMessage["link"] }) {
  const at = link ? text.indexOf(link.text) : -1;
  if (!link || at < 0) return <p>{text}</p>;
  return <p>{text.slice(0, at)}<Link href={link.href}>{link.text}</Link>{text.slice(at + link.text.length)}</p>;
}

const statusWords: Record<ThreadCampaign["status"], string> = {
  idea: "Idea", "setting-up": "Setting up", paused: "Paused", needs: "Needs you", working: "Working",
};

function Status({ status }: { status: ThreadCampaign["status"] }) {
  return <span className="hm-status" data-status={status}><i aria-hidden="true" />{statusWords[status]}</span>;
}

/** The campaigns under a message: a list with a row each, or one campaign's card with its line under its name. */
function Campaigns({ look, items }: NonNullable<ThreadMessage["campaigns"]>) {
  if (look === "list") {
    return (
      <ul className="hm-camps">
        {items.map((item) => {
          const body = <><span className="hm-camp-text"><b>{item.name}</b><small>{item.line}</small></span><Status status={item.status} /></>;
          return <li key={item.id}>{item.href ? <Link className="hm-camp-row" href={item.href}>{body}</Link> : <div className="hm-camp-row">{body}</div>}</li>;
        })}
      </ul>
    );
  }
  return (
    <>
      {items.map((item) => {
        const body = <>
          <span className="hm-camp-top"><b>{item.name}</b><Status status={item.status} /></span>
          <span className="hm-camp-line">{item.line}</span>
        </>;
        return item.href
          ? <Link key={item.id} className="hm-camp-card" href={item.href}>{body}</Link>
          : <div key={item.id} className="hm-camp-card">{body}</div>;
      })}
    </>
  );
}

function Message({ message }: { message: ThreadMessage }) {
  return (
    <article className="hm-msg">
      <b className="hm-msg-from">{message.from.name}</b>
      {message.paragraphs.map((paragraph, index) => <Words key={index} text={paragraph} link={message.link} />)}
      {message.campaigns && <Campaigns {...message.campaigns} />}
    </article>
  );
}
