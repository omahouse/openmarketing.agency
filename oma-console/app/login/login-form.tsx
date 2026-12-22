"use client";
import { useActionState, useState, useSyncExternalStore } from "react";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { loginAction, type AuthFormState } from "@/app/actions/auth";
import { Cushion } from "@/components/design-system";
import { PasswordField } from "@/components/password-field";
import { signInReturnPath } from "@/lib/secret-links";

const subscribe = () => () => {};
const returnPath = () => signInReturnPath(new URLSearchParams(window.location.search).get("next")) ?? "";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [state, action, pending] = useActionState<AuthFormState, FormData>(
    loginAction,
    undefined,
  );
  // Read in the browser, so the sign-in page itself stays static.
  const next = useSyncExternalStore(subscribe, returnPath, () => "");
  return (
    <form action={action} className="auth-form" aria-busy={pending}>
      {next && <input type="hidden" name="next" value={next} />}
      <div className="ds-field">
        <label htmlFor="email">Email address</label>
        <input
          id="email"
          name="email"
          className="ds-input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
          required
        />
      </div>
      <PasswordField />
      {state?.error && <p className="ds-problem" role="alert">{state.error}</p>}
      <Cushion type="submit" tone="coal" size="sm" className="auth-submit" disabled={pending}>
        {pending ? (
          <>
            Signing in…
            <LoaderCircle size={16} className="spin" aria-hidden="true" />
          </>
        ) : (
          <>
            Sign in
            <ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
          </>
        )}
      </Cushion>
    </form>
  );
}
