/** Where the signed-in owner enters secrets an AI client asked for, so they never pass through the client's chat. */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EntryCard } from "@/components/auth-layout";
import { getSessionUser } from "@/lib/dal";
import { signInReturnPath } from "@/lib/secret-links";
import { readSecretRequest } from "@/lib/server/mcp/secret-requests";

import { SecretForm, SecretSaved } from "./secret-form";
import "./secrets.css";

export const metadata: Metadata = { title: "Enter a secret for OMA", referrer: "no-referrer" };

async function SecretRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) {
    const next = signInReturnPath("/secrets/" + id);
    redirect(next ? "/login?next=" + encodeURIComponent(next) : "/login");
  }
  const request = readSecretRequest(user.id, id);
  if (request?.status === "saved") return <SecretSaved />;
  if (!request || request.status === "expired") {
    return (
      <>
        <h1>This link has expired</h1>
        <p>Links work for 10 minutes. Ask your AI client for a new one.</p>
      </>
    );
  }
  if (request.status === "saving") {
    return (
      <>
        <h1>Saving…</h1>
        <p>This can take a few minutes. Reload the page to see when it’s done.</p>
      </>
    );
  }
  const { title, fields } = request;
  return <SecretForm request={{ id, title, fields }} />;
}

export default function SecretRequestPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <EntryCard>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <SecretRequest params={params} />
      </Suspense>
    </EntryCard>
  );
}
