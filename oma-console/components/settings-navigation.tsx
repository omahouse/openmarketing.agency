/**
 * The top of every Settings page: the gear and title, one line on what Settings holds, and the tabs for Agents,
 * Hosting, Incidents, Apps, External MCP, AI clients, Privacy, Updates and Backups. A page can put its main action (Add a service) beside the title.
 */

import Link from "next/link";
import type { ReactNode } from "react";

import { OmaIcon } from "@/components/oma-icons";

const tabs = [
  { id: "agents", href: "/settings", label: "Agents" },
  { id: "hosting", href: "/settings/hosting", label: "Hosting" },
  { id: "incidents", href: "/incidents", label: "Incidents" },
  { id: "apps", href: "/apps", label: "Apps" },
  { id: "mcps", href: "/external-mcps", label: "External MCP" },
  { id: "mcp", href: "/settings/mcp", label: "AI clients" },
  { id: "privacy", href: "/settings/privacy", label: "Privacy" },
  { id: "updates", href: "/settings/updates", label: "Updates" },
  { id: "backups", href: "/settings/backups", label: "Backups" },
] as const;

export type SettingsTab = (typeof tabs)[number]["id"];

export function SettingsNavigation({ current, action }: { current: SettingsTab; action?: ReactNode }) {
  return (
    <>
      <header className="stg-head">
        <div>
          <h1 tabIndex={-1}><OmaIcon name="railSettings" />Settings</h1>
          <p>Your agents, how OMA is reached, the tools it can use, the AI clients connected to it, what OMA may count, its updates and its backups.</p>
        </div>
        {action}
      </header>
      <nav className="stg-tabs" aria-label="Settings">
        {tabs.map(({ id, href, label }) => (
          <Link key={id} href={href} className="stg-tab" aria-current={current === id ? "page" : undefined}>{label}</Link>
        ))}
      </nav>
    </>
  );
}

/** A Settings page: the shared top, then the tab's own content. */
export function SettingsPage({ current, action, className, children }: {
  current: SettingsTab;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className ? `stg-page ${className}` : "stg-page"}>
      <SettingsNavigation current={current} action={action} />
      {children}
    </div>
  );
}
