"use client";

/**
 * Brand · Overview's first card: the brand's masthead on the left (its own picture, else its name in its own typeface
 * on its pale tint) and what it is on the right.
 */

import Image from "next/image";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

/** Loads the brand's saved typeface; until it loads, or if it can't, the console's face shows. */
export function useBrandFont(url: string | undefined) {
  const [family, setFamily] = useState<string>();
  useEffect(() => {
    if (!url) return;
    // A variable font carries every weight; the range lets a page set it at any of them.
    const face = new FontFace("brand-face-" + url.split("/").at(-1), `url("${url}")`, { weight: "100 900" });
    let cancelled = false;
    void face.load().then(() => {
      if (cancelled) return;
      document.fonts.add(face);
      setFamily(face.family);
    }).catch(() => undefined);
    return () => { cancelled = true; document.fonts.delete(face); };
  }, [url]);
  return family;
}

export function BrandHero({ name, artwork, wash, ink, font, children }: {
  name: string; artwork?: string; wash?: string; ink?: string; font?: string; children: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const family = useBrandFont(artwork && !failed ? undefined : font);
  return (
    <section className="bp-hero" aria-label={name}>
      <div className="bp-mast" style={{ ...wash && { "--bp-wash": wash }, ...ink && { "--bp-ink": ink } } as CSSProperties}>
        {artwork && !failed
          ? <Image src={artwork} alt="" fill sizes="330px" unoptimized onError={() => setFailed(true)} />
          : <span style={family ? { fontFamily: `"${family}"` } : undefined}>{name}</span>}
      </div>
      <div className="bp-sum">{children}</div>
    </section>
  );
}

/** A font's specimen: the brand's name set in it, once it loads. */
export function FontSpecimen({ url, text }: { url: string; text: string }) {
  const family = useBrandFont(url);
  return <span className="bp-spec" style={family ? { fontFamily: `"${family}"` } : undefined} aria-hidden="true">{family ? text : "Aa"}</span>;
}
