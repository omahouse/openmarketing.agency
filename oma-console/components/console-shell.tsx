/** Provides the slim object rail that every console page sits beside, and a responsive conversation panel. */

"use client";

import { createContext, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CircleAlert, LogOut, Menu, MessageSquare, PanelLeft, X } from "lucide-react";

import { logoutAction } from "@/app/actions/auth";
import { PreviewModal } from "@/components/preview-modal";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { AskOmaContext, ChatScopeContext, type AskOma } from "@/components/ask-oma";
import { CampaignChatContext, type CampaignChat, type ChatAbout } from "@/components/campaign-chat-context";
import { Cushion, objects, Sea } from "@/components/design-system";
import { OmaIcon, type OmaIconName } from "@/components/oma-icons";
import { chatMinimizedCookieValue, chatPageHref, chatPagePath } from "@/lib/chat-panel";
import { greetingName } from "@/lib/greeting-name";
import { RailNavigate } from "@/components/rail-navigate";
import { railDestinationOf, railGroups, type RailId } from "@/lib/console-rail";
import "./console-shell.css";

/**
 * The workspace chat beside each page, drawn as "Ask the agents" is on a campaign: OMA's face and name, soft bubbles,
 * and the saved chats under the title. The shell's own buttons take the chat to its page or fold it away.
 */
const sideChat: CampaignChat = {
  crew: [], expanded: false, toggleExpanded: () => undefined, fixed: true, heading: "Ask OMA", agentName: "OMA", face: "lead", history: true,
};

/** The rail's icons, drawn as in the design: 22px line glyphs, the current page's in ink. */
const drawn: Partial<Record<RailId, OmaIconName>> = {
  home: "railChat", campaigns: "railCampaigns", approvals: "railApprovals", calendar: "railCalendar", brand: "railBrand",
  settings: "railSettings",
};
/** Destinations the design has no glyph for keep their own, at the rail's size and weight. */
const icons: Partial<Record<RailId, ReactNode>> = {
  home: <>
    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </>,
  history: <><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></>,
  assets: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  incidents: <><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></>,
  apps: <>
    <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" />
  </>,
  mcps: <><path d="M12 22v-5M9 8V2M15 8V2" /><path d="M18 8v5a6 6 0 0 1-12 0V8z" /></>,
};

function RailGlyph({ id }: { id: RailId }) {
  const name = drawn[id];
  if (name) return <OmaIcon name={name} />;
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">{icons[id]}</svg>;
}

// Pages that carry the open chat along when the user moves to them.
const chatless = new Set(["/apps", "/external-mcps", "/incidents"]);

type ConsoleProps = {
  email?: string; children: ReactNode; conversation?: ReactNode;
  /** The brand switcher under the logo. The layout streams it in, so the rail never waits for the workspace. */
  brand?: ReactNode;
  /** The user folded the chat away last time, as the layout read it from the cookie. */
  chatMinimized?: boolean;
};
export const ChatErrorToastContext = createContext<(message: string) => void>(() => {});

export function ConsoleShell(props: ConsoleProps) {
  const [chatError, setChatError] = useState("");
  return (
    <ChatErrorToastContext.Provider value={setChatError}>
      <PreviewModal />
      <Suspense fallback={<PathOnlyConsole {...props} />}>
        <PathAwareConsole {...props} />
      </Suspense>
      {chatError && <div className="workbench-chat-toast">
        <CircleAlert size={20} aria-hidden="true" />
        <div role="alert">
          <strong>Chat message failed</strong>
          <p>{chatError}</p>
        </div>
        <button className="ds-icon-btn" type="button" aria-label="Dismiss chat error" onClick={() => setChatError("")}>
          <X aria-hidden="true" />
        </button>
      </div>}
    </ChatErrorToastContext.Provider>
  );
}

/** While the query string loads, the path alone already fixes the layout and the current rail item. */
function PathOnlyConsole(props: ConsoleProps) {
  return <ConsoleFrame {...props} pathname={usePathname()} />;
}

function PathAwareConsole(props: ConsoleProps) {
  const pathname = usePathname();
  const params = useSearchParams();
  const chat = pathname === "/incidents" ? null : params.get("chat");
  const showSetup = pathname === "/dashboard" && params.get("setup") === "1";
  return <ConsoleFrame {...props} pathname={pathname} search={params.toString()} selectedChat={pathname.startsWith("/campaigns/") ? null : chat}
    chatLinked={Boolean(chat) || showSetup} chatRequest={chat ?? (showSetup ? "setup" : null)} />;
}

function ConsoleFrame({ email, brand, children, conversation, chatMinimized, pathname, search = "", selectedChat, chatLinked, chatRequest = null }: ConsoleProps & {
  pathname: string;
  /** The page's query string, carried to the chat page so it can come back to the same view. */
  search?: string;
  selectedChat?: string | null;
  chatLinked?: boolean;
  /** The chat a link asked for, such as `new` from "New campaign". A new request unfolds a minimized chat. */
  chatRequest?: string | null;
}) {
  const [navigationPath, setNavigationPath] = useState<string>();
  const [mobilePane, setMobilePane] = useState<{ pathname: string; chat: boolean }>();
  const [minimized, setMinimized] = useState(Boolean(chatMinimized));
  const chatPage = pathname === chatPagePath;
  const [seenRequest, setSeenRequest] = useState(chatRequest);
  if (chatRequest !== seenRequest) {
    setSeenRequest(chatRequest);
    if (chatRequest) setMinimized(false);
  }
  // A draft's editor holds a chat with the agent that wrote it, so the shell leaves its own chat out there; a campaign's
  // page has its campaign's chat beside it. Home is the chat's own page.
  const draftEditor = /^\/campaigns\/[^/]+\/drafts\/[^/]+$/.test(pathname);
  const hasConversation = Boolean(conversation) && pathname !== "/tasks" && pathname !== "/incidents" && !draftEditor;
  const chatOpen = hasConversation && (mobilePane?.pathname === pathname ? mobilePane.chat : Boolean(chatLinked) || chatPage);
  // The chat page is the chat, so it can't be folded away there.
  const folded = minimized && !chatPage;

  function fold(next: boolean) {
    setMinimized(next);
    document.cookie = chatMinimizedCookieValue(next);
  }
  const active = railDestinationOf(pathname);
  // Beside a page the chat is a panel that greets the person on that page and goes to its own page or folds away; on
  // its own page it takes the screen.
  const expandHref = chatPage ? undefined : chatPageHref(pathname, search, selectedChat ?? null);
  const name = greetingName(email);
  // What a page handed to the chat, such as a blocked card on the calendar, with the words to put in its box.
  const [about, setAbout] = useState<ChatAbout>();
  const ask = useCallback<AskOma>((handed) => {
    setAbout((last) => ({ ...handed, key: (last?.key ?? 0) + 1 }));
    setMinimized(false);
    document.cookie = chatMinimizedCookieValue(false);
    setMobilePane({ pathname, chat: true });
  }, [pathname]);
  // What the page says the chat is about, such as the campaign on its own page.
  const [scope, setScope] = useState<string>();
  const chatContext = useMemo<CampaignChat>(() => ({
    ...sideChat, about, scope,
    side: chatPage ? { mode: "page", name } : {
      mode: "panel", page: scope ?? active?.label, name, expandHref,
      close: () => { setMinimized(true); document.cookie = chatMinimizedCookieValue(true); },
    },
  }), [chatPage, name, active?.label, expandHref, about, scope]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1001px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setNavigationPath(undefined);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function navigation(close?: (destination: string) => void) {
    return (
      <>
        <Link href="/home" className="rail-brand" aria-label="OMA home" onNavigate={close && (() => close("/home"))}>
          <OmaIcon name="railLogo" className="rail-mark" />
          <span className="rail-label rail-wordmark">OMA</span>
        </Link>
        <span className="rail-brand-rule" aria-hidden="true" />
        <RailNavigate value={close}>{brand}</RailNavigate>
        {railGroups.map((group, index) => (
          <div key={group[0].href} className="rail-group" data-group={group.at(-1)?.id === "settings" ? "end" : undefined}>
            {index > 0 && <span className="rail-rule" aria-hidden="true" />}
            {group.map(({ id, href, label }) => {
              const current = href === active?.href;
              return (
                <Link key={href} className="rail-item"
                  href={selectedChat && !chatless.has(href) ? { pathname: href, query: { chat: selectedChat } } : href}
                  onNavigate={close && (() => close(href))}
                  aria-current={current ? (pathname === href ? "page" : "location") : undefined}>
                  <span className="rail-icon"><RailGlyph id={id} /></span>
                  <span className="rail-label">{label}</span>
                </Link>
              );
            })}
          </div>
        ))}
        {email && <div className="rail-account">
          <span className="rail-avatar" aria-hidden="true">{email[0].toUpperCase()}</span>
          <span className="rail-label rail-email" title={email}>{email}</span>
          <form action={logoutAction} className="rail-label rail-signout">
            <button type="submit" aria-label="Sign out" title="Sign out"><LogOut size={16} aria-hidden="true" /></button>
          </form>
        </div>}
      </>
    );
  }

  return (
    <div className="workbench" data-chat-open={chatOpen} data-chat-minimized={hasConversation && folded}
      data-chat-page={hasConversation && chatPage || undefined}>
      {/* The calm sea along the bottom of every page, its lighthouse at the right, under a pale sky. */}
      <Sea horizon={36} calm className="workbench-sea" />
      <nav className="rail" aria-label="Main">{navigation()}</nav>
      <div className="workbench-stage">
        <header className="workbench-bar">
          <div className="workbench-location">
            <Sheet open={navigationPath === pathname} onOpenChange={(open) => setNavigationPath(open ? pathname : undefined)}>
              <SheetTrigger asChild>
                <button type="button" className="ds-icon-btn workbench-menu" aria-label="Open navigation">
                  <Menu aria-hidden="true" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="workbench-drawer">
                <SheetTitle className="sr-only">Console navigation</SheetTitle>
                <SheetDescription className="sr-only">Choose a workspace page.</SheetDescription>
                <nav className="rail rail-open" aria-label="Main">
                  {navigation((destination) => {
                    setMobilePane({ pathname: destination, chat: false });
                    setNavigationPath(undefined);
                  })}
                </nav>
              </SheetContent>
            </Sheet>
            {active && <span className="workbench-location-page">{active.label}</span>}
          </div>
          {hasConversation && !chatPage && (
            <Cushion type="button" size="sm" tone={chatOpen ? "white" : "sky"} className="workbench-chat-toggle"
              aria-controls="workspace-conversation" aria-expanded={chatOpen} onClick={() => setMobilePane({ pathname, chat: !chatOpen })}>
              {chatOpen ? <PanelLeft size={17} aria-hidden="true" /> : <MessageSquare size={17} aria-hidden="true" />}
              {chatOpen ? "Back to workspace" : "Open chat"}
            </Cushion>
          )}
        </header>
        <main id="main-content" tabIndex={-1} className={hasConversation ? "workbench-content" : "workbench-single"}>
          <div className="workbench-main"><AskOmaContext.Provider value={hasConversation && !chatPage ? ask : null}>
            <ChatScopeContext.Provider value={setScope}>{children}</ChatScopeContext.Provider></AskOmaContext.Provider></div>
          {hasConversation && <aside id="workspace-conversation" className="workbench-chat" aria-label="Workspace conversation">
            {/* Desktop only, while the chat is folded away: the launcher that brings it back. The chat stays mounted. */}
            {!chatPage && minimized && <button type="button" className="workbench-chat-fold" aria-controls="workspace-conversation-body"
              aria-expanded={false} aria-label="Open chat" title="Open chat" onClick={() => fold(false)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a decorative object from public/ */}
              <img src={objects.askOma.src ?? undefined} alt="" className="workbench-chat-launcher-art" />
              <span className="workbench-chat-launcher-copy" aria-hidden="true">
                <strong>Ask OMA</strong><span>Plan, write or check anything</span>
              </span>
            </button>}
            <div id="workspace-conversation-body" className="workbench-chat-body">
              <CampaignChatContext.Provider value={chatContext}>{conversation}</CampaignChatContext.Provider>
            </div>
          </aside>}
        </main>
      </div>
    </div>
  );
}
