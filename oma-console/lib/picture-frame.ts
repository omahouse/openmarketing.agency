/**
 * How each network frames a post's pictures in its feed, so a preview crops a picture only where the network crops it,
 * and exactly as much. Shapes are width ÷ height: 4:5 is 0.8, 1.91:1 is 1.91. Where a network's rule is not known
 * for sure, the preview shows the picture whole.
 */

/** The tallest and the widest shape a network's feed shows a lone picture at; past them it crops the picture to that shape. */
export type FrameBounds = { tallest: number; widest: number };

/** How a network lays out a post's pictures in its feed. */
export type FeedLayout =
  /** One picture, in the network's frame. */
  | "single"
  /** Two side by side at one height, each whole at its own shape (X). */
  | "pair"
  /** LinkedIn's block: two side by side; from three, the first big and the others beside or under it (`linkedinCollage`). */
  | "linkedin"
  /** A grid of cropped cells: two side by side, three with a tall one on the left, four in two rows (Bluesky, Mastodon). */
  | "grid"
  /** Every picture whole, side by side at one height, scrolled sideways (Threads; X from three). */
  | "row"
  /** One whole picture at a time, with arrows and a count. */
  | "slides";

/**
 * A lone picture's frame on each network. A network that is not here shows every picture whole: X shows one at any
 * shape (a very tall one narrow), and Threads and Reddit at its own shape.
 */
export const feedFrames: Record<string, FrameBounds> = {
  // Instagram shows a post at its first picture's shape, from 4:5 to 1.91:1, and crops the other slides to it.
  instagram: { tallest: 4 / 5, widest: 1.91 },
  // LinkedIn shows a lone picture whole from 3:1 to 4:5, and crops a taller or wider one to them, centred.
  linkedin: { tallest: 4 / 5, widest: 3 },
  // Facebook draws its own frame in the CSS: a picture taller than 2:3 is cut to 2:3, top and bottom.
  facebook: { tallest: 2 / 3, widest: Number.POSITIVE_INFINITY },
};

/** The shape a network shows a `width` × `height` picture at: its own shape, kept between the network's bounds. */
export function pictureFrame(width: number, height: number, bounds?: FrameBounds): number | undefined {
  if (!(width > 0 && height > 0)) return undefined;
  return bounds ? Math.min(bounds.widest, Math.max(bounds.tallest, width / height)) : width / height;
}

/** The bounds `network`'s feed keeps a lone picture between; nothing for a network that shows every picture whole. */
export function frameBounds(network: string): FrameBounds | undefined {
  return Object.hasOwn(feedFrames, network) ? feedFrames[network] : undefined;
}

/** The shape `network`'s feed shows a lone `width` × `height` picture at. */
export function feedFrame(network: string, width: number, height: number): number | undefined {
  return pictureFrame(width, height, frameBounds(network));
}

/** Whether `network`'s feed cuts part of a lone `width` × `height` picture away. */
export function feedCrops(network: string, width: number, height: number): boolean {
  const frame = feedFrame(network, width, height);
  return frame !== undefined && Math.abs(frame - width / height) > 0.005;
}

/** The width-to-height ratio Instagram gives a post whose first picture is `width` × `height`. */
export function instagramFrame(width: number, height: number): number | undefined {
  return feedFrame("instagram", width, height);
}

const x = new Set(["x", "twitter"]);
const grids = new Set(["bluesky", "mastodon"]);
const slides = new Set(["facebook", "instagram", "reddit", "tiktok", "pinterest"]);

/** How `network` lays out a post with `count` pictures and videos in its feed. */
export function feedLayout(network: string, count: number): FeedLayout {
  if (count <= 1) return "single";
  if (network === "linkedin") return "linkedin";
  // X shows two side by side and more as a strip to scroll, each whole.
  if (x.has(network)) return count === 2 ? "pair" : "row";
  if (grids.has(network)) return "grid";
  if (slides.has(network)) return "slides";
  return "row";
}

/** How many pictures a layout draws before it counts the rest as "+3": a grid holds four, LinkedIn's block a big one and three. */
export function feedShows(layout: FeedLayout, count: number): number {
  return layout === "grid" || layout === "linkedin" ? Math.min(count, 4) : count;
}

/** One picture's place in a block, in fractions of the block's width. */
export type Tile = { x: number; y: number; width: number; height: number };
/** A block of pictures: how it is arranged, its height as a fraction of its width, and each picture's tile. */
export type Collage = { arrangement: "pair" | "top" | "left"; height: number; tiles: Tile[] };

/** The thin white line between pictures, as a fraction of the block's width (about 3 px in the feed). */
const gap = 0.006;
/** LinkedIn's block of pictures is never taller than 4:5. */
const tallestBlock = 5 / 4;
/** With the first picture on the left, it takes two thirds of the width (LinkedIn does not publish the split). */
const leftColumn = 2 / 3;

/** Two pictures side by side at one height, each whole at its own shape, filling the width. */
export function pairCollage(first: number, second: number): Collage {
  const height = (1 - gap) / (first + second);
  return { arrangement: "pair", height, tiles: [
    { x: 0, y: 0, width: first * height, height },
    { x: first * height + gap, y: 0, width: second * height, height },
  ] };
}

/**
 * LinkedIn's block for pictures of shapes `ratios`, in the post's order. Two sit side by side, each whole. From three,
 * the first picture decides: a wide one (4:3 or wider) goes across the top, whole, with the others in a row under it as
 * high as the shortest of them; a square or tall one fills the left column with the others stacked on the right. The
 * block is at most 4:5, and only the small tiles are cut to fit.
 */
export function linkedinCollage(ratios: number[]): Collage {
  const [first = 1, ...rest] = ratios;
  if (rest.length <= 1) return pairCollage(first, rest[0] ?? first);
  const count = rest.length;
  if (first >= 4 / 3) {
    const top = 1 / first;
    const width = (1 - gap * (count - 1)) / count;
    const row = Math.min(width / Math.max(...rest), tallestBlock - top - gap);
    return { arrangement: "top", height: top + gap + row, tiles: [
      { x: 0, y: 0, width: 1, height: top },
      ...rest.map((_, index) => ({ x: index * (width + gap), y: top + gap, width, height: row })),
    ] };
  }
  const height = Math.min(leftColumn / first, tallestBlock);
  const each = (height - gap * (count - 1)) / count;
  return { arrangement: "left", height, tiles: [
    { x: 0, y: 0, width: leftColumn, height },
    ...rest.map((_, index) => ({ x: leftColumn + gap, y: index * (each + gap), width: 1 - leftColumn - gap, height: each })),
  ] };
}

/** Whether a picture of shape `ratio` is cut to fit `tile`. */
export function tileCrops(tile: Tile, ratio: number) {
  return Math.abs(tile.width / tile.height - ratio) / ratio > 0.01;
}
