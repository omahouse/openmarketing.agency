/** "Leave setup for now" on the onboarding screens: the one way into the console before the plan is confirmed. */

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/dal";
import { setupLaterCookie } from "@/lib/setup-later";

/**
 * Lets the console open for the rest of the browser session (an onboarding screen opened again ends it), then goes to
 * Campaigns, or with `to=chat` to Campaigns with the setup chat open to answer oma-agent's question.
 */
export async function leaveSetup(form: FormData) {
  await requireUser();
  (await cookies()).set(setupLaterCookie, "1", { path: "/", httpOnly: true, sameSite: "lax" });
  redirect(form.get("to") === "chat" ? "/campaigns?setup=1" : "/campaigns");
}
