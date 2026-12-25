/** What OMA thinks while the owner waits for a campaign's plan: its own words and what it looks at, the newest at the end. */

"use client";

import { Check, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { stepWords } from "@/components/chat-progress";
import type { CampaignThinking } from "@/lib/server/onboarding-progress";
import { clock } from "@/lib/thinking-feed";
import { addThoughts, noThoughts, writeOn, written, type Thought } from "@/lib/thinking-stream";

const lookEvery = 2500;
const writeEvery = 40;

/** A step as the owner reads it, or none for one they don't need to see. The model's own bold marks are left out. */
function told({ kind, name, text }: Thought): Thought[] {
  const words = kind === "thought" ? text.replaceAll("**", "").trim() : text || stepWords(name)?.[1];
  return words ? [{ kind, name, text: words }] : [];
}

/** The thoughts as they are written out, and the run they come from. It goes on asking while `live`. */
function useThinking(campaignId: string, live: boolean) {
  const [stream, setStream] = useState(noThoughts);
  const [run, setRun] = useState<Pick<CampaignThinking, "card" | "startedAt" | "endedAt">>({ card: null, startedAt: null, endedAt: null });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let left = false;
    let first = true;
    let cursor = "";
    async function look() {
      if (!document.hidden) {
        try {
          const response = await fetch(`/api/first-campaign/thinking?${new URLSearchParams({ campaign: campaignId, ...(cursor ? { after: cursor } : {}) })}`,
            { cache: "no-store" });
          const now = response.ok ? await response.json() as CampaignThinking : undefined;
          if (left) return;
          if (now) {
            const from = first;
            setStream((before) => addThoughts(before, now.steps.flatMap(told), from));
            setRun({ card: now.card, startedAt: now.startedAt, endedAt: now.endedAt });
            cursor = now.cursor;
            first = false;
          }
        } catch {
          // The agent can't be reached for now: ask again in the next round.
        }
      }
      if (!left && (live || first)) timer = setTimeout(look, lookEvery);
    }
    void look();
    return () => { left = true; clearTimeout(timer); };
  }, [campaignId, live]);

  const writing = stream.at < stream.thoughts.length;
  useEffect(() => {
    if (!writing) return;
    // Someone who asked for less motion gets each thought whole.
    const whole = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setInterval(() => setStream((now) => whole ? { ...now, at: now.thoughts.length, chars: 0 } : writeOn(now)), writeEvery);
    return () => clearInterval(timer);
  }, [writing]);
  return { thoughts: written(stream), run };
}

/** The time, each second while `on`. */
function useNow(on: boolean) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

type Place = { top: number; following: boolean };

/** Where the list stands now. It keeps to the newest words until the owner scrolls back, and again once they are at the end. */
function standing({ scrollTop, scrollHeight, clientHeight }: HTMLElement, { top, following }: Place): Place {
  const left = scrollHeight - scrollTop - clientHeight;
  return { top: scrollTop, following: scrollTop < top - 1 ? left <= 1 : following || (scrollTop > top + 1 && left < 24) };
}

function Thoughts({ thoughts }: { thoughts: Thought[] }) {
  const box = useRef<HTMLOListElement>(null);
  const place = useRef<Place>({ top: 0, following: true });
  useLayoutEffect(() => {
    const list = box.current;
    if (!list) return;
    // Looked up here too: the browser tells of a scroll a frame later, when these words would have undone it.
    place.current = standing(list, place.current);
    if (!place.current.following) return;
    list.scrollTop = list.scrollHeight;
    place.current.top = list.scrollTop;
  }, [thoughts]);
  return (
    <ol className="fc-thoughts" ref={box} tabIndex={0} aria-label="What OMA thinks"
      onScroll={({ currentTarget }) => { place.current = standing(currentTarget, place.current); }}>
      {thoughts.map(({ kind, text }, index) => (
        <li key={index} data-kind={kind}>{kind === "tool" && <Check size={13} strokeWidth={2.4} aria-hidden="true" />}<span>{text}</span></li>
      ))}
    </ol>
  );
}

export function Thinking({ campaignId, setup }: { campaignId: string; setup: "planning" | "installing" }) {
  const planning = setup === "planning";
  const { thoughts, run: { card, startedAt, endedAt } } = useThinking(campaignId, planning);
  const now = useNow(planning && startedAt !== null);
  const until = planning ? now : endedAt === null ? undefined : endedAt * 1000;
  const took = startedAt === null || until === undefined ? undefined : clock(Math.max(0, until - startedAt * 1000));
  const doing = !planning ? "Setting up the campaign’s team" : card === "plan" ? "Writing your plan" : card ? "Looking at your brand first" : "Getting started";
  return (
    <section className="fc-thinking">
      <p className="fc-thinking-now">
        <span className="flow-spinner" aria-hidden="true" /><span role="status">{doing}…</span>
        {planning && took && <time aria-hidden="true">{took}</time>}
      </p>
      {thoughts.length > 0 && (planning ? <Thoughts thoughts={thoughts} /> : (
        <details>
          <summary><ChevronRight size={14} aria-hidden="true" />How I planned it{took && ` · ${took}`}</summary>
          <Thoughts thoughts={thoughts} />
        </details>
      ))}
    </section>
  );
}
