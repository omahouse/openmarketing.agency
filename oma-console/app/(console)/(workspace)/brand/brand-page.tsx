/**
 * The Brand pages' frame: the brand's name and site, Edit brand, and the five tabs (Overview, Channels, Research,
 * Playbook, Assets) that hold everything saved about the brand. The chat beside the page names the brand on its chip.
 */

import type { ReactNode } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";

import { OmaIcon } from "@/components/oma-icons";
import { brandRecords, brandWebsite } from "@/lib/brand-profile";
import { followingCampaigns } from "@/lib/brand-words";
import { requireUser } from "@/lib/dal";
import { loadAgentWorkspace, type SavedBrand, type SavedCampaign } from "@/lib/server/agent-workspace";
import { BrandScope } from "./brand-scope";

export type BrandTab = "overview" | "channels" | "research" | "playbook" | "assets";

export const brandTabs = [
  { id: "overview", href: "/brand", label: "Overview" },
  { id: "channels", href: "/brand/channels", label: "Channels" },
  { id: "research", href: "/brand/research", label: "Research" },
  { id: "playbook", href: "/brand/playbook", label: "Playbook" },
  { id: "assets", href: "/brand/assets", label: "Assets" },
] as const satisfies readonly { id: BrandTab; href: string; label: string }[];

/** The brand every campaign shares, its playbook and campaigns, or why the workspace couldn't say. */
export async function loadBrandPage() {
  const user = await requireUser();
  const { records, error } = await loadAgentWorkspace();
  return { user, ...(records ? brandRecords(records) : { brand: undefined, playbook: undefined, campaigns: [] as SavedCampaign[] }), error };
}

/** `?edit=…` as the Brand pages read it: the brand's name and description, its knowledge file, or the strategy. */
export function editingOf(query: Record<string, string | string[] | undefined>) {
  return query.edit === "1" ? "brand" : query.edit === "knowledge" ? "knowledge" : undefined;
}

export function BrandFrame({ tab, brand, campaigns, children }: {
  tab: BrandTab; brand: SavedBrand; campaigns: SavedCampaign[]; children: ReactNode;
}) {
  const site = brandWebsite(brand);
  return (
    <div className="bp">
      <BrandScope name={brand.name} />
      <header className="bp-h">
        <div>
          <h1><OmaIcon name="railBrand" size={22} />{brand.name}</h1>
          <p>
            {site && <><a href={site.href} target="_blank" rel="noreferrer">{site.host}</a> · </>}
            {campaigns.length ? `the brand behind ${followingCampaigns(campaigns.length)}` : "no campaigns use it yet"}
          </p>
        </div>
        <Link className="bp-primary" href="/brand?edit=1">Edit brand</Link>
      </header>
      <nav className="bp-tabs" aria-label="Brand">
        {brandTabs.map(({ id, href, label }) => (
          <Link key={id} href={href} aria-current={id === tab ? "page" : undefined} scroll={false}>{label}</Link>
        ))}
      </nav>
      {children}
    </div>
  );
}

/** A white card's heading: its title, a grey line under it, and any action at the far end. */
export function CardHead({ id, title, sub, children }: { id: string; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="bp-card-h">
      <div><h2 id={id}>{title}</h2>{sub && <p>{sub}</p>}</div>
      {children}
    </div>
  );
}

/** A card's Edit button: it opens the record's own editor. */
export function EditLink({ href, label }: { href: string; label: string }) {
  return (
    <Link className="bp-soft" href={href} aria-label={label}><Pencil size={13} strokeWidth={2.4} aria-hidden="true" />Edit</Link>
  );
}

/** The menu down the left of a card (Research, Playbook, Assets), with group labels and the open item raised. */
export function SideMenu({ label, groups }: {
  label: string;
  groups: { title?: string; items: { key: string; href: string; label: string; current: boolean }[] }[];
}) {
  return (
    <nav className="bp-menu" aria-label={label}>
      {groups.map(({ title, items }, index) => (
        <div key={title ?? index} className="bp-menu-g">
          {title && <p className="bp-menu-t">{title}</p>}
          {items.map(({ key, href, label: name, current }) => (
            <Link key={key} href={href} scroll={false} prefetch={false} aria-current={current ? "page" : undefined}>{name}</Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Shown before onboarding saves a brand, or when the workspace can't be read. */
export function BrandMissing({ error }: { error?: string }) {
  return (
    <div className="bp">
      <header className="bp-h">
        <div>
          <h1>Brand</h1>
          {error
            ? <p className="ds-problem" role="alert">{error}</p>
            : <p>No brand is saved yet. oma-agent saves it when it researches your business at the start.</p>}
        </div>
      </header>
    </div>
  );
}
