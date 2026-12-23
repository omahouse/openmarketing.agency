/** The owner's answer to an app that asks to use OMA. */

"use client";

import { useActionState, useEffect } from "react";
import { LoaderCircle } from "lucide-react";

import { answerConnectionAction, type ConnectState } from "@/app/actions/oauth";
import { Cushion } from "@/components/design-system";
import type { AuthorizeParams } from "@/lib/server/mcp/oauth/authorize";

type Props = { asked: AuthorizeParams; email: string; site: string | null; name: string | null; returnHost: string | null; canWrite: boolean };

export function ConnectForm({ asked, email, site, name, returnHost, canWrite }: Props) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(answerConnectionAction.bind(null, asked), {});
  const { returnTo } = state;
  useEffect(() => {
    if (returnTo) window.location.assign(returnTo);
  }, [returnTo]);

  if (returnTo) {
    return (
      <div role="status">
        <h1>Going back to the app…</h1>
        <p>If nothing happens, <a className="connect-back" href={returnTo}>continue to {returnHost ?? "the app"}</a>.</p>
      </div>
    );
  }
  return (
    <>
      <h1>Connect {site ?? "an app on this computer"} to OMA?</h1>
      {name && <p>It calls itself “{name}”.</p>}
      <form action={action} className="auth-form connect-form" aria-busy={pending}>
        <fieldset disabled={pending}>
          <legend>What it can do</legend>
          {canWrite && <label>
            <input type="radio" name="access" value="full" defaultChecked />
            <span><strong>Full access</strong><small>Everything you can: chat with OMA, approve and publish posts, and change campaigns, the brand and settings</small></span>
          </label>}
          <label>
            <input type="radio" name="access" value="read" defaultChecked={!canWrite} />
            <span><strong>Read only</strong><small>See campaigns, approvals, the calendar and settings, but change nothing</small></span>
          </label>
        </fieldset>
        <p className="auth-note">
          {returnHost
            ? <>You’ll go back to <strong>{returnHost}</strong>. </>
            : <>You’ll go back to <strong>an app on this computer</strong>. OMA can’t check which one. </>}
          Only allow this if you just started connecting it yourself. You can disconnect it in Settings → AI clients.
        </p>
        {state.error && <p className="ds-problem" role="alert">{state.error}</p>}
        <Cushion type="submit" name="answer" value="allow" tone="coal" size="sm" className="auth-submit" disabled={pending}>
          {pending ? <>Connecting…<LoaderCircle size={16} className="spin" aria-hidden="true" /></> : "Allow"}
        </Cushion>
        <button type="submit" name="answer" value="deny" className="connect-cancel" disabled={pending}>Cancel</button>
      </form>
      <p className="connect-account">Signed in as {email}</p>
    </>
  );
}
