/** Loads the authenticated conversation and its Hermes history for a workspace or campaign. */

import { Suspense } from "react";
import { requireUser } from "@/lib/dal";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { agentStatus } from "@/lib/server/agent-chat";
import { workspaceId } from "@/lib/server/agent-workspace";
import { loadChatHistory } from "@/lib/server/chat-history";
import { HermesChat } from "@/components/hermes-chat";
import { ChatSkeleton } from "@/components/skeleton-parts";
import { findPreview } from "@/lib/server/previews";
import { loadChannelSettings } from "@/lib/server/channels";
import { onboardingUnderway } from "@/lib/server/first-session";

/** The asset a new chat edits, from `?chat=new&asset=<campaign>/<name>/<version>`. */
async function assetContext(asset: unknown) {
  const match = typeof asset === "string" ? /^([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([1-9][0-9]{0,5})$/.exec(asset) : null;
  if (!match) return;
  const [, campaign, name, version] = match;
  const preview = await findPreview(campaign, name).catch(() => undefined);
  const shown = preview?.versions.find((item) => item.version === Number(version));
  if (!preview || !shown) return;
  return {
    label: `${shown.title} · v${version}`,
    prefix: `[Editing generated asset ${campaign}/${name} v${version}: its files are in oma/previews/${campaign}/${name}/v${version}. `
      + "Publish the change as the next version of the same asset and send me its link.]",
  };
}

export type ConversationParams = Promise<{ chat?: string | string[]; setup?: string | string[]; asset?: string | string[] }>;

type Props = {
  searchParams?: ConversationParams;
  campaignParams?: Promise<{ id: string }>;
  /** The chat to open when the address names none, such as a draft's own thread beside its editor. */
  thread?: Promise<string | undefined>;
};

export function Conversation(props: Props) {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <LoadConversation {...props} />
    </Suspense>
  );
}

async function LoadConversation({ searchParams, campaignParams, thread }: Props) {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const query = await searchParams;
  const campaignId = campaignParams ? workspaceId.safeParse((await campaignParams).id).data : undefined;
  const chat = query?.chat ?? (await thread) ?? (!campaignParams && query?.setup === "1" ? "setup" : undefined);
  const [status, history, asset, channels, onboarding] = await Promise.all([
    agentStatus("default"),
    loadChatHistory(user.id, campaignId, chat),
    chat === "new" ? assetContext(query?.asset) : undefined,
    // The workspace chat offers to set up a messaging channel for pings until one is connected.
    campaignId ? undefined : loadChannelSettings().catch(() => undefined),
    // The offer moves to catch the eye only while onboarding runs; when that can't be read, it stands still.
    campaignId ? false : onboardingUnderway(user.id).catch(() => false),
  ]);
  const notifyChannels = channels ? !Object.values(channels.connections).some((connection) => connection?.configured && !connection.disabled) : false;
  return <HermesChat key={(history.active?.id ?? "new") + (asset ? ":" + String(query?.asset) : "")} status={status}
    history={history} campaignId={campaignId} asset={history.active ? undefined : asset} notifyChannels={notifyChannels}
    onboarding={onboarding} />;
}
