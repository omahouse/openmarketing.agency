"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import * as api from "@/lib/backend";
import { clearToken, getAccessToken, setToken } from "@/lib/session";
import { passwordPolicyError } from "@/lib/password-policy";
import { signInReturnPath } from "@/lib/secret-links";
import { workspaceConfigured } from "@/lib/server/agent-workspace";
import { captureServerEvent } from "@/lib/server/product-analytics";
import { forwardedClient } from "@/lib/server/identity/login-throttle";

/**
 * Authentication Server Actions.
 *
 * Registration and sign-in issue a long-lived HTTP-only session cookie.
 */

export type AuthFormState = { error: string } | undefined;

export async function loginAction(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Enter both your email and password." };
  }

  const result = await api.login(email, password, forwardedClient(await headers()));
  if (!result.ok) {
    void captureServerEvent("user_sign_in_failed");
    return { error: result.error.message };
  }

  await setToken(result.data);
  void captureServerEvent("user_signed_in");
  redirect(signInReturnPath(formData.get("next")) ?? (workspaceConfigured() ? "/agent-setup" : "/campaigns"));
}

export async function registerAction(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!email || !password) {
    return { error: "Enter both your email and password." };
  }
  const policy = passwordPolicyError(password);
  if (policy) {
    return { error: `${policy}.` };
  }
  if (password !== confirmPassword) {
    return { error: "The passwords do not match." };
  }

  const created = await api.register(email, password);
  if (!created.ok) {
    return { error: created.error.message };
  }

  const signedIn = await api.login(created.data.email, password, forwardedClient(await headers()));
  if (!signedIn.ok) redirect("/login");
  await setToken(signedIn.data);
  void captureServerEvent("owner_registered", { source: "console" });
  redirect("/onboarding");
}

/** Ends the account's sessions on the server, so a copied token stops working, then clears the cookie. */
export async function logoutAction(): Promise<void> {
  const accessToken = await getAccessToken();
  // Best effort: an expired or already-revoked token still ends the local session.
  if (accessToken) await api.logoutAll(accessToken);

  await clearToken();
  void captureServerEvent("user_signed_out");
  redirect("/login");
}
