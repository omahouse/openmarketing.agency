import { Suspense } from "react";
import { ConsoleShell } from "@/components/console-shell";
import { ExternalMcpManager } from "@/components/external-mcp-manager";
import { requireUser } from "@/lib/dal";
import "@/components/settings-shell.css";
import { SettingsSkeleton } from "@/components/page-skeletons";

export const metadata = { title: "External MCPs" };
export const instant = false;

async function SignedInExternalMcps() {
  const user = await requireUser();
  return <ConsoleShell email={user.email}><ExternalMcpManager /></ConsoleShell>;
}

export default function ExternalMcpsPage() {
  return <Suspense fallback={<ConsoleShell><SettingsSkeleton current="mcps" label="Loading External MCPs…" /></ConsoleShell>}><SignedInExternalMcps /></Suspense>;
}
