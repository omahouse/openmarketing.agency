/** Settings → Backups: the copies of OMA's data on this host, and going back to one. */

import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsBodySkeleton } from "@/components/page-skeletons";
import { SettingsPage } from "@/components/settings-navigation";
import { BackupSettings } from "@/components/backup-settings";
import { requireUser } from "@/lib/dal";
import { readBackups } from "@/lib/server/apps-http";

import "@/components/settings-shell.css";
import "@/components/agent-settings.css";
import "../settings.css";
import "./backups.css";

export const metadata: Metadata = { title: "Backups" };

async function Backups() {
  await requireUser();
  return <BackupSettings initial={await readBackups()} />;
}

export default function BackupsPage() {
  return (
    <SettingsPage current="backups">
      <Suspense fallback={<SettingsBodySkeleton label="Loading backups…" />}>
        <Backups />
      </Suspense>
    </SettingsPage>
  );
}
