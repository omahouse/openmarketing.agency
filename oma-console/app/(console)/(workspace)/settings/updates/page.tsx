/** Settings → Updates: the installed OMA version and the update to a newer one. */

import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsBodySkeleton } from "@/components/page-skeletons";
import { SettingsPage } from "@/components/settings-navigation";
import { UpdateSettings } from "@/components/update-settings";
import { requireUser } from "@/lib/dal";
import { readUpdates } from "@/lib/server/apps-http";

import "@/components/settings-shell.css";
import "@/components/agent-settings.css";
import "../settings.css";
import "./updates.css";

export const metadata: Metadata = { title: "Updates" };

async function Updates() {
  await requireUser();
  return <UpdateSettings initial={await readUpdates()} />;
}

export default function UpdatesPage() {
  return (
    <SettingsPage current="updates">
      <Suspense fallback={<SettingsBodySkeleton label="Loading updates…" />}>
        <Updates />
      </Suspense>
    </SettingsPage>
  );
}
