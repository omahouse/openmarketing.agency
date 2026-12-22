"use server";

import { requireUser } from "@/lib/dal";
import { refreshConsole } from "@/lib/server/mcp/registry";
import { submitSecretRequest } from "@/lib/server/mcp/secret-requests";

export type SecretFormState = { error?: string; saved?: boolean };

/** Saves the secrets the signed-in owner entered for an AI client's request. */
export async function saveSecretRequestAction(id: string, _previous: SecretFormState, form: FormData): Promise<SecretFormState> {
  const user = await requireUser();
  const values = Object.fromEntries([...form].flatMap(([name, value]) =>
    name.startsWith("secret.") && typeof value === "string" ? [[name.slice("secret.".length), value]] : []));
  const { error, refresh } = await submitSecretRequest(user.id, String(id), values);
  if (refresh) refreshConsole(...refresh);
  return error ? { error } : { saved: true };
}
