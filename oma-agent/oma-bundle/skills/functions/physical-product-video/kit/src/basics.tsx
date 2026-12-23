// What every scene is made of: the set (wall, floor, light), the product standing on it, the words, small motion helpers.
import React from 'react';
import { AbsoluteFill, Easing, Img, continueRender, delayRender, interpolate, random, staticFile, useCurrentFrame } from 'remotion';

export type Part = { file: string; x: number; y: number; w: number; h: number };
export type Photo = {
  name: string; dir: string; cut: boolean; color: string; ground: string; width: number; height: number;
  box: [number, number, number, number]; cut_width: number; cut_height: number; parts: Part[];
};
export type SetColors = { wall: string; floor: string; ink: string; accent: string; onAccent: string };
export type Scene = {
  type: string; from: number; frames: number; photos: Photo[]; words: string; more?: string; labels?: string[];
  action?: string; number?: number; clip?: string; set: SetColors; sets: SetColors[]; first?: boolean; last?: boolean; seed: number; turn: string;
};
export type Brand = { name: string; url: string; ink: string; paper: string; accent: string; font: string; fontFile?: string; mark?: string; markShape: number; markTone: 'dark' | 'light' | 'tile' };
export type Film = { width: number; height: number; fps: number; beat: number; frames: number; brand: Brand; scenes: Scene[] };

export const FilmContext = React.createContext<Film>(null as unknown as Film);
export const useFilm = () => React.useContext(FilmContext);
/** The frame's shape: tall for reels and shorts. */
export const useShape = () => {
  const { width: W, height: H } = useFilm();
  return { W, H, tall: H > W };
};

// ------------------------------------------------------------------------------------------------ motion

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export const out = (f: number, a: number, b: number, from = 0, to = 1) =>
  interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const inOut = (f: number, a: number, b: number, from = 0, to = 1) =>
  interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.bezier(0.65, 0, 0.35, 1) });
/** A spring that starts at 0, passes 1 and settles there. `f` counts from the start of the move. */
export const boing = (f: number, stiff = 0.34, damp = 0.13) => (f <= 0 ? 0 : 1 - Math.exp(-damp * f) * Math.cos(stiff * f));
/** What is left of a knock `f` frames after it: 1 at once, then swinging out. */
export const knock = (f: number, stiff = 0.62, damp = 0.17) => (f < 0 ? 0 : Math.exp(-damp * f) * Math.cos(stiff * f));

/** A hop on the beat: how high (0..1) and how squashed (1 = not) the product is, for hops landing at the frames given. */
export const hopping = (f: number, lands: number[], air = 11) => {
  let lift = 0;
  let squash = 0;
  for (const land of lands) {
    const t = (f - (land - air)) / air;
    if (t > 0 && t < 1) lift = Math.max(lift, 4 * t * (1 - t));
    squash += knock(f - land);
    if (t > -0.45 && t <= 0) squash += Math.sin(((t + 0.45) / 0.45) * Math.PI) * 0.6;
  }
  return { lift, squash };
};

// ------------------------------------------------------------------------------------------------ colour

const toRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Lighter (up to 1) or darker (down to -1), keeping the colour's warmth. */
export const shade = (hex: string, by: number) => {
  const c = toRgb(hex);
  const to = by > 0 ? c.map((v) => 255 - (255 - v) * 0.12) : c.map((v) => v * 0.16);
  const k = Math.abs(by);
  return `rgb(${c.map((v, i) => Math.round(v + (to[i] - v) * k)).join(',')})`;
};
export const see = (hex: string, alpha: number) => `rgba(${toRgb(hex).join(',')},${alpha})`;
export const bright = (hex: string) => { const [r, g, b] = toRgb(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };

// ------------------------------------------------------------------------------------------------ the set

export const file = (p: Photo, name: string) => staticFile(`${p.dir}/${name}`);

/** Light through a window, blinds or leaves, moving slowly over wall and floor. */
export const Light: React.FC<{ kind: 'window' | 'blinds' | 'leaves' | 'none'; seed: number; strength?: number; wall: string }> = ({ kind, seed, strength = 1, wall }) => {
  const f = useCurrentFrame();
  const { W, H } = useShape();
  if (kind === 'none') return null;
  const u = Math.max(W, H);
  const move = f * u * 0.0011;
  const k = (bright(wall) > 0.8 ? 0.75 : 0.34) * strength;
  if (kind === 'leaves') {
    const sway = Math.sin(f / 19 + seed) * 3.2;
    const dark = shade(wall, -0.62);
    const frond = (x: number, y: number, turn: number, size: number, key: number) => (
      <g key={key} transform={`translate(${x} ${y}) rotate(${turn + sway * (1 + key * 0.35)}) scale(${size})`}>
        {Array.from({ length: 9 }, (_, i) => {
          const at = i * 78;
          const len = 400 * Math.sin(((i + 1.6) / 11) * Math.PI);
          return [-1, 1].map((side) => (
            <path key={`${i}${side}`} d={`M ${at} 0 q ${len * 0.5} ${side * len * 0.2} ${len * 0.66} ${side * len} q ${-len * 0.42} ${-side * len * 0.3} ${-len * 0.66} ${-side * len}`} />
          ));
        })}
        <path d="M -60 -5 L 690 -2 L 690 2 L -60 5 Z" />
      </g>
    );
    return (
      <svg width={W} height={H} style={{ position: 'absolute', opacity: 0.3 * strength, filter: `blur(${u * 0.0055}px)` }}>
        <g fill={dark}>
          {frond(W * 1.04, H * 0.02, 142, u / 1500, 0)}
          {frond(W * 1.08, H * 0.3, 172, u / 1650, 1)}
          {frond(-W * 0.08, H * 0.94, -38, u / 1700, 2)}
        </g>
      </svg>
    );
  }
  const bars = kind === 'blinds' ? 9 : 0;
  const glow = shade(wall, 0.9);
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', opacity: k, filter: `blur(${u * 0.0032}px)` }}>
      <div style={{ position: 'absolute', left: W * 0.5 - u * 0.52 + move, top: H * 0.42 - u * 0.5, width: u * 0.95, height: u * 0.95, transform: 'skewX(-24deg) rotate(-7deg)' }}>
        {bars
          ? Array.from({ length: bars }, (_, i) => <div key={i} style={{ position: 'absolute', left: 0, right: 0, top: `${i * 11.4}%`, height: '6.2%', background: glow }} />)
          : [0, 1, 2].flatMap((c) => [0, 1].map((r) => <div key={`${c}${r}`} style={{ position: 'absolute', left: `${c * 34}%`, top: `${r * 51}%`, width: '31%', height: '48%', background: glow }} />))}
      </div>
    </div>
  );
};

/** The room the product is in: a lit wall, a floor from `horizon` down, light moving over both. */
export const Room: React.FC<{ set: SetColors; horizon: number; light?: 'window' | 'blinds' | 'leaves' | 'none'; seed?: number; children?: React.ReactNode }> = ({ set, horizon, light = 'window', seed = 0, children }) => {
  const { W, H } = useShape();
  const dark = bright(set.wall) < 0.3;
  return (
    <AbsoluteFill style={{ background: set.wall, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(${W * 0.95}px ${H * 0.62}px at 34% 22%, ${shade(set.wall, dark ? 0.24 : 0.5)}, ${see(set.wall, 0)} 72%), linear-gradient(115deg, ${see(set.wall, 0)} 45%, ${shade(set.wall, dark ? -0.45 : -0.17)} 118%)` }} />
      {children}
      <div style={{ position: 'absolute', left: 0, right: 0, top: horizon, bottom: 0, background: `linear-gradient(180deg, ${shade(set.floor, dark ? -0.2 : -0.12)} 0%, ${shade(set.floor, dark ? 0.06 : 0.02)} 26%, ${shade(set.floor, dark ? 0.16 : 0.28)} 62%, ${shade(set.floor, dark ? 0.02 : 0.04)} 100%)` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: horizon - H * 0.03, height: H * 0.034, background: `linear-gradient(180deg, ${see(set.wall, 0)}, ${shade(set.wall, dark ? -0.35 : -0.16)})`, opacity: 0.8 }} />
      <Light kind={light} seed={seed} wall={set.wall} />
    </AbsoluteFill>
  );
};

/** A block the product stands on: its top face at `top`, its front running out of the bottom of the frame. */
export const Block: React.FC<{ color: string; x: number; top: number; w: number; depth: number; h?: number; round?: number }> = ({ color, x, top, w, depth, h, round = 0.1 }) => {
  const { H } = useShape();
  const tall = h ?? H - top + 40;
  const r = w * round;
  return (
    <div style={{ position: 'absolute', left: x - w / 2, top: top - depth / 2, width: w, height: tall + depth / 2 }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: depth / 2, bottom: 0, background: `linear-gradient(90deg, ${shade(color, 0.16)}, ${shade(color, -0.05)} 45%, ${shade(color, -0.24)})`, borderRadius: `0 0 ${r}px ${r}px` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: depth / 2, height: H * 0.16, background: `linear-gradient(180deg, ${see('#000000', 0.12)}, transparent)` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: depth, borderRadius: '50%', background: `linear-gradient(100deg, ${shade(color, 0.5)}, ${shade(color, 0.16)} 60%, ${shade(color, -0.06)})` }} />
    </div>
  );
};

// ------------------------------------------------------------------------------------------------ the product

export const aspect = (p: Photo) => p.cut_width / Math.max(1, p.cut_height);
/** The largest width for this product inside a box: wide things fill the width, tall things the height. */
export const fit = (p: Photo, maxW: number, maxH: number) => Math.min(maxW, maxH * aspect(p));

export type Pose = { x: number; y: number; w: number; lift?: number; turn?: number; squash?: number; flip?: boolean; opacity?: number };

/** The shadow a product throws: a dark line where it touches, a long soft one away from the light. */
export const Shadow: React.FC<{ photo: Photo; pose: Pose; strength?: number; cast?: boolean }> = ({ photo, pose, strength = 1, cast = true }) => {
  const { x, y, w, lift = 0 } = pose;
  const h = w / aspect(photo);
  const up = Math.min(1, lift / (h * 0.9));
  const pad = w / 6;
  const castPad = w / 5;
  return (
    <>
      {cast ? (
        <Img src={file(photo, 'cast.webp')} style={{ position: 'absolute', left: x - w / 2 - castPad, top: y - h - castPad, width: w + 2 * castPad, height: h + 2 * castPad, transformOrigin: `50% ${((h + castPad) / (h + 2 * castPad)) * 100}%`, transform: `translate(${lift * 0.45}px, ${-h * 0.05}px) skewX(-52deg) scaleY(0.34)`, opacity: 0.2 * strength * (1 - up * 0.55) }} />
      ) : null}
      <Img src={file(photo, 'shadow.webp')} style={{ position: 'absolute', left: x - w / 2 - pad, top: y - h, width: w + 2 * pad, height: h + w / 6, transformOrigin: `50% ${(h / (h + w / 6)) * 100}%`, opacity: 0.92 * strength * Math.max(0, 1 - up * 7) }} />
      {up > 0 ? <div style={{ position: 'absolute', left: x - w * (0.5 - up * 0.1), top: y - h * 0.24, width: w * (1 - up * 0.2), height: h * 0.3, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(0,0,0,.62), rgba(0,0,0,.34) 45%, transparent)', opacity: strength * Math.min(1, up * 7) * (0.8 - up * 0.5) }} /> : null}
    </>
  );
};

/** The product itself. `y` is the floor it stands on, `lift` how far above it is, `squash` how hard it is pressed. */
export const Product: React.FC<{ photo: Photo; pose: Pose; src?: string; children?: React.ReactNode }> = ({ photo, pose, src = 'cut.webp', children }) => {
  const { x, y, w, lift = 0, turn = 0, squash = 0, flip = false, opacity = 1 } = pose;
  const h = w / aspect(photo);
  return (
    <div style={{ position: 'absolute', left: x - w / 2, top: y - h - lift, width: w, height: h, transformOrigin: '50% 96%', transform: `rotate(${turn}deg) scale(${1 + squash * 0.055}, ${1 - squash * 0.085})`, opacity }}>
      <Img src={file(photo, src)} style={{ position: 'absolute', width: '100%', height: '100%', transform: flip ? 'scaleX(-1)' : undefined }} />
      {children}
    </div>
  );
};

/** A band of light running over the product only. */
export const Glint: React.FC<{ photo: Photo; at: number; strength?: number }> = ({ photo, at, strength = 0.5 }) => (
  <div style={{ position: 'absolute', inset: 0, opacity: strength, WebkitMaskImage: `url(${file(photo, 'cut.webp')})`, WebkitMaskSize: '100% 100%', background: `linear-gradient(105deg, transparent ${at - 16}%, rgba(255,255,255,.85) ${at}%, transparent ${at + 13}%)` }} />
);

/** Another product close to the lens, out of focus: depth in front of the scene. */
export const Near: React.FC<{ photo: Photo; x: number; y: number; w: number; turn?: number; opacity?: number }> = ({ photo, x, y, w, turn = 0, opacity = 1 }) => {
  const k = 1.4;
  return <Img src={file(photo, 'near.webp')} style={{ position: 'absolute', left: x - (w * k) / 2, top: y - (w * k) / aspect(photo) / 2, width: w * k, transform: `rotate(${turn}deg)`, opacity }} />;
};

// ------------------------------------------------------------------------------------------------ words

let ruler: CanvasRenderingContext2D | null = null;
const widthOf = (text: string, font: string, weight: number) => {
  ruler ??= document.createElement('canvas').getContext('2d');
  if (!ruler) return text.length * 55;
  ruler.font = `${weight} 100px ${font}`;
  return ruler.measureText(text).width - text.length * 2.6; // the tracking below
};
export type Box = { x: number; y: number; w: number; h: number };

/** Break the words into the lines that let them be largest inside the box, with even line lengths. */
export const setLines = (text: string, box: Box, font: string, weight: number, max: number, min: number, leading: number) => {
  const words = text.split(/\s+/).filter(Boolean);
  let best = { size: 0, lines: [text] };
  const total = 1 << Math.max(0, words.length - 1);
  for (let mask = 0; mask < Math.min(total, 512); mask++) {
    const lines: string[][] = [[words[0] ?? '']];
    for (let i = 1; i < words.length; i++) (mask >> (i - 1)) & 1 ? lines.push([words[i]]) : lines[lines.length - 1].push(words[i]);
    if (lines.length > 4) continue;
    const texts = lines.map((l) => l.join(' '));
    const widths = texts.map((t) => widthOf(t.replace(/\*/g, ''), font, weight));
    const widest = Math.max(...widths);
    const size = Math.min(max, (box.w / widest) * 100, box.h / (lines.length * leading));
    const score = size * (1 - 0.1 * (1 - Math.min(...widths) / widest)) * (1 - 0.015 * lines.length);
    if (score > best.size * 1.0001) best = { size: score, lines: texts };
  }
  const widest = Math.max(...best.lines.map((t) => widthOf(t.replace(/\*/g, ''), font, weight)));
  return { lines: best.lines, size: Math.max(min, Math.min(max, (box.w / widest) * 100, box.h / (best.lines.length * leading))) };
};

/**
 * The words, as large as their box allows. A word the storyboard marks with *stars* sits on a block of the brand's accent.
 * `plate` puts every line on a solid block, for words over a photo or over the product. `at` is the frame they arrive.
 */
export const Words: React.FC<{ text: string; box: Box; color: string; accent: string; onAccent: string; at?: number; align?: 'left' | 'center'; max?: number; min?: number; plate?: string; valign?: 'top' | 'middle' | 'bottom'; weight?: number; nudge?: number }> = ({ text, box, color, accent, onAccent, at = -14, align = 'left', max, min, plate, valign = 'top', weight = 700, nudge = 0 }) => {
  const f = useCurrentFrame();
  const { brand, width, height } = useFilm();
  const tall = height > width;
  const leading = plate ? 1.2 : 1.02;
  const big = max ?? (tall ? 196 : 168);
  const { lines, size } = setLines(text, box, brand.font, weight, big, min ?? (tall ? 84 : 60), leading);
  let n = 0;
  return (
    <div style={{ position: 'absolute', left: box.x, top: box.y + nudge, width: box.w, height: box.h, display: 'flex', flexDirection: 'column', justifyContent: valign === 'top' ? 'flex-start' : valign === 'bottom' ? 'flex-end' : 'center', alignItems: align === 'left' ? 'flex-start' : 'center', fontFamily: brand.font, fontWeight: weight, fontSize: size, lineHeight: leading, letterSpacing: '-0.026em', color }}>
      {lines.map((line, i) => {
        const lineIn = out(f, at + i * 3, at + i * 3 + 15);
        return (
          <div key={i} style={{ whiteSpace: 'nowrap', display: 'flex', gap: '0.24em', ...(plate ? { background: plate, padding: '0 0.17em', marginLeft: align === 'left' ? '-0.06em' : 0, transformOrigin: '0 50%', clipPath: `inset(0 ${(1 - lineIn) * 100}% 0 0)`, marginTop: i ? '-0.012em' : 0 } : {}) }}>
            {line.split(' ').map((w, j) => {
              const p = plate ? 1 : out(f, at + n * 2.2, at + n * 2.2 + 17); // on a plate the words come with it
              n += 1;
              const star = /^\*(.+?)\*([.,!?]?)$/.exec(w);
              return (
                <span key={j} style={{ display: 'inline-block', overflow: 'hidden', padding: '0.02em 0.03em 0.13em', margin: '-0.02em -0.03em -0.13em' }}>
                  <span style={{ display: 'inline-block', transform: `translateY(${(1 - p) * 108}%) rotate(${(1 - p) * 5}deg)`, transformOrigin: '0 100%', ...(star ? { background: accent, color: onAccent, padding: '0 0.12em', borderRadius: '0.06em' } : {}) }}>{star ? star[1] + star[2] : w.replace(/\*/g, '')}</span>
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

/** Load the brand's font before the first frame. A variable font's weight range is read from the file by the browser. */
export const useBrandFont = (family: string, src?: string) => {
  const [handle] = React.useState(() => (src ? delayRender(`font ${family}`) : null));
  const [ready, setReady] = React.useState(!src);
  React.useEffect(() => {
    if (!src || handle === null) return;
    new FontFace(family, `url(${staticFile(src)})`, { weight: '100 1000' }).load().then((face) => {
      (document.fonts as unknown as { add: (f: FontFace) => void }).add(face);
      setReady(true);
      continueRender(handle);
    });
  }, [family, src, handle]);
  return ready;
};

export const speck = (seed: string | number, a: number, b: number) => a + random(seed) * (b - a);
