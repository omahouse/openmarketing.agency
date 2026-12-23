/** One draft's editor: the draft as its platform shows it, changed in place, with the campaign's chat beside. */

import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { DraftEditor } from "@/components/draft-editor";
import { campaignBrandMarks } from "@/components/brand-assets";
import { BrandMarks } from "@/components/brand-mark";
import { roleLabel } from "@/components/design-system";
import { agentDisplayName, agentRole } from "@/lib/agent-name";
import { campaignPath } from "@/lib/console-links";
import { requireUser } from "@/lib/dal";
import { campaignHashtags } from "@/lib/caption-tags";
import { listCampaignPublications, readCampaignPublication } from "@/lib/server/agent-publications";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { loadAgentWorkspace, workspaceId } from "@/lib/server/agent-workspace";
import "@/components/campaign-pages.css";
import "@/components/publication-editor.css";
import "@/components/native-preview.css";
import "@/components/workspace-document.css";
import "@/app/(console)/(workspace)/approvals/approvals.css";
import "@/components/draft-editor.css";
import { DraftSkeleton } from "@/components/page-skeletons";

export const metadata = { title: "Edit post" };

type Props = {
  params: Promise<{ id: string; publication: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
};

export default function Page(props: Props) {
  return <Suspense fallback={<DraftSkeleton />}><Editor {...props} /></Suspense>;
}

async function Editor({ params, searchParams }: Props) {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const [{ id, publication }, { from }] = await Promise.all([params, searchParams]);
  if (!workspaceId.safeParse(id).success) notFound();
  const { records, error } = await loadAgentWorkspace();
  const saved = records?.campaigns.find((item) => item.id === id);
  if (!saved || !records) {
    if (!error) notFound();
    return <Unavailable campaignId={id} problem={error} />;
  }
  // The campaign's other drafts lend their hashtags to the caption's picker; without them the picker just takes typed ones.
  const [item, others] = await Promise.all([readCampaignPublication(id, publication).catch(() => undefined),
    listCampaignPublications(id, undefined, 50).then((list) => list.publications, () => [])]);
  if (item === null) notFound();
  if (!item) return <Unavailable campaignId={id} problem="Couldn’t load this draft. Refresh to try again." />;

  const writer = item.author || saved.orchestrator;
  const agent = records.agents.find((candidate) => candidate.id === writer);
  const name = writer === saved.orchestrator ? "Team lead" : agentDisplayName(agent ?? { id: writer, name: writer });
  // Keyed by the draft alone: a new revision keeps the editor open and puts the new words in place.
  return <BrandMarks marks={campaignBrandMarks(records)} campaign={id}>
    <DraftEditor key={item.id} campaign={{ id, name: saved.name }} item={item}
      from={from === "approvals" ? "approvals" : "overview"} hashtags={campaignHashtags(others, item)}
      author={{ name, role: writer === saved.orchestrator ? "lead" : roleLabel(agentRole(writer)) }} />
  </BrandMarks>;
}

function Unavailable({ campaignId, problem }: { campaignId: string; problem?: string }) {
  return (
    <div className="page-content">
      <Link className="back-link" href={campaignPath(campaignId)}><ArrowLeft size={14} aria-hidden="true" /> Campaign</Link>
      <p className="form-error" role="alert">{problem}</p>
    </div>
  );
}
