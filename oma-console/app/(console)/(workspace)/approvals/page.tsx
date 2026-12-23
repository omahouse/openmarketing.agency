/** Loads each accessible campaign’s publication previews and every board's blocked tasks for the approvals queue. */

import { Suspense } from "react";

import { BrandMarks } from "@/components/brand-mark";
import { requireUser } from "@/lib/dal";
import { readOpenStep } from "@/lib/server/first-session";

import { ApprovalQueue } from "./approval-queue";
import { loadApprovalQueue } from "./load-queue";
import { queueRows } from "./queue";
import "@/components/app-login.css";
import "@/components/workspace-document.css";
import "@/components/publication-editor.css";
import "@/components/native-preview.css";
import "@/components/apps-manager.css";
import "@/components/block-questions-form.css";
import "@/components/task-thread.css";
import { ApprovalsSkeleton } from "@/components/page-skeletons";
import "./approvals.css";

export const metadata = { title: "Approvals" };
type Props = { searchParams: Promise<{ campaign?: string | string[]; before?: string | string[]; task?: string | string[] }> };

async function Queue({ searchParams }: Props) {
  const user = await requireUser();
  const { campaign, before, task } = await searchParams;
  const selection = typeof campaign === "string" ? campaign : undefined;
  const cursor = selection && typeof before === "string" && /^[1-9][0-9]{0,15}$/.test(before) ? Number(before) : undefined;
  const { groups, blocked, appLogins, marks, error } = await loadApprovalQueue({ campaign: selection, before: cursor });
  // Only an empty queue points back to the first session's open step, so only it reads where the person is.
  const { drafts, blockers } = queueRows(groups, blocked.items);
  const step = !error && !drafts.length && !blockers.length ? await readOpenStep(user.id) : null;
  return <BrandMarks marks={marks}>
    <ApprovalQueue groups={groups} campaign={selection} error={error} blocked={blocked} appLogins={appLogins}
      focusTask={typeof task === "string" ? task : undefined} step={step} />
  </BrandMarks>;
}

export default function ApprovalsPage(props: Props) {
  return <Suspense fallback={<ApprovalsSkeleton />}><Queue {...props} /></Suspense>;
}
