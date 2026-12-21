/** Streams a shared loading state while the console resolves request-time content: a page-shaped skeleton. */

import { PageSkeleton } from "@/components/page-skeletons";

export function Loading({ label }: { label: string }) {
  return <PageSkeleton label={label} />;
}
