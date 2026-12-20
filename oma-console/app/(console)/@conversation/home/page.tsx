/**
 * Home's chat, across the screen beside the page's column: the team lead's thread from onboarding, with the chat
 * going on under it (on the chat a link names, as those OMA sends to messaging channels do). Someone who skipped
 * setup has no thread, only the chat.
 */

import { Suspense } from "react";

import { closeTip, saveGroundRules } from "@/app/actions/home";
import { changeCampaignRunAction, updateCampaignPublicationAction } from "@/app/actions/workspace";
import { readHome } from "@/app/(console)/(workspace)/home/home-read";
import { HomeView } from "@/app/(console)/(workspace)/home/home-view";
import { Loading } from "@/components/ui";
import { requireUser } from "@/lib/dal";

import { Conversation, type ConversationParams } from "../conversation";
import "@/components/chat-blocks.css";
import "@/components/native-preview.css";
import "@/components/publication-editor.css";
import "@/app/(console)/(workspace)/home/home.css";

const actions = {
  saveRules: saveGroundRules, closeTip, changeRun: changeCampaignRunAction, updatePublication: updateCampaignPublicationAction,
};

async function HomeChat({ searchParams }: { searchParams: ConversationParams }) {
  const user = await requireUser();
  const home = await readHome(user.id);
  // Someone without a confirmed plan is sent to onboarding by the page itself.
  if (home.mode === "onboarding") return null;
  if (home.mode === "session") {
    return <HomeView session={home.session} error={home.error} actions={actions} chat={<Conversation searchParams={searchParams} />} />;
  }
  return <Conversation searchParams={searchParams} />;
}

export default function HomeConversation({ searchParams }: { searchParams: ConversationParams }) {
  return <Suspense fallback={<Loading label="Loading chat…" />}><HomeChat searchParams={searchParams} /></Suspense>;
}
