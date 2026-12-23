/** Where an AI client sends the owner to connect it to OMA: who is asking, what it could do, and allow or cancel. */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { EntryCard } from "@/components/auth-layout";
import { getSessionUser } from "@/lib/dal";
import { authorizeParams, checkAuthorize } from "@/lib/server/mcp/oauth/authorize";
import { pageConsoleOrigin } from "@/lib/server/mcp/oauth/page";

import { ConnectForm } from "./connect-form";
import "./connect.css";

export const metadata: Metadata = { title: "Connect an app to OMA", referrer: "no-referrer" };

type Query = Promise<Record<string, string | string[] | undefined>>;

async function ConnectRequest({ searchParams }: { searchParams: Query }) {
  const params = authorizeParams(await searchParams);
  const user = await getSessionUser();
  if (!user) redirect("/login" + (params ? "?next=" + encodeURIComponent("/oauth/authorize?" + new URLSearchParams(params)) : ""));
  const check = await checkAuthorize(params, await pageConsoleOrigin());
  if (!check.ok || !params) {
    return (
      <>
        <h1>This app can’t connect</h1>
        <p>{check.ok ? "The link from the app is incomplete. Start again from the app." : check.message}</p>
        {!check.ok && check.returnTo && <p><a className="connect-back" href={check.returnTo}>Back to the app</a></p>}
      </>
    );
  }
  const { client, site, returnHost, scopes } = check.request;
  return <ConnectForm asked={params} email={user.email} site={site} name={client.name} returnHost={returnHost}
    canWrite={scopes.includes("oma:write")} />;
}

export default function ConnectPage({ searchParams }: { searchParams: Query }) {
  return (
    <EntryCard>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <ConnectRequest searchParams={searchParams} />
      </Suspense>
    </EntryCard>
  );
}
