import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { EntryCard } from "@/components/auth-layout";
import { Cushion } from "@/components/design-system";

export default function NotFound() {
  return (
    <EntryCard>
      <h1>Page not found</h1>
      <p>Check the address or return to your campaign workspace.</p>
      <Cushion asChild tone="coal" size="sm"><Link href="/campaigns">
        Back to campaigns<ArrowRight size={16} strokeWidth={2} aria-hidden="true" />
      </Link></Cushion>
    </EntryCard>
  );
}
