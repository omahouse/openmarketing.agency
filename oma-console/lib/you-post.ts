/**
 * "You post" publications: the owner posts them from their own account and taps "I posted it"; OMA never posts them.
 * Every screen that shows one says the same few things, from here, so none of them says it "goes out" on its own.
 */

type Delivered = { delivery?: "oma" | "person" | null; status: string };

/** The owner posts this one from their own account. */
export const personPosts = (item: { delivery?: "oma" | "person" | null } | null | undefined) => item?.delivery === "person";

/** Approved, and the owner posts it from their own account: it waits for their "I posted it" (OMA never posts it). */
export const readyToPost = (item: Delivered) => personPosts(item) && item.status === "approved";

/** Before approval, beside the draft. */
export const youPostNote = "You post this one from your own account once you approve it. OMA doesn’t post it.";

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
