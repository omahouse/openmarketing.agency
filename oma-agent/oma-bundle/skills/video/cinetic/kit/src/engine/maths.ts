// Numbers from frames: ranges, curves, springs, colours, seeded chance. Plain functions: no React, no browser.

export type Ease = (t: number) => number;
type Edge = 'extend' | 'clamp' | 'identity';

/**
 * Map a number from one range to another: `interpolate(frame, [0, 20], [0, 1])`. More than two points make several
 * segments, each with the easing. Outside the range the line goes on (`extend`) unless told to `clamp`; `identity` gives
 * the number itself back.
 */
export const interpolate = (
  x: number,
  input: readonly number[],
  output: readonly number[],
  { easing = (t) => t, extrapolateLeft = 'extend', extrapolateRight = 'extend' }: { easing?: Ease; extrapolateLeft?: Edge; extrapolateRight?: Edge } = {},
): number => {
  if (input.length < 2 || input.length !== output.length) throw new Error(`interpolate: the two ranges need the same number of points, two or more (got ${input.length} and ${output.length})`);
  for (let i = 1; i < input.length; i++) if (!(input[i] > input[i - 1])) throw new Error(`interpolate: the input range must go up from point to point (got ${input.join(', ')})`);
  const last = input.length - 1;
  if (x < input[0]) {
    if (extrapolateLeft === 'identity') return x;
    if (extrapolateLeft === 'clamp') x = input[0];
  } else if (x > input[last]) {
    if (extrapolateRight === 'identity') return x;
    if (extrapolateRight === 'clamp') x = input[last];
  }
  let i = 0;
  while (i < last - 1 && x >= input[i + 1]) i++;
  return output[i] + (output[i + 1] - output[i]) * easing((x - input[i]) / (input[i + 1] - input[i]));
};

/** A CSS cubic-bezier curve through (0,0), (x1,y1), (x2,y2), (1,1). */
const bezier = (x1: number, y1: number, x2: number, y2: number): Ease => {
  const at = (a: number, b: number, t: number) => ((1 + 3 * a - 3 * b) * t + 3 * b - 6 * a) * t * t + 3 * a * t;
  return (x) => {
    if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x));
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < x) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
};
const poly = (n: number): Ease => (t) => t ** n;

export const Easing = {
  linear: ((t) => t) as Ease,
  ease: bezier(0.42, 0, 1, 1),
  quad: poly(2),
  cubic: poly(3),
  poly,
  sin: ((t) => 1 - Math.cos((t * Math.PI) / 2)) as Ease,
  circle: ((t) => 1 - Math.sqrt(1 - t * t)) as Ease,
  exp: ((t) => 2 ** (10 * (t - 1))) as Ease,
  back: (s = 1.70158): Ease => (t) => t * t * ((s + 1) * t - s),
  bezier,
  in: (curve: Ease): Ease => curve,
  out: (curve: Ease): Ease => (t) => 1 - curve(1 - t),
  inOut: (curve: Ease): Ease => (t) => (t < 0.5 ? curve(t * 2) / 2 : 1 - curve((1 - t) * 2) / 2),
};

export type SpringConfig = { damping: number; mass: number; stiffness: number; overshootClamping: boolean };

/** How far a spring let go at 0 has come after t seconds (0 at the start, 1 at rest). */
const springAt = (t: number, { damping, mass, stiffness }: SpringConfig) => {
  const w = Math.sqrt(stiffness / mass);
  const z = damping / (2 * Math.sqrt(stiffness * mass));
  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t); // no bounce: the fastest way without one
  const d = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t));
};

/** The frame from which a spring stays within `threshold` of its rest. */
const springLength = (fps: number, config: SpringConfig, threshold: number) => {
  let rest = 0;
  for (let f = 1, quiet = 0; quiet < 20 && f < 100000; f++) {
    if (Math.abs(1 - springAt(f / fps, config)) < threshold) quiet++;
    else {
      quiet = 0;
      rest = f;
    }
  }
  return rest + 1;
};

/**
 * A spring from `from` to `to`. `delay` holds it back, `durationInFrames` stretches it so that it is at rest (within
 * `durationRestThreshold`) on that frame, `reverse` runs it backwards.
 */
export const spring = ({
  frame, fps, config = {}, from = 0, to = 1, delay = 0, durationInFrames, durationRestThreshold = 0.005, reverse = false,
}: {
  frame: number; fps: number; config?: Partial<SpringConfig>; from?: number; to?: number; delay?: number; durationInFrames?: number; durationRestThreshold?: number; reverse?: boolean;
}): number => {
  const c = { damping: 10, mass: 1, stiffness: 100, overshootClamping: false, ...config };
  const natural = durationInFrames !== undefined || reverse ? springLength(fps, c, durationRestThreshold) : 0;
  const length = durationInFrames ?? natural;
  let f = (reverse ? length - frame : frame) + (reverse ? delay : -delay);
  if (durationInFrames !== undefined) {
    if (f > durationInFrames) return to;
    f *= natural / durationInFrames;
  }
  const p = springAt(Math.max(0, f) / fps, c);
  return from + (to - from) * (c.overshootClamping ? Math.min(1, p) : p);
};

type Rgba = [number, number, number, number];
const share = (v: string, whole: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * whole : parseFloat(v));

/** A CSS colour as red, green, blue (0 to 255) and alpha (0 to 1). */
const rgba = (color: string): Rgba => {
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color.trim())?.[1];
  if (hex) {
    const full = hex.length < 6 ? [...hex].map((d) => d + d).join('') : hex;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return [at(0), at(2), at(4), full.length === 8 ? at(6) / 255 : 1];
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(color.trim())?.[1].split(/[\s,/]+/).filter(Boolean);
  if (fn && fn.length >= 3) return [share(fn[0], 255), share(fn[1], 255), share(fn[2], 255), fn[3] === undefined ? 1 : share(fn[3], 1)];
  if (color.trim().toLowerCase() === 'transparent') return [0, 0, 0, 0];
  // names, hsl(), oklch() ...: the browser knows them all
  const g = typeof document === 'undefined' || !CSS.supports('color', color) ? null : document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error(`interpolateColors: "${color}" is not a colour`);
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
  return [r, gr, b, a / 255];
};

/** Like `interpolate`, between CSS colours. It stays on the first and the last colour outside the range. */
export const interpolateColors = (x: number, input: readonly number[], colors: readonly string[]): string => {
  const all = colors.map(rgba);
  const [r, g, b, a] = [0, 1, 2, 3].map((k) => interpolate(x, input, all.map((c) => c[k]), { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }));
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(a.toFixed(3))})`;
};

/** A number from 0 up to 1 that is always the same for the same seed. Use it for every bit of chance in a film. */
export const random = (seed: number | string): number => {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const tables = new Map<string, Uint8Array>();
const table = (seed: string) => {
  let t = tables.get(seed);
  if (!t) {
    t = Uint8Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(random(`${seed}/${i}`) * (i + 1));
      [t[i], t[j]] = [t[j], t[i]];
    }
    tables.set(seed, t);
  }
  return t;
};

/** Smooth noise over a plane (simplex noise), between -1 and 1, its own for every seed. */
export const noise2D = (seed: string | number, x: number, y: number): number => {
  const t = table(String(seed));
  const skew = (x + y) * 0.3660254037844386;
  const i = Math.floor(x + skew);
  const j = Math.floor(y + skew);
  const back = 0.21132486540518713;
  const x0 = x - i + (i + j) * back;
  const y0 = y - j + (i + j) * back;
  const right = x0 > y0 ? 1 : 0;
  // what one corner of the triangle adds: its slope, fading out with the distance
  const corner = (a: number, b: number, dx: number, dy: number) => {
    const fall = 0.5 - dx * dx - dy * dy;
    if (fall <= 0) return 0;
    const angle = (t[(i + a + t[(j + b) & 255]) & 255] / 256) * 2 * Math.PI;
    return fall ** 4 * (Math.cos(angle) * dx + Math.sin(angle) * dy);
  };
  const n = corner(0, 0, x0, y0) + corner(right, 1 - right, x0 - right + back, y0 - 1 + right + back) + corner(1, 1, x0 - 1 + 2 * back, y0 - 1 + 2 * back);
  return n * 82;
};
