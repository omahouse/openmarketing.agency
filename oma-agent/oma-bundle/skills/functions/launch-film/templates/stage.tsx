// The launch-film stage: building blocks that keep a product film from turning into slides.
// Copy into the film project as src/films/main/stage.tsx (launch-film SKILL.md, step 4) and build the film from them.
//
//   <Line>      the one line of copy, above the product. One line at a time: the next arrives only after the last has left.
//   <Product>   the product component, rebuilt at its own size, on a lit surface with depth. A camera moves between focus
//               boxes inside it, and never lets its smallest text fall under 30 px on screen.
//   <Result>    the product's output big: the main words at 120 px or more.
//   <Run>       real alternatives passing one fixed line, one every few frames.
//   <Lockup>    the end card, grown from the last object on screen: mark, name, address and offer together, held.
//
// Times are frames at the film's fps. Sizes are px on a 1920 x 1080 frame.
import React from 'react';
import { AbsoluteFill, continueRender, delayRender, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { at, clamp, ease, live, logMix, mix, settle, softShadow, useTextWidth } from '../../kit';

/**
 * Load the brand's own typeface from public/ before the first frame renders: `useBrandFont('DM Sans', 'brand/dm-sans.ttf')`
 * once at the top of the film, then use the family name in `Brand.font`.
 */
export const useBrandFont = (family: string, file: string) => {
  const [handle] = React.useState(() => delayRender(`font ${family}`));
  React.useEffect(() => {
    const face = new FontFace(family, `url(${staticFile(file)})`);
    face
      .load()
      .then((loaded) => {
        (document.fonts as unknown as { add: (f: FontFace) => void }).add(loaded);
        continueRender(handle);
      })
      .catch((err) => {
        console.error(`could not load ${file}`, err);
        continueRender(handle);
      });
  }, [family, file, handle]);
};

export const W = 1920;
export const H = 1080;
/** The smallest text a product shot may show on screen, in px: readable at gallery size on a phone. */
export const MIN_TEXT = 30;

export type Brand = {
  /** The ground: the brand's colour or a light neutral from its palette. */
  ground: string;
  /** Text on the ground. */
  ink: string;
  /** The one accent, from the product. */
  accent: string;
  /** The brand's sans, or Inter. */
  font: string;
};

// ---------------------------------------------------------------------------------------------------------------------
// The line

export type LineCue = {
  /** Frame the line is fully in. */
  at: number;
  text: string;
  /** Frame it starts leaving; default: when the next cue starts arriving. */
  until?: number;
};

const LINE_IN = 9; // frames to arrive
const LINE_OUT = 7; // frames to leave
const LINE_GAP = 2; // empty frames between two lines: they never overprint

/**
 * One line of copy. Each cue replaces the last: the old line leaves (a short rise and fade), then the new one arrives.
 * Centred (default): `y` is the line's centre; 150 sits above a product stage, 540 is a line alone (the claim). Lines
 * over 1500 px wide are shrunk to fit, down to 52 px; past that, shorten the words. Beside the product
 * (`align="left"`, with `x` and `width` from LEFT_LINE): the line may wrap to two short rows and is set larger.
 */
export const Line: React.FC<{
  brand: Brand;
  cues: LineCue[];
  y?: number;
  size?: number;
  weight?: number;
  align?: 'center' | 'left';
  x?: number;
  width?: number;
}> = ({ brand, cues, y = 150, size, weight = 520, align = 'center', x = 0, width = W }) => {
  const f = useCurrentFrame();
  let i = -1;
  for (let k = 0; k < cues.length; k++) if (f >= cues[k].at - LINE_IN) i = k;
  if (i < 0) return null;
  const cue = cues[i];
  const next = cues[i + 1];
  const leaveAt = cue.until ?? (next ? next.at - LINE_IN - LINE_GAP - LINE_OUT : Infinity);
  const px = size ?? (align === 'left' ? 84 : 72);
  return (
    <LineText key={i} brand={brand} text={cue.text} arrive={cue.at - LINE_IN} leave={leaveAt} y={y} size={px} weight={weight} align={align} x={x} width={width} />
  );
};

const LineText: React.FC<{
  brand: Brand;
  text: string;
  arrive: number;
  leave: number;
  y: number;
  size: number;
  weight: number;
  align: 'center' | 'left';
  x: number;
  width: number;
}> = ({ brand, text, arrive, leave, y, size, weight, align, x, width }) => {
  const f = useCurrentFrame();
  const style: React.CSSProperties = { fontFamily: brand.font, fontSize: size, fontWeight: weight, letterSpacing: '-0.02em' };
  const measured = useTextWidth(text, style);
  const fit = align === 'center' && measured > 1500 ? Math.max(52 / size, 1500 / measured) : 1;
  const pIn = at(f, arrive, LINE_IN, ease.out);
  const pOut = f >= leave ? at(f, leave, LINE_OUT, ease.in) : 0;
  if (pOut >= 1) return null;
  const rise = mix(pIn, 18, 0) - mix(pOut, 0, 14);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        width,
        top: y,
        textAlign: align,
        color: brand.ink,
        whiteSpace: align === 'center' ? 'nowrap' : 'normal',
        lineHeight: 1.08,
        opacity: pIn * (1 - pOut),
        filter: `blur(${(1 - pIn) * 6 + pOut * 4}px)`,
        transformOrigin: align === 'center' ? 'center' : 'left center',
        transform: `translateY(calc(-50% + ${rise}px)) scale(${fit})`,
        ...style,
      }}
    >
      {text}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The product

export type Box = { x: number; y: number; w: number; h: number };

export type Focus = {
  /** Frame the camera starts moving here (it lands about 16 frames later). Move on the product's turn. */
  at: number;
  /** The region of the component to frame, in the component's own px. */
  box: Box;
  /** Tilt toward the viewer in degrees, 0 to 12. */
  tilt?: number;
  /** Turn left/right in degrees, -12 to 12. */
  turn?: number;
  /** Camera half-life in frames: 5 snappy, 8 default, 12 slow. */
  speed?: number;
};

/** The screen area a product shot fills: under a line at the top, with a margin. */
export const STAGE: Box = { x: 140, y: 250, w: W - 280, h: H - 250 - 70 };
/**
 * The other composition: the product in the right half, its line beside it on the left (`<Line x={LEFT_LINE.x}
 * width={LEFT_LINE.width} align="left" y={540}>`). Use it for at least one feature, so the film is not one framing.
 */
export const STAGE_RIGHT: Box = { x: 880, y: 110, w: W - 880 - 90, h: H - 220 };
export const LEFT_LINE = { x: 150, width: 640 } as const;

/** The card's margin around a focus region, in the component's px: part of what must fit the stage. */
const PAD = 36;

const zoomFor = (box: Box, stage: Box, minText: number, maxZoom: number) => {
  const fit = Math.min(stage.w / (box.w + 2 * PAD), stage.h / (box.h + 2 * PAD));
  const floor = MIN_TEXT / minText;
  // the readability floor wins over the fit (a tight crop of a readable component, never a small whole one), and a
  // close-up stops at `maxZoom` (a button filling the frame reads as a mistake) unless the floor needs more
  return Math.max(floor, Math.min(fit, maxZoom));
};

/** Where a region of a component lands on screen when the camera rests on `focus` (to start the lockup from it). */
export const onScreen = (region: Box, focus: Box, minText: number, stage: Box = STAGE, maxZoom = 2.4): Box => {
  const z = zoomFor(focus, stage, minText, maxZoom);
  const cx = focus.x + focus.w / 2;
  const cy = focus.y + focus.h / 2;
  const sx = stage.x + stage.w / 2;
  const sy = stage.y + stage.h / 2;
  return { x: sx + (region.x - cx) * z, y: sy + (region.y - cy) * z, w: region.w * z, h: region.h * z };
};

/**
 * Every piece of text in the component: is it set at `minText` or larger, and (when `panel` is given) is it wholly inside
 * the panel or wholly outside it? Positions are in the component's own px (the camera's scale and turn divided out).
 */
const checkText = (root: HTMLElement, minText: number, panel: Box | null): string[] => {
  const out: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const rootRect = root.getBoundingClientRect();
  const kx = rootRect.width / root.offsetWidth || 1;
  const ky = rootRect.height / root.offsetHeight || 1;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').trim();
    const el = n.parentElement;
    if (!text || !el) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const size = parseFloat(style.fontSize);
    const label = `"${text.length > 36 ? text.slice(0, 34) + '…' : text}"`;
    if (size < minText - 0.5) out.push(`${label} is set at ${size} px, under minText ${minText} px`);
    if (!panel) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rr = range.getBoundingClientRect();
    if (!rr.width || !rr.height) continue;
    // where the text rests: its element's layout position (offsets ignore an arriving row's rise or slide), plus the
    // text's place inside that element
    let lx = 0;
    let ly = 0;
    let e: HTMLElement | null = el;
    while (e && e !== root) {
      lx += e.offsetLeft;
      ly += e.offsetTop;
      e = e.offsetParent as HTMLElement | null;
    }
    if (e !== root) continue;
    const er = el.getBoundingClientRect();
    const x = lx + (rr.left - er.left) / kx;
    const y = ly + (rr.top - er.top) / ky;
    const tw = rr.width / kx;
    const th = rr.height / ky;
    const tol = 6;
    const inside = x >= panel.x - tol && y >= panel.y - tol && x + tw <= panel.x + panel.w + tol && y + th <= panel.y + panel.h + tol;
    const outside = x + tw <= panel.x + tol || x >= panel.x + panel.w - tol || y + th <= panel.y + tol || y >= panel.y + panel.h - tol;
    if (!inside && !outside) out.push(`${label} at ${Math.round(x)},${Math.round(y)} ${Math.round(tw)} x ${Math.round(th)} is cut by the region's edge`);
  }
  return out;
};

/**
 * The product component at work. Build the component at its own size (`w` x `h` px, from the capture's measured
 * layout), and tell the stage the smallest text it holds (`minText`, px). The camera moves between `focus` boxes; at every
 * focus the smallest text is at least 30 px on screen, so a region too big for the stage is cropped around its centre,
 * not shrunk. `stage` sets where on screen it sits (default: under the line). `enter` is the frame it arrives, `leave`
 * the frame it starts leaving.
 */
export const Product: React.FC<{
  w: number;
  h: number;
  minText: number;
  focus: Focus[];
  enter: number;
  leave?: number;
  stage?: Box;
  surface?: string;
  radius?: number;
  ground: string;
  /** The tightest close-up, as a zoom factor (default 2.4). */
  maxZoom?: number;
  children: React.ReactNode;
}> = ({ w, h, minText, focus, enter, leave = Infinity, stage = STAGE, surface = '#FFFFFF', radius = 28, ground, maxZoom = 2.4, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!focus.length) throw new Error('<Product> needs at least one focus box');
  const keys = focus.map((k) => {
    const z = zoomFor(k.box, stage, minText, maxZoom);
    // a focus box must fit the stage at the zoom that keeps its text readable; a bigger one would be cropped through
    // its words, so stop the render and say which box to shrink
    if ((k.box.w + 2 * PAD) * z > stage.w * 1.02 || (k.box.h + 2 * PAD) * z > stage.h * 1.02) {
      throw new Error(
        `<Product> focus at frame ${k.at}: a ${k.box.w} x ${k.box.h} region shows its ${minText} px text at 30 px only at ` +
          `${Math.round(k.box.w * z)} x ${Math.round(k.box.h * z)} px, larger than the ${stage.w} x ${stage.h} stage. ` +
          `Frame a smaller region (at most ${Math.floor(stage.w / z - 2 * PAD)} x ${Math.floor(stage.h / z - 2 * PAD)} px of the component), ` +
          `or show the rest in the next focus.`,
      );
    }
    return { at: k.at, z, box: k.box, tilt: clamp(k.tilt ?? 0, -12, 12), turn: clamp(k.turn ?? 0, -12, 12), hl: k.speed ?? 8 };
  });
  // each change of focus is a critically damped settle added to the last: a new target mid-move bends, never jumps.
  // The camera (zoom, centre, tilt) and the panel (the region shown) travel together.
  let z = Math.log(keys[0].z);
  let bx = keys[0].box.x;
  let by = keys[0].box.y;
  let bw = keys[0].box.w;
  let bh = keys[0].box.h;
  let tilt = keys[0].tilt;
  let turn = keys[0].turn;
  // the move in progress: the regions it travels between, and how far along it is
  let span = { p: 1, a: keys[0].box, b: keys[0].box };
  let active = 0;
  for (let i = 1; i < keys.length; i++) {
    const p = settle(f, keys[i].at, keys[i].hl);
    const a = keys[i - 1];
    const b = keys[i];
    if (f >= b.at) {
      active = i;
      span = { p, a: a.box, b: b.box };
    }
    z += (Math.log(b.z) - Math.log(a.z)) * p;
    bx += (b.box.x - a.box.x) * p;
    by += (b.box.y - a.box.y) * p;
    bw += (b.box.w - a.box.w) * p;
    bh += (b.box.h - a.box.h) * p;
    tilt += (b.tilt - a.tilt) * p;
    turn += (b.turn - a.turn) * p;
  }
  // A move pulls back and pushes in: early in it the view opens to hold both regions (and the camera eases out until
  // they fit), then it closes on the new one. Nothing is cut mid-move, and text is under 30 px only while travelling.
  const env = active ? Math.min(1, span.p * 6, clamp((0.92 - span.p) * 3)) : 0;
  const ux = Math.min(span.a.x, span.b.x);
  const uy = Math.min(span.a.y, span.b.y);
  const vx = mix(env, bx, ux);
  const vy = mix(env, by, uy);
  const vw = mix(env, bx + bw, Math.max(span.a.x + span.a.w, span.b.x + span.b.w)) - vx;
  const vh = mix(env, by + bh, Math.max(span.a.y + span.a.h, span.b.y + span.b.h)) - vy;
  const cx = vx + vw / 2;
  const cy = vy + vh / 2;
  const zoom = Math.min(Math.exp(z), stage.w / (vw + 2 * PAD), stage.h / (vh + 2 * PAD));
  // arrive: up from below, sharp and opaque within 6 frames; leave: an accelerating lift that ends at speed, gone in 10
  // frames, opaque until its last 4. No long cross-fade: two sections never ghost through each other.
  const pIn = at(f, enter, 16, ease.out);
  const seen = at(f, enter, 6, ease.out);
  const pOut = f >= leave ? at(f, leave, 10, ease.in) : 0;
  const gone = f >= leave + 6 ? at(f, leave + 6, 4, ease.linear) : 0;
  const body = React.useRef<HTMLDivElement>(null);
  const settled = !active || span.p > 0.97;
  const shown = keys[active].box;
  React.useLayoutEffect(() => {
    const root = body.current;
    if (!root) return;
    const problems = checkText(root, minText, settled ? { x: shown.x - PAD, y: shown.y - PAD, w: shown.w + 2 * PAD, h: shown.h + 2 * PAD } : null);
    if (problems.length) {
      throw new Error(
        `<Product> at frame ${f} (focus from frame ${keys[active].at}, region ${shown.x},${shown.y} ${shown.w} x ${shown.h}): ` +
          problems.slice(0, 6).join('; ') +
          `. Set every text in the component at minText (${minText} px) or larger, and frame whole elements: move the region's edge ` +
          `outside the element, or leave the element out.`,
      );
    }
  });
  if (f < enter - 1 || pOut >= 1) return null;
  const arriveZoom = logMix(pIn, 0.94, 1) * logMix(pOut, 1, 1.05);
  // a slow push and drift on top of the camera, so a held shot is never dead still
  const idle = live(f, { fps, drift: 3, push: 0.012, start: enter, roll: 0, seed: w + h });
  const sx = stage.x + stage.w / 2;
  const sy = stage.y + stage.h / 2;
  // The panel: only the focused region of the component shows, on a card `pad` px larger than the region, so nothing is
  // ever cut by the frame's edge (the card and its margin always fit the stage). Words that cross the region's edge are hidden by the card's edge: frame whole elements.
  const L = Math.max(0, vx - PAD);
  const T = Math.max(0, vy - PAD);
  const R = Math.min(w, vx + vw + PAD);
  const B = Math.min(h, vy + vh + PAD);
  const r = radius / Math.max(0.6, zoom);
  // while the view is closing in, what leaves it fades out under a wide soft edge rather than a hard cut
  const soft = active ? 140 * clamp((0.95 - span.p) * 6) : 0;
  const travel =
    soft > 0.5
      ? `linear-gradient(to right, transparent ${L}px, black ${L + soft}px, black ${R - soft}px, transparent ${R}px), ` +
        `linear-gradient(to bottom, transparent ${T}px, black ${T + soft}px, black ${B - soft}px, transparent ${B}px)`
      : undefined;
  return (
    <AbsoluteFill style={{ opacity: seen * (1 - gone) }}>
      <AbsoluteFill style={{ perspective: 2400, perspectiveOrigin: `${sx}px ${sy}px` }}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: w,
            height: h,
            transformStyle: 'preserve-3d',
            transformOrigin: `${cx}px ${cy}px`,
            transform: `translate(${sx - cx + idle.x}px, ${sy - cy + idle.y + mix(pIn, 60, 0) - mix(pOut, 0, 160)}px) rotateX(${tilt}deg) rotateY(${turn}deg) scale(${zoom * arriveZoom * idle.scale})`,
            filter: `blur(${(1 - seen) * 8 + pOut * 10}px)`,
          }}
        >
          {/* the card under the region: its shadow is the product's weight on the ground */}
          <div
            style={{
              position: 'absolute',
              left: L,
              top: T,
              width: R - L,
              height: B - T,
              borderRadius: r,
              background: surface,
              boxShadow: `inset 0 ${1 / zoom}px 0 rgba(255,255,255,.9), ${softShadow(5, ground)}`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: w,
              height: h,
              clipPath: `inset(${T}px ${w - R}px ${h - B}px ${L}px round ${r}px)`,
              // while the camera travels, content slides in and out under soft edges instead of being cut at the card's
              maskImage: travel,
              WebkitMaskImage: travel,
              maskComposite: 'intersect',
              WebkitMaskComposite: 'source-in',
            }}
          >
            <div ref={body} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
              {children}
            </div>
            {/* one light from above-left: a soft sheen falling across the surface */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                background: 'linear-gradient(160deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0) 38%, rgba(0,0,0,0.03) 100%)',
              }}
            />
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** 0..1 progress of a state change inside a component (a row appearing, a tag highlighting): `const p = useStep(120)`. */
export const useStep = (start: number, dur = 12) => at(useCurrentFrame(), start, dur, ease.out);

/** A row or tag that arrives at `start`: rises 14 px and sharpens. Wrap each streamed item. */
export const Arrive: React.FC<{ start: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ start, children, style }) => {
  const p = useStep(start, 10);
  return <div style={{ opacity: p, transform: `translateY(${mix(p, 14, 0)}px)`, filter: `blur(${(1 - p) * 4}px)`, ...style }}>{children}</div>;
};

/** A highlight sweeping under a span of text from `start`: the product marking what matters (the hook, the offer). */
export const Mark: React.FC<{ start: number; color: string; children: React.ReactNode; dur?: number }> = ({ start, color, children, dur = 14 }) => {
  const p = useStep(start, dur);
  return (
    <span style={{ position: 'relative', display: 'inline' }}>
      <span
        style={{
          position: 'absolute',
          left: -6,
          right: -6,
          top: '8%',
          bottom: '4%',
          background: color,
          borderRadius: 8,
          transformOrigin: 'left center',
          transform: `scaleX(${p})`,
          zIndex: 0,
        }}
      />
      <span style={{ position: 'relative', zIndex: 1 }}>{children}</span>
    </span>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The result, big

/**
 * The output the viewer came for, filling the frame: `main` at 120 px or more (the winning headline, the number), with
 * an optional `sub` line. Pass `from` (the screen box of the row or tag it came from; `onScreen` gives it) and the card
 * grows out of that spot, so the viewer sees the same thing come forward; `highlight` repeats the row's mark colour
 * behind the words.
 */
export const Result: React.FC<{
  brand: Brand;
  main: React.ReactNode;
  sub?: React.ReactNode;
  enter: number;
  leave?: number;
  size?: number;
  surface?: string;
  inkOnSurface?: string;
  from?: Box;
  highlight?: string;
}> = ({ brand, main, sub, enter, leave = Infinity, size = 132, surface = '#FFFFFF', inkOnSurface = '#0E1116', from, highlight }) => {
  const f = useCurrentFrame();
  if (size < 120) throw new Error('<Result> main text is 120 px or more');
  const p = at(f, enter, 22, ease.soft);
  const q = f >= leave ? at(f, leave, 12, ease.in) : 0;
  if (f < enter - 1 || q >= 1) return null;
  const dx = from ? from.x + from.w / 2 - W / 2 : 0;
  const dy = from ? from.y + from.h / 2 - H / 2 : 30;
  const s0 = from ? Math.max(0.15, Math.min(1, from.h / 330)) : 0.55;
  const push = 1 + 0.03 * at(f, enter + 22, 90, ease.out);
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', opacity: Math.min(1, p * 2.2) * (1 - q) }}>
      <div
        style={{
          padding: '64px 96px',
          maxWidth: 1640,
          borderRadius: 40,
          background: surface,
          color: inkOnSurface,
          fontFamily: brand.font,
          textAlign: 'center',
          boxShadow: `inset 0 1px 0 rgba(255,255,255,.9), ${softShadow(5, brand.ground)}`,
          transform: `translate(${mix(p, dx, 0)}px, ${mix(p, dy, 0)}px) scale(${logMix(p, s0, 1) * logMix(q, 1, 1.08) * push})`,
        }}
      >
        <div style={{ fontSize: size, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.05 }}>
          <span style={{ background: highlight, borderRadius: 18, padding: highlight ? '0 0.18em' : undefined }}>{main}</span>
        </div>
        {sub && <div style={{ fontSize: 44, fontWeight: 500, marginTop: 28, opacity: 0.6 }}>{sub}</div>}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// A run of alternatives

/**
 * Real alternatives (other ads, other hooks, other results) passing behind one fixed line, one every `every` frames, in
 * two lanes at different speeds. The line stays sharp and still; it is the one thing to read.
 */
export const Run: React.FC<{
  brand: Brand;
  line: string;
  items: React.ReactNode[];
  enter: number;
  leave: number;
  every?: number;
  itemW?: number;
  itemH?: number;
}> = ({ brand, line, items, enter, leave, every = 8, itemW = 760, itemH = 260 }) => {
  const f = useCurrentFrame();
  if (f < enter - 1 || f > leave + 8) return null;
  // the tiles are already moving on the first frame; the line lands 6 frames later; both clear in 6 frames at the end
  const out = f >= leave ? at(f, leave, 6, ease.in) : 0;
  const lineIn = at(f, enter + 6, 9, ease.out);
  return (
    <AbsoluteFill
      style={{
        opacity: 1 - out,
        // tiles slide in and out of soft frame edges, never a word cut by the frame
        maskImage: 'linear-gradient(to right, transparent 0px, black 220px, black 1700px, transparent 1920px)',
        WebkitMaskImage: 'linear-gradient(to right, transparent 0px, black 220px, black 1700px, transparent 1920px)',
      }}
    >
      {items.map((item, i) => {
        const lane = i % 2;
        const k = Math.floor(i / 2);
        const t = f - enter + 18;
        // the lanes keep clear of the line's band (430-650): one above it, one below; tiles in a lane follow each
        // other a fixed gap apart (never stacked), the lower lane offset by `every` frames of travel
        const speed = lane ? 32 : 26;
        const x = W + 40 + k * (itemW + 56) + lane * every * speed - t * speed;
        if (x > W + 40 || x < -itemW - 80) return null;
        const y = lane ? 730 : 90;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: itemW,
              height: itemH,
              transform: `translate(${x}px, ${y}px) scale(${lane ? 0.92 : 1})`,
              borderRadius: 24,
              overflow: 'hidden',
              background: '#fff',
              boxShadow: softShadow(4, brand.ground),
              filter: `blur(${lane ? 1.2 : 0}px)`,
            }}
          >
            {item}
          </div>
        );
      })}
      <div
        style={{
          position: 'absolute',
          left: 0,
          width: W,
          top: 540,
          transform: 'translateY(-50%)',
          textAlign: 'center',
          fontFamily: brand.font,
          fontSize: 92,
          fontWeight: 560,
          letterSpacing: '-0.025em',
          color: brand.ink,
          opacity: lineIn,
          filter: `blur(${(1 - lineIn) * 6}px)`,
          textShadow: `0 0 40px ${brand.ground}, 0 0 80px ${brand.ground}`,
        }}
      >
        {line}
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The end card

/**
 * The end card, grown from the last object on screen. The object at `from` (screen px; `onScreen` gives it) floods the
 * frame in the brand's colour from its own centre, and the mark, name, address and offer land on that colour together,
 * then hold. The flood and the landing take about 1.3 s. `mark` is the brand's own mark (an image in public/, or a node).
 */
export const Lockup: React.FC<{
  brand: Brand;
  at: number;
  from: Box;
  mark: string | React.ReactNode;
  name: string;
  address: string;
  offer?: string;
  /** The flood's colour: the brand's main colour (default `brand.accent`). */
  colour?: string;
  /** Text on the flood (default white). */
  onColour?: string;
  tile?: string;
}> = ({ brand, at: start, from, mark, name, address, offer, colour = brand.accent, onColour = '#FFFFFF', tile = '#FFFFFF' }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (f < start) return null;
  const flood = at(f, start, Math.round(fps * 0.75), ease.inOut);
  const land = at(f, start + Math.round(fps * 0.45), Math.round(fps * 0.6), ease.soft);
  const words = at(f, start + Math.round(fps * 0.6), 14, ease.out);
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  // the radius that covers the frame from the object's centre
  const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 40;
  const r0 = Math.min(from.w, from.h) / 2;
  const S = 132;
  return (
    <AbsoluteFill>
      <div
        style={{
          position: 'absolute',
          left: cx,
          top: cy,
          width: 2,
          height: 2,
          borderRadius: '50%',
          background: colour,
          transform: `translate(-50%, -50%) scale(${logMix(flood, Math.max(1, r0), R)})`,
        }}
      />
      {/* the brand's lockup as it appears on its own site: the mark beside the name, the address and offer under it */}
      <div style={{ position: 'absolute', left: 0, width: W, top: 300, display: 'flex', flexDirection: 'column', alignItems: 'center', fontFamily: brand.font, color: onColour }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 34 }}>
          <div
            style={{
              width: S,
              height: S,
              borderRadius: 34,
              background: tile,
              boxShadow: `0 26px 60px rgba(0,0,0,.22), 0 6px 14px rgba(0,0,0,.12)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: clamp(land * 1.4),
              transform: `translateY(${mix(land, 40, 0)}px) scale(${mix(land, 0.8, 1)}) rotate(${mix(land, -8, 0)}deg)`,
            }}
          >
            {typeof mark === 'string' ? <Img src={staticFile(mark)} style={{ width: S * 0.6, height: S * 0.6, objectFit: 'contain' }} /> : mark}
          </div>
          <div style={{ fontSize: 150, fontWeight: 640, letterSpacing: '-0.04em', lineHeight: 1, opacity: words, transform: `translateX(${mix(words, -20, 0)}px)` }}>{name}</div>
        </div>
        <div style={{ opacity: words, transform: `translateY(${mix(words, 18, 0)}px)`, textAlign: 'center' }}>
          <div style={{ fontSize: 56, fontWeight: 500, marginTop: 56 }}>{address}</div>
          {offer && <div style={{ fontSize: 40, fontWeight: 500, marginTop: 22, opacity: 0.82 }}>{offer}</div>}
        </div>
      </div>
    </AbsoluteFill>
  );
};
