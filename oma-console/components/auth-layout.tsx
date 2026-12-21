/**
 * Account access in the onboarding look: a white page over the sea with the boat moored at the left and the
 * lighthouse at the right, a centred welcome, and one white card holding the form.
 */

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Brand } from "@/components/brand";
import { Sailboat, Sea } from "@/components/design-system";
import "./auth-layout.css";

function AuthPage({ children }: { children: ReactNode }) {
  return (
    <div className="auth-page">
      <Sea horizon={217}><Sailboat className="auth-boat" /></Sea>
      <header className="auth-bar"><Brand href="/" /></header>
      <main className="auth-main" id="main-content" tabIndex={-1}>{children}</main>
    </div>
  );
}

export function AuthLayout({ register = false, children }: { register?: boolean; children: ReactNode }) {
  return (
    <AuthPage>
      <div className="auth-head ds-rise">
        <h1 id="auth-heading">{register ? "Create your account" : "Sign in to OMA"}</h1>
        <p>{register ? "Set up the account for this OMA installation." : "Open your workspace to manage campaigns, tools, and approvals."}</p>
      </div>
      <div className="auth-card ds-rise" aria-labelledby="auth-heading" role="region">
        {children}
        <p className="auth-switch">
          {register ? "Already have an account?" : "New to OMA?"}
          <Link href={register ? "/login" : "/register"}>
            {register ? "Sign in" : "Create an account"} <ArrowRight size={14} strokeWidth={2.4} aria-hidden="true" />
          </Link>
        </p>
      </div>
    </AuthPage>
  );
}

/** A standalone page's one message, on the same sea as sign-in. */
export function EntryCard({ children }: { children: ReactNode }) {
  return <AuthPage><div className="auth-card auth-message ds-rise">{children}</div></AuthPage>;
}
