/**
 * Brand · Research: what OMA read about the brand. Its documents down the left with the open one beside them, then
 * its repositories, competitors and what its website shows. `?document=` opens a document.
 */

import { Suspense } from "react";

import { BrandResearch } from "@/components/brand-sources";
import { loadBrandDocument } from "@/lib/server/agent-workspace";
import { readDocumentLayout } from "@/lib/server/document-layout";
import { BrandFrame, BrandMissing, loadBrandPage } from "../brand-page";
import "@/components/workspace-record-detail.css";
import "@/components/workspace-document.css";
import "@openuidev/react-ui/components.css";
import "@/components/designed-document.css";
import "@/components/document-reader.css";
import "@/components/workspace-record-view.css";
import { BrandSkeleton } from "../brand-skeleton";
import "../brand.css";

export const metadata = { title: "Brand research" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default function BrandResearchPage(props: Props) {
  return <Suspense fallback={<BrandSkeleton tab="research" label="Loading the brand’s research…" />}><Research {...props} /></Suspense>;
}

async function Research({ searchParams }: Props) {
  const [query, { user, brand, campaigns, error }] = await Promise.all([searchParams, loadBrandPage()]);
  if (!brand) return <BrandMissing error={error} />;
  // The reader opens the first document, so reading never starts with an extra click.
  const documentId = typeof query.document === "string" ? query.document : brand.documents?.[0]?.id;
  const selected = documentId !== undefined ? await loadBrandDocument(brand.id, documentId) : undefined;
  const content = selected?.document?.content;
  return (
    <BrandFrame tab="research" brand={brand} campaigns={campaigns}>
      <div className="bp-research">
        <BrandResearch brand={brand} path="/brand/research" selected={selected}
          layout={content?.trim() ? readDocumentLayout(user.id, content) : undefined} />
      </div>
    </BrandFrame>
  );
}
