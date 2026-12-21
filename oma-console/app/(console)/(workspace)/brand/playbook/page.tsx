/**
 * Brand · Playbook: the strategy every campaign follows, one section at a time with the sections down the left, and
 * what each campaign asks the owner first. `?section=` opens a section; `?edit=1` opens the strategy's editor.
 */

import { Suspense } from "react";
import Link from "next/link";

import { renderDocumentBlocks } from "@/components/workspace-document";
import { WorkspaceRecordEditor } from "@/components/workspace-record-editor";
import { approvalWords } from "@/lib/brand-profile";
import { campaignPath } from "@/lib/console-links";
import { parseWorkspaceDocument, type DocumentGroup } from "@/lib/workspace-document";
import { BrandFrame, BrandMissing, CardHead, EditLink, SideMenu, loadBrandPage } from "../brand-page";
import "@/components/workspace-record-detail.css";
import "@/components/workspace-document.css";
import { BrandSkeleton } from "../brand-skeleton";
import "../brand.css";

export const metadata = { title: "Playbook" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function BrandPlaybookPage(props: Props) {
  return <Suspense fallback={<BrandSkeleton tab="playbook" label="Loading the playbook…" />}><Playbook {...props} /></Suspense>;
}

function Group({ group, tone }: { group: DocumentGroup; tone?: "do" | "dont" }) {
  return <div className="bp-group" data-tone={tone}><h3>{group.title}</h3>{renderDocumentBlocks(group.nodes)}</div>;
}

const approvals = "your-ok";
const summary = "summary";

async function Playbook({ searchParams }: Props) {
  const [query, { brand, playbook, campaigns, error }] = await Promise.all([searchParams, loadBrandPage()]);
  if (!brand) return <BrandMissing error={error} />;

  if (playbook && query.edit === "1") return (
    <BrandFrame tab="playbook" brand={brand} campaigns={campaigns}>
      <section className="bp-card" aria-labelledby="bp-editing">
        <CardHead id="bp-editing" title="Edit strategy" sub={playbook.name} />
        <div className="record-editor"><WorkspaceRecordEditor collection="playbooks" path="/brand/playbook" record={playbook} /></div>
      </section>
    </BrandFrame>
  );

  const document = playbook ? parseWorkspaceDocument(playbook.strategy) : undefined;
  const sections = document?.sections ?? [];
  // What the strategy says before its first heading is its summary, under the playbook's own name.
  const opening = document ? [...(document.tagline ? [document.tagline] : []), ...document.lede, ...document.intro] : [];
  const hasSummary = Boolean(playbook && (playbook.description || opening.length || !sections.length));
  const items = [
    ...hasSummary && playbook ? [{ key: summary, label: playbook.name }] : [],
    ...sections.map(({ id, title }) => ({ key: id, label: title })),
    ...campaigns.length ? [{ key: approvals, label: "What needs your OK" }] : [],
  ];
  const asked = typeof query.section === "string" ? query.section : undefined;
  const open = items.find(({ key }) => key === asked)?.key ?? items[0]?.key;
  const section = sections.find(({ id }) => id === open);
  const href = (key: string) => key === items[0]?.key ? "/brand/playbook" : "/brand/playbook?section=" + encodeURIComponent(key);
  const saved = query.saved === "1";

  return (
    <BrandFrame tab="playbook" brand={brand} campaigns={campaigns}>
      {saved && <p className="ds-saved" role="status">Strategy saved.</p>}
      {!playbook ? (
        <section className="bp-card" aria-labelledby="bp-playbook">
          <CardHead id="bp-playbook" title="Playbook" />
          <p className="bp-empty">No playbook is saved yet. oma-agent writes it after it researches your business.</p>
        </section>
      ) : (
        <div className="bp-lib">
          <SideMenu label="Playbook sections" groups={[{ items: items.map(({ key, label }) => ({ key, label, href: href(key), current: key === open })) }]} />
          <div className="bp-panel">
            {open === summary && (
              <section aria-labelledby="bp-playbook">
                <CardHead id="bp-playbook" title={playbook.name} sub={playbook.description || undefined}>
                  <EditLink href="/brand/playbook?edit=1" label="Edit the strategy" />
                </CardHead>
                {opening.length > 0 && <div className="doc-prose bp-lead">{renderDocumentBlocks(opening)}</div>}
                {!opening.length && !sections.length && !playbook.description && <p className="bp-empty">No strategy saved yet.</p>}
              </section>
            )}
            {section && (
              <section aria-labelledby={"bp-" + section.id}>
                <CardHead id={"bp-" + section.id} title={section.title}>
                  <EditLink href="/brand/playbook?edit=1" label="Edit the strategy" />
                </CardHead>
                {section.lead.length > 0 && <div className="doc-prose bp-lead">{renderDocumentBlocks(section.lead)}</div>}
                {section.guidance && (
                  <div className="bp-two">
                    <Group group={section.guidance.dos} tone="do" />
                    <Group group={section.guidance.donts} tone="dont" />
                  </div>
                )}
                {section.groups.map((group, index) => <Group key={index} group={group} />)}
              </section>
            )}
            {open === approvals && (
              <section aria-labelledby="bp-ok">
                <CardHead id="bp-ok" title="What needs your OK" sub="Each campaign sets its own." />
                <ul className="bp-rules">
                  {campaigns.map((campaign) => {
                    const words = approvalWords(campaign);
                    return (
                      <li key={campaign.id}>
                        <span><b>{campaign.name}</b><small>{words.detail}</small></span>
                        <span className="bp-tag" data-tone={words.tone === "auto" ? "warn" : "good"}>{words.label}</span>
                        <Link className="bp-soft" href={campaignPath(campaign.id, "settings")} aria-label={`Change what ${campaign.name} asks you`}>Change</Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        </div>
      )}
    </BrandFrame>
  );
}
