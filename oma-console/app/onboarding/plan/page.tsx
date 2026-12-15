/** Third setup screen: the campaign ideas oma-agent drafted, to change and draft. */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Sea } from "@/components/design-system";
import { requireUser } from "@/lib/dal";
import { phaseHome } from "@/lib/onboarding-progress";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { onboardingSite, readOnboardingProgress } from "@/lib/server/onboarding-progress";
import { isProjectSetupComplete, readProjectSetup } from "@/lib/server/project-setup";

import { calmHorizon } from "../calm-sea";
import { PlanView } from "./plan-view";
import "./plan.css";

export const metadata: Metadata = { title: "Campaign ideas" };

async function Plan() {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const project = readProjectSetup(user.id);
  if (!isProjectSetupComplete(project) || project?.setup.status !== "done") redirect("/onboarding");
  let progress;
  try {
    progress = await readOnboardingProgress(user.id);
  } catch (error) {
    // The research screen explains a lost connection and keeps checking.
    if (error instanceof WorkspaceRequestError) redirect("/onboarding/progress");
    throw error;
  }
  if (progress.phase !== "review") redirect(phaseHome[progress.phase]);
  return <PlanView initial={progress} site={onboardingSite(user.id)} />;
}

export default function PlanPage() {
  return (
    <Suspense fallback={<div className="flow-ideas-page" aria-busy="true"><Sea horizon={calmHorizon} calm /></div>}>
      <Plan />
    </Suspense>
  );
}
