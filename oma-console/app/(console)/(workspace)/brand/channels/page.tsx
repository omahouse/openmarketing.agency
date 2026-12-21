/**
 * Brand · Channels: the brand's website, the channels OMA couldn't confirm (with a way to add their address), the
 * ones it didn't find, and the launch and selling sites it looked at. "Add" hands the channel to the chat beside the
 * page, where the owner pastes the address.
 */

import { Suspense } from "react";
import { ArrowRight, ArrowUpRight, Globe } from "lucide-react";

import { ChannelMark } from "@/components/design-system";
import { BrandSkeleton } from "../brand-skeleton";
import { brandWebsite } from "@/lib/brand-profile";
import { platformName } from "@/lib/onboarding-findings";
import type { SavedBrand } from "@/lib/server/agent-workspace";
import { BrandFrame, BrandMissing, CardHead, loadBrandPage } from "../brand-page";
import { AskToAdd } from "../brand-scope";
import "../brand.css";

export const metadata = { title: "Brand channels" };

export default function BrandChannelsPage() {
  return <Suspense fallback={<BrandSkeleton tab="channels" label="Loading the brand’s channels…" />}><Channels /></Suspense>;
}

type Discovery = NonNullable<SavedBrand["channels"]>[number];

function publicUrl(value: string) {
  const url = URL.parse(value);
  return url && (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : undefined;
}

const hostOf = (url: URL) => url.hostname.replace(/^www\./, "") + url.pathname.replace(/\/+$/, "");

/** A channel's mark in its warm tile. */
function Mark({ name, size }: { name: string; size: number }) {
  return <span className="bp-ch-mark" data-size={size} aria-hidden="true"><ChannelMark name={name} size={20} /></span>;
}

function Verified({ items }: { items: Discovery[] }) {
  return items.map(({ label, url }) => {
    const address = publicUrl(url);
    return (
      <section key={label + url} className="bp-card bp-site" aria-label={platformName(label)}>
        <Mark name={label} size={44} />
        <div><b>{platformName(label)}</b>{address && <small>{hostOf(address)}</small>}</div>
        <span className="bp-tag" data-tone="good">Verified</span>
        {address && <a className="bp-soft" href={address.href} target="_blank" rel="noreferrer">Open<ArrowUpRight size={13} strokeWidth={2.4} aria-hidden="true" /></a>}
      </section>
    );
  });
}

function Unconfirmed({ items }: { items: Discovery[] }) {
  if (!items.length) return null;
  return (
    <section className="bp-card" aria-labelledby="bp-check">
      <CardHead id="bp-check" title="Are these yours?" sub="OMA couldn’t confirm them. Add the address and it can use them." />
      <ul className="bp-check">
        {items.map(({ label, url }) => {
          const address = publicUrl(url);
          return (
            <li key={label + url}>
              <div className="bp-check-top">
                <Mark name={label} size={36} />
                <span><b>{platformName(label)}</b><small>{address ? hostOf(address) : "Not checked yet"}</small></span>
              </div>
              <div className="bp-check-foot">
                <span className="bp-tag" data-tone="warn">Unchecked</span>
                <AskToAdd channel={platformName(label)} className="bp-soft">Add address</AskToAdd>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AddGrid({ id, title, sub, items, total }: { id: string; title: string; sub: string; items: Discovery[]; total: number }) {
  if (!items.length) return null;
  return (
    <section className="bp-card" aria-labelledby={id}>
      <CardHead id={id} title={title} sub={sub}><span className="bp-tag">{items.length} of {total}</span></CardHead>
      <ul className="bp-add">
        {items.map(({ label }, index) => (
          <li key={label + index}>
            <Mark name={label} size={32} />
            <span>{platformName(label)}</span>
            <AskToAdd channel={platformName(label)} className="bp-go">Add<ArrowRight size={14} strokeWidth={2} aria-hidden="true" /></AskToAdd>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Channels() {
  const { brand, campaigns, error } = await loadBrandPage();
  if (!brand) return <BrandMissing error={error} />;
  const channels = brand.channels ?? [];
  const launches = brand.launches ?? [];
  const site = brandWebsite(brand);
  const verified = channels.filter(({ status }) => status === "verified");
  // The website heads the page; a verified channel list that already names it doesn't repeat it.
  const listsSite = site && verified.some(({ url }) => publicUrl(url)?.hostname.replace(/^www\./, "") === site.host);
  return (
    <BrandFrame tab="channels" brand={brand} campaigns={campaigns}>
      {site && !listsSite && (
        <section className="bp-card bp-site" aria-label="Website">
          <span className="bp-ch-mark" data-size={44} aria-hidden="true"><Globe size={20} strokeWidth={1.8} /></span>
          <div><b>Website</b><small>{site.host}</small></div>
          <a className="bp-soft" href={site.href} target="_blank" rel="noreferrer">Open<ArrowUpRight size={13} strokeWidth={2.4} aria-hidden="true" /></a>
        </section>
      )}
      <Verified items={verified} />
      <Unconfirmed items={channels.filter(({ status }) => status === "not_checked")} />
      <AddGrid id="bp-missing" title="Not found yet" sub="Have one of these? Add it. Otherwise OMA leaves it alone."
        items={channels.filter(({ status }) => status === "not_found")} total={channels.length} />
      <AddGrid id="bp-launch" title="Launch and selling sites" sub="OMA looked for listings here and found none."
        items={launches.filter(({ status }) => status !== "verified")} total={launches.length} />
      {launches.some(({ status }) => status === "verified") && <Verified items={launches.filter(({ status }) => status === "verified")} />}
      {!channels.length && !launches.length && !site && <p className="bp-empty">No channels or launches saved yet.</p>}
    </BrandFrame>
  );
}
