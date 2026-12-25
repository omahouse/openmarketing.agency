/**
 * "You post" publications: the owner posts them from their own account and taps "I posted it"; OMA never posts them.
 * Every screen that shows one says the same few things, from here, so none of them says it "goes out" on its own.
 */

import { platformName } from "./publication-labels";

type Delivered = { delivery?: "oma" | "person" | null; status: string };

/** The owner posts this one from their own account. */
export const personPosts = (item: { delivery?: "oma" | "person" | null } | null | undefined) => item?.delivery === "person";

/** Approved, and the owner posts it from their own account: it waits for their "I posted it" (OMA never posts it). */
export const readyToPost = (item: Delivered) => personPosts(item) && item.status === "approved";

/** Before approval, beside the draft. */
export const youPostNote = "You post this one from your own account once you approve it. OMA doesn’t post it.";

/** `connect` is how the platform gets connected: a sign-in, the owner's own developer app, or only the hosting service (`host`). */
type Why = { platform: string; kind?: string; personReason?: "platform" | "not_connected"; connect?: "composio" | "own_app" | "host" };

/** A change to the owner's own profile: they make it, so its button says so. */
export const profileChange = (item: { kind?: string }) => item.kind === "profile-update";

/** The approve button of a draft the owner acts on themselves. */
export const approveWord = (item: { kind?: string }) => profileChange(item) ? "I’ll update it" : "Approve";

/** Before approval: why the owner posts this one, so it never reads as OMA being careful. */
export function youPostWhy(item: Why) {
  const name = platformName(item.platform);
  if (profileChange(item)) return `${name} doesn’t let apps change a profile, so you make this change. OMA checks it afterwards.`;
  if (item.personReason === "platform") return `${name} doesn’t let apps post this, so you post it from your own account once you approve it.`;
  if (item.personReason === "not_connected" && item.connect === "host") return `${name} isn’t connected yet, so you post this one for now.`;
  if (item.personReason === "not_connected") return item.connect === "own_app"
    ? `${name} isn’t connected yet, so you post this one for now. Add your ${name} app in Tools and OMA posts it.`
    : `${name} isn’t connected yet, so you post this one for now. Connect ${name} and OMA posts it.`;
  return youPostNote;
}

/** Where the owner connects the platform, when connecting it lets OMA post. */
export const youPostConnectHref = (item: Why, campaignId: string) =>
  item.personReason === "not_connected" && item.connect !== "host" ? `/campaigns/${encodeURIComponent(campaignId)}?view=tools` : "";

/** Once approved. */
export const youPostApproved = "Approved. Post it from your account, then tap “I posted it”.";

/** Once the owner said they posted it: "You posted it on Reddit." */
export const youPosted = (where?: string) => where ? `You posted it on ${where}.` : "You posted it.";

/** A short status for lists and pills, where "Approved" or "Scheduled" would suggest OMA sends it. */
export function youPostStatus(status: string) {
  if (status === "approved") return "You post it";
  if (status === "published") return "You posted it";
  return "";
}
