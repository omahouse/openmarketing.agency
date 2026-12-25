/**
 * How a campaign's Overview holds its chat: as "Ask the agents" beside what needs the reviewer, with the crew's faces,
 * a way to take the page, and a draft to talk about ("Ask for changes").
 */

"use client";

import { createContext, type ReactNode } from "react";

import type { ChatEditing } from "./ask-oma";

export type ChatAbout = {
  /** What the chip names, such as "Reply in r/selfhosted". */
  label: string;
  /** Sent ahead of the person's words, so the agents know exactly what they mean. */
  prefix: string;
  /** Changes each time it's asked for, so asking again about the same draft brings the chip back. */
  key: number;
  /** Words put in the box with it, such as what the owner typed in the calendar's "How should OMA unblock this?". */
  text?: string;
  /** Send `text` at once rather than leave it in the box. */
  send?: boolean;
};

/**
 * Steps a page leads the person through inside the chat, such as setting up their first campaign. OMA's own messages for
 * them stand in the thread, and the box carries the step's main button while nothing is typed in it.
 */
export type ChatGuide = {
  /** Each step's message, with the words the person's press stands for (`said`). `after` is how many messages they had sent. */
  thread: { key: string; after: number; said?: string; body: ReactNode }[];
  /** The step's main button. A press gets how many messages the person has sent, which places the next step below them. */
  action?: { label: string; busy?: boolean; disabled?: boolean; press: (sent: number) => void };
  placeholder?: string;
  /** Sent ahead of the person's words, so OMA knows which step they are on; the chat doesn't show it. */
  prefix: string;
  /** Another number moves the cursor to the box, such as when the person is asked to describe something. */
  focus?: number;
  /** The person sent a message, or left the empty box. */
  onSend?: () => void;
  onLeave?: () => void;
  /** What the channel offer says here, and its button when it isn't a link to Channels; without this it isn't made. */
  notify?: { words: string; go?: ReactNode };
  /** In the header beside the chat history, such as a way out of setup. */
  aside?: ReactNode;
};

export type CampaignChat = {
  guide?: ChatGuide;
  /** The campaign's agents by role label, the lead first. */
  crew: string[];
  /** The chat takes the page. */
  expanded: boolean;
  toggleExpanded: () => void;
  about?: ChatAbout;
  /** The panel's title, "Ask the agents" unless a page names it, such as "Edit with Responder" in the draft editor. */
  heading?: string;
  /** A line under the title, such as "Changes show up in the post". */
  subheading?: string;
  /**
   * What an empty chat says first, such as why the agent wrote the draft open beside it. With `from`, it is that
   * agent's own first message at the top of the thread, and it stays there.
   */
  intro?: { title: string; text: string; from?: { name: string; role: string } };
  /** Requests to start from, put in the box with one click. */
  suggestions?: string[];
  /** The box's hint while it is empty. */
  placeholder?: string;
  /** The chat can't take the page here, so it has no button for that. */
  fixed?: boolean;
  /**
   * The chat is the page's own conversation, as on Home: it goes on under what the page shows first, with no card or
   * title of its own, and only its suggestions and box stay at the bottom of the screen.
   */
  page?: boolean;
  /** Who answers, as the page names them, such as "Team lead"; "OMA" unless set. */
  agentName?: string;
  /** The face beside the title, by role, such as "lead", in place of the megaphone. */
  face?: string;
  /** The saved chats to pick from and "New chat" under the title, as the workspace chat beside each page has them. */
  history?: boolean;
  /**
   * The workspace chat beside a page, as the console's shell holds it: OMA's mark and name in a one-row header with
   * New chat, Chat history, Expand and Close, a greeting with requests to start from while it is empty, and the saved
   * chats in the panel itself. `page` names the page it sits beside ("Campaigns"), `name` whom it greets. On the chat's
   * own page (`mode: "page"`) the same chat takes the screen: a centred column, the greeting in the middle, the history
   * as a dropdown under its button. `chatsHref` is where the saved chats open instead of this page; an empty one shows none.
   */
  side?: { mode: "panel" | "page"; page?: string; name?: string; expandHref?: string; close?: () => void; chatsHref?: string };
  /** What the whole chat is about, such as the campaign whose page it sits beside, on a chip over its box. */
  scope?: string;
  /**
   * What an editor beside the chat is working on while it is open: a line over the transcript ("Editing caption · Post
   * on Instagram") and a chip over the box ("Caption") that stays after each message, its words sent ahead of the
   * person's own.
   */
  editing?: ChatEditing;
};

export const CampaignChatContext = createContext<CampaignChat | null>(null);
