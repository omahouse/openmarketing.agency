// The scenes. Each fills the frame in both shapes, keeps the product large, and is already moving on its first frame.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import {
  Block, Box, Glint, Light, Near, Photo, Pose, Product, Room, Scene, SetColors, Shadow, Words, aspect, boing, bright, file, fit,
  hopping, inOut, knock, mix, out, see, setLines, shade, speck, useFilm, useShape,
} from './basics';
import { Action } from './actions';
import { LEAD, eventsOf } from './timing.mjs';

type View = React.FC<{ s: Scene }>;
type Events = Record<string, any>;
const useEvents = (s: Scene): Events => eventsOf(s, useFilm().beat);
const sum = (list: number[], f: number, of: (since: number) => number) => list.reduce((t, l) => t + (f >= l ? of(f - l) : 0), 0);

type CopyProps = { s: Scene; box: Box; align?: 'left' | 'center'; plate?: boolean; valign?: 'top' | 'middle' | 'bottom'; nudge?: number; set?: SetColors };
/** The scene's words: the main line, and `more` under it a moment later. */
const Copy: React.FC<CopyProps> = ({ s, box, align = 'left', plate = false, valign = 'top', nudge = 0, set = s.set }) => {
  const { brand } = useFilm();
  const { tall } = useShape();
  const at = s.first ? -15 : LEAD;
  const colors = { color: set.ink, accent: set.accent, onAccent: set.onAccent, plate: plate ? set.wall : undefined };
  if (!s.more) return <Words text={s.words} box={box} align={align} valign={valign} nudge={nudge} at={at} {...colors} />;
  const [leading, tight] = plate ? [1.2, 1.2] : [1.02, 1.08];
  const [big, small] = tall ? [84, 80] : [60, 56];
  const main = { ...box, h: box.h * 0.6 };
  const top = setLines(s.words, main, brand.font, 700, tall ? 196 : 168, big, leading);
  const used = top.lines.length * top.size * leading;
  const gap = tall ? 26 : 22;
  const rest = { ...box, h: box.h - main.h - gap };
  const under = setLines(s.more, rest, brand.font, 560, tall ? 92 : 72, small, tight);
  const all = used + gap + under.lines.length * under.size * tight;
  const y = valign === 'top' ? box.y : valign === 'middle' ? box.y + (box.h - all) / 2 : box.y + box.h - all;
  return (
    <>
      <Words text={s.words} box={{ ...main, y }} align={align} nudge={nudge} at={at} {...colors} />
      <Words text={s.more} box={{ ...rest, y: y + used + gap }} align={align} nudge={nudge * 0.6} at={Math.max(at + 9, Math.round(s.frames * 0.2))} max={tall ? 92 : 72} min={small} weight={560} {...colors} />
    </>
  );
};

/** Where words go when the product has its own place: above it in a tall frame, beside it in a wide one. */
const useWordBox = (): Box => {
  const { W, H, tall } = useShape();
  return tall ? { x: 72, y: 222, w: W - 144, h: 500 } : { x: 104, y: 130, w: W * 0.315, h: H - 300 };
};

/** The product's main place: low and wide in a tall frame, on the right in a wide one. */
const usePlace = (p: Photo, grow = 1): Pose => {
  const { W, H, tall } = useShape();
  return tall
    ? { x: W / 2, y: H * 0.81, w: fit(p, W * 0.98 * grow, H * 0.42) }
    : { x: W * 0.705, y: H * 0.875, w: fit(p, W * 0.585 * grow, H * 0.77) };
};

/** Products so narrow that two of them stand better side by side, even in a tall frame. */
const narrow = (photos: Photo[]) => photos.every((p) => aspect(p) < 0.85);

/** The block under the product in its main place. */
const Stand: React.FC<{ at: Pose; h: number; color: string }> = ({ at, h, color }) => {
  const { W, tall } = useShape();
  return <Block color={color} x={at.x} top={at.y - h * 0.05} w={tall ? W * 1.22 : W * 0.72} depth={Math.min(h * 0.42, W * 0.26)} />;
};

// ------------------------------------------------------------------------------------------------ drop

const Drop: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { land: [land], hops } = useEvents(s);
  const p = s.photos[0];
  const at = usePlace(p);
  const h = at.w / aspect(p);
  // it falls with gravity, hits, and bounces twice, lower each time
  const early = s.first ? 5 : 0;
  const t = f + early;
  const hit = land + early;
  const up = H * (s.first ? 0.16 : tall ? 0.34 : 0.42); // the first frame is also the poster: nothing over the words
  let lift = t < hit ? up * (1 - (t / hit) ** 2) : 0;
  for (const [a, len, k] of [[hit, 13, 0.13], [hit + 13, 8, 0.035]]) if (t > a && t < a + len) lift = up * k * 4 * ((t - a) / len) * (1 - (t - a) / len);
  const hop = hopping(f, hops);
  const since = f - land;
  const turn = t < hit ? mix(-13, 2, t / hit) : 2 * knock(since, 0.4, 0.1) + hop.lift * -3.4;
  const pose = { ...at, lift: lift + hop.lift * h * 0.13, squash: knock(since) * 1.6 + hop.squash * 0.8, turn };
  const shake = knock(since, 1.1, 0.24) * H * 0.012;
  const puff = out(f, land, land + 15);
  return (
    <AbsoluteFill style={{ transform: `translateY(${shake}px) scale(${1.012 + f * 0.00055})`, transformOrigin: `${(at.x / W) * 100}% 80%` }}>
      <Room set={s.set} horizon={H * (tall ? 0.6 : 0.62)} light="window" seed={s.seed} />
      <Stand at={at} h={h} color={s.set.floor} />
      <Shadow photo={p} pose={pose} />
      <Product photo={p} pose={pose}><Glint photo={p} at={-30 + (((f + 8) * 5) % 260)} strength={0.32} /></Product>
      {since >= 0 && since < 15 ? Array.from({ length: 16 }, (_, i) => {
        const r = speck(`d${i}`, 0.006, 0.017) * W * (1 - puff * 0.7);
        const x = at.x + (i % 2 ? 1 : -1) * (at.w * 0.4 + puff * W * speck(`x${i}`, 0.04, 0.2));
        return <div key={i} style={{ position: 'absolute', left: x, top: at.y - puff * H * speck(`y${i}`, 0.01, 0.075), width: r * 2, height: r * 2, borderRadius: '50%', background: shade(s.set.floor, 0.5), opacity: (1 - puff) * 0.9 }} />;
      }) : null}
      <Copy s={s} box={useWordBox()} valign={tall ? 'top' : 'middle'} nudge={-knock(since) * H * 0.012} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ closeup

type CoverProps = { p: Photo; src: string; zoom?: number; dx?: number; dy?: number; turn?: number };
/** A photo filling the frame around its product. `src`: the whole photo, the photo without the product, or only it. */
const Cover: React.FC<CoverProps> = ({ p, src, zoom = 1.1, dx = 0, dy = 0, turn = 0 }) => {
  const { W, H } = useShape();
  const k = Math.max(W / p.width, H / p.height) * zoom;
  const w = p.width * k;
  const h = p.height * k;
  const cx = (p.box[0] + p.box[2] / 2) * w;
  const cy = (p.box[1] + p.box[3] / 2) * h;
  const left = Math.min(0, Math.max(W - w, W / 2 - cx + dx * W));
  const top = Math.min(0, Math.max(H - h, H * 0.55 - cy + dy * H));
  return <Img src={file(p, src)} style={{ position: 'absolute', left, top, width: w, height: h, maxWidth: 'none', transform: `rotate(${turn}deg)` }} />;
};

const Sweep: React.FC<{ at: number }> = ({ at }) => (
  <AbsoluteFill style={{ background: `linear-gradient(112deg, transparent ${at - 24}%, rgba(255,250,235,.42) ${at - 2}%, rgba(255,250,235,.42) ${at + 3}%, transparent ${at + 20}%)` }} />
);

const Closeup: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const p = s.photos[0];
  const go = out(f + 14, 0, s.frames + 40);
  const box: Box = tall ? { x: 72, y: 236, w: W - 144, h: 420 } : { x: 104, y: H * 0.54, w: W * 0.6, h: H * 0.36 };
  const words = <Copy s={s} box={box} plate valign={tall ? 'top' : 'bottom'} />;
  if (!p.cut) {
    return (
      <AbsoluteFill style={{ overflow: 'hidden', background: s.set.wall }}>
        <Cover p={p} src="photo.jpg" zoom={mix(1.42, 1.16, go)} dx={mix(-0.13, 0.05, go)} dy={mix(0.06, -0.03, go)} />
        <Sweep at={mix(-40, 150, f / s.frames)} />
        <Light kind="leaves" seed={s.seed} wall={p.ground} strength={1.5} />
        {words}
      </AbsoluteFill>
    );
  }
  const real = p.width * p.box[2] * 2.15; // a photo only has so much detail to show
  const w = Math.max(fit(p, W * (tall ? 1.35 : 0.95), H * 1.1), Math.min(real, fit(p, W * (tall ? 1.95 : 1.2), H * (tall ? 1 : 1.75))));
  const pose = { x: mix(W * (tall ? 1 : 0.72), W * (tall ? 0.3 : 0.46), go), y: mix(H * (tall ? 0.96 : 1.25), H * (tall ? 0.87 : 1.12), go), w, turn: mix(-15, -5, go) };
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * 0.7} light="blinds" seed={s.seed} />
      <Shadow photo={p} pose={{ ...pose, turn: 0 }} strength={0.8} />
      <Product photo={p} pose={pose}><Glint photo={p} at={mix(-20, 130, f / s.frames)} strength={0.55} /></Product>
      <Near photo={s.photos[1] ?? p} x={mix(W * 1.25, -W * 0.5, f / s.frames)} y={H * (tall ? 0.985 : 1.06)} w={W * (tall ? 0.95 : 0.5)} turn={18} />
      {words}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ slide

const Slide: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { brake, go } = useEvents(s);
  const p = s.photos[0];
  const at = usePlace(p, 1.05);
  const arrive = out(f, -3, brake + 9);
  const leave = f > go ? ((f - go) / 9) ** 2 : 0;
  const x = at.x + (1 - arrive) * W * (s.first ? 0.62 : 1.15) - leave * W * 1.2 - (f / s.frames) * W * 0.035;
  const lean = f >= brake ? 7 * knock(f - brake, 0.33, 0.12) : mix(-8, 7, Math.max(0, f / brake));
  const pose = { ...at, x, turn: f > go ? -leave * 9 : lean * 0.8, squash: knock(f - brake) * 0.7 };
  const run = (1 - arrive) * 1.1 + leave * 0.6 + f * 0.0045; // how far the camera has travelled
  const dark = bright(s.set.wall) < 0.3;
  const passing = (i: number, n: number, span: number, depth: number) => ((((i * span) / n - run * W * depth) % span) + span) % span;
  const arch = (i: number, depth: number, w: number, top: number, tone: number) => (
    <div key={`${depth}${i}`} style={{ position: 'absolute', left: passing(i, 3, W * 1.9, depth) - W * 0.45, top: H * top, width: W * w, bottom: 0, background: `linear-gradient(90deg, ${shade(s.set.wall, tone + 0.09)}, ${shade(s.set.wall, tone - 0.09)})`, borderRadius: `${W * w * 0.5}px ${W * w * 0.5}px 0 0` }} />
  );
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * (tall ? 0.66 : 0.68)} light="none">
        {[0, 1, 2].map((i) => arch(i, 0.28, tall ? 0.42 : 0.2, tall ? 0.39 + (i % 2) * 0.05 : 0.2 + (i % 2) * 0.12, dark ? 0.14 : -0.09))}
        {[0, 1, 2].map((i) => arch(i, 0.55, tall ? 0.3 : 0.14, tall ? 0.5 + (i % 2) * 0.05 : 0.38 + (i % 2) * 0.1, dark ? 0.24 : 0.28))}
      </Room>
      {Array.from({ length: 7 }, (_, i) => (
        <div key={i} style={{ position: 'absolute', left: passing(i, 7, W * 1.6, 1.5) - W * 0.3, top: H * (0.9 + (i % 3) * 0.03), width: W * 0.2, height: H * 0.007, borderRadius: 99, background: shade(s.set.floor, 0.6), opacity: 0.75 }} />
      ))}
      <Shadow photo={p} pose={pose} />
      <Product photo={p} pose={pose}><Glint photo={p} at={mix(140, -30, f / s.frames)} strength={0.4} /></Product>
      <Near photo={s.photos[1] ?? p} x={mix(-W * 0.55, W * 1.7, f / (s.frames * 0.8))} y={H * (tall ? 0.985 : 1.04)} w={W * (tall ? 0.9 : 0.42)} turn={-12} />
      <Copy s={s} box={useWordBox()} valign={tall ? 'top' : 'middle'} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ swap

/** A slanted edge crossing the frame: what is on the new side of it, `p` of the way (0..1). */
const wipe = (p: number, back: boolean) =>
  p >= 1 ? undefined : back ? `polygon(0 0, ${p * 130}% 0, ${p * 130 - 30}% 100%, 0 100%)` : `polygon(${130 - p * 130}% 0, 130% 0, 130% 100%, ${100 - p * 130}% 100%)`;

const Swap: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { swaps } = useEvents(s) as { swaps: number[] };
  const hop = hopping(f, swaps, 9);
  const base = H * (tall ? 0.79 : 0.9);
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: s.sets[0].wall }}>
      {s.photos.map((p, i) => {
        const came = i ? swaps[i - 1] : -12;
        const share = i ? inOut(f, came - 5, came + 5) : 1;
        if (share <= 0 || (i < swaps.length && f > swaps[i] + 6)) return null;
        const set = s.sets[i];
        const w = tall ? fit(p, W, H * 0.385) : fit(p, W * 0.62, H * 0.72);
        const h = w / aspect(p);
        const pose = { x: tall ? W / 2 : W * 0.69, y: base, w: w * (1 + 0.0007 * (f - came)), lift: hop.lift * h * 0.2, squash: hop.squash * 0.9, turn: -hop.lift * 5 };
        const label = s.labels?.[i];
        const ink = { color: set.ink, accent: set.accent, onAccent: set.onAccent, align: tall ? ('center' as const) : ('left' as const) };
        return (
          <AbsoluteFill key={i} style={{ clipPath: wipe(share, i % 2 === 1) }}>
            <Room set={set} horizon={H * (tall ? 0.64 : 0.66)} light="window" seed={s.seed + i} />
            <Block color={set.floor} x={pose.x} top={base - h * 0.05} w={tall ? W * 1.25 : W * 0.74} depth={Math.min(h * 0.4, W * 0.26)} />
            <Shadow photo={p} pose={pose} />
            <Product photo={p} pose={pose} />
            {label ? <Words text={label} at={i ? came - 7 : -14} max={tall ? 190 : 170} box={tall ? { x: 72, y: 400, w: W - 144, h: 300 } : { x: 104, y: H * 0.46, w: W * 0.36, h: H * 0.38 }} {...ink} /> : null}
            <Words text={s.words} at={-20} max={label ? (tall ? 100 : 84) : undefined} weight={label ? 560 : 700} valign={label || tall ? 'top' : 'middle'}
              box={tall ? { x: 72, y: 222, w: W - 144, h: label ? 160 : 430 } : { x: 104, y: H * 0.17, w: W * 0.36, h: H * (label ? 0.26 : 0.62) }} {...ink} />
          </AbsoluteFill>
        );
      })}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ duo

const Duo: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const stacked = tall && !narrow(s.photos);
  const { meet } = useEvents(s);
  const [a, b] = s.photos;
  const away = 1 - boing(f + (s.first ? 5 : 1), 0.2, 0.15);
  const k = f / s.frames;
  const size = (p: Photo) => (stacked ? fit(p, W, H * 0.31) : fit(p, W * 0.56, H * (tall ? 0.5 : 0.62)));
  const bump = knock(f - meet, 0.5, 0.14);
  const base = H * (tall ? 0.88 : 0.93);
  const one = stacked
    ? { x: W * (0.57 - 0.04 * k + away * 0.9), y: H * 0.635, w: size(a), turn: -4 + 3 * bump }
    : { x: W * (0.29 + 0.02 * k - away * 0.6), y: base, w: size(a), turn: 2 * bump };
  const two = stacked
    ? { x: W * (0.43 + 0.04 * k - away * 0.9), y: H * 0.925, w: size(b), turn: 3 - 3 * bump }
    : { x: W * (0.71 - 0.02 * k + away * 0.6), y: base, w: size(b), turn: -2 * bump };
  const cut = stacked ? `polygon(0 ${67 + bump}%, 100% ${62 - bump}%, 100% 100%, 0 100%)` : `polygon(${54 + bump}% 0, 100% 0, 100% 100%, ${46 - bump}% 100%)`;
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.sets[0]} horizon={H * (stacked ? 0.5 : 0.7)} light="leaves" seed={s.seed} />
      <Shadow photo={a} pose={one} />
      <Product photo={a} pose={one} />
      <AbsoluteFill style={{ clipPath: cut }}><Room set={s.sets[1]} horizon={H * (stacked ? 0.78 : 0.7)} light="blinds" seed={s.seed + 1} /></AbsoluteFill>
      <Shadow photo={b} pose={two} />
      <Product photo={b} pose={two}><Glint photo={b} at={mix(-30, 140, k)} strength={0.4} /></Product>
      <Copy s={s} align="center" plate={!stacked} set={s.sets[0]} box={tall ? { x: 72, y: 222, w: W - 144, h: 330 } : { x: W * 0.08, y: 72, w: W * 0.84, h: H * 0.2 }} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ pile

// the heap, bottom first: where each one ends up, as shares of the frame, and how it leans
const HEAP_TALL = [[0.27, 0.965, -5], [0.79, 0.945, 6], [0.4, 0.79, 7], [0.78, 0.745, -9], [0.3, 0.63, -7], [0.64, 0.575, 5]];
const HEAP_WIDE = [[0.2, 0.99, -4], [0.55, 1.0, 3], [0.87, 0.98, -5], [0.4, 0.77, 6], [0.75, 0.75, -6], [0.6, 0.53, 4]];

const Pile: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { lands } = useEvents(s) as { lands: number[] };
  const jolt = sum(lands, f, (t) => knock(t, 0.8, 0.26));
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * (tall ? 0.8 : 0.84)} light="window" seed={s.seed} />
      <AbsoluteFill style={{ transform: `translateY(${jolt * H * 0.004}px)` }}>
        {lands.map((land, i) => {
          const p = s.photos[i % s.photos.length];
          const [sx, sy, lean] = (tall ? HEAP_TALL : HEAP_WIDE)[i];
          const fall = s.first && i < 2 ? 1 : Math.min(1, (f - land + 10) / 10);
          if (fall <= 0) return null;
          const settle = sum(lands.slice(i + 1), f, (t) => knock(t, 0.7, 0.2));
          const pose = {
            x: sx * W + settle * 3, y: sy * H + settle * H * 0.004, w: fit(p, W * (tall ? 0.74 : 0.4), H * (tall ? 0.24 : 0.42)),
            turn: fall < 1 ? mix(lean - 24, lean, fall) : lean + 3 * knock(f - land, 0.5, 0.15) + Math.sin(f / 23 + i) * 0.7,
            lift: (1 - fall * fall) * (H * sy + 60), squash: knock(f - land) * 1.2,
          };
          return (
            <React.Fragment key={i}>
              <Shadow photo={p} pose={{ ...pose, turn: 0 }} cast={false} strength={0.75} />
              <Product photo={p} pose={pose} />
            </React.Fragment>
          );
        })}
      </AbsoluteFill>
      <Copy s={s} box={tall ? { x: 72, y: 222, w: W - 144, h: 400 } : { x: 104, y: 92, w: W * 0.33, h: H * 0.42 }} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ photo

const Lifestyle: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const p = s.photos[0];
  const go = out(f + 16, 0, s.frames + 50);
  const zoom = mix(1.3, 1.12, go);
  const box: Box = tall ? { x: 72, y: 236, w: W - 144, h: 430 } : { x: 104, y: H * 0.54, w: W * 0.6, h: H * 0.36 };
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: p.ground }}>
      {p.cut ? (
        <>
          <Cover p={p} src="plate.jpg" zoom={zoom} dx={mix(-0.045, 0, go)} />
          <Cover p={p} src="layer.webp" zoom={zoom * mix(1.055, 1, go)} dx={mix(0.035, 0, go)} />
        </>
      ) : <Cover p={p} src="photo.jpg" zoom={zoom} dx={mix(0.06, -0.02, go)} />}
      <Sweep at={mix(-30, 160, f / s.frames)} />
      <Light kind="leaves" seed={s.seed} wall={p.ground} strength={1.7} />
      <Copy s={s} box={box} plate valign={tall ? 'top' : 'bottom'} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ clip

/** Real footage, one picture a frame: exact in every render, with nothing to decode in the browser. */
const Clip: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const box: Box = tall ? { x: 72, y: 236, w: W - 144, h: 430 } : { x: 104, y: H * 0.54, w: W * 0.6, h: H * 0.36 };
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: '#111' }}>
      <Img src={staticFile(`${s.clip}/${String(f).padStart(4, '0')}.jpg`)} style={{ width: W, height: H }} />
      <Copy s={s} box={box} plate valign={tall ? 'top' : 'bottom'} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ snap

const Snap: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { snaps } = useEvents(s) as { snaps: number[] };
  const p = s.photos[0];
  const at = usePlace(p, 1.02);
  const h = at.w / aspect(p);
  const bump = sum(snaps, f, (t) => knock(t));
  const last = snaps[snaps.length - 1];
  const hop = hopping(f, [last + 18, last + 48].filter((v) => v < s.frames - 4));
  const pose = { ...at, squash: bump * 0.7 + hop.squash, turn: bump * 1.6 - hop.lift * 5 + Math.sin(f / 17) * 0.8, lift: hop.lift * h * 0.15 };
  const far = W * (tall ? 0.42 : 0.24);
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * (tall ? 0.6 : 0.62)} light="blinds" seed={s.seed} />
      <Stand at={at} h={h} color={s.set.floor} />
      <Shadow photo={p} pose={pose} />
      <Product photo={p} pose={pose} src="bare.webp">
        {p.parts.map((part, i) => {
          const land = snaps[i] ?? 0;
          const t = Math.min(1, Math.max(0, (f - land + 12) / 12));
          const here = 1 - (1 - t) * (1 - t);
          const angle = -2.5 + (i / Math.max(1, p.parts.length - 1)) * 1.9;
          const size = part.w * at.w;
          const px = part.x * at.w;
          const py = part.y * h;
          // before its turn each part hangs in the air around the product
          const fromX = Math.cos(angle) * far;
          const fromY = Math.sin(angle) * far * 0.8 + Math.sin(f / 9 + i * 2) * W * 0.008;
          const ring = f >= land && f < land + 12 ? out(f, land, land + 12) : 0;
          const r = size * (0.6 + ring);
          return (
            <React.Fragment key={i}>
              {ring > 0 ? <div style={{ position: 'absolute', left: px + size / 2 - r, top: py + (part.h * h) / 2 - r, width: r * 2, height: r * 2, borderRadius: '50%', border: `${size * 0.16 * (1 - ring)}px solid ${s.set.accent}` }} /> : null}
              <Img src={file(p, part.file)} style={{ position: 'absolute', left: px + mix(fromX, 0, here), top: py + mix(fromY, 0, here), width: size, height: part.h * h, transform: `scale(${mix(1.9, 1, here) + 0.25 * knock(f - land)}) rotate(${mix(-50 + i * 25, 0, here)}deg)` }} />
            </React.Fragment>
          );
        })}
      </Product>
      <Copy s={s} box={{ ...useWordBox(), ...(tall ? { h: 400 } : {}) }} valign={tall ? 'top' : 'middle'} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ word

const BigWord: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { brand } = useFilm();
  const p = s.photos[0];
  const word = s.words.replace(/\*/g, '');
  const rows = tall ? 4 : 2;
  const front = rows - 1; // the last row passes in front of the product, the others behind it
  const rowH = H / rows;
  const { size } = setLines(word.replace(/ /g, '\u00a0'), { x: 0, y: 0, w: W * (tall ? 0.9 : 0.84), h: rowH * 1.06 }, brand.font, 700, 900, 100, 0.92);
  const k = f / s.frames;
  const at = { x: W * (tall || !s.more ? 0 : 0.1) + W * mix(0.56, 0.46, out(f + 6, 0, s.frames)), y: H * (tall ? 0.735 : 0.9), w: fit(p, W * (tall ? 1.02 : 0.6), H * (tall ? 0.5 : 0.74)) };
  const h = at.w / aspect(p);
  const rise = boing(f + (s.first ? 7 : 2), 0.17, 0.12);
  const pose = { ...at, lift: h * 0.16 + (rise - 1) * h * 0.9 + Math.sin(f / 13) * H * 0.008, turn: mix(9, -8, k) };
  const row = (i: number, hollow = false) => (
    <div key={i} style={{ position: 'absolute', left: 0, width: W, top: i * rowH, height: rowH, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ whiteSpace: 'nowrap', fontFamily: brand.font, fontWeight: 700, fontSize: size, lineHeight: 0.92, letterSpacing: '-0.04em', ...(hollow ? { color: 'transparent', WebkitTextStroke: `${size * 0.016}px ${s.set.ink}`, paintOrder: 'stroke' } : { color: s.set.ink }), transform: `translateX(${(i % 2 ? 1 : -1) * mix(W * 0.05, -W * 0.05, out(f + 5, 0, s.frames * 0.9))}px)` }}>{word}</div>
    </div>
  );
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * 1.2} light="blinds" seed={s.seed} />
      {Array.from({ length: front }, (_, i) => (i === 0 && s.more ? null : row(i, i % 2 === 1)))}
      <Img src={file(p, 'cast.webp')} style={{ position: 'absolute', left: pose.x - at.w * 0.7 + W * 0.04, top: pose.y - h * 1.2 - pose.lift + H * 0.035, width: at.w * 1.4, height: h + at.w * 0.4, opacity: 0.32, transform: `rotate(${pose.turn}deg)` }} />
      <Product photo={p} pose={pose}><Glint photo={p} at={mix(-30, 150, k)} strength={0.4} /></Product>
      {row(front)}
      {s.more ? <Words text={s.more} at={s.first ? -12 : LEAD + 8} weight={600} max={tall ? 128 : 110} color={s.set.ink} accent={s.set.accent} onAccent={s.set.onAccent}
        box={tall ? { x: 72, y: 222, w: W - 144, h: 250 } : { x: 104, y: 96, w: W * 0.36, h: H * 0.3 }} /> : null}
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ split

const Split: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const stacked = tall && !narrow(s.photos);
  const { left, right, even } = useEvents(s);
  // the dividing edge gives each side its turn, then settles in the middle
  const share = 0.5 + 0.13 * inOut(f, left - 10, left + 5) - 0.26 * inOut(f, right - 6, right + 7) + 0.13 * inOut(f, even - 6, even + 8);
  const head = stacked ? H * 0.235 : 0;
  const line = stacked ? head + (H - head) * share : W * share;
  const side = (i: number) => {
    const p = s.photos[i];
    const set = s.sets[i];
    const area = stacked ? { x: 0, w: W, y: i ? line : 0, h: i ? H - line : line } : { y: 0, h: H, x: i ? line : 0, w: i ? W - line : line };
    const grow = mix(0.86, 1.06, ((i ? 1 - share : share) - 0.37) / 0.26);
    const w = stacked ? fit(p, W * 0.98 * grow, area.h - (i ? 0 : head) - H * (i ? 0.14 : 0.055)) : fit(p, W * 0.52, H * (tall ? 0.5 : 0.53)) * grow;
    const hop = hopping(f, [(i ? right : left) + 6, even + 8]);
    const pose = {
      x: stacked ? W * (i ? 0.47 : 0.53) + Math.sin(f / 21 + i) * 6 : area.x + area.w / 2, y: stacked ? area.y + area.h - H * (i ? 0.115 : 0.03) : H * (tall ? 0.88 : 0.93),
      w, lift: hop.lift * w * 0.08, squash: hop.squash * 0.8, turn: -hop.lift * 4,
    };
    return (
      <AbsoluteFill key={i} style={{ clipPath: `inset(${area.y}px ${W - area.x - area.w}px ${H - area.y - area.h}px ${area.x}px)` }}>
        <Room set={set} horizon={stacked ? area.y + area.h - H * 0.12 : H * 0.72} light={i ? 'blinds' : 'window'} seed={s.seed + i} />
        <Shadow photo={p} pose={pose} />
        <Product photo={p} pose={pose} />
        <Words text={s.labels?.[i] ?? ''} at={i * 4 - (s.first ? 14 : 0)} max={tall ? 108 : 116} min={tall ? 84 : 60} align={stacked ? 'left' : 'center'}
          box={stacked ? { x: 72, y: (i ? area.y : head) + 26, w: W * 0.55, h: 130 } : { x: area.x + 30, y: H * (tall ? 0.235 : 0.27), w: Math.max(200, area.w - 60), h: 170 }} color={set.ink} accent={set.accent} onAccent={set.onAccent} />
      </AbsoluteFill>
    );
  };
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      {side(0)}
      {side(1)}
      <Copy s={{ ...s, more: undefined }} set={s.sets[0]} plate={!stacked} align={stacked ? 'left' : 'center'} box={tall ? { x: 72, y: 214, w: W - 144, h: 240 } : { x: W * 0.12, y: 70, w: W * 0.76, h: 150 }} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ step

const Step: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { brand } = useFilm();
  const { act, done } = useEvents(s);
  const p = s.photos[0];
  const at = usePlace(p, tall ? 0.98 : 1);
  const h = at.w / aspect(p);
  const away = 1 - boing(f + (s.first ? 8 : 3), 0.2, 0.16);
  const joy = hopping(f, [done + 13, done + 35].filter((v) => v < s.frames));
  const busy = f > act && f < done;
  const press = busy && s.action === 'squeeze' ? Math.max(0, Math.sin(((f - act) / 13) * Math.PI)) * 2.4 : 0;
  const pose = { ...at, x: at.x + away * W * 0.5, turn: away * 8 + (busy ? Math.sin(f / 2.6) * 0.55 : 0) - joy.lift * 4, lift: joy.lift * h * 0.12, squash: joy.squash + press };
  const act3 = { s, pose, h, act, done };
  const box = useWordBox();
  const words = !s.number ? box : tall ? { x: 322, y: 236, w: W - 394, h: 440 } : { ...box, y: H * 0.35, h: H * (s.action === 'wash' ? 0.3 : 0.5) }; // above the water
  const seen = out(f, s.first ? -14 : 1, 19);
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * (tall ? 0.62 : 0.64)} light={s.action === 'dry' ? 'leaves' : 'window'} seed={s.seed} />
      <Action {...act3} layer="behind" />
      <Shadow photo={p} pose={pose} />
      <Product photo={p} pose={pose}><Action {...act3} layer="on" /></Product>
      <Action {...act3} layer="front" />
      {s.number ? <div style={{ position: 'absolute', left: tall ? 58 : 92, top: tall ? 172 : H * 0.05, fontFamily: brand.font, fontWeight: 700, fontSize: tall ? 330 : 300, lineHeight: 1, letterSpacing: '-0.06em', color: s.set.ink, transform: `translateY(${(1 - seen) * 70}px) rotate(${(1 - seen) * -14}deg)` }}>{s.number}</div> : null}
      <Copy s={s} box={words} valign={tall || s.number ? 'top' : 'middle'} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ bands

const Bands: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { bands } = useEvents(s) as { bands: number[] };
  const n = s.photos.length;
  const head = H * (tall ? 0.21 : 0.2);
  // a tall frame has one band per row; a wide one has two rows, or three columns
  const rows = tall && !narrow(s.photos) ? n : n > 3 ? 2 : 1;
  const across = Math.ceil(n / rows);
  const cell = (i: number) => {
    const row = Math.floor(i / across);
    const here = row === rows - 1 ? n - across * (rows - 1) : across;
    const h = (H - head) / rows;
    return { x: (W / here) * (i % across), w: W / here, y: head + h * row, h };
  };
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: s.set.wall }}>
      <Room set={s.set} horizon={H * 1.1} light="none" />
      {s.photos.map((p, i) => {
        const set = s.sets[i];
        const start = bands[i] ?? 0;
        const hidden = (1 - out(f, start, start + 16)) * 100;
        const away = 1 - boing(f - start - 2, 0.2, 0.15);
        const way = (tall ? i : i % across) % 2 ? -1 : 1; // which side the product is on, and comes from
        const area = cell(i);
        const beside = area.w > area.h * 1.5; // room for the label next to the product, else above it
        const hop = hopping(f, [start + 40 + i * 4, start + 78 + i * 4]);
        const size = beside ? fit(p, area.w * (n > 3 ? 0.62 : 0.7), area.h * 1.02) : fit(p, area.w * 1.12, area.h * 0.66);
        const pose = {
          x: area.x + area.w * (beside ? (way > 0 ? 0.71 : 0.28) : 0.5) + (beside ? away * way * W * 0.9 : 0) + Math.sin(f / 19 + i) * 7,
          y: area.y + area.h * (beside ? 0.94 : 0.9), w: size, lift: hop.lift * area.h * 0.07 + (beside ? 0 : away * H * 0.7), squash: hop.squash * 0.7, turn: away * way * 12,
        };
        const label = s.labels?.[i];
        const clip = beside ? (way > 0 ? `inset(0 0 0 ${hidden}%)` : `inset(0 ${hidden}% 0 0)`) : `inset(${hidden}% 0 0 0)`;
        const box = beside ? { x: area.x + (way > 0 ? 56 : area.w * 0.625), y: area.y + 20, w: area.w * 0.33, h: area.h - 40 } : { x: area.x + 28, y: area.y + 44, w: area.w - 56, h: area.h * 0.22 };
        return (
          <div key={i} style={{ position: 'absolute', left: area.x, top: area.y, width: area.w + 1, height: area.h + 1, clipPath: clip, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', left: -area.x, top: -area.y, width: W, height: H }}>
              <Room set={set} horizon={area.y + area.h * (beside ? 0.66 : 0.68)} light="none" />
              <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, background: `linear-gradient(115deg, ${see('#ffffff', 0.2)}, transparent 55%)` }} />
              <Shadow photo={p} pose={pose} />
              <Product photo={p} pose={pose} />
              {label ? <Words text={label} max={beside ? 118 : 100} min={tall ? 76 : 56} valign="middle" align={beside ? 'left' : 'center'} box={box} weight={650} at={start + 3} color={set.ink} accent={set.accent} onAccent={set.onAccent} /> : null}
            </div>
          </div>
        );
      })}
      <Copy s={{ ...s, more: undefined }} align={tall ? 'left' : 'center'} valign="middle" box={tall ? { x: 72, y: 170, w: W - 144, h: head - 190 } : { x: 104, y: 36, w: W - 208, h: head - 60 }} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ float

const Cloud: React.FC<{ x: number; y: number; w: number; seed: number; tint: string }> = ({ x, y, w, seed, tint }) => {
  const puffs = Array.from({ length: 9 }, (_, i) => {
    const r = w * speck(`r${seed}${i}`, 0.12, 0.2) * (1 - Math.abs(i - 4) * 0.1);
    return { x: w * (0.1 + i * 0.1), y: w * (0.27 + speck(`t${seed}${i}`, -0.07, 0.03)), r };
  });
  // the shaded underside first, then the lit tops as one shape
  return (
    <svg width={w * 1.2} height={w * 0.6} viewBox={`${-w * 0.1} 0 ${w * 1.2} ${w * 0.6}`} style={{ position: 'absolute', left: x - w * 0.6, top: y - w * 0.3 }}>
      <g fill={shade(tint, 0.5)}>{puffs.map((p, i) => <circle key={i} cx={p.x} cy={p.y + p.r * 0.14} r={p.r} />)}</g>
      <g fill="#ffffff">{puffs.map((p, i) => <circle key={i} cx={p.x - p.r * 0.05} cy={p.y - p.r * 0.05} r={p.r * 0.95} />)}</g>
    </svg>
  );
};

// clouds as x, y, width (shares of the frame) and speed: first those behind the product, then those in front
const SKY_TALL = [[0.95, 0.5, 0.75, 0.5], [0.15, 0.62, 0.95, 0.75], [1.35, 0.7, 0.8, 0.7], [0.3, 0.875, 1.25, 1.3], [1.25, 0.93, 1.3, 1.5], [2, 0.9, 1.2, 1.4]];
const SKY_WIDE = [[0.62, 0.3, 0.32, 0.5], [1, 0.55, 0.42, 0.7], [0.4, 0.74, 0.36, 0.7], [0.5, 1, 0.62, 1.2], [1.02, 1.03, 0.6, 1.4], [1.6, 1, 0.6, 1.3]];

const Float: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const p = s.photos[0];
  const at = usePlace(p, 1.01);
  const h = at.w / aspect(p);
  const rise = out(f + 9, 0, 46);
  const pose = { ...at, y: H * (tall ? 0.735 : 0.83), lift: mix(-h * 0.28, 0, rise) + Math.sin(f / 15) * h * 0.055, turn: -7 + Math.sin(f / 21 + 1) * 4.5 };
  const sky = (tall ? SKY_TALL : SKY_WIDE).map(([x, y, w, speed], i) => (
    <Cloud key={i} seed={s.seed + i} x={(x - f * speed * 0.004) * W} y={y * H + Math.sin(f / 25 + i) * 10} w={w * W} tint={s.set.wall} />
  ));
  return (
    <AbsoluteFill style={{ overflow: 'hidden', background: `linear-gradient(180deg, ${shade(s.set.wall, -0.14)}, ${shade(s.set.wall, 0.35)} 78%)` }}>
      {sky.slice(0, 3)}
      <Img src={file(p, 'cast.webp')} style={{ position: 'absolute', left: pose.x - at.w * 0.6, top: H * (tall ? 0.76 : 0.8), width: at.w * 1.2, height: h * 0.4, opacity: 0.16 }} />
      <Product photo={p} pose={pose}><Glint photo={p} at={mix(-30, 160, f / s.frames)} strength={0.4} /></Product>
      {sky.slice(3)}
      <Copy s={s} box={useWordBox()} valign={tall ? 'top' : 'middle'} />
    </AbsoluteFill>
  );
};

// ------------------------------------------------------------------------------------------------ end

const End: View = ({ s }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const { brand } = useFilm();
  const { land: [land], hops } = useEvents(s);
  const p = s.photos[0];
  const at = tall ? { x: W / 2, y: H * 0.775, w: fit(p, W, H * 0.42) } : { x: W * 0.695, y: H * 0.88, w: fit(p, W * 0.6, H * 0.76) };
  const h = at.w / aspect(p);
  const t = Math.min(1, (f + 2) / (land + 2));
  const hop = hopping(f, hops);
  const pose = { ...at, lift: (1 - t * t) * H * 0.4 + hop.lift * h * 0.12, squash: knock(f - land) * 1.4 + hop.squash * 0.8, turn: mix(10, 0, t) - hop.lift * 3.5 };
  const dark = bright(s.set.wall) < 0.45;
  // a one-colour mark turns white on a dark set, and black when it is white itself and the set is light
  const tint = brand.markTone === 'tile' ? undefined : dark ? 'brightness(0) invert(1)' : brand.markTone === 'light' ? 'brightness(0)' : undefined;
  const wide = Math.min(W * (tall ? 0.62 : 0.27), (tall ? 250 : 190) * brand.markShape);
  const seen = out(f, LEAD + 2, LEAD + 18);
  const r = Math.hypot(W, H);
  const rays = 14;
  const ray = (i: number) => {
    const a = (i / rays) * Math.PI * 2;
    const b = a + Math.PI / rays;
    return `M0 0L${Math.cos(a) * r} ${Math.sin(a) * r}L${Math.cos(b) * r} ${Math.sin(b) * r}Z`;
  };
  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Room set={s.set} horizon={H * 1.3} light="none" />
      <svg width={W} height={H} style={{ position: 'absolute', opacity: 0.55 }}>
        <g transform={`translate(${at.x} ${at.y - h * 0.5}) rotate(${f * 0.22})`} fill={shade(s.set.wall, dark ? 0.12 : 0.42)}>
          {Array.from({ length: rays }, (_, i) => <path key={i} d={ray(i)} />)}
        </g>
      </svg>
      <Stand at={at} h={h} color={s.set.floor} />
      <Shadow photo={p} pose={pose} />
      <Product photo={p} pose={pose}><Glint photo={p} at={-30 + ((f * 3.2) % 300)} strength={0.45} /></Product>
      <div style={{ position: 'absolute', left: tall ? 0 : 104, width: tall ? W : W * 0.36, top: tall ? 210 : H * 0.17, display: 'flex', justifyContent: tall ? 'center' : 'flex-start', opacity: seen, transform: `translateY(${(1 - seen) * 40}px)` }}>
        {brand.mark
          ? <Img src={staticFile(brand.mark)} style={{ width: wide, height: wide / brand.markShape, display: 'block', filter: tint }} />
          : <div style={{ fontFamily: brand.font, fontWeight: 700, fontSize: tall ? 150 : 130, lineHeight: 1, letterSpacing: '-0.04em', color: s.set.ink }}>{brand.name}</div>}
      </div>
      <Words text={s.words} at={LEAD + 6} align={tall ? 'center' : 'left'} max={tall ? 150 : 128} box={tall ? { x: 72, y: 470, w: W - 144, h: 260 } : { x: 104, y: H * 0.42, w: W * 0.325, h: H * 0.3 }} color={s.set.ink} accent={s.set.accent} onAccent={s.set.onAccent} />
      {s.more ? <Words text={s.more} at={LEAD + 14} align={tall ? 'center' : 'left'} max={tall ? 92 : 70} min={tall ? 72 : 52} weight={600} plate={s.set.ink} box={tall ? { x: 72, y: H * 0.8, w: W - 144, h: 120 } : { x: 112, y: H * 0.74, w: W * 0.35, h: 110 }} color={dark ? '#111111' : s.set.wall} accent={s.set.accent} onAccent={s.set.onAccent} /> : null}
    </AbsoluteFill>
  );
};

export const SCENES: Record<string, View> = {
  drop: Drop, closeup: Closeup, slide: Slide, swap: Swap, duo: Duo, pile: Pile, photo: Lifestyle, clip: Clip, snap: Snap, word: BigWord,
  split: Split, step: Step, bands: Bands, float: Float, end: End,
};
