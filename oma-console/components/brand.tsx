import Link from "next/link";

import { OmaLogo } from "@/components/oma-logo";

export function Brand({ href = "/campaigns", onNavigate }: { href?: string; onNavigate?: () => void }) {
  return (
    <Link href={href} onNavigate={onNavigate} className="brand" aria-label="OMA home">
      <OmaLogo size={32} />
    </Link>
  );
}
