/** The secrets an AI client asked for, each with where it will be sent. */

"use client";

import { useActionState } from "react";
import { LoaderCircle } from "lucide-react";

import { saveSecretRequestAction, type SecretFormState } from "@/app/actions/secrets";
import { Cushion } from "@/components/design-system";
import type { SecretField, SecretRequestView } from "@/lib/server/mcp/secret-requests";

export function SecretSaved() {
  return (
    <div role="status">
      <h1>Saved</h1>
      <p>OMA has what it needs. Close this tab and go back to your AI client.</p>
    </div>
  );
}

function SecretInput({ field, id }: { field: SecretField; id: string }) {
  const common = {
    id, name: "secret." + field.name, className: "ds-input", spellCheck: false, required: true, maxLength: field.maxLength,
    "aria-describedby": id + "-hint",
  };
  return (
    <div className="ds-field">
      <label htmlFor={id}>{field.label}</label>
      {field.multiline ? <textarea {...common} rows={6} autoComplete="off" /> : <input {...common} type="password" autoComplete="new-password" />}
      <small id={id + "-hint"}>{field.hint && field.hint + " "}Sent to <strong>{field.destination}</strong></small>
    </div>
  );
}

export function SecretForm({ request }: { request: Pick<SecretRequestView, "id" | "title" | "fields"> }) {
  const [state, action, pending] = useActionState<SecretFormState, FormData>(saveSecretRequestAction.bind(null, request.id), {});
  if (state.saved) return <SecretSaved />;
  return (
    <>
      <h1>{request.title}</h1>
      <p>Your AI client asked for this. It won’t see what you enter here.</p>
      <form action={action} className="auth-form secret-form" aria-busy={pending}>
        {request.fields.map((field, index) => <SecretInput key={field.name} field={field} id={"secret-" + index} />)}
        <p className="auth-note">Only continue if you just asked for this and recognize where it’s sent.</p>
        {state.error && <p className="ds-problem" role="alert">{state.error} If it keeps failing, ask your AI client for a new link.</p>}
        <Cushion type="submit" tone="coal" size="sm" className="auth-submit" disabled={pending}>
          {pending ? <>Saving…<LoaderCircle size={16} className="spin" aria-hidden="true" /></> : "Save"}
        </Cushion>
      </form>
    </>
  );
}
