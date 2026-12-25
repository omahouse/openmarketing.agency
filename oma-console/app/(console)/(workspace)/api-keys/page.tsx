/** API keys: the owner's keys for AI clients that connect to OMA's MCP server. It has its own place in the rail. */

import type { Metadata } from "next";

import { ApiKeys } from "@/components/mcp-key-settings";
import { OmaIcon } from "@/components/oma-icons";
import { requireUser } from "@/lib/dal";

import "@/components/settings-shell.css";
import "../settings/settings.css";
import "../settings/mcp/mcp.css";

export const metadata: Metadata = { title: "API Keys" };

export default async function ApiKeysPage() {
  await requireUser();
  return (
    <div className="stg-page">
      <header className="stg-head">
        <div>
          <h1 tabIndex={-1}><OmaIcon name="railKey" />API keys</h1>
          <p>
            A key lets an AI client use OMA as you. Give each client its own key, and revoke one you no longer use or that may have leaked.
            To rotate a key, create a new one, switch the client to it, then revoke the old one.
          </p>
        </div>
      </header>
      <ApiKeys />
    </div>
  );
}
