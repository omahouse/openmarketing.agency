/**
 * What the chat page's left column says about the campaigns: each one's state right now (it needs the owner, it is
 * working, or something is set to go out), the line under it, and the campaign that did the most in the last seven
 * days. Built only from the campaign's board and its saved publications; a campaign with nothing to say shows no
 * state, and no campaign is "most active" without work to show for it.
 */

import { campaignWord } from "@/app/onboarding/campaign-look";
import { campaignTone } from "@/lib/campaign-tone";
import type { HarborTone } from "@/components/design-system";

export type OverviewTask = { title: string; status: string };
export type OverviewPublication = {
  campaignId: string; status: string; kind: string; platform: string; at: string | null; deliveryState?: string;
};
export type OverviewCampaign = {
  id: string; name: string; description?: string; running: boolean;
  /** The crew's faces by role, the lead first. */
  team: string[];
  /** The board's cards; null when the board couldn't be read. */
  tasks: OverviewTask[] | null;
};

export type CampaignState = "needs" | "working" | "scheduled";
export type CampaignLine = {
  id: string; name: string; word: string; tone: HarborTone; team: string[];
  state?: CampaignState;
  /** What it is doing, such as "3 drafts need your OK" or the running card's title. */
  line?: string;
  /** With "scheduled": what goes out, and when (ISO). */
  next?: { what: string; at: string };
  /** Over the last seven days: posts sent, drafts made, replies sent. */
  week: { sent: number; drafts: number; replies: number };
};

const week = 7 * 24 * 60 * 60 * 1000;
const kinds: Record<string, string> = {
  post: "post", reply: "Reply", "directory-listing": "Listing", "product-launch": "Launch", "pull-request": "Change",
  "profile-update": "Profile change",
};
const platforms: Record<string, string> = {
  linkedin: "LinkedIn", x: "X", twitter: "X", instagram: "Instagram", facebook: "Facebook", reddit: "Reddit", tiktok: "TikTok",
  youtube: "YouTube", threads: "Threads", bluesky: "Bluesky", wordpress: "WordPress", ghost: "Ghost", webflow: "Webflow",
};

/** "LinkedIn post", "Reply", "Listing": what a publication is, as the list names it. */
export function publicationLabel({ kind, platform }: Pick<OverviewPublication, "kind" | "platform">) {
  if (kind !== "post") return kinds[kind] ?? "Post";
  const where = platforms[platform.toLowerCase()];
  return where ? `${where} post` : "Post";
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function campaignLines(campaigns: OverviewCampaign[], publications: OverviewPublication[], now: number): CampaignLine[] {
  return campaigns.map((campaign) => {
    const own = publications.filter(({ campaignId }) => campaignId === campaign.id);
    const at = (item: OverviewPublication) => item.at ? Date.parse(item.at) : NaN;
    const thisWeek = own.filter((item) => at(item) >= now - week && at(item) <= now);
    const sent = thisWeek.filter(({ status }) => status === "published");
    const waiting = own.filter(({ status }) => status === "pending_approval").length;
    const blockedDeliveries = own.filter(({ deliveryState }) => deliveryState === "blocked").length;
    const blocked = campaign.tasks?.filter(({ status }) => status === "blocked") ?? [];
    const running = campaign.tasks?.filter(({ status }) => status === "running") ?? [];
    const next = own.filter((item) => (item.status === "approved" || item.status === "publishing") && at(item) > now)
      .sort((a, b) => at(a) - at(b))[0];
    const word = campaignWord(campaign.name, campaign.description);
    const base = {
      id: campaign.id, name: campaign.name, word, tone: campaignTone(campaign), team: campaign.team,
      week: {
        sent: sent.filter(({ kind }) => kind !== "reply").length,
        replies: sent.filter(({ kind }) => kind === "reply").length,
        drafts: thisWeek.filter(({ status }) => status === "draft" || status === "pending_approval").length,
      },
    };
    if (waiting || blocked.length || blockedDeliveries) {
      const line = waiting ? `${plural(waiting, "draft needs", "drafts need")} your OK`
        : blocked.length ? blocked[0].title : `${plural(blockedDeliveries, "post is", "posts are")} stuck`;
      return { ...base, state: "needs" as const, line };
    }
    if (campaign.running && running.length) return { ...base, state: "working" as const, line: running[0].title };
    if (next?.at) return { ...base, state: "scheduled" as const, next: { what: publicationLabel(next), at: next.at } };
    return base;
  });
}

/** The campaign with the most sent, drafted and replied this week; none when no campaign did anything. */
export function mostActive(lines: CampaignLine[]) {
  const score = ({ week: { sent, drafts, replies } }: CampaignLine) => sent + drafts + replies;
  const best = lines.reduce<CampaignLine | undefined>((top, line) => !top || score(line) > score(top) ? line : top, undefined);
  return best && score(best) > 0 ? best : undefined;
}
