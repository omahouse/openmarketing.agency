/** Agents as faces: one face, or an overlapping stack of a team with its lead first. */

import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

import { agents, type AgentName } from "./art";

// The mascot each kind of agent takes. The lead is always the blob; anything unknown takes a steady pick of the rest.
const agentKinds: [RegExp, AgentName][] = [
  [/lead|orchestrat|coordinat|manager of/i, "blob"],
  [/research|scout|analy|insight|monitor|listen/i, "stone"],
  [/writ|copy|content|editor|blog|pitch/i, "cloud"],
  [/publish|schedul|distribut|send/i, "ball"],
  // Whole words, so a "researcher" is not mistaken for search work.
  [/seo|\bsearch|\bgeo\b|technical|audit|optimi[sz]/i, "clover"],
  [/outreach|\bpr\b|partner|link|social|community|video|film|design|creative|visual|\bart\b/i, "flower"],
];
const agentOrder = Object.keys(agents) as AgentName[];
const kindOf = (role: string) => {
  const last = role.trim().split(/[\s_-]+/).at(-1) ?? role;
  return (agentKinds.find(([pattern]) => pattern.test(last)) ?? agentKinds.find(([pattern]) => pattern.test(role)))?.[1];
};

/**
 * The mascot for an agent role, such as "SEO specialist", the same one a campaign's Agents page gives it. A role is
 * judged by its last word first, so an "outreach researcher" is a researcher. Unknown roles always get the same one.
 */
export function crewFace(role: string): AgentName {
  const known = kindOf(role);
  if (known) return known;
  const hash = [...role].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);
  return agentOrder[hash % agentOrder.length];
}

const acronyms = /\b(seo|geo|pr|ai|ux|ui|cms|crm)\b/gi;

/** "Seo specialist" → "SEO specialist". */
export function roleLabel(role: string) {
  return role.replace(acronyms, (word) => word.toUpperCase());
}

/** An agent as its mascot in a round grey well, as Settings and a campaign's Agents page draw it. */
export function CrewAvatar({ role, size = 30, className, title }: { role: string; size?: number; className?: string; title?: string }) {
  const face = agents[crewFace(role)];
  return (
    <span className={cn("ds-avatar", className)} title={title ?? roleLabel(role)}
      style={{ "--avatar-size": `${size}px` } as CSSProperties}>
      {/* Small decorative pictures from public/; next/image would add nothing here. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={face.src ?? undefined} alt="" />
    </span>
  );
}

/** An agent's mascot standing on its own, without the well. */
export function CrewFigure({ role, height, className }: { role: string; height: number; className?: string }) {
  // A decorative picture from public/; next/image would add nothing here.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={cn("ds-figure", className)} src={agents[crewFace(role)].src ?? undefined} alt="" style={{ height }} />;
}

/** A team as overlapping faces. Pass roles with the lead first. */
export function CrewStack({ roles, size = 30, label }: { roles: string[]; size?: number; label?: string }) {
  return (
    <span className="ds-crew" style={{ "--avatar-size": `${size}px` } as CSSProperties}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {roles.map((role, index) => <CrewAvatar key={`${role}-${index}`} role={role} size={size} />)}
    </span>
  );
}

/**
 * A campaign's agents as mascots, the lead first, no two alike. A role is judged by its last word first, so an
 * "outreach researcher" is a researcher and a "pitch writer" a writer, then by the whole of it.
 */
export function teamAgents(team: { role: string; lead: boolean }[]): AgentName[] {
  const taken = new Set<AgentName>();
  return team.map(({ role, lead }) => {
    const kind = lead ? "blob" : kindOf(role);
    const name = kind && !taken.has(kind) ? kind : agentOrder.find((other) => !taken.has(other)) ?? agentOrder[0];
    taken.add(name);
    return name;
  });
}

/** A campaign's agents side by side as the design's bare mascots, each titled with its role. */
export function AgentTeam({ team, size = 22, label }: { team: { role: string; lead: boolean }[]; size?: number; label?: string }) {
  const names = teamAgents(team);
  return (
    <span className="ds-agents" style={{ "--agent-size": `${size}px` } as CSSProperties}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {team.map(({ role, lead }, index) => (
        // Small decorative pictures from public/; next/image would add nothing here.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`${role}-${index}`} src={agents[names[index]].src ?? undefined} alt="" title={lead ? "Team lead" : roleLabel(role)} />
      ))}
    </span>
  );
}
