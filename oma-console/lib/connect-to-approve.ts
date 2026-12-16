/** A draft OMA posts through a platform connection that isn't there yet: approval waits until the owner connects it. */

import { platformName } from "./publication-labels";

export type ConnectWait = { platform: string; needsConnection?: { platform: string; connect: "composio" | "own_app" } };

/** The locked button's words and where it leads, or null when nothing waits for a connection. */
export function connectToApprove(item: ConnectWait, campaignId: string) {
  const need = item.needsConnection;
  if (!need) return null;
  const name = platformName(need.platform);
  return {
    label: `Connect ${name} to approve`,
    why: need.connect === "own_app"
      ? `${name} isn’t connected. Add your ${name} app in Tools, then approve and OMA posts it.`
      : `${name} isn’t connected. Sign in to ${name} in Tools, then approve and OMA posts it.`,
    href: `/campaigns/${encodeURIComponent(campaignId)}?view=tools`,
  };
}
