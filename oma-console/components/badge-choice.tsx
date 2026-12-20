/**
 * The owner's choice for directories that list a product for free only while their badge is on its site. The connect
 * step asks it once, before the first start; the campaign's Publishing settings change it later.
 */

"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { BadgeCheck, Check } from "lucide-react";

import type { saveBadgeChoiceAction } from "@/app/actions/workspace";
import { Cushion } from "@/components/design-system";
import type { BadgeHandling, CampaignMode } from "@/lib/server/agent-workspace";

export const badgeQuestion = "Some free directories list your product only while their badge is on your site.";

export const badgeChoices: Record<BadgeHandling, { label: string; description: string }> = {
  github: { label: "OMA adds them", description: "OMA adds the badges with one pull request to your site’s code on GitHub. You approve and merge it." },
  owner: { label: "I add them", description: "Each listing’s approval card shows its badge code with a Copy button. You add it to your site." },
  skip: { label: "Leave them out", description: "OMA lists only on directories that need no badge." },
};

export const badgeOrder: BadgeHandling[] = ["github", "owner", "skip"];

/** The choices as radio buttons, for a form that saves them as `badges`. */
export function BadgeOptions({ value, onChange, disabled }: {
  value: BadgeHandling | null; onChange: (value: BadgeHandling) => void; disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="badge-options" disabled={disabled}>
      <legend className="sr-only">How badges go</legend>
      {badgeOrder.map((choice) => (
        <label key={choice} className="badge-option">
          <input type="radio" name="badges" value={choice} checked={value === choice} onChange={() => onChange(choice)}
            id={`${name}-${choice}`} />
          <span>
            <strong>{badgeChoices[choice].label}</strong>
            <span>{badgeChoices[choice].description}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The card on the connect step, beside the tools. Choosing GitHub adds it to the tools to connect. */
export function BadgeChoiceCard({ campaignId, revision, mode, chosen, save, onSaved }: {
  campaignId: string;
  revision?: string;
  mode: CampaignMode;
  chosen: BadgeHandling | null;
  save: typeof saveBadgeChoiceAction;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<BadgeHandling | null>(chosen);
  const [result, action, pending] = useActionState(save.bind(null, campaignId), {});
  useEffect(() => { if (result.saved && !result.error) onSaved(); }, [result, onSaved]);
  return (
    <article className="cnx-card" data-on={chosen ? true : undefined}>
      <span className="cnx-tile">
        <span className="cnx-ring" data-tint="mint"><span className="cnx-ball"><BadgeCheck size={30} strokeWidth={2.2} aria-hidden="true" /></span></span>
        {chosen && <span className="cnx-tick ds-pop" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>}
      </span>
      <strong className="cnx-name">Directory badges</strong>
      <p className="cnx-caption">{chosen ? badgeChoices[chosen].description : badgeQuestion}</p>
      {chosen ? (
        <span className="cnx-done ds-cushion" data-tone="white"><Check size={14} strokeWidth={3} aria-hidden="true" />
          {badgeChoices[chosen].label}</span>
      ) : (
        <form action={action} className="badge-form">
          <input type="hidden" name="revision" value={revision ?? ""} />
          <input type="hidden" name="mode" value={mode} />
          <BadgeOptions value={value} onChange={setValue} disabled={pending} />
          <Cushion type="submit" tone="navy" className="cnx-go" disabled={pending || !value || !revision}>
            {pending ? "Saving…" : "Save"}
          </Cushion>
          {result.error && !pending && <p className="cnx-card-problem" role="alert">{result.error}</p>}
        </form>
      )}
    </article>
  );
}
