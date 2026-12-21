/** The brand's assets: kinds down the left, each kind's files as cards, the colours as one strip, and Upload. */

"use client";

import { useRef, useState, useTransition, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";

import { BrandAssetPreview } from "@/components/brand-asset-preview";
import { darkColor } from "@/lib/brand-board";
import { uploadKeptFile } from "@/lib/chat-attachments";

export type AssetShow = "logos" | "colours" | "images" | "fonts" | "files";

export type BrandAssetItem = {
  key: string; show: AssetShow; badge: string; name: string; meta: string;
  url?: string; kind?: "image" | "font"; download?: string;
  /** "cover" fills the preview; "top" fills it from the top, for page screenshots. Logos and icons fit inside. */
  fit?: "cover" | "top";
  /** A white logo, shown on a dark preview. */
  dark?: true;
  swatches?: { name: string; hex: string }[];
};

const kinds: { id: AssetShow; label: string; note: string }[] = [
  { id: "colours", label: "Colours", note: "From the site’s stylesheet." },
  { id: "logos", label: "Logos", note: "The brand’s marks and icons." },
  { id: "images", label: "Images", note: "Pictures and screenshots of the site, for reference." },
  { id: "fonts", label: "Fonts", note: "The typefaces the site uses." },
  { id: "files", label: "Your files", note: "What you uploaded. Your crew reads these too." },
];

/** How many things a kind holds: each colour counts, as the menu says "Colours (7)". */
const countOf = (items: BrandAssetItem[]) => items.reduce((sum, item) => sum + (item.swatches?.length ?? 1), 0);

export function BrandAssetGrid({ items }: { items: BrandAssetItem[] }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState<AssetShow | "all">("all");
  const [uploading, setUploading] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [problem, setProblem] = useState<string>();
  const present = kinds.map((kind) => ({ ...kind, items: items.filter((item) => item.show === kind.id) })).filter(({ items: own }) => own.length);
  const shown = show === "all" ? present : present.filter(({ id }) => id === show);
  const open = kinds.find(({ id }) => id === show);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (!files.length) return;
    setUploading(true);
    setProblem(undefined);
    try {
      // The same store as the files given at onboarding: brand research reads them, and Assets lists them. Up to 1 GB each.
      for (const file of files) await uploadKeptFile(file);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Couldn’t upload the file. Try again.");
    }
    setUploading(false);
    startRefresh(() => router.refresh());
  }

  return (
    <div className="bp-lib">
      <div className="bp-menu" role="group" aria-label="Show">
        <div className="bp-menu-g">
          <button type="button" aria-pressed={show === "all"} onClick={() => setShow("all")}>All ({countOf(items)})</button>
          {present.map(({ id, label, items: own }) => (
            <button key={id} type="button" aria-pressed={show === id} onClick={() => setShow(id)}>{label} ({countOf(own)})</button>
          ))}
        </div>
      </div>
      <section className="bp-panel" aria-labelledby="bp-assets">
        <div className="bp-card-h">
          <div><h2 id="bp-assets">{open ? open.label : "All assets"}</h2><p>{open ? open.note : "Your crew uses these in every campaign."}</p></div>
          <button type="button" className="bp-primary" onClick={() => picker.current?.click()} disabled={uploading || refreshing}>
            {uploading ? "Uploading…" : "Upload"}
          </button>
          <input ref={picker} type="file" multiple hidden onChange={upload} />
        </div>
        {problem && <p className="ds-problem" role="alert">{problem}</p>}
        {shown.map(({ id, label, note, items: own }) => (
          <div key={id} className="bp-kind-g">
            {show === "all" && <div className="bp-sub"><h3>{label}</h3><p>{note}</p></div>}
            {id === "colours" ? own.map((item) => (
              <ul key={item.key} className="bp-strip" aria-label={item.name}>
                {item.swatches?.map(({ name, hex }) => (
                  <li key={name + hex} style={{ background: hex }} data-dark={darkColor(hex) || undefined} title={`${name} ${hex}`}>
                    <b>{name}</b><small>{hex.toUpperCase()}</small>
                  </li>
                ))}
              </ul>
            )) : (
              <ul className="bp-ag">
                {own.map((item) => (
                  <li key={item.key} className="bp-as">
                    <div className="bp-pv" data-fit={item.fit} data-dark={item.dark}>
                      <BrandAssetPreview url={item.url} label={item.name} kind={item.kind} />
                    </div>
                    <div className="bp-mt">
                      <span><b title={item.name}>{item.name}</b><small>{item.badge} · {item.meta}</small></span>
                      {item.download && (
                        <a className="bp-soft" href={item.download} aria-label={`Download ${item.name}`}>
                          <Download size={13} strokeWidth={2.4} aria-hidden="true" />Save
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {!items.length && (
          <p className="bp-empty">
            No assets saved yet. oma-agent saves the logos, colours and images it finds when it researches your brand.
            Upload your own files, and it uses them too.
          </p>
        )}
      </section>
    </div>
  );
}
