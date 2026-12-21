/**
 * "Suggested for this campaign" on the Setup tab: the tools the campaign's monitoring plan says it can't measure
 * without ("Needs Google Analytics"), found in the tool catalog, each with what it would let OMA measure. Nothing is
 * added until the person adds it from the row's menu.
 */

"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import { updateCampaignToolAction } from "@/app/actions/workspace";
import { MoreMenu } from "@/components/more-menu";
import { suggestedFromGaps } from "@/lib/suggested-tools";
import type { MonitoringPlanView } from "@/lib/server/campaign-monitoring";
import type { CatalogSearch, CatalogTool } from "@/lib/server/agent-workspace";

const list = new Intl.ListFormat("en-GB", { type: "conjunction" });
const lowerFirst = (text: string) => text ? text[0].toLowerCase() + text.slice(1) : text;

type Suggestion = { tool: CatalogTool; measures: string[] };

export function SuggestedTools({ campaignId, revision, added, disabled, onAdded }: {
  campaignId: string;
  revision?: string;
  /** The names of the tools the campaign has already. */
  added: string[];
  disabled: boolean;
  onAdded: () => void;
}) {
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState<string>();
  const saving = useRef(false);
  const addedKey = added.map((name) => name.toLowerCase()).sort().join("|");

  useEffect(() => {
    const controller = new AbortController();
    const has = new Set(addedKey.split("|"));
    (async () => {
      try {
        const response = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/monitoring`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const view = await response.json() as MonitoringPlanView;
        const wanted = suggestedFromGaps(view.plan?.gaps ?? [], (name) => has.has(name.toLowerCase()));
        const found = await Promise.all(wanted.map(async ({ name, measures }) => {
          const search = await fetch(`/api/campaign-integrations?${new URLSearchParams({ q: name })}`, { signal: controller.signal });
          if (!search.ok) return null;
          const { results } = await search.json() as CatalogSearch;
          const tool = results.find((result) => result.name.toLowerCase() === name.toLowerCase() && result.connectable);
          return tool && !has.has(tool.name.toLowerCase()) ? { tool, measures } : null;
        }));
        if (!controller.signal.aborted) setSuggestions(found.filter((item): item is Suggestion => item !== null));
      } catch {
        // Suggestions are extra: without them the card shows the campaign's own tools only.
      }
    })();
    return () => controller.abort();
  }, [campaignId, addedKey]);

  async function add(tool: CatalogTool) {
    if (!revision || saving.current) return;
    saving.current = true;
    setPending(tool.id);
    setError(undefined);
    try {
      const result = await updateCampaignToolAction(campaignId, tool.id, "add", revision);
      if (result.staged) onAdded();
      else setError(result.error ?? `Couldn’t add ${tool.name}. Try again.`);
    } catch {
      setError(`Couldn’t add ${tool.name}. Try again.`);
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  }

  if (!suggestions.length) return null;
  return (
    <div className="set-suggested">
      <h3 className="set-overline">Suggested for this campaign</h3>
      <ul className="set-list">
        {suggestions.map(({ tool, measures }) => (
          <li key={tool.id} className="set-tool" data-state="suggested">
            <div className="set-row">
              <span className="set-logo">
                {/* eslint-disable-next-line @next/next/no-img-element -- Composio hosts toolkit logos on its own CDN. */}
                {tool.logo ? <img src={tool.logo} alt="" width={22} height={22} loading="lazy" referrerPolicy="no-referrer" />
                  : <span className="set-letter" aria-hidden="true">{tool.name.slice(0, 1)}</span>}
              </span>
              <span className="set-text">
                <strong>{tool.name}</strong>
                <span>So OMA can measure {lowerFirst(list.format(measures.map(lowerFirst)))}.</span>
              </span>
              <span className="set-actions">
                {pending === tool.id && <span className="ds-ring" style={{ "--ring-size": "14px" } as CSSProperties} role="status" aria-label={`Adding ${tool.name}`} />}
                <MoreMenu label={`More for ${tool.name}`} disabled={disabled || !revision || Boolean(pending)} items={[
                  { label: `Add ${tool.name} to this campaign`, onSelect: () => void add(tool) },
                ]} />
              </span>
            </div>
          </li>
        ))}
      </ul>
      {error && <p className="ds-problem" role="alert">{error}</p>}
    </div>
  );
}
