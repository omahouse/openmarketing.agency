/**
 * Instagram shows a feed post at its first picture's shape, from 4:5 (tall) to 1.91:1 (wide). It crops a first picture
 * outside that range, and every other slide of a carousel, to that shape.
 */

export const instagramTallest = 4 / 5;
export const instagramWidest = 1.91;

/** The width-to-height ratio Instagram gives a post whose first picture is `width` × `height`. */
export function instagramFrame(width: number, height: number): number | undefined {
  if (!(width > 0 && height > 0)) return undefined;
  return Math.min(instagramWidest, Math.max(instagramTallest, width / height));
}
