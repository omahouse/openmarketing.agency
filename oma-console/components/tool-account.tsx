/**
 * Which account of an app a campaign works on, when several are signed in: the owner picks one, or leaves it to the
 * agents. Shown wherever a campaign's tool is: its Setup tab, its connect page and the setup chat.
 */

"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { choosesAccount, toolAccounts } from "@/lib/campaign-tools-view";
import type { IntegrationBinding, ToolIntegration } from "@/lib/server/agent-workspace";

/** Styled by `tool-account.css`, which the pages that show it import (SSR tests can't load CSS). */
export function ToolAccountPicker({ row, disabled, onChoose }: {
  row: ToolIntegration; disabled: boolean;
  /** Saves the choice, and answers whether it was saved. */
  onChoose: (binding: IntegrationBinding) => Promise<boolean>;
}) {
  // The account just picked shows until the saved one arrives, or until saving it fails.
  const [picked, setPicked] = useState<{ before: string; id: string }>();
  if (!choosesAccount(row)) return null;
  const chosen = row.binding?.source === "composio" ? row.binding.account ?? "" : "";

  async function choose(id: string) {
    setPicked({ before: chosen, id });
    if (!await onChoose({ source: "composio", ...(id ? { account: id } : {}) })) setPicked(undefined);
  }

  return (
    <label className="tool-account">
      <span className="tool-account-name">Account</span>
      <span className="tool-account-select">
        <select aria-label={`${row.name} account`} value={picked?.before === chosen ? picked.id : chosen} disabled={disabled}
          onChange={(event) => void choose(event.currentTarget.value)}>
          {row.account_missing && <option value={chosen} disabled>Choose one</option>}
          {toolAccounts(row).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          <option value="">Agents pick</option>
        </select>
        <ChevronDown size={14} strokeWidth={2.2} aria-hidden="true" />
      </span>
    </label>
  );
}
