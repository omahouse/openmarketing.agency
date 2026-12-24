/** One approval's own link: the campaign's queue with that exact publication open for review. */

import { Suspense } from "react";

import { requireUser } from "@/lib/dal";

import { ApprovalQueue } from "../../approval-queue";
import { loadApprovalQueue } from "../../load-queue";
import { BrandMarks } from "@/components/brand-mark";
import "@/components/workspace-document.css";
import "@/components/publication-editor.css";
import "@/components/native-preview.css";
import "@/components/task-thread.css";
import { ApprovalsSkeleton } from "@/components/page-skeletons";
import "../../approvals.css";

export const metadata = { title: "Approval" };
type Props = { params: Promise<{ campaign: string; publication: string }>; searchParams: Promise<{ chat?: string | string[] }> };

async function Approval({ params, searchParams }: Props) {
  await requireUser();
  const { campaign, publication } = await params;
  const { chat } = await searchParams;
  const { groups, blocked, marks, error } = await loadApprovalQueue({ campaign, publication });
  return <BrandMarks marks={marks}>
    <ApprovalQueue groups={groups} campaign={campaign} error={error} blocked={blocked}
      initial={{ campaignId: campaign, publicationId: publication, page: true }} chat={typeof chat === "string"} />
  </BrandMarks>;
}

export default function ApprovalPage(props: Props) {
  return <Suspense fallback={<ApprovalsSkeleton label="Loading approval…" />}><Approval {...props} /></Suspense>;
}
