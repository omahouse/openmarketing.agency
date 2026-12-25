/**
 * The account a campaign's tool works on, as the design draws a connected tool: the account's own picture with the app's
 * badge on it, then its name. With several accounts signed in, the name opens a menu to switch between them. Shown
 * wherever a campaign's tool is: its Setup tab, its connect page and the setup chat.
 *
 * Styled by `tool-account.css`, which the pages that show it import (SSR tests can't load CSS).
 */

"use client";

import { Check, ChevronDown, UserRound } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ToggleEvent } from "react";

import { CrewAvatar } from "@/components/design-system";
import { ToolLogo } from "@/components/tool-logo";
import { accountInUse, choosesAccount, toolAccounts, type ToolAccount } from "@/lib/campaign-tools-view";
import type { IntegrationBinding, ToolIntegration } from "@/lib/server/agent-workspace";

/**
 * The account chosen for a tool ("" while the agents choose), and how to choose another: the one just picked shows at
 * once, until the saved one arrives or saving it fails.
 */
export function useToolAccount(row: ToolIntegration, save: (binding: IntegrationBinding) => Promise<boolean>) {
  const saved = row.binding?.source === "composio" ? row.binding.account ?? "" : "";
  const [picked, setPicked] = useState<{ before: string; id: string }>();
  const chosen = picked?.before === saved ? picked.id : saved;
  async function choose(id: string) {
    if (id === chosen) return;
    setPicked({ before: saved, id });
    if (!await save({ source: "composio", ...(id ? { account: id } : {}) })) setPicked(undefined);
  }
  return { chosen, account: accountInUse(row, chosen), choose };
}

/** An account's picture from its app, which lets some of these links run out: then there is none. */
function usePicture(link?: string) {
  const [broken, setBroken] = useState<string>();
  if (!link || broken === link) return;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={link} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(link)} />;
}

/** A connected tool's picture: its account's, with the app's badge on it, or the app's logo when the account has none. */
export function ToolFace({ row, account, letterClass }: { row: ToolIntegration; account?: ToolAccount; letterClass: string }) {
  const picture = usePicture(account?.picture);
  const logo = <ToolLogo row={row} letterClass={letterClass} />;
  return picture ? <span className="tool-face">{picture}<span className="tool-face-badge" data-tool={row.id}>{logo}</span></span> : logo;
}

/** An account in the menu: its picture, else the first letter of its name. */
function AccountFace({ account: { name, title, label, picture } }: { account: ToolAccount }) {
  const image = usePicture(picture);
  return (
    <span className="tool-account-face" aria-hidden="true">
      {image ?? (name ? [...(title ?? label).replace(/^@/, "")][0]?.toUpperCase() : <UserRound size={16} strokeWidth={2} />)}
    </span>
  );
}

const width = 264, gap = 6, edge = 8;

/** The name of the account in use, which opens the menu of the others. Nothing while there is no choice to make. */
export function ToolAccountPicker({ row, chosen, disabled, align = "center", onChoose }: {
  row: ToolIntegration; chosen: string; disabled: boolean; onChoose: (id: string) => Promise<void>;
  /** Whether the menu is centred under the name, or starts where the name does. */
  align?: "center" | "start";
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const list = menu.current;
    if (!open || !list) return;
    (list.querySelector<HTMLButtonElement>("[aria-checked=true]") ?? list.querySelector("button"))?.focus();
    // The menu stands still on the screen, so it goes when the page under it moves.
    const moved = ({ target }: Event) => { if (!(target instanceof Node && list.contains(target))) list.hidePopover(); };
    document.addEventListener("scroll", moved, true);
    window.addEventListener("resize", moved);
    return () => {
      document.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", moved);
    };
  }, [open]);
  if (!choosesAccount(row)) return null;

  const accounts = toolAccounts(row);
  const count = accounts.length === 1 ? "1 account" : `${accounts.length} accounts`;
  const shown = accounts.find((account) => account.id === chosen)?.label ?? (chosen ? "Choose another" : count);
  const choices = [
    ...accounts.map((account) => ({ to: account.id, face: <AccountFace account={account} />, title: account.title ?? account.label, note: account.title && account.label })),
    { to: "", face: <CrewAvatar role="orchestrator" size={32} title="" />, title: "Let agents choose", note: "They pick one for each job" },
  ];

  /** Under the name, or over it when there is more room there, and never past the sides of the screen. */
  function place({ newState, currentTarget }: ToggleEvent<HTMLSpanElement>) {
    if (newState !== "open" || !button.current) return;
    const { clientWidth, clientHeight } = document.documentElement;
    const { left, right, top, bottom } = button.current.getBoundingClientRect();
    const below = clientHeight - bottom - gap - edge, above = top - gap - edge;
    const up = below < 280 && above > below;
    const start = align === "start" ? left : (left + right - width) / 2;
    Object.assign(currentTarget.style, {
      width: `${width}px`, maxHeight: `${up ? above : below}px`, left: `${Math.max(edge, Math.min(start, clientWidth - width - edge))}px`,
      top: up ? "auto" : `${bottom + gap}px`, bottom: up ? `${clientHeight - top + gap}px` : "auto",
    });
  }

  function move(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key === "Tab") return event.currentTarget.hidePopover();
    const items = [...event.currentTarget.querySelectorAll("button")];
    const at = items.findIndex((item) => item === document.activeElement);
    const keys: Record<string, number | undefined> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 };
    const to = keys[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items.at(to % items.length)?.focus();
  }

  return (
    <span className="tool-account">
      {/* Not `disabled` while a choice saves: that would take the keyboard's place on the page away. */}
      <button ref={button} type="button" className="tool-account-button" popoverTarget={disabled ? undefined : id} aria-haspopup="menu"
        aria-expanded={open} aria-disabled={disabled} aria-label={`${row.name} account: ${shown}`} title={shown}>
        <span>{shown}</span><ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {/* In the browser's top layer, so no scrolling page or card cuts it off. */}
      <span ref={menu} id={id} popover="auto" className="tool-account-menu" role="menu" aria-label={`${row.name} account`}
        onBeforeToggle={place} onToggle={({ newState }) => setOpen(newState === "open")} onKeyDown={move}>
        <small aria-hidden="true">{row.name} accounts</small>
        {choices.map(({ to, face, title, note }) => (
          <button key={to} type="button" role="menuitemradio" aria-checked={to === chosen} tabIndex={-1}
            onClick={() => { menu.current?.hidePopover(); void onChoose(to); }}>
            {face}
            <span className="tool-account-who"><b>{title}</b>{note && <span>{note}</span>}</span>
            {to === chosen && <Check size={16} strokeWidth={2.4} aria-hidden="true" />}
          </button>
        ))}
      </span>
    </span>
  );
}
