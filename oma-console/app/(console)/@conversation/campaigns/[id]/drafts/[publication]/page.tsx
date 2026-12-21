/** Beside a draft's editor: the campaign's chat, open on the draft's own thread, so what the reviewer asks reaches its agents. */

import { Conversation, type ConversationParams } from "@/app/(console)/@conversation/conversation";
import { draftThreadId } from "@/lib/draft-chat";

export default function DraftConversationPage({ params, searchParams }: {
  params: Promise<{ id: string; publication: string }>;
  searchParams: ConversationParams;
}) {
  return <Conversation searchParams={searchParams} campaignParams={params}
    thread={params.then(({ publication }) => draftThreadId(publication))} />;
}
