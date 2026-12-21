/**
 * Home's chat, across the screen beside the page's column: the team lead's thread from onboarding, with the chat
 * going on under it (on the chat a link names, as those OMA sends to messaging channels do). Someone who skipped
 * setup has no thread, only the chat.
 */

import { Suspense } from "react";

import { readHome } from "@/app/(console)/(workspace)/home/home-read";
import { HomeView } from "@/app/(console)/(workspace)/home/home-view";
import { requireUser } from "@/lib/dal";

import { Conversation, type ConversationParams } from "../conversation";
import "@/components/native-preview.css";
import "@/components/publication-editor.css";
import "@/app/(console)/(workspace)/home/home.css";
import { ChatSkeleton } from "@/components/skeleton-parts";

async function HomeChat({ searchParams }: { searchParams: ConversationParams }) {
  const user = await requireUser();
  const home = await readHome(user.id);
  // Someone without a confirmed plan is sent to onboarding by the page itself.
  if (home.mode === "onboarding") return null;
  if (home.mode === "session") {
    return <HomeView session={home.session} error={home.error} chat={<Conversation searchParams={searchParams} />} />;
  }
  return <Conversation searchParams={searchParams} />;
}

export default function HomeConversation({ searchParams }: { searchParams: ConversationParams }) {
  return <Suspense fallback={<ChatSkeleton />}><HomeChat searchParams={searchParams} /></Suspense>;
}
