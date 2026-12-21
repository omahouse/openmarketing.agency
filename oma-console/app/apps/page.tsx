import { Suspense } from "react";

import { ConsoleShell } from "@/components/console-shell";
import { requireUser } from "@/lib/dal";
import { readAppsSelection } from "@/lib/apps-view";
import { AppsManager } from "@/components/apps-manager";
import { appUsage } from "@/lib/apps-view";
import { loadAgentWorkspace } from "@/lib/server/agent-workspace";
import "@/components/apps-manager.css";
import "@/components/settings-shell.css";
import { SettingsSkeleton } from "@/components/page-skeletons";

export const metadata = { title: "Apps" };
// This route deliberately does not use the campaign workspace / agent-setup layout.
export const instant = false;

type Props = PageProps<"/apps">;

async function SignedInApps({ searchParams }: Props) {
  const user = await requireUser();
  const [selection, { records }] = await Promise.all([searchParams.then(readAppsSelection), loadAgentWorkspace()]);
  return <ConsoleShell email={user.email}><AppsManager selection={selection} usage={records && appUsage(records.campaigns)} /></ConsoleShell>;
}

export default function AppsPage(props: Props) {
  return (
    <Suspense fallback={<ConsoleShell><SettingsSkeleton current="apps" label="Loading Apps…" /></ConsoleShell>}>
      <SignedInApps {...props} />
    </Suspense>
  );
}
