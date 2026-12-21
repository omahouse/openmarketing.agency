/**
 * A campaign's Assets tab: everything its agents made, shown the way it will look. The types down the side keep
 * their counts, empty ones too, so the owner sees what the campaign hasn't made yet; each card opens the asset's page.
 */

"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { LocalDate } from "@/components/local-time";
import { assetTypes, tabLabels, typeLabels, type AssetType, type LibraryAsset } from "@/lib/asset-library";
import { previewPath } from "@/lib/console-links";

import { AssetThumb, seconds } from "@/app/(console)/(workspace)/previews/asset-parts";

type Filter = AssetType | "all";

const newest = (a: LibraryAsset, b: LibraryAsset) => (seconds(b.createdAt) ?? 0) - (seconds(a.createdAt) ?? 0);
const isFilter = (value: string | null): value is Filter => value === "all" || assetTypes.some((type) => type === value);
const things = (count: number) => (count === 1 ? "1 thing" : `${count} things`);

function AssetCard({ asset }: { asset: LibraryAsset }) {
  const made = seconds(asset.createdAt);
  return (
    <li>
      <Link href={previewPath(asset.campaign, asset.name)} className="cas-card">
        <span className="cas-pic" data-type={asset.type}>
          <AssetThumb asset={asset} />
          <span className="cas-type">{asset.kind ?? typeLabels[asset.type]}</span>
        </span>
        <span className="cas-body">
          <strong>{asset.title}</strong>
          <span className="cas-row">
            {asset.status && <span className="cas-status" data-tone={asset.status.tone}>{asset.status.text}</span>}
            {made !== undefined && <span className="cas-date"><LocalDate at={made} /></span>}
          </span>
        </span>
      </Link>
    </li>
  );
}

export function CampaignAssets({ assets, error }: { assets: LibraryAsset[]; error?: string }) {
  // The open type lives in the link, so Back and a shared link keep it.
  const asked = useSearchParams().get("type");
  const [open, setOpen] = useState<Filter>(isFilter(asked) ? asked : "all");
  const sorted = [...assets].sort(newest);
  const shown = open === "all" ? sorted : sorted.filter(({ type }) => type === open);

  function choose(next: Filter) {
    setOpen(next);
    const query = new URLSearchParams(window.location.search);
    if (next === "all") query.delete("type");
    else query.set("type", next);
    window.history.replaceState(null, "", `${window.location.pathname}?${query}`);
  }

  return (
    <section className="cas" aria-labelledby="cas-h">
      <header className="cas-head">
        <h2 id="cas-h">Assets</h2>
        <p>Everything your agents made, shown the way it will look. Your own logos and files live in <Link href="/brand">Brand</Link>.</p>
      </header>
      {error ? <p role="alert" className="cmp-problem">{error}</p> : (
        <div className="cas-library">
          <nav className="cas-types" aria-label="Asset types">
            {(["all", ...assetTypes] as Filter[]).map((type) => (
              <button key={type} type="button" className="cas-type-item" aria-pressed={open === type} onClick={() => choose(type)}>
                {type === "all" ? "All" : tabLabels[type]} ({type === "all" ? assets.length : assets.filter((asset) => asset.type === type).length})
              </button>
            ))}
          </nav>
          <div className="cas-pane">
            <div className="cas-pane-head">
              <h3>{open === "all" ? "All assets" : tabLabels[open]}</h3>
              <p>
                {!assets.length ? "Nothing yet. What the agents make for this campaign shows here, newest first."
                  : open === "all" ? `${things(assets.length)} the agents made for this campaign, newest first.`
                    : shown.length ? `${shown.length} ${(shown.length === 1 ? typeLabels : tabLabels)[open].toLowerCase()}, newest first.` : "Nothing here yet."}
              </p>
            </div>
            {shown.length > 0 && <ul className="cas-grid">{shown.map((asset) => <AssetCard key={asset.name} asset={asset} />)}</ul>}
          </div>
        </div>
      )}
    </section>
  );
}
