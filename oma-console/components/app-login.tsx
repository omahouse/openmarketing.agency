/**
 * The test account OMA signs in with to the owner's product: asked for once, beside the tools to connect before a
 * campaign first starts, and changed later from its Setup tab. The password goes to the agent's encrypted store and
 * never comes back.
 */

"use client";

import { useActionState, useEffect, useEffectEvent, useId, useState } from "react";
import Link from "next/link";
import { Check, KeyRound } from "lucide-react";

import { updateAppLoginAction, type AppLoginResult } from "@/app/actions/workspace";
import { Cushion, objects } from "@/components/design-system";
import { appHost, appLoginProblem } from "@/lib/campaign-tools-view";
import type { CampaignAppLogin } from "@/lib/server/agent-workspace";

export type UpdateAppLogin = typeof updateAppLoginAction;

/** What to say about a saved account, in a few words. */
export function appLoginState({ state, note }: NonNullable<CampaignAppLogin["saved"]>) {
  return state === "works" ? "OMA signed in with it"
    : state === "failed" ? `OMA couldn’t sign in${note ? `: ${note}` : ""}`
      : "OMA tries it once when the campaign runs";
}

/** Says once that a save went through, however often the page draws the form again before it goes. */
function useSaved(result: AppLoginResult, onSaved?: () => void) {
  const saved = useEffectEvent(() => onSaved?.());
  useEffect(() => { if (result.done) saved(); }, [result]);
}

export function AppLoginForm({ campaignId, login, update, submit, onSaved }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin; submit: string;
  /** After a save: OMA queued a new sign-in check. */
  onSaved?: () => void;
}) {
  const id = useId();
  const [url, setUrl] = useState(login.saved?.origin ?? login.url);
  const [identifier, setIdentifier] = useState(login.saved?.identifier ?? "");
  const [result, action, pending] = useActionState<AppLoginResult, FormData>(update.bind(null, campaignId), {});
  useSaved(result, onSaved);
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
      <Cushion type="submit" tone="navy" className="app-login-save" disabled={pending}>{pending ? "Saving…" : submit}</Cushion>
      {result.error && !pending && <p className="ds-problem" role="alert">{result.error}</p>}
    </form>
  );
}

/** One button that removes the account, or says the product needs none. */
function AppLoginChoice({ campaignId, update, operation, login, label, className, onSaved }: {
  campaignId: string; update: UpdateAppLogin; operation: "remove" | "open"; login?: string; label: string; className: string;
  onSaved?: () => void;
}) {
  const [result, action, pending] = useActionState<AppLoginResult, FormData>(update.bind(null, campaignId), {});
  useSaved(result, onSaved);
  return (
    <form action={action}>
      <input type="hidden" name="operation" value={operation} />
      {login && <input type="hidden" name="login" value={login} />}
      <button type="submit" className={className} disabled={pending}>{label}</button>
      {result.error && !pending && <p className="ds-problem" role="alert">{result.error}</p>}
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

/**
 * On the campaign's Overview: the account is missing (the owner chose to set it up later) or OMA couldn't sign in
 * with it. The work that opens the product waits for it.
 */
export function AppLoginAlert({ login, href }: { login: CampaignAppLogin; href: string }) {
  const problem = appLoginProblem(login);
  if (!problem) return null;
  const host = appHost(login.url);
  return (
    <section className="cmp-alert" role="alert">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-wake" src={objects.lifebuoy.src ?? undefined} alt="" aria-hidden="true" />
      <div>
        <strong>{problem === "missing" ? `${host} needs a test account` : `OMA couldn’t sign in to ${host}`}</strong>
        <span>{problem === "missing" ? `${login.why || "The team opens your product."} Add a test account with sample data, not your own.`
          : `${login.saved?.note || "The saved account didn’t work."} Save another account, and OMA tries again.`}</span>
      </div>
      <Cushion asChild tone="navy" className="cmp-alert-go"><Link href={href}>{problem === "missing" ? "Add account" : "Fix account"}</Link></Cushion>
    </section>
  );
}

/** In Approvals, under the blocked sign-in check: why it failed, and the form to save another account. */
export function AppLoginFix({ campaignId, login, update, onSaved }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin; onSaved: () => void;
}) {
  return (
    <div className="app-login-fix">
      <p className="set-fine">Save another test account for {appHost(login.url)}. OMA closes this question and tries the new one.</p>
      <AppLoginForm campaignId={campaignId} login={login} update={update} submit="Save and try again" onSaved={onSaved} />
    </div>
  );
}

/** On a task that waits for the product's test account: the form that saves it. The save resumes the task. */
export function AppLoginAsk({ campaignId, login, update, onDone }: {
  campaignId: string; login: CampaignAppLogin; update: UpdateAppLogin; onDone: (message: string) => void;
}) {
  return (
    <div className="app-login-fix">
      <AppLoginForm campaignId={campaignId} login={login} update={update} submit="Save account"
        onSaved={() => onDone("Saved. OMA signs in with it and carries on.")} />
      {!login.saved && <AppLoginChoice campaignId={campaignId} update={update} operation="open" label="It opens without a sign-in"
        className="apx-choice" onSaved={() => onDone("OK. OMA carries on without an account.")} />}
    </div>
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
