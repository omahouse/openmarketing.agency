import type { AgentWorkspace, BrandAsset, SavedBrand } from "@/lib/server/agent-workspace";

export type AssetCard = Pick<BrandAsset, "file" | "label" | "sourceUrl"> & {
  key: string; url?: string; download?: string; kind?: "image" | "font";
};

export function assetLabel(name: string) {
  const words = name.replaceAll(/[_-]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A white or reversed logo is drawn for a dark background. */
export const forDark = /\bwhite\b|\breversed?\b|\binverse\b|\bknockout\b/i;

/** A category's saved files as cards, with preview and download addresses. */
export function brandAssetCards(brand: SavedBrand, category: BrandAsset["category"]): AssetCard[] {
  const root = "/api/workspace/brands/" + brand.id;
  if (!brand.assetFiles) {
    // An older VM can still supply logo previews and the original file listings.
    if (category === "logos") return Object.entries(brand.logos).map(([label, file]) => ({
      key: label, file, label, sourceUrl: "", kind: "image",
      url: /^[A-Za-z0-9_-]{1,64}$/.test(label) && /\.(png|jpe?g|gif|webp)$/i.test(file) ? root + "/logos/" + label : undefined,
    }));
    return (brand.assets[category] ?? []).map((file, index) => ({ key: file + index, file, label: "", sourceUrl: "" }));
  }
  return brand.assetFiles.filter((asset) => asset.category === category).map((asset) => {
    const url = root + "/assets/" + asset.id;
    return { ...asset, key: JSON.stringify([asset.id, asset.label, asset.sourceUrl]), url, download: url + "?download=1",
      kind: asset.mediaType.startsWith("image/") ? "image" : asset.mediaType.startsWith("font/") ? "font" : undefined };
  });
}

/** The brand's own mark for a small square tile (a listing's logo): its icon first, then its logo, never one drawn for
 * a dark background. Undefined when the brand has neither as a picture. */
export function brandMark(brand: SavedBrand): string | undefined {
  for (const category of ["icons", "logos"] as const) {
    const card = brandAssetCards(brand, category).find(({ url, kind, label, file }) => url && kind === "image" && !forDark.test(`${label} ${file}`));
    if (card) return card.url;
  }
}

/** Each campaign's brand mark, by campaign id, for the previews of its drafts. */
export function campaignBrandMarks(records: Pick<AgentWorkspace, "campaigns" | "playbooks" | "brands">): Record<string, string> {
  const marks: Record<string, string> = {};
  for (const campaign of records.campaigns) {
    const brandId = records.playbooks.find((playbook) => playbook.id === campaign.playbookId)?.brandId;
    const brand = records.brands.find((candidate) => candidate.id === brandId);
    const mark = brand && brandMark(brand);
    if (mark) marks[campaign.id] = mark;
  }
  return marks;
}
