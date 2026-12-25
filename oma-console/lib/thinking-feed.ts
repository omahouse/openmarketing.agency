/**
 * Home's "Thinking" column during the first session: everything onboarding did and is doing, one card each. What
 * runs comes first, then what waits its turn, then what is done, newest first. Every line reads the workspace's own
 * state; a card shows how long ago it started or finished only when the board recorded that.
 */

import type { HarborTone } from "@/components/design-system";
import { focusCampaign, unconnected, type FirstSessionState, type SessionCampaign } from "@/lib/first-session";
import type { StepId } from "@/lib/onboarding-progress";

export type FeedState = "running" | "waiting" | "blocked" | "done";

export type FeedCard = {
  id: string;
  title: string;
  line: string;
  state: FeedState;
  tone: HarborTone;
  /** When it started (running) or finished (done), in epoch milliseconds; null when the board has no time for it. */
  at: number | null;
};

/** Research done before the plan was confirmed, as the feed names it once done and while it runs. */
const researchCopy: Partial<Record<StepId, { title: string; done: string }>> = {
  brand: { title: "Read your website", done: "What you sell, who it’s for, and where you show up." },
  market: { title: "Researched your market", done: "Who buys, and why." },
  search: { title: "Mapped your search", done: "Your pages, what people search for, and who ranks." },
  posts: { title: "Studied your posts", done: "Your recent posts, labelled by what works." },
  playbook: { title: "Wrote your playbook", done: "Positioning, priorities, and what to run first." },
};

/** The second stage's own steps, before the campaigns' briefings. */
const setupCopy: Record<string, { running: string; done: string; line: string; tone: HarborTone }> = {
  visuals: { running: "Capturing your site", done: "Captured your site", line: "Its pages, pictures and colours.", tone: "sky" },
  "design-system": {
    running: "Building your design system", done: "Built your design system", line: "Your colours, type and parts, from your site.",
    tone: "lilac",
  },
  "playbook-refresh": {
    running: "Refreshing your playbook", done: "Refreshed your playbook", line: "With what your visuals say about you.", tone: "peach",
  },
};

const order: Record<FeedState, number> = { running: 0, blocked: 1, waiting: 2, done: 3 };

function list(names: string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A campaign's card once its briefing is done: being set up, then ready (with what it still needs), then running. */
function campaignLine(campaign: SessionCampaign): { state: FeedState; line: string } {
  if (campaign.state === "setting-up") return { state: "running", line: "Setting up its agents." };
  if (campaign.state === "running" || campaign.state === "stopping") return { state: "done", line: "Running." };
  const missing = unconnected(campaign).map(({ name }) => name);
  return { state: "done", line: missing.length ? `Ready. Connect ${list(missing)} to start it.` : "Ready to start." };
}

export function thinkingFeed(session: FirstSessionState): FeedCard[] {
  // Oldest first, as it happened; sorted at the end.
  const cards: FeedCard[] = [];
  for (const step of session.research ?? []) {
    const copy = researchCopy[step.id];
    if (!copy) continue;
    cards.push({
      id: `research:${step.id}`, title: copy.title, state: step.state,
      line: step.state === "done" ? copy.done : step.state === "waiting" ? "Up next." : `${step.now}.`,
      tone: "mint", at: step.state === "done" ? step.completedAt : step.startedAt,
    });
  }
  if (session.confirmed && session.campaigns.length) {
    const count = session.campaigns.length;
    const first = focusCampaign(session.campaigns);
    cards.push({
      id: "plan", title: "Plan confirmed", state: "done", tone: "mint", at: null,
      line: first && session.ideas?.length ? `Starting with ${first.name}.`
        : `${count} ${count === 1 ? "campaign" : "campaigns"}${first && count > 1 ? `, starting with ${first.name}` : ""}.`,
    });
  }
  const briefed = new Set<string>();
  for (const step of session.setup.steps) {
    const campaign = step.campaignId ? session.campaigns.find(({ id }) => id === step.campaignId) : undefined;
    if (campaign) briefed.add(campaign.id);
    const copy = setupCopy[step.key];
    const tone = campaign?.tone ?? copy?.tone ?? "beige";
    const title = campaign?.name ?? (copy ? (step.state === "done" ? copy.done : copy.running) : step.label);
    if (step.state === "blocked") {
      cards.push({ id: step.key, title, state: "blocked", tone, at: step.startedAt ?? null,
        line: session.setup.problem || "This step stopped and needs a look." });
    } else if (step.state === "waiting") {
      cards.push({ id: step.key, title, state: "waiting", tone, at: null, line: "Waits for its turn." });
    } else if (step.state === "running") {
      cards.push({ id: step.key, title, state: "running", tone, at: step.startedAt ?? null,
        line: campaign ? "Briefing its agents on your brand." : copy?.line ?? "" });
    } else if (campaign) {
      // Briefed: the campaign's own state says the rest. While it is installed, the time counts from the briefing's end.
      const { state, line } = campaignLine(campaign);
      cards.push({ id: step.key, title, state, tone, at: step.completedAt ?? null, line });
    } else {
      cards.push({ id: step.key, title, state: "done", tone: "mint", at: step.completedAt ?? null, line: copy?.line ?? "" });
    }
  }
  // A plan set up before the board briefed each campaign still shows its campaigns.
  for (const campaign of session.campaigns) {
    if (briefed.has(campaign.id)) continue;
    const { state, line } = campaignLine(campaign);
    cards.push({ id: `campaign:${campaign.id}`, title: campaign.name, state, line, tone: campaign.tone ?? "beige", at: null });
  }
  const position = new Map(cards.map(({ id }, index) => [id, index]));
  const place = (card: FeedCard) => position.get(card.id) ?? 0;
  return cards.sort((a, b) => order[a.state] - order[b.state]
    // Running and done: newest first. Waiting: in the board's order, the next one first.
    || (a.state === "waiting" ? place(a) - place(b) : place(b) - place(a)));
}

/** The feed's header: "Thinking" while anything runs, with how long it has run; else where it stands. */
export function feedHeading(cards: FeedCard[], now: number | null) {
  const running = cards.filter(({ state }) => state === "running");
  if (running.length) {
    const starts = running.flatMap(({ at }) => at ?? []);
    const since = starts.length && now !== null ? Math.max(0, now - Math.min(...starts)) : null;
    return { label: since === null ? "Thinking" : `Thinking · ${clock(since)}`, state: "running" as const };
  }
  if (cards.some(({ state }) => state === "blocked")) return { label: "Needs a look", state: "blocked" as const };
  if (cards.some(({ state }) => state === "waiting")) return { label: "Waiting", state: "waiting" as const };
  return { label: "All set up", state: "done" as const };
}

/** 1:12, or 1:02:05 past an hour. */
export function clock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const two = (value: number) => String(value).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** How long ago, as the feed's cards say it: now, 20s, 4m, 2h, 3d. */
export function ago(at: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 10) return "now";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86_400)}d`;
}
