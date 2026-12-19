/** The chat page's left column: the campaign that did the most this week, then each campaign's state right now. */

"use client";

import Link from "next/link";

import { CrewAvatar } from "@/components/design-system";
import { LocalWhen } from "@/components/local-time";
import { OmaIcon } from "@/components/oma-icons";
import type { CampaignLine } from "@/lib/chat-overview";
import "./chat-campaigns.css";

const states = { needs: "Needs you", working: "Working", scheduled: "Scheduled" } as const;

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
/** "today, 10:00", "Tue, 10:00", or the date further out. */
function when(at: Date, now: Date) {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
  const day = days === 0 ? "today" : days === 1 ? "tomorrow" : days < 7 ? weekday.format(at)
    : at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${day}, ${clock.format(at)}`;
}

function Faces({ team }: { team: string[] }) {
  if (!team.length) return null;
  const shown = team.slice(0, 3);
  return <span className="chat-camp-faces" role="img" aria-label={team.join(", ")}>
    {shown.map((role, index) => <CrewAvatar key={`${role}-${index}`} role={role} size={22} title="" />)}
    {team.length > shown.length && <span className="chat-camp-more">+{team.length - shown.length}</span>}
  </span>;
}

export function ChatCampaigns({ lines, top }: { lines: CampaignLine[]; top?: CampaignLine }) {
  if (!lines.length) return null;
  const live = lines.some(({ state }) => state === "working");
  return <div className="chat-camps">
    {top && <section className="chat-camp-top" aria-labelledby="chat-camp-top">
      <p className="chat-camp-eyebrow"><OmaIcon name="activity" width={14} height={14} />Most active this week</p>
      <h2 id="chat-camp-top"><Link href={`/campaigns/${top.id}`}>{top.name}</Link></h2>
      <div className="chat-camp-meta">
        <span className="chat-camp-word" data-tint={top.tone}>{top.word}</span>
        <Faces team={top.team} />
      </div>
      <ul className="chat-camp-stats" aria-label="This week">
        <li title="Posts sent this week"><OmaIcon name="sent" width={15} height={15} /><span className="sr-only">Sent</span>{top.week.sent}</li>
        <li title="Drafts made this week"><OmaIcon name="fileEdit" width={15} height={15} /><span className="sr-only">Drafts</span>{top.week.drafts}</li>
        <li title="Replies sent this week"><OmaIcon name="message" width={15} height={15} /><span className="sr-only">Replies</span>{top.week.replies}</li>
      </ul>
    </section>}
    <section className="chat-camp-list" aria-labelledby="chat-camp-list">
      <header>
        <h2 id="chat-camp-list">Your campaigns</h2>
        {live && <span className="chat-camp-live"><span aria-hidden="true" />Live</span>}
      </header>
      <ul>
        {lines.map((line) => <li key={line.id}>
          <Link href={`/campaigns/${line.id}`}>
            <span className="chat-camp-row">
              <strong>{line.name}</strong>
              {line.state && <span className="chat-camp-state" data-state={line.state}><span aria-hidden="true" />{states[line.state]}</span>}
            </span>
            {line.line && <span className="chat-camp-doing">{line.line}</span>}
            {line.next && <span className="chat-camp-doing">{line.next.what} goes live <LocalWhen at={new Date(line.next.at)} words={when} /></span>}
          </Link>
        </li>)}
      </ul>
    </section>
  </div>;
}
