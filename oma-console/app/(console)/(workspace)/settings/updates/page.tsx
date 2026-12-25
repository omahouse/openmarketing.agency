/** Settings → Updates & backups: the installed OMA version, the update to a newer one, and the copies of OMA's data to go back to. */

import type { Metadata } from "next";
import { Suspense } from "react";

import { BackupSettings } from "@/components/backup-settings";
import { SettingsBodySkeleton } from "@/components/page-skeletons";
import { SettingsPage } from "@/components/settings-navigation";
import { UpdateSettings } from "@/components/update-settings";
import { requireUser } from "@/lib/dal";
import { readBackups, readUpdates } from "@/lib/server/apps-http";

import "@/components/settings-shell.css";
import "@/components/agent-settings.css";
import "../settings.css";
import "./updates.css";
import "./backups.css";

export const metadata: Metadata = { title: "Updates & Backups" };

async function UpdatesAndBackups() {
  await requireUser();
  const [updates, backups] = await Promise.all([readUpdates(), readBackups()]);
  return <>
    <UpdateSettings initial={updates} />
    <BackupSettings initial={backups} />
  </>;
}

export default function UpdatesPage() {
  return (
    <SettingsPage current="updates">
      <Suspense fallback={<SettingsBodySkeleton label="Loading updates and backups…" />}>
        <UpdatesAndBackups />
      </Suspense>
    </SettingsPage>
  );
}
