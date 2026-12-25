/** Settings → AI clients: connect MCP clients to every Console feature. Their API keys have their own page, /api-keys. */

import type { Metadata } from "next";

import { AiClientSettings } from "@/components/mcp-key-settings";
import { SettingsPage } from "@/components/settings-navigation";
import { requireUser } from "@/lib/dal";

import "@/components/settings-shell.css";
import "../settings.css";
import "./mcp.css";

export const metadata: Metadata = { title: "AI Clients Settings" };

export default async function McpSettingsPage() {
  await requireUser();
  return (
    <SettingsPage current="mcp">
      <AiClientSettings />
    </SettingsPage>
  );
}
