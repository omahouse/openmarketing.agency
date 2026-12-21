/**
 * Collects the shared provider, model and API key, and the Composio key, before the account opens its agent
 * workspace. Drawn like the onboarding screens it leads into: the bar, a centred heading, the calm sea along the
 * bottom with the boat in its corner, and the form as a column of white cards.
 */

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { logoutAction } from "@/app/actions/auth";
import { StandaloneModelSettings } from "@/components/standalone-model-settings";
import { requireUser } from "@/lib/dal";
import { needsAgentSetup } from "@/lib/server/agent-setup";
import { loadAgentWorkspace } from "@/lib/server/agent-workspace";
import { isProjectSetupComplete, readProjectSetup } from "@/lib/server/project-setup";

import { CalmSea } from "../onboarding/calm-sea";
import "../onboarding/flow.css";
import "./agent-setup.css";

export const metadata: Metadata = { title: "Set up your agents" };

async function AgentSetup() {
  const user = await requireUser();
  if (!needsAgentSetup(user.id)) {
    redirect(isProjectSetupComplete(readProjectSetup(user.id)) ? "/home" : "/onboarding");
  }
  const { records, error } = await loadAgentWorkspace();
  if (!records?.standaloneModels) {
    return (
      <p className="ds-warn" data-tone="bad" role="alert">{error ?? "Both agents must be available. Check that oma-agent is running and reload this page."}</p>
    );
  }
  return <StandaloneModelSettings setup models={records.standaloneModels} />;
}

export default function AgentSetupPage() {
  return (
    <div className="setup-entry">
      <CalmSea />
      <header className="flow-bar">
        <Link href="/campaigns" className="flow-bar-brand" aria-label="OMA home">
          <Image src="/oma-wordmark.svg" width={88} height={26} alt="" loading="eager" unoptimized />
        </Link>
        <span aria-hidden="true" />
        <form action={logoutAction} className="flow-bar-out">
          <button type="submit" className="flow-bar-link">Sign out</button>
        </form>
      </header>
      <main id="main-content" tabIndex={-1} className="setup-main">
        <header className="setup-head ds-rise">
          <h1>Set up your agents</h1>
          <p>Choose the model your agents think with, and connect Composio so they can reach your apps.</p>
        </header>
        <Suspense fallback={<div className="setup-skeleton ds-skeleton" role="status" aria-label="Loading agent settings" />}>
          <AgentSetup />
        </Suspense>
      </main>
    </div>
  );
}
