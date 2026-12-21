/** OMA's logo: the white A with a sail on the sea, as an app tile, with the name beside it unless `name` is off. */

import Image from "next/image";

import { objects } from "@/components/design-system";

export function OmaLogo({ size = 28, name = true, className }: { size?: number; name?: boolean; className?: string }) {
  return (
    <span className={className ? `oma-logo ${className}` : "oma-logo"}>
      <Image src={objects.omaLogo.src ?? ""} width={size} height={size} alt="" loading="eager" unoptimized />
      {name && <span className="oma-logo-name">OMA</span>}
    </span>
  );
}
