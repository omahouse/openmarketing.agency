/** Provides the sidebar that every console page sits beside, open or closed to its icons, and a responsive conversation panel. */

"use client";

import { createContext, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CircleAlert, LogOut, Menu, MessageSquare, PanelLeft, X } from "lucide-react";

import { logoutAction } from "@/app/actions/auth";
import { PreviewModal } from "@/components/preview-modal";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { AskOmaContext, ChatEditingContext, ChatScopeContext, type AskOma, type ChatEditing } from "@/components/ask-oma";
import { CampaignChatContext, type CampaignChat, type ChatAbout } from "@/components/campaign-chat-context";
import { Cushion, objects, Sea } from "@/components/design-system";
import { OmaIcon, type OmaIconName } from "@/components/oma-icons";
import { OmaLogo } from "@/components/oma-logo";
import { useApprovalsWaiting } from "@/components/use-approvals-waiting";
import { chatMinimizedCookieValue, chatPageHref, chatPagePath } from "@/lib/chat-panel";
import { greetingName } from "@/lib/greeting-name";
import { railDestinationOf, railGroups, railOpenCookieValue, type RailId } from "@/lib/console-rail";
import "./console-shell.css";

/**
 * The workspace chat beside each page, drawn as "Ask the agents" is on a campaign: OMA's face and name, soft bubbles,
 * and the saved chats under the title. The shell's own buttons take the chat to its page or fold it away.
 */
const sideChat: CampaignChat = {
  crew: [], expanded: false, toggleExpanded: () => undefined, fixed: true, heading: "Ask OMA", agentName: "OMA", face: "lead", history: true,
};

/** The sidebar's icons, drawn as in the design: 22px line glyphs, the current page's in ink. */
const drawn: Record<RailId, OmaIconName> = {
  home: "railChat", campaigns: "railCampaigns", approvals: "railApprovals", calendar: "railCalendar", brand: "railBrand",
  channels: "railMention", settings: "railSettings",
};

function RailGlyph({ id, waiting }: { id: RailId; waiting?: boolean }) {
  // Approvals wears its red dot only while a draft, a reply or a blocker waits there.
  return <OmaIcon name={id === "approvals" && !waiting ? "railApprovalsQuiet" : drawn[id]} />;
}

/** The account row: a round initial and the person's name; it opens a small menu with their email and Sign out. */
function RailAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", escape); };
  }, [open]);
  const name = greetingName(email) ?? email;
  return (
    <div className="rail-account" ref={box}>
      <button type="button" className="rail-item" aria-expanded={open} aria-haspopup="menu" title={email}
        onClick={() => setOpen(!open)}>
        <span className="rail-icon"><span className="rail-avatar" aria-hidden="true">{email[0].toUpperCase()}</span></span>
        <span className="rail-label">{name}</span>
      </button>
      {open && <div className="rail-menu" role="menu">
        <p><b>{name}</b><span>{email}</span></p>
        <form action={logoutAction}>
          <button type="submit" role="menuitem"><LogOut size={16} aria-hidden="true" />Sign out</button>
        </form>
      </div>}
    </div>
  );
}

// Pages that carry the open chat along when the user moves to them.
const chatless = new Set(["/apps", "/external-mcps", "/incidents"]);

type ConsoleProps = {
  email?: string; children: ReactNode; conversation?: ReactNode;
  /** The user folded the chat away last time, as the layout read it from the cookie. */
  chatMinimized?: boolean;
  /** The user left the sidebar open last time, as the layout read it from the cookie. */
  railOpen?: boolean;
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
  const showSetup = pathname === "/campaigns" && params.get("setup") === "1";
  return <ConsoleFrame {...props} pathname={pathname} search={params.toString()} selectedChat={pathname.startsWith("/campaigns/") ? null : chat}
    chatLinked={Boolean(chat) || showSetup} chatRequest={chat ?? (showSetup ? "setup" : null)} />;
}

function ConsoleFrame({ email, children, conversation, chatMinimized, railOpen, pathname, search = "", selectedChat, chatLinked, chatRequest = null }: ConsoleProps & {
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
  // The sidebar opens to its names and closes to its icons with the handle on its edge, and stays as the person left it.
  const [sidebarOpen, setSidebarOpen] = useState(Boolean(railOpen));
  function toggleSidebar() {
    setSidebarOpen(!sidebarOpen);
    document.cookie = railOpenCookieValue(!sidebarOpen);
  }
  const chatPage = pathname === chatPagePath;
  const [seenRequest, setSeenRequest] = useState(chatRequest);
  if (chatRequest !== seenRequest) {
    setSeenRequest(chatRequest);
    if (chatRequest) setMinimized(false);
  }
  // A campaign's page and a draft's editor have the campaign's chat beside them. Home is the chat's own page.
  const hasConversation = Boolean(conversation) && pathname !== "/tasks" && pathname !== "/incidents";
  const chatOpen = hasConversation && (mobilePane?.pathname === pathname ? mobilePane.chat : Boolean(chatLinked) || chatPage);
  // The chat page is the chat, so it can't be folded away there.
  const folded = minimized && !chatPage;

  function fold(next: boolean) {
    setMinimized(next);
    document.cookie = chatMinimizedCookieValue(next);
  }
  const active = railDestinationOf(pathname);
  const approvalsWaiting = useApprovalsWaiting(pathname);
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
  // What an editor beside the chat works on, such as a post's caption, while the editor is open.
  const [editing, setEditing] = useState<ChatEditing>();
  const chatContext = useMemo<CampaignChat>(() => ({
    ...sideChat, about, scope, editing,
    side: chatPage ? { mode: "page", name } : {
      mode: "panel", page: scope ?? active?.label, name, expandHref,
      close: () => { setMinimized(true); document.cookie = chatMinimizedCookieValue(true); },
    },
  }), [chatPage, name, active?.label, expandHref, about, scope, editing]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1001px)");
    const closeOnDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) setNavigationPath(undefined);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  // Need help? opens the chat beside the page, where OMA answers; where there is none, it goes to the chat's own page.
  const helpInPlace = hasConversation && !chatPage;
  function openHelp() {
    fold(false);
    setMobilePane({ pathname, chat: true });
  }

  function navigation(close?: (destination: string) => void) {
    const item = ({ id, href, label }: { id: RailId; href: string; label: string }) => {
      const current = href === active?.href;
      return (
        <Link key={href} className="rail-item"
          href={selectedChat && !chatless.has(href) ? { pathname: href, query: { chat: selectedChat } } : href}
          onNavigate={close && (() => close(href))} title={label}
          aria-current={current ? (pathname === href ? "page" : "location") : undefined}>
          <span className="rail-icon"><RailGlyph id={id} waiting={approvalsWaiting} /></span>
          <span className="rail-label">{label}</span>
        </Link>
      );
    };
    const [main, setup] = railGroups;
    return (
      <>
        <div className="rail-top">
          <Link href="/home" className="rail-brand" aria-label="OMA home" onNavigate={close && (() => close("/home"))}>
            <OmaLogo size={36} name={false} className="rail-mark" />
            <span className="rail-label rail-wordmark"><span>OMA</span> Console</span>
          </Link>
          <span className="rail-rule" aria-hidden="true" />
          <div className="rail-group">
            <p className="rail-title">{main.title}</p>
            {main.items.map(item)}
          </div>
        </div>
        <div className="rail-group rail-foot">
          <p className="rail-title">{setup.title}</p>
          {setup.items.map(item)}
          {helpInPlace && !close
            ? <button type="button" className="rail-item" title="Need help?" onClick={openHelp}>
              <span className="rail-icon"><OmaIcon name="railHelp" /></span><span className="rail-label">Need help?</span>
            </button>
            : <Link className="rail-item" href="/home" title="Need help?" onNavigate={close && (() => close("/home"))}>
              <span className="rail-icon"><OmaIcon name="railHelp" /></span><span className="rail-label">Need help?</span>
            </Link>}
          {email && <RailAccount email={email} />}
        </div>
      </>
    );
  }

  return (
    <div className="workbench" data-sidebar-open={sidebarOpen || undefined} data-chat-open={chatOpen} data-chat-minimized={hasConversation && folded}
      data-chat-page={hasConversation && chatPage || undefined}>
      {/* The calm sea along the bottom of every page, its lighthouse at the right, under a pale sky. */}
      <Sea horizon={36} calm className="workbench-sea" />
      <nav className="rail" aria-label="Main">{navigation()}</nav>
      {/* The handle on the sidebar's edge opens it to its names and closes it to its icons. */}
      <button type="button" className="rail-handle" onClick={toggleSidebar} aria-expanded={sidebarOpen}
        aria-label={sidebarOpen ? "Close sidebar" : "Open sidebar"} title={sidebarOpen ? "Close sidebar" : "Open sidebar"}>
        <span aria-hidden="true" />
      </button>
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
            <ChatScopeContext.Provider value={setScope}><ChatEditingContext.Provider value={hasConversation && !chatPage ? setEditing : null}>
              {children}</ChatEditingContext.Provider></ChatScopeContext.Provider></AskOmaContext.Provider></div>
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
