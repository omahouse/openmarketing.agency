import { Resvg } from '@resvg/resvg-js';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import satori from 'satori';
import sharp from 'sharp';

const file = (path: string) => readFile(join(process.cwd(), path));
const png = async (path: string) =>
  `data:image/png;base64,${(await sharp(await file(path)).png().toBuffer()).toString('base64')}`;

// Satori reads .woff but not the site's .woff2 files, so the same faces come from Fontsource here.
const assets = Promise.all([
  file('node_modules/@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-800-normal.woff'),
  file('node_modules/@fontsource/figtree/files/figtree-latin-500-normal.woff'),
  png('public/images/oma-logo.webp'),
  png('public/images/sailboat.webp'),
]);

type Node = { type: string; props: Record<string, unknown> };
const box = (style: Record<string, unknown>, children?: Node[] | string): Node => ({
  type: 'div',
  props: { style: { display: 'flex', ...style }, children },
});
const picture = (src: string, width: number, height: number, style = {}): Node => ({
  type: 'img',
  props: { src, width, height, style },
});

/** Draws a 1200 × 630 card with a page's guide, title and description over the harbor. */
export async function shareCard({ group = 'Docs', title, text = '' }: { group?: string; title: string; text?: string }) {
  const [display, body, logo, boat] = await assets;
  const wave = (top: number, color: string, shift: number) =>
    picture(
      `data:image/svg+xml;base64,${Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="160"><path fill="${color}" d="M0 24 Q50 0 100 24 T200 24 T300 24 T400 24 T500 24 T600 24 T700 24 T800 24 T900 24 T1000 24 T1100 24 T1200 24 T1300 24 T1400 24 V160 H0 Z"/></svg>`,
      ).toString('base64')}`,
      1400,
      160,
      { position: 'absolute', top, left: shift },
    );

  const card = box(
    {
      position: 'relative',
      width: 1200,
      height: 630,
      flexDirection: 'column',
      padding: '64px 72px',
      backgroundImage: 'linear-gradient(180deg, #fbfaf8 0%, #e2f4f7 100%)',
      color: '#0a2530',
      fontFamily: 'Figtree',
    },
    [
      wave(500, '#a7e4ee', -60),
      picture(boat, 178, 230, { position: 'absolute', top: 330, left: 930 }),
      wave(530, '#59b7d0', -10),
      wave(566, '#276392', -90),
      box({ alignItems: 'center', fontSize: 30, color: '#56656b' }, [
        picture(logo, 56, 56, { borderRadius: 13, marginRight: 18 }),
        box({ color: '#0a2530', marginRight: 16 }, 'OMA Docs'),
        box({}, group),
      ]),
      box(
        {
          marginTop: 44,
          maxWidth: 960,
          fontFamily: 'Bricolage Grotesque',
          fontSize: title.length > 28 ? 68 : 84,
          letterSpacing: -2.5,
          lineHeight: 1.02,
        },
        title,
      ),
      box(
        { marginTop: 24, maxWidth: 800, fontSize: 30, lineHeight: 1.4, color: '#3e4d53' },
        text.length > 130 ? `${text.slice(0, 127).replace(/\s+\S*$/, '')}…` : text,
      ),
    ],
  );

  const svg = await satori(card as Parameters<typeof satori>[0], {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Bricolage Grotesque', data: display, weight: 800, style: 'normal' },
      { name: 'Figtree', data: body, weight: 500, style: 'normal' },
    ],
  });
  return new Uint8Array(new Resvg(svg).render().asPng());
}
