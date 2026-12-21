import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ConsoleShell } from "@/components/console-shell";
import { Loading } from "@/components/ui";
import { OwnerTimeZoneSeed } from "@/components/owner-time-zone-seed";
import { ChatSkeleton } from "@/components/skeleton-parts";
import { chatMinimizedCookie } from "@/lib/chat-panel";
import { railOpenCookie } from "@/lib/console-rail";
import { requireUser } from "@/lib/dal";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { onboardingStep } from "@/lib/server/onboarding-gate";
import { setupLaterCookie } from "@/lib/setup-later";

// Signed-in navigation validates the session against the current request.
export const instant = false;

type Props = { children: ReactNode; conversation: ReactNode };

async function AuthenticatedConsole({ children, conversation }: Props) {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const jar = await cookies();
  // Mid-onboarding, a console page opened by its address goes back to the onboarding step, unless the person chose
  // "Leave setup for now". `redirect` throws, so it stays outside any try.
  const step = jar.has(setupLaterCookie) ? null : await onboardingStep(user.id);
  if (step) redirect(step);
  const chatMinimized = jar.get(chatMinimizedCookie)?.value === "1";
  return (
    <ConsoleShell
      email={user.email}
      chatMinimized={chatMinimized}
      railOpen={jar.get(railOpenCookie)?.value === "1"}
      conversation={<Suspense fallback={<ChatSkeleton />}>{conversation}</Suspense>}
    >
      <OwnerTimeZoneSeed />
      {children}
    </ConsoleShell>
  );
}

export default function ConsoleLayout({ children, conversation }: Props) {
  return (
    <Suspense fallback={
      <ConsoleShell conversation={<ChatSkeleton />}>
        <Loading label="Loading workspace…" />
      </ConsoleShell>
    }>
      <AuthenticatedConsole conversation={conversation}>{children}</AuthenticatedConsole>
    </Suspense>
  );
}
