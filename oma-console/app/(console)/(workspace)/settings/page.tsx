/** Hosts the signed-in workspace’s shared settings for its two built-in agents. */

import type { Metadata } from "next";
import { Suspense } from "react";

import { SettingsPage } from "@/components/settings-navigation";
import { StandaloneModelSettings } from "@/components/standalone-model-settings";
import { Loading } from "@/components/ui";
import { requireUser } from "@/lib/dal";
import { loadAgentWorkspace } from "@/lib/server/agent-workspace";
import { readMaintenance } from "@/lib/server/apps-http";

import "@/components/settings-shell.css";
import "@/components/agent-settings.css";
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
  return <StandaloneModelSettings models={records.standaloneModels} maintenance={maintenance?.enabled ?? null} />;
}

export default function AgentSettingsPage() {
  return (
    <SettingsPage current="agents">
      <Suspense fallback={<Loading label="Loading agent settings…" />}>
        <AgentSettings />
      </Suspense>
    </SettingsPage>
  );
}
