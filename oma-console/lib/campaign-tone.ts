/**
 * One colour per campaign, everywhere it appears (its card's band, its page, its progress bar), so campaigns can be
 * told apart without reading. Known kinds keep their own colour (SEO green, AEO sky, Social yellow, ABM peach, and the
 * onboarding plan's others); any other campaign gets a colour from its id, so it never changes with the list's order.
 */

import { campaignWord, campaignWordTone } from "@/app/onboarding/campaign-look";
import type { HarborTone } from "@/components/design-system";

/** For a kind the console doesn't know: the colours besides SEO's, AEO's, Social's and ABM's, so it never reads as one. */
const spare: HarborTone[] = ["lilac", "coral", "pink", "beige"];

export function campaignTone(campaign: { id: string; name: string; description?: string }): HarborTone {
  return campaignWordTone(campaignWord(campaign.name, campaign.description)) ?? spare[hash(campaign.id) % spare.length];
}

/** FNV-1a over the id: the same campaign always lands on the same colour. */
function hash(text: string) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}
