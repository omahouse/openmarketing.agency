/**
 * The test account OMA signs in with to the owner's product: asked for once, beside the tools to connect before a
 * campaign first starts, and changed later from its Setup tab. The password goes to the agent's encrypted store and
 * never comes back.
 */

"use client";

import { useActionState, useId, useState } from "react";
import { Check, KeyRound } from "lucide-react";

import { updateAppLoginAction, type AppLoginResult } from "@/app/actions/workspace";
import { Cushion } from "@/components/design-system";
import type { CampaignAppLogin } from "@/lib/server/agent-workspace";

export type UpdateAppLogin = typeof updateAppLoginAction;

export function appHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** What to say about a saved account, in a few words. */
export function appLoginState({ state, note }: NonNullable<CampaignAppLogin["saved"]>) {
  return state === "works" ? "OMA signed in with it"
    : state === "failed" ? `OMA couldn’t sign in${note ? `: ${note}` : ""}`
      : "OMA tries it once when the campaign runs";
}

function AppLoginForm({ campaignId, login, update, submit }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin; submit: string;
}) {
  const id = useId();
  const [url, setUrl] = useState(login.saved?.origin ?? login.url);
  const [identifier, setIdentifier] = useState(login.saved?.identifier ?? "");
  const [result, action, pending] = useActionState<AppLoginResult, FormData>(update.bind(null, campaignId), {});
  return (
    <form action={action} className="app-login-form">
      <label htmlFor={`${id}-url`}>Sign-in page
        <input className="ds-input" id={`${id}-url`} name="url" type="url" required maxLength={2048} value={url}
          onChange={(event) => setUrl(event.target.value)} spellCheck={false} autoCapitalize="none" /></label>
      <label htmlFor={`${id}-identifier`}>Email or username
        <input className="ds-input" id={`${id}-identifier`} name="identifier" required maxLength={254} value={identifier}
          onChange={(event) => setIdentifier(event.target.value)} autoComplete="off" spellCheck={false} autoCapitalize="none" /></label>
      <label htmlFor={`${id}-password`}>Password
        <input className="ds-input" id={`${id}-password`} name="password" type="password" required maxLength={256}
          autoComplete="new-password" /></label>
      <Cushion type="submit" tone="navy" className="cnx-go" disabled={pending}>{pending ? "Saving…" : submit}</Cushion>
      {result.error && !pending && <p className="cnx-card-problem" role="alert">{result.error}</p>}
    </form>
  );
}

/** One button that removes the account, or says the product needs none. */
function AppLoginChoice({ campaignId, update, operation, login, label, className }: {
  campaignId: string; update: UpdateAppLogin; operation: "remove" | "open"; login?: string; label: string; className: string;
}) {
  const [result, action, pending] = useActionState<AppLoginResult, FormData>(update.bind(null, campaignId), {});
  return (
    <form action={action}>
      <input type="hidden" name="operation" value={operation} />
      {login && <input type="hidden" name="login" value={login} />}
      <button type="submit" className={className} disabled={pending}>{label}</button>
      {result.error && !pending && <p className="cnx-card-problem" role="alert">{result.error}</p>}
    </form>
  );
}

/** The card on the connect step, beside the tools. */
export function AppLoginCard({ campaignId, login, update }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin;
}) {
  const done = Boolean(login.saved) || login.noSignIn;
  return (
    <article className="cnx-card" data-on={done || undefined}>
      <span className="cnx-tile">
        <span className="cnx-ring" data-tint="sky"><span className="cnx-ball"><KeyRound size={30} strokeWidth={2.2} aria-hidden="true" /></span></span>
        {done && <span className="cnx-tick ds-pop" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>}
      </span>
      <strong className="cnx-name">{appHost(login.url)}</strong>
      <p className="cnx-caption">{login.saved ? `${login.saved.identifier} · ${appLoginState(login.saved)}.`
        : login.noSignIn ? "Opens without a sign-in."
          : <>{login.why || "OMA opens your product."} Give it a test account with sample data, not your own.</>}</p>
      {done ? (
        <span className="cnx-done ds-cushion" data-tone="white"><Check size={14} strokeWidth={3} aria-hidden="true" />
          {login.saved ? "Account saved" : "No account needed"}</span>
      ) : <>
        <AppLoginForm campaignId={campaignId} login={login} update={update} submit="Save account" />
        <AppLoginChoice campaignId={campaignId} update={update} operation="open" label="It opens without a sign-in" className="cnx-remove" />
      </>}
    </article>
  );
}

/** The section on the campaign's Setup tab. OMA's chat links here: `#app-sign-in`. */
export function AppLoginSettings({ campaignId, login, update }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin;
}) {
  const { saved } = login;
  const missing = !saved && !login.noSignIn;
  // Open on the form while it's missing; a save closes it, because the saved account's id is the key.
  return (
    <section className="set-section" id="app-sign-in" aria-labelledby="set-app-login">
      <div className="set-head"><h2 id="set-app-login" className="cmp-h2">App sign-in</h2></div>
      <ul className="set-list">
        <AppLoginRow key={saved?.id ?? String(login.noSignIn)} campaignId={campaignId} login={login} update={update} open={missing} />
      </ul>
    </section>
  );
}

function AppLoginRow({ campaignId, login, update, open }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin; open: boolean;
}) {
  const { saved } = login;
  const [editing, setEditing] = useState(open);
  return (
    <li className="set-tool">
      <div className="set-row">
        <span className="set-text">
          <strong>{appHost(login.url)}</strong>
          <span role={saved?.state === "failed" ? "alert" : undefined}>{saved ? `${saved.identifier} · ${appLoginState(saved)}`
            : login.noSignIn ? "Opens without a sign-in" : login.why || "OMA needs a test account to open your product."}</span>
        </span>
        <Cushion type="button" tone="white" className="set-go" aria-expanded={editing} aria-controls="app-login-form"
          onClick={() => setEditing(!editing)}>{editing ? "Close" : saved ? "Change" : "Add account"}</Cushion>
      </div>
      {editing && <div className="set-form" id="app-login-form">
        <p className="set-fine">Use a test account with sample data, not your own. Every OMA agent can sign in with it on this
          site only, and none can read the password.</p>
        <AppLoginForm campaignId={campaignId} login={login} update={update} submit="Save account" />
        {saved
          ? <AppLoginChoice campaignId={campaignId} update={update} operation="remove" login={saved.id} label="Remove this account" className="set-quiet" />
          : !login.noSignIn && <AppLoginChoice campaignId={campaignId} update={update} operation="open" label="It opens without a sign-in" className="set-quiet" />}
      </div>}
    </li>
  );
}
