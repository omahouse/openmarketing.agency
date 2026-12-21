/**
 * Home: where the person lands, and the workspace chat's own page. The console shell draws the chat across the screen
 * here, and this page is the column beside it. Once the plan is confirmed the chat holds the team lead's thread from
 * onboarding; this column shows what onboarding is doing until every campaign is set up, then what each campaign is
 * doing. Someone without a confirmed plan goes back to their onboarding step.
 */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { requireUser } from "@/lib/dal";
import { campaignsSetUp, sessionDone } from "@/lib/first-session";
import { phaseHome, type OnboardingPhase } from "@/lib/onboarding-progress";
import { requireAgentSetup } from "@/lib/server/agent-setup";

import { CampaignColumn } from "./campaign-column";
import { readHome } from "./home-read";
import { HomeStart } from "./home-view";
import "./home.css";

export const metadata: Metadata = { title: "Home" };

/**
 * Where someone without a confirmed plan belongs: the research or the plan to review. Before research begins, the
 * onboarding page knows the rest: the dashboard when setup was skipped, or the progress screen while its run starts.
 * Never Home itself, so this can't loop.
 */
function unconfirmedHome(phase: OnboardingPhase) {
  if (phase === "researching" || phase === "review") return phaseHome[phase];
  return phase === "starting" ? "/onboarding" : "/dashboard";
}

export default function Page() {
  return <Suspense fallback={null}><Home /></Suspense>;
}

async function Home() {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const home = await readHome(user.id);
  // `redirect` throws, so it stays out of `readHome`'s `try`.
  if (home.mode === "onboarding") redirect(unconfirmedHome(home.session.phase));
  // Once every campaign is set up, the feed of what onboarding did gives way to what each campaign is doing.
  if (home.mode === "session") {
    const setUp = home.session !== null && (sessionDone(home.session) || campaignsSetUp(home.session));
    return setUp ? <CampaignColumn /> : <HomeStart session={home.session} />;
  }
  return <CampaignColumn />;
}
