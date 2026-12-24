/** Hosts the signed-in workspace’s shared settings for its two built-in agents. */

import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsPage } from "@/components/settings-navigation";
import { StandaloneModelSettings } from "@/components/standalone-model-settings";
import { requireUser } from "@/lib/dal";
import { loadAgentWorkspace } from "@/lib/server/agent-workspace";
import { readMaintenance } from "@/lib/server/apps-http";
import { hostSuppliesKeys } from "@/lib/server/host-keys";

import "@/components/settings-shell.css";
import "@/components/agent-settings.css";
import { SettingsBodySkeleton } from "@/components/page-skeletons";
import "./settings.css";

export const metadata: Metadata = { title: "Settings" };

async function AgentSettings() {
  await requireUser();
  const [{ records, error }, maintenance] = await Promise.all([loadAgentWorkspace(), readMaintenance()]);
  if (!records?.standaloneModels) {
    return <p className="ds-warn" role={error ? "alert" : "status"}>
      {error ?? "Start the full Open Marketing Agency stack to configure the default and maintenance agents."}
    </p>;
  }
  return <StandaloneModelSettings models={records.standaloneModels} maintenance={maintenance?.enabled ?? null} hostKeys={hostSuppliesKeys()} />;
}

export default function AgentSettingsPage() {
  return (
    <SettingsPage current="agents">
      <Suspense fallback={<SettingsBodySkeleton label="Loading agent settings…" />}>
        <AgentSettings />
      </Suspense>
    </SettingsPage>
  );
}
