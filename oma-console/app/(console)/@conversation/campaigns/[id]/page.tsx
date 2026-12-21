/** A campaign's own chat, beside its page: what the person asks here goes to the campaign's agents. */

import { Conversation, type ConversationParams } from "@/app/(console)/@conversation/conversation";

export default function CampaignConversationPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: ConversationParams;
}) {
  return <Conversation searchParams={searchParams} campaignParams={params} />;
}
