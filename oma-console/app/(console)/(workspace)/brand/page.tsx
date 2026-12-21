/**
 * Brand · Overview: everything saved about the brand on one page. Its masthead and what it sells, how its channels,
 * research and campaigns stand, who it is for and what sets it apart, how it looks, where people find it, its
 * competitors, the campaigns that use it, and the full brand knowledge. `?edit=1` and `?edit=knowledge` open its editors.
 */

import { Suspense } from "react";
import { toString } from "mdast-util-to-string";
import Link from "next/link";
import { ArrowUpRight, Check, FileText, Globe, Megaphone, Pencil, UsersRound } from "lucide-react";

import { assetLabel } from "@/components/brand-assets";
import { DesignedDocument } from "@/components/designed-document";
import { ChannelMark } from "@/components/design-system";
import { renderDocumentInline } from "@/components/workspace-document";
import { WorkspaceRecordEditor } from "@/components/workspace-record-editor";
import { campaignLifecycleLabel } from "@/components/workspace-records";
import { boardColor, fontName, washColor } from "@/lib/brand-board";
import { brandAudience, brandDifference, brandLinks, brandWebsite } from "@/lib/brand-profile";
import { parseWorkspaceDocument } from "@/lib/workspace-document";
import { campaignPath } from "@/lib/console-links";
import { readDocumentLayout } from "@/lib/server/document-layout";
import type { SavedBrand } from "@/lib/server/agent-workspace";
import { BrandFrame, BrandMissing, CardHead, EditLink, editingOf, loadBrandPage } from "./brand-page";
import { BrandHero, FontSpecimen } from "./brand-hero";
import "@/components/workspace-record-detail.css";
import "@/components/workspace-document.css";
import "@openuidev/react-ui/components.css";
import "@/components/designed-document.css";
import "@/components/document-reader.css";
import "@/components/workspace-record-view.css";
import { BrandSkeleton } from "./brand-skeleton";
import "./brand.css";

export const metadata = { title: "Brand" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function BrandOverviewPage(props: Props) {
  return <Suspense fallback={<BrandSkeleton tab="overview" label="Loading the brand…" />}><Overview {...props} /></Suspense>;
}

const hex = /^#[0-9a-f]{6}$/i;

/** The brand's own files a page links to: its picture for the masthead and its typefaces. */
function brandFiles(brand: SavedBrand) {
  const root = "/api/workspace/brands/" + brand.id + "/assets/";
  const images = brand.assetFiles?.filter(({ mediaType }) => mediaType.startsWith("image/")) ?? [];
  // A brand picture makes the masthead; a website screenshot doesn't, so without one it is the brand's name.
  const cover = ["backgrounds", "illustrations", "images"].map((category) => images.find((asset) => asset.category === category)).find(Boolean);
  const fonts = new Map<string, string>();
  for (const { id, file, category, mediaType } of brand.assetFiles ?? []) {
    const name = fontName(file);
    if (category === "fonts" && mediaType.startsWith("font/") && name && !fonts.has(name)) fonts.set(name, root + id);
  }
  return { cover: cover && root + cover.id, fonts: [...fonts].map(([name, url]) => ({ name, url })) };
}

async function Overview({ searchParams }: Props) {
  const [query, { user, brand, campaigns, error }] = await Promise.all([searchParams, loadBrandPage()]);
  if (!brand) return <BrandMissing error={error} />;
  // Brand knowledge kept in its own file has its own editor; older records keep it with the name and description.
  const editing = editingOf(query);
  const knowledgeEditor = brand.knowledgeRevision ? "/brand?edit=knowledge" : "/brand?edit=1";
  const saved = query.saved === "knowledge" ? "Brand knowledge saved." : query.saved === "1" ? "Brand saved." : undefined;

  if (editing) {
    const knowledge = editing === "knowledge" && Boolean(brand.knowledgeRevision);
    return (
      <BrandFrame tab="overview" brand={brand} campaigns={campaigns}>
        <section className="bp-card" aria-labelledby="bp-editing">
          <CardHead id="bp-editing" title={knowledge ? "Edit brand knowledge" : "Edit brand"} sub={brand.name} />
          <div className="record-editor">
            <WorkspaceRecordEditor key={knowledge ? "knowledge" : "brand"} collection={knowledge ? "brand-knowledge" : "brands"}
              path="/brand" record={brand} />
          </div>
        </section>
      </BrandFrame>
    );
  }

  const palette = Object.entries(brand.palette).filter(([, value]) => hex.test(value));
  const files = brandFiles(brand);
  const audience = brandAudience(brand);
  const difference = brandDifference(brand);
  const links = brandLinks(brand);
  const competitors = brand.competitors ?? [];
  const channels = brand.channels ?? [];
  const verified = channels.filter(({ status }) => status === "verified").length;
  const unchecked = channels.filter(({ status }) => status === "not_checked").length;
  const documents = brand.documents ?? [];
  const running = campaigns.filter((campaign) => campaignLifecycleLabel(campaign) === "Running").length;
  const site = brandWebsite(brand);
  const knowledge = brand.knowledge.trim() ? readDocumentLayout(user.id, brand.knowledge) : undefined;
  // The knowledge base's quoted line under its title, such as "A short, considered edit of dresses", heads the card.
  const quote = parseWorkspaceDocument(brand.knowledge).tagline;
  const tagline = quote ? toString(quote).trim() : "";
  const brandInk = (palette.find(([name]) => /^(?:primary|brand|accent)$/i.test(name)) ?? [])[1] ?? boardColor(palette);

  return (
    <BrandFrame tab="overview" brand={brand} campaigns={campaigns}>
      {saved && <p className="ds-saved" role="status">{saved}</p>}
      <BrandHero name={brand.name} artwork={files.cover} wash={washColor(palette)} ink={brandInk} font={files.fonts[0]?.url}>
        <h2>{tagline || brand.name}</h2>
        {brand.description ? <p>{brand.description}</p> : <p className="bp-empty">Not written yet. <Link href="/brand?edit=1">Say what it sells</Link></p>}
      </BrandHero>

      <div className="bp-tiles">
        <Link className="bp-tile" href="/brand/channels">
          <span><small><i data-on={verified > 0 || undefined} aria-hidden="true" />Channels</small>
            <b>{verified ? `${verified} verified` : "None verified"}</b>
            <em>{unchecked ? `${unchecked} more to check` : channels.length ? `${channels.length} looked for` : "Not looked for yet"}</em></span>
          <span className="bp-tile-icon" aria-hidden="true"><Globe size={20} strokeWidth={1.8} /></span>
        </Link>
        <Link className="bp-tile" href="/brand/research">
          <span><small><i data-on={documents.length > 0 || undefined} aria-hidden="true" />Research</small>
            <b>{documents.length === 1 ? "1 document" : `${documents.length} documents`}</b>
            <em>{competitors.length ? `${competitors.length} competitor${competitors.length === 1 ? "" : "s"} read` : "What OMA found out"}</em></span>
          <span className="bp-tile-icon" aria-hidden="true"><FileText size={20} strokeWidth={1.8} /></span>
        </Link>
        <Link className="bp-tile" href="/campaigns">
          <span><small><i data-on={running > 0 || undefined} aria-hidden="true" />Campaigns</small>
            <b>{campaigns.length === 1 ? "1 uses it" : `${campaigns.length} use it`}</b>
            <em>{running ? `${running} running` : "None running"}</em></span>
          <span className="bp-tile-icon" aria-hidden="true"><Megaphone size={20} strokeWidth={1.8} /></span>
        </Link>
      </div>

      {(audience.length > 0 || difference.length > 0) && (
        <div className="bp-two">
          {audience.length > 0 && (
            <section className="bp-card" aria-labelledby="bp-who">
              <CardHead id="bp-who" title="Who it’s for" sub="OMA’s best reading, not customer research.">
                <EditLink href={knowledgeEditor} label="Edit who it’s for" />
              </CardHead>
              <ul className="bp-wells">
                {audience.map(({ lead, text }, index) => (
                  <li key={index}>
                    {index === 0 && <UsersRound size={20} strokeWidth={1.8} aria-hidden="true" />}
                    {lead && <b>{lead}</b>}
                    <span>{renderDocumentInline(text)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {difference.length > 0 && (
            <section className="bp-card" aria-labelledby="bp-different">
              <CardHead id="bp-different" title="What makes it different" sub="Where it stands apart.">
                <EditLink href={knowledgeEditor} label="Edit what makes it different" />
              </CardHead>
              <ul className="bp-points">
                {difference.map(({ lead, text }, index) => (
                  <li key={index}>
                    <Check size={16} strokeWidth={2.6} aria-hidden="true" />
                    <span>{lead && <strong>{lead}: </strong>}{renderDocumentInline(text)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {(palette.length > 0 || files.fonts.length > 0) && (
        <section className="bp-card" aria-labelledby="bp-look">
          <CardHead id="bp-look" title="How it looks" sub={files.fonts.length ? "Colours and fonts from the site." : "Colours from the site."}>
            <Link className="bp-soft" href="/brand/assets">See all assets</Link>
          </CardHead>
          {palette.length > 0 && (
            <ul className="bp-swatches">
              {palette.map(([name, value]) => (
                <li key={name}><i style={{ background: value }} aria-hidden="true" /><b>{assetLabel(name)}</b><small>{value.toUpperCase()}</small></li>
              ))}
            </ul>
          )}
          {files.fonts.length > 0 && (
            <ul className="bp-fonts">
              {files.fonts.map(({ name, url }) => (
                <li key={name}><FontSpecimen url={url} text={brand.name} /><b>{name}</b></li>
              ))}
            </ul>
          )}
        </section>
      )}

      {links.length > 0 && (
        <section className="bp-card" aria-labelledby="bp-links">
          <CardHead id="bp-links" title="Links" sub={`Where people find ${brand.name}.`} />
          <div className="bp-links">
            {links.map(({ label, href, detail }) => (
              <a key={href} href={href} target="_blank" rel="noreferrer" className="bp-link">
                <span className="bp-link-mark"><ChannelMark name={label} size={16} /></span>
                <span><b>{label}</b><small>{detail}</small></span>
                <ArrowUpRight size={15} strokeWidth={2.4} aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      )}

      {competitors.length > 0 && (
        <section className="bp-card" aria-labelledby="bp-competitors">
          <CardHead id="bp-competitors" title="Competitors" sub="Who else people weigh it against." />
          <div className="bp-chips">
            {competitors.map(({ label, url }) => url
              ? <a key={label + url} className="bp-chip" href={url} target="_blank" rel="noreferrer">{label}</a>
              : <span key={label} className="bp-chip">{label}</span>)}
          </div>
        </section>
      )}

      {campaigns.length > 0 && (
        <section className="bp-card" aria-labelledby="bp-used">
          <CardHead id="bp-used" title="Used by" sub={`Change the brand, and the next drafts in ${campaigns.length === 1 ? "this campaign" : "these campaigns"} follow it.`} />
          <div className="bp-used">
            {campaigns.map((campaign) => {
              const label = campaignLifecycleLabel(campaign);
              return (
                <Link key={campaign.id} href={campaignPath(campaign.id)}>
                  <i data-on={label === "Running" || undefined} aria-hidden="true" />
                  <span>{campaign.name}</span>
                  <em>{label}</em>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      <section className="bp-card record-structured" id="brand-knowledge" aria-labelledby="knowledge-heading">
        {brand.knowledgeFile !== undefined && !brand.knowledgeRevision ? (
          <>
            <CardHead id="knowledge-heading" title="Brand knowledge" />
            <p className="ds-problem">The saved brand knowledge file could not be read.</p>
          </>
        ) : (
          <DesignedDocument target={{ kind: "brand", id: brand.id }} {...knowledge && { contentHash: knowledge.contentHash, generating: knowledge.generating,
            layout: knowledge.layout && { source: knowledge.layout.source, generatedAt: knowledge.layout.generatedAt } }}
            heading={<CardHead id="knowledge-heading" title="Brand knowledge" sub="Everything your agents read first.">
              <Link className="bp-soft" href={knowledgeEditor} aria-label="Edit brand knowledge"><Pencil size={13} strokeWidth={2.4} aria-hidden="true" />Edit</Link>
            </CardHead>}
            markdown={brand.knowledge} name={brand.name} empty="No brand knowledge saved yet." />
        )}
      </section>

      {(site || documents.length > 0) && (
        <section className="bp-card bp-from" aria-label="Where this comes from">
          <div>
            <b>{site ? `From ${site.host}` : "From the brand’s research"}</b>
            <small>{documents.length ? `${documents.length} research document${documents.length === 1 ? "" : "s"} saved.` : "No research documents saved yet."}</small>
          </div>
          {documents.length > 0 && <Link className="bp-soft" href="/brand/research">See sources</Link>}
        </section>
      )}
    </BrandFrame>
  );
}
