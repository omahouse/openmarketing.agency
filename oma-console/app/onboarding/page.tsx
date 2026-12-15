/**
 * First setup screen: one link, website or GitHub, or a few words about a business without one, starts onboarding.
 * The sea runs along the bottom with the boat waiting on it. Returning users go to their current step.
 */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Sailboat, Sea } from "@/components/design-system";
import { requireUser } from "@/lib/dal";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { onboardingHome } from "@/lib/server/onboarding-progress";
import { isProjectSetupComplete, readProjectSetup } from "@/lib/server/project-setup";

import { ProjectForm } from "./project-form";
import "./link.css";

export const metadata: Metadata = { title: "Get started" };

async function Start() {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const project = readProjectSetup(user.id);
  if (project?.setup.status === "skipped") redirect("/dashboard");
  if (isProjectSetupComplete(project)) redirect(await onboardingHome(user.id));
  const saved = project?.setup.status === "done"
    ? project.setup.websiteUrl ?? project.setup.githubUrl ?? project.setup.description ?? "" : "";
  const files = project?.setup.status === "done" ? project.setup.files ?? [] : [];
  return <ProjectForm initialLink={saved} initialFiles={files} needsRetry={Boolean(project?.delivery)} />;
}

export default function OnboardingPage() {
  return (
    <div className="flow-start-page">
      <Sea horizon={217}><Sailboat className="flow-start-boat" /></Sea>
      <main id="main-content" tabIndex={-1} className="flow-start">
        <div className="flow-start-copy ds-rise">
          <h1>Meet OMA,<br />campaigns that sail.</h1>
          <p>Share your website or GitHub repo. OMA learns your brand and market, then drafts campaigns for you to review.</p>
        </div>
        <Suspense fallback={<div className="flow-start-skeleton ds-skeleton" aria-busy="true" />}>
          <Start />
        </Suspense>
      </main>
    </div>
  );
}
