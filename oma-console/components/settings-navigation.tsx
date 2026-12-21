/** The top of every Settings page: its title, and tabs for Agents and Hosting. Channels has its own place in the rail. */

import Link from "next/link";
import { Bot, Globe } from "lucide-react";

const tabs = [
  { id: "agents", href: "/settings", label: "Agents", icon: Bot },
  { id: "hosting", href: "/settings/hosting", label: "Hosting", icon: Globe },
] as const;

export function SettingsNavigation({ current }: { current: (typeof tabs)[number]["id"] }) {
  return (
    <>
      <header className="ds-page-head">
        <div>
          <h1>Settings</h1>
          <p>Your agents’ model and how this Console is reached.</p>
        </div>
      </header>
      <nav className="ds-tabs" aria-label="Settings">
        {tabs.map(({ id, href, label, icon: Icon }) => (
          <Link key={id} href={href} className="ds-tab" aria-current={current === id ? "page" : undefined}>
            <Icon size={16} strokeWidth={2.2} aria-hidden="true" />{label}
          </Link>
        ))}
      </nav>
    </>
  );
}
