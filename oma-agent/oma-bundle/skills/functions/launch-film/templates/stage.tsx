// The launch-film stage: the film's root, its look, its words, its product shots, its sound, and the checks.
// Copy into the film project as src/films/main/stage.tsx, with forms.tsx beside it (launch-film SKILL.md, step 4).
//
// The stage has no shape of its own. The film's form comes from the product (references/forms.md) and its look from the
// brand: one `Look` object that every block reads. What the stage does hold is the floor: words that read, screens that
// stay sharp, nothing cut or overprinted, and a viewer who leaves knowing what the product is, who it is for, what it
// does and how to get it.
//
//   <Stage>     the root: the look, the grounds the film moves through, and the checks. A failed check names its fix.
//   <Say>       the words: any place, any size, several ways to arrive. Statements, captions, big results.
//   <Screen>    the product's real page (a 2x capture), sharp, the camera moving between regions of it. Its `states` turn it into the
//               page's next capture while the viewer looks, and <InPage> brings one part alive where it stands: typed in, pressed, counted.
//   <Piece>     one thing out of the product by itself (a result, a picture, a card), large on the film's own ground: placed, moved,
//               pressed, changed. around(page, [parts]) cuts out the one region that holds parts which belong together.
//   <InPlace>   writes in a part, on its page or by itself, where its own words stood. capturesOf() reads the captures.
//   <Product>   a component rebuilt at its own size from the capture, the camera moving between regions of it.
//   <Cursor>    someone using it: travels (to a point, or to a part of the page), rests, clicks. <Type> writes into a field, <Count>
//               counts, <Arrive> brings a row in, <Mark> highlights, <Ring> goes round a part of the page, or a region of it.
//   <Part>      a scene of your own, its sounds and changes kept in the checks.
//   <OwnMotion> the product's own CSS motion (an icon, a loader, a switch), played by the film's clock.
//   <Lockup>    the end card: mark, name, address and offer, held.
//   <Score>     the music bed and every sound the blocks placed. Last inside <Stage>.
//   forms.tsx   the set pieces each form is built from (Ask, Flight, Talk, Rapid, Wall, Sheet, Lift, Wires).
//
// Times are frames at the film's fps. Sizes are px on a 1920 x 1080 frame.
import React from 'react';
import { AbsoluteFill, Audio, cancelRender, continueRender, delayRender, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from '#engine';
import { at, clamp, ease, fonts, live, logMix, luminance as lumOf, mix, parseColor, settle, softShadow } from '../../kit';
import type { Ease } from '../../kit';

/** The typefaces the film loads itself, by name. */
const OWN_FACES = new Set<string>();
/** The first family of a font stack, plain and in small letters. */
const firstFace = (stack: string) => (stack.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();
// What a site names when it has no typeface of its own. Every computer draws these in its own system font, and a server in whatever
// it has: a clumsy one. The kit's nearest typeface stands in, so the film has one lettering wherever it is made.
const STAND_IN: [RegExp, string][] = [
  [/^(ui-monospace|sfmono-regular|sf mono|menlo|monaco|consolas|liberation mono|courier new|courier|monospace|geist mono)$/, fonts.mono],
  [/^(ui-serif|georgia|cambria|times new roman|times|serif|newsreader)$/, fonts.serif],
  [/^geist$/, fonts.geist],
  [/^(ui-sans-serif|ui-rounded|system-ui|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica neue|helvetica|arial|sans-serif|inherit|inter|)$/, fonts.inter],
];
/** The family the film's words are drawn in: the brand's own when the film loads it, else the kit's nearest to a system stack. */
const drawnIn = (stack: string) => (OWN_FACES.has(firstFace(stack)) ? stack : (STAND_IN.find(([names]) => names.test(firstFace(stack)))?.[1] ?? stack));

/**
 * Load the brand's own typeface from public/ before the first frame renders: `useBrandFont('DM Sans', 'brand/dm-sans.ttf')`
 * once at the top of the film, then use the family name in the look. A variable font (.ttf/.otf with weight axes)
 * serves every weight from the one file, so bold is the typeface's real bold, never one the browser fakes. A static file is
 * one weight: pass it (`useBrandFont('Inter', 'brand/inter-bold.ttf', '700')`) and load each weight the film uses.
 * A brand whose site names only system fonts (system-ui, Helvetica, Arial) has no file to load: put that stack in the look as it
 * is, and the kit's nearest typeface stands in. A scene of your own takes its family from `useLook()`.
 */
export const useBrandFont = (family: string, file: string, weight?: string) => {
  OWN_FACES.add(family.toLowerCase());
  const [handle] = React.useState(() => delayRender(`font ${family}`));
  const [, arrived] = React.useState(false);
  React.useEffect(() => {
    fetch(staticFile(file))
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        let w = weight;
        if (!w) {
          // an sfnt (.ttf/.otf) lists its tables up front: 'fvar' means variable
          const v = new DataView(buf);
          const n = buf.byteLength > 12 ? v.getUint16(4) : 0;
          for (let i = 0; i < n && 12 + 16 * i + 4 <= buf.byteLength; i++)
            if (String.fromCharCode(...new Uint8Array(buf, 12 + 16 * i, 4)) === 'fvar') w = '100 1000';
        }
        return new FontFace(family, buf, w ? { weight: w } : {}).load();
      })
      .then((loaded) => {
        (document.fonts as unknown as { add: (f: FontFace) => void }).add(loaded);
        arrived(true); // the film draws once more, and <Stage> measures its words in the brand's own lettering
        continueRender(handle);
      })
      .catch(() =>
        // drawn on without it, the film would stand in another typeface and nothing would say so
        cancelRender(new Error(`useBrandFont: public/${file} is not a typeface this film can load: put the .ttf, .otf or .woff2 file of ${family} there and name it here`)),
      );
  }, [family, file, weight, handle]);
};

export const W = 1920;
export const H = 1080;
/** The smallest text a product shot may show on screen, in px: readable at gallery size on a phone. */
export const MIN_TEXT = 30;

export type Box = { x: number; y: number; w: number; h: number };

// ---------------------------------------------------------------------------------------------------------------------
// The look

/** How the brand moves. calm: long soft arrivals (health, writing, finance). crisp: fast, dry, no overshoot (developer and
 *  pro tools). heavy: few, large, decisive moves (security, infrastructure, hardware). springy: a small overshoot
 *  (consumer, food, play, community). */
export type Character = 'calm' | 'crisp' | 'heavy' | 'springy';
/** How words arrive. rise: up and into focus. words: one after another. mask: up from behind the baseline. type: typed, with
 *  a caret. cut: there at once, on the beat. */
export type How = 'rise' | 'words' | 'mask' | 'type' | 'cut';

export type Look = {
  /** The main ground, from the brand's own palette: its colour, its dark, its paper. Not the white of the product's own pages: they lie
   *  on it, and need their edges. */
  ground: string;
  /** Text on the main ground. */
  ink: string;
  /** The one accent. */
  accent: string;
  /** The brand's text family. */
  font: string;
  /** The brand's display family for statements (a serif, a condensed, a mono), when it has one. */
  display?: string;
  /** Statement weight (default 540), tracking in em (default -0.025), leading (default 1.04), all capitals. */
  weight?: number;
  tracking?: number;
  leading?: number;
  upper?: boolean;
  /** Cards and panels: their colour, the text on them, their hairline. Default: read from the ground (light or dark). */
  surface?: string;
  onSurface?: string;
  line?: string;
  /** Corner radius of cards, px (default 24). Take it from the brand's own buttons and cards; 0 is a look too. */
  radius?: number;
  /** soft: layered shadows. flat: none. outline: a thin line and no shadow. hard: a solid offset block. */
  depth?: 'soft' | 'flat' | 'outline' | 'hard';
  motion?: Character;
  /** How lines arrive unless a line says otherwise. */
  words?: How;
};

const spring: Ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-6.2 * t) * Math.cos(7.4 * t));
type Pace = { in: number; out: number; curve: Ease; hl: number; drift: number; push: number; roll: number };
// The characters differ in how things arrive and leave. A hold is the same in all of them: it drifts 32 px, rolls 0.22 degrees
// and comes forward, like a camera in the hand. The owner twice chose this feel over a gentler one, so don't calm it down.
const PACE: Record<Character, Pace> = {
  calm: { in: 20, out: 12, curve: ease.soft, hl: 11, drift: 32, push: 0.006, roll: 0.22 },
  crisp: { in: 9, out: 5, curve: ease.out, hl: 6, drift: 32, push: 0.006, roll: 0.22 },
  heavy: { in: 13, out: 7, curve: ease.out, hl: 9, drift: 32, push: 0.008, roll: 0.22 },
  springy: { in: 18, out: 7, curve: spring, hl: 7, drift: 32, push: 0.006, roll: 0.25 },
};

export type FullLook = Required<Omit<Look, 'display'>> & { display: string; pace: Pace; dark: boolean };
const isDark = (c: string) => lumOf(c) < 0.4;
/** Contrast of two colours, 1 to 21 (WCAG); 21 when one of them is not a plain colour. */
const contrast = (a: string, b: string) => {
  const lum = (c: string) => {
    const v = parseColor(c);
    if (!v) return null;
    const [r, g, bl] = v.map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)];
  return x === null || y === null ? 21 : (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** The look's own ink where it reads on a colour; else white or near-black, whichever reads better. */
const inkOn = (color: string, ink: string) => (contrast(ink, color) >= 4.5 ? ink : contrast('#FFFFFF', color) >= contrast('#111318', color) ? '#FFFFFF' : '#111318');
export const fullLook = (l: Look): FullLook => {
  const dark = isDark(l.ground);
  const surface = l.surface ?? (dark ? `color-mix(in srgb, ${l.ground} 88%, white)` : '#FFFFFF');
  const motion = l.motion ?? 'crisp';
  return {
    ...l,
    font: drawnIn(l.font),
    display: drawnIn(l.display ?? l.font),
    weight: l.weight ?? 540,
    tracking: l.tracking ?? -0.025,
    leading: l.leading ?? 1.04,
    upper: l.upper ?? false,
    surface,
    onSurface: l.onSurface ?? (dark && !l.surface ? l.ink : l.surface && isDark(l.surface) ? '#FFFFFF' : dark ? '#111318' : l.ink),
    line: l.line ?? (dark ? 'rgba(255,255,255,.14)' : 'rgba(15,20,30,.12)'),
    // a square corner is half a pixel round: it looks square, and the browser smooths a rounded box's edges as it tilts, never
    // a square one's
    radius: Math.max(0.5, l.radius ?? 24),
    depth: l.depth ?? 'soft',
    motion,
    words: l.words ?? (motion === 'crisp' ? 'cut' : motion === 'heavy' ? 'mask' : motion === 'springy' ? 'words' : 'rise'),
    pace: PACE[motion],
    dark,
  };
};
const LookContext = React.createContext<FullLook | null>(null);
export const useLook = () => {
  const l = React.useContext(LookContext);
  if (!l) refuse('make <Stage look={LOOK} product="Name"> the root of Film.tsx: every block reads the look from it');
  return l;
};

/** A card's shadow in the look's own depth. */
export const cardDepth = (l: FullLook, level = 5, ground = l.ground) =>
  l.depth === 'soft' ? softShadow(level, ground) : l.depth === 'hard' ? `${level * 3}px ${level * 3}px 0 ${l.ink}` : l.depth === 'outline' ? `0 0 0 3px ${l.line}` : 'none';

// ---------------------------------------------------------------------------------------------------------------------
// The stage: the film's root, its grounds, and the checks across the film

/** Words that make a film read as fake: never on screen, in any section. */
const PLACEHOLDER = /\b(sample|samples|mock|mocked|mockup|placeholder|lorem|ipsum|dummy|fictional|made[- ]up|fake|test data)\b/i;

type Section = { kind: string; from: number; to: number; label: string; box?: Box };
/**
 * What a line tells the viewer. A film says `what` it is (one plain line that names the product), `who` it is for and the
 * `offer` (the price or the free start), wherever its form puts them. `problem` and `how` are for films that need them.
 */
export type Role = 'what' | 'who' | 'offer' | 'problem' | 'how';

export type CueKind = 'click' | 'key' | 'scroll' | 'tick' | 'pop' | 'whoosh' | 'success' | 'riser' | 'impact';
type SoundCue = { at: number; kind: CueKind; gain: number; seq: number };
type Registry = {
  sections: Section[];
  lockups: { at: number }[];
  lines: { at: number; until: number; text: string; role?: Role }[];
  does: { at: number; text: string }[];
  moves: number[];
  cues: SoundCue[];
  /** Frames at which the ground changes. */
  grounds: number[];
  /** The whole film as the last pass left it, for a block that must know what is written after it. Null on the first pass. */
  film: Pick<Registry, 'sections' | 'lines' | 'grounds'> | null;
  uses: number;
  scored: boolean;
};
const StageContext = React.createContext<Registry | null>(null);
export const useRegistry = () => {
  const reg = React.useContext(StageContext);
  if (!reg) refuse('make <Stage look={LOOK} product="Name"> the root of Film.tsx: every block lives inside it');
  return reg;
};

/**
 * Places a sound on frame `at` (its hit lands on the frame). Interaction blocks call it themselves: a <Cursor> click, a
 * <Type> key, a <Count> tick. Use it directly only for an event no block covers (a toggle flipping: 'pop'; a real result
 * landing: 'success'; the film's one big reveal: 'riser' and 'impact' on the same frame). `gain` leans on the house
 * level (1), 0.5-2.
 */
export const useCue = (at: number, kind: CueKind, gain = 1) => pushCue(React.useContext(StageContext), at, kind, gain);
export const pushCue = (reg: Registry | null, at: number, kind: CueKind, gain = 1) => {
  if (reg && !reg.cues.some((c) => c.at === at && c.kind === kind)) reg.cues.push({ at, kind, gain, seq: reg.cues.length });
};
/** Registers a section's on-screen window (the frames it is clearly visible) and where on screen it sits. */
export const useSection = (kind: string, from: number, to: number, label: string, box?: Box) => {
  const reg = useRegistry();
  if (!reg.sections.some((x) => x.kind === kind && x.from === from && x.to === to)) reg.sections.push({ kind, from, to, label, box });
};
/** Something the product does for the viewer, seen from frame `at` ("finds your competitors"). Blocks take it as `does`. */
export const useDoes = (at: number, text?: string) => {
  const reg = useRegistry();
  if (text && !reg.does.some((d) => d.text === text)) reg.does.push({ at, text });
};
/** A change the viewer sees at frame `at`, for a block of your own (the stage's blocks report theirs). */
export const useMove = (...ats: number[]) => {
  const reg = useRegistry();
  for (const a of ats) if (!reg.moves.includes(a)) reg.moves.push(a);
};

/** Inside a <Part>, which drifts and comes forward as one: how large it has grown by its end (1 when it is `still`), 0 outside one.
 *  What stands in it does not drift by itself as well. */
const InScene = React.createContext(0);
/** px on the frame for one px of the picture a block lies on, where it is known. */
const UnitContext = React.createContext(1);

/**
 * A scene of your own, on screen from `from` to `to` (it cuts in and out; animate inside it). Outside its time it stays
 * mounted and hidden, so the clicks, keys and changes inside it keep their sounds and count in the checks: use it in
 * place of `if (f < from) return null`. The whole scene drifts and pushes in slowly, as the stage's own shots do, so a hold
 * is never a dead stop; `still` turns that off, for a scene whose own camera already moves or one that must sit exactly on
 * what is under it. `over`: it lies over another shot on purpose (a panel, a clock). `box`: the part of the frame it takes,
 * when it stands beside a shot; it tells the checks and places nothing, so position what is inside in the film's own px.
 */
export const Part: React.FC<{ from: number; to: number; does?: string; box?: Box; over?: boolean; still?: boolean; children: React.ReactNode }> = ({ from, to, does, box, over, still, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  useSection(over ? 'Over' : 'Part', from, to, `the scene from frame ${from}`, box);
  useMove(from);
  useDoes(from, does);
  // a little larger than the frame, so a scene that fills it never shows an edge as it drifts; it comes forward 1.2% a second,
  // 5% at most, so what stands near the edge stays in
  const push = Math.min(0.012, 0.05 / Math.max(1, (to - from) / fps));
  const idle = live(f, { fps, drift: l.pace.drift * 0.55, push, start: from, roll: l.pace.roll * 0.5, seed: from + 3 });
  const life = still ? undefined : `translate(${idle.x}px, ${idle.y}px) rotate(${idle.rotate}deg) scale(${1.025 * idle.scale})`;
  return (
    <AbsoluteFill style={f >= from && f < to ? { transform: life } : { display: 'none' }}>
      <InScene.Provider value={still ? 1 : 1.025 * Math.exp((push * (to - from)) / fps)}>{children}</InScene.Provider>
    </AbsoluteFill>
  );
};

/**
 * The product's own CSS motion (an icon, a loader, a switch, a menu that opens), played by the film's clock. A render steps from frame
 * to frame, so motion left to the browser jumps or stands still; nobody needs to write it again. Put the site's own markup inside and
 * its rules in `css`: delays, easing, turning points and staggering come out as on the site.
 *
 * An animation: put the class or attribute that starts it on the markup already (a rule on :hover needs a class in its place). It
 * plays from frame `at`, and again from each frame in `again`; before that the drawing is at rest. `speed`: 2 is twice as fast.
 *
 * A switch between two states: `state={['data-state', 'off', 'on']}` names the attribute the site changes (data-state, aria-pressed,
 * class) with its value before and after, and `flips` the frames it is pressed. The site's own transition plays between the two, and
 * only one state shows once it is through.
 */
export const OwnMotion: React.FC<{
  css: string;
  at?: number;
  again?: number[];
  speed?: number;
  state?: [attribute: string, before: string, after: string];
  flips?: number[];
  children: React.ReactNode;
}> = ({ css, at: start = 0, again = [], speed = 1, state, flips = [], children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const root = React.useRef<HTMLDivElement>(null);
  useMove(...(state ? flips : [start, ...again]));
  React.useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const since = (from: number) => ((f - from) * 1000 * speed) / fps;
    if (state) {
      const [name, before, after] = state;
      const parts = Array.from(el.querySelectorAll(`[${name}]`)).filter((x) => [before, after].includes(x.getAttribute(name) ?? ''));
      if (!parts.length) refuse(`<OwnMotion> state: nothing inside has ${name}="${before}" or ${name}="${after}": name the attribute the site itself changes, and its two values`);
      const pressed = flips.filter((x) => f >= x);
      const now = pressed.length % 2 ? after : before;
      const put = (value: string) => parts.forEach((x) => x.setAttribute(name, value));
      if (pressed.length) {
        // the browser starts a transition only from a state it has drawn once; one that this frame started already must not
        // run on from where it stands when the scene is drawn a second time
        put(now === after ? before : after);
        for (const a of el.getAnimations({ subtree: true })) if (a instanceof CSSTransition) a.cancel();
      }
      put(now);
      for (const a of el.getAnimations({ subtree: true })) {
        a.pause();
        a.currentTime = since(Math.max(0, ...pressed));
      }
      return;
    }
    const last = Math.max(start, ...again.filter((x) => x <= f));
    for (const a of el.getAnimations({ subtree: true })) {
      if (f < start) a.cancel(); // at rest: its first keyframe may be a line not drawn yet
      else {
        a.pause();
        a.currentTime = since(last);
      }
    }
  });
  // fresh on every frame: motion that has ended, or was hidden, is not listed again, and frames may be drawn in any order
  return (
    <div key={f} ref={root} style={{ display: 'contents' }}>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {children}
    </div>
  );
};

export type GroundCue = {
  at: number;
  color: string;
  /** Text on it (default: the look's ink, or white or near-black, whichever reads). */
  ink?: string;
  /** cut: on the frame. up, left: a wipe with a leading edge. circle: opens from `from` (px on the frame). */
  how?: 'cut' | 'up' | 'left' | 'circle';
  from?: { x: number; y: number };
  dur?: number;
  /** What the ground is made of, over its colour: a grid, paper, a picture of the brand's. */
  art?: React.ReactNode;
};
const GroundContext = React.createContext<{ cues: GroundCue[]; ink: (c: GroundCue) => string }>({ cues: [], ink: () => '#111' });
const groundAt = (cues: GroundCue[], f: number) => {
  let g = cues[0];
  for (const c of cues) if (f >= c.at + (c.how && c.how !== 'cut' ? Math.round((c.dur ?? 16) * 0.5) : 0)) g = c;
  return g;
};
/** The ground at a frame, and the text colour that reads on it. */
export const useGround = (f?: number) => {
  const now = useCurrentFrame();
  const { cues, ink } = React.useContext(GroundContext);
  const g = groundAt(cues, f ?? now);
  return { color: g.color, ink: ink(g), dark: isDark(g.color) };
};

const Grounds: React.FC<{ cues: GroundCue[] }> = ({ cues }) => {
  const f = useCurrentFrame();
  return (
    <div data-ground="">
      {cues.map((c, i) => {
        if (f < c.at) return null;
        const next = cues[i + 1];
        const how = c.how ?? 'cut';
        const dur = how === 'cut' ? 1 : (c.dur ?? 16);
        if (next && f > next.at + (next.how && next.how !== 'cut' ? (next.dur ?? 16) : 0)) return null;
        const p = i === 0 || how === 'cut' ? 1 : at(f, c.at, dur, ease.inOut);
        const cx = c.from?.x ?? W / 2;
        const cy = c.from?.y ?? H / 2;
        const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 20;
        const clip = p >= 1 ? undefined : how === 'up' ? `inset(${(1 - p) * 100}% 0 0 0)` : how === 'left' ? `inset(0 0 0 ${(1 - p) * 100}%)` : `circle(${p * R}px at ${cx}px ${cy}px)`;
        return (
          <AbsoluteFill key={i} style={{ background: c.color, clipPath: clip }}>
            {c.art}
          </AbsoluteFill>
        );
      })}
    </div>
  );
};

/** The share of a line that may be crossed: a cursor, a spark, the tip of something passing. */
const CROSSED = 0.06;
/** The share of a line that may stand on a box of its own colour: about one letter. A film that reads well has none. */
const LOST = 0.03;

/** Stops the render, on one line: the render prints only the first line of an error, and the film's own words may hold line
 *  breaks, which would hide the fix. */
export const refuse: (message: string) => never = (message) => {
  const error = new Error(message.replace(/\s+/g, ' '));
  throw error;
};

// in the film's own px, also when a contact sheet draws the film scaled down
const inFilm = (r: DOMRect, root: DOMRect) => {
  const k = root.width / W || 1;
  return { l: (r.left - root.left) / k, t: (r.top - root.top) / k, r: (r.right - root.left) / k, b: (r.bottom - root.top) / k };
};
const boxOf = (el: Element, root: DOMRect) => inFilm(el.getBoundingClientRect(), root);
const visible = (el: Element, root: Element) => {
  let o = 1;
  for (let e: Element | null = el; e && e !== root; e = e.parentElement) {
    const st = getComputedStyle(e);
    if (st.display === 'none' || st.visibility === 'hidden') return 0;
    o *= parseFloat(st.opacity);
  }
  return o;
};

/** A picture or a drawn shape that shows. Not one over more than half the frame: that is the ground the words stand on, or a scene
 *  wiping over the last one. */
const isThing = (e: Element, root: Element, R: DOMRect) => {
  if (e === root || !root.contains(e) || e.closest('[data-ground]') || visible(e, root) < 0.5) return false;
  if (!(e instanceof SVGGeometryElement) && !e.matches('img, video, canvas, image')) return false;
  const b = boxOf(e, R);
  return (Math.min(b.r, W) - Math.max(b.l, 0)) * (Math.min(b.b, H) - Math.max(b.t, 0)) < W * H * 0.5;
};
/** A filled box (a sheet of paper, a card, a panel): it hides what is under it, and words may stand on it. */
const isPanel = (e: Element, root: Element, R: DOMRect) => {
  if (e === root || !root.contains(e) || e.closest('[data-ground]') || visible(e, root) < 0.5) return false;
  const st = getComputedStyle(e);
  const seeThrough = st.backgroundColor.match(/(?:\/|rgba\([^,]+,[^,]+,[^,]+,)\s*([\d.]+)\)$/);
  if (st.backgroundImage === 'none' && seeThrough && parseFloat(seeThrough[1]) < 0.5) return false;
  const b = boxOf(e, R);
  return (Math.min(b.r, W) - Math.max(b.l, 0)) * (Math.min(b.b, H) - Math.max(b.t, 0)) < W * H * 0.5;
};
/** Where the letters inside an element stand, row by row. Its own box is as wide as the place it was given. */
const lettersOf = (el: Element, root: Element, R: DOMRect) => {
  const rows: ReturnType<typeof boxOf>[] = [];
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) {
    if (!(n.textContent ?? '').trim() || !n.parentElement || visible(n.parentElement, root) < 0.5) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    rows.push(...Array.from(range.getClientRects()).map((r) => inFilm(r, R)));
  }
  return rows;
};
/** What a component draws, piece by piece: its pictures and shapes, its panels, its rows of text. Not the empty space between them. */
const piecesOf = (host: Element, root: Element, R: DOMRect) => [
  ...lettersOf(host, root, R),
  ...Array.from(host.querySelectorAll('*'))
    .filter((e) => {
      if (!(e instanceof SVGGeometryElement)) return isThing(e, root, R) || isPanel(e, root, R);
      const st = getComputedStyle(e);
      return visible(e, root) >= 0.5 && (st.fill !== 'none' || st.stroke !== 'none');
    })
    .map((e) => boxOf(e, R)),
];
/** The colour a filled box paints behind what stands on it; none for a see-through one, a picture or the film's ground. */
const paints = (e: Element, root: Element) => {
  if (e === root || !root.contains(e) || e.closest('[data-ground]') || visible(e, root) < 0.5) return '';
  const st = getComputedStyle(e);
  return st.backgroundImage !== 'none' || /^(transparent|rgba\(.+, 0(\.[0-4]\d*)?\))$/.test(st.backgroundColor) ? '' : st.backgroundColor;
};
/** How much of a line (0 to 1) can't be read: `tangled` with a drawing or a picture, over it or under it, or `lost` on a box of nearly
 *  the words' own colour. Points along its rows, against what the browser finds there. Paper that piles up over a line buries it,
 *  which is a picture of its own. */
const crossed = (line: Element, root: Element, R: DOMRect) => {
  const range = document.createRange();
  range.selectNodeContents(line);
  let [all, tangled, lost] = [0, 0, 0];
  for (const r of Array.from(range.getClientRects())) {
    if (r.width < 6 || r.height < 6) continue;
    const n = Math.max(3, Math.round((r.width / r.height) * 5));
    for (let i = 0; i < n; i++)
      for (const q of [0.3, 0.5, 0.7]) {
        const found = document.elementsFromPoint(r.left + ((i + 0.5) / n) * r.width, r.top + q * r.height);
        const own = found.findIndex((e) => line.contains(e));
        if (own < 0) continue;
        all++;
        const over = found.slice(0, own);
        if (over.some((e) => isPanel(e, root, R))) continue;
        // the strip a flight keeps for the words hides the page that passes under it
        const strip = found.findIndex((e, k) => k > own && e.hasAttribute('data-strip') && visible(e, root) > 0.9);
        const under = found.slice(own + 1, strip < 0 ? undefined : strip);
        if ([...over, ...under].some((e) => isThing(e, root, R))) tangled++;
        const box = under.map((e) => paints(e, root)).find(Boolean);
        if (box && contrast(getComputedStyle(found[own]).color, box) < 1.5) lost++;
      }
  }
  return all ? { tangled: tangled / all, lost: lost / all } : { tangled: 0, lost: 0 };
};

/**
 * The film's root: `<Stage look={LOOK} product="Name" grounds={[...]}>` around everything. It paints the grounds the film
 * moves through and checks every frame. What it asks for is what the viewer should leave with, never a set order:
 * the product named in one plain line between 2 and 8 seconds (role "what"), who it is for (role "who"), four to six things it does
 * (each shot's `does`), the price or free start (role "offer"), and an end card. It also stops a render when a line
 * crosses a card, another line or the frame's edge, when nothing changes for 2.5 seconds, and when a word reads as
 * placeholder.
 */
export const Stage: React.FC<{
  look: Look;
  /** The product's name, as its site writes it. */
  product: string;
  /** The grounds the film moves through, in order. The first is the look's ground from frame 0 unless given. */
  grounds?: GroundCue[];
  children: React.ReactNode;
}> = ({ look, product, grounds, children }) => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const l = fullLook(look);
  const cues = [...(grounds?.length && grounds[0].at <= 0 ? [] : [{ at: 0, color: look.ground }]), ...(grounds ?? [])].sort((a, b) => a.at - b.at);
  const film = React.useRef<Registry['film']>(null);
  const [, draw] = React.useState(0);
  const reg: Registry = { sections: [], lockups: [], lines: [], does: [], moves: [], cues: [], grounds: cues.slice(1).map((c) => c.at), film: film.current, uses: 0, scored: false };
  const ink = (c: GroundCue) => c.ink ?? (c.color === look.ground ? look.ink : inkOn(c.color, look.ink));
  const root = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    // the first pass learns what is in the film, in whatever order it is written; the second draws it, before the frame is taken
    const learned = film.current !== null;
    film.current = { sections: reg.sections, lines: reg.lines, grounds: reg.grounds };
    if (!learned) return draw(1);
    const problems: string[] = [];
    const ss = reg.sections.filter((x) => x.kind !== 'Over');
    for (let i = 0; i < ss.length; i++)
      for (let j = i + 1; j < ss.length; j++) {
        const a = ss[i];
        const b = ss[j];
        const over = Math.min(a.to, b.to) - Math.max(a.from, b.from);
        if (over <= 2) continue;
        // two shots may share the frame only in places of their own
        if (a.box && b.box && (Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x) < 8 || Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y) < 8)) continue;
        const [first, second] = a.from <= b.from ? [a, b] : [b, a];
        problems.push(
          `${first.label} (on screen to frame ${first.to}) and ${second.label} (from frame ${second.from}) sit on top of each ` +
            `other for ${over} frames: let the first leave by frame ${second.from + 2}, or give each its own part of the frame (\`stage\`)`,
        );
      }
    const name = product?.trim().toLowerCase();
    const roles = new Set(reg.lines.map((x) => x.role).filter(Boolean));
    const said = reg.lines.filter((x) => name && x.role === 'what' && x.text.toLowerCase().replace(/\*/g, '').includes(name)).map((x) => x.at);
    if (!name) problems.push('give <Stage> the product\'s name: product="Name"');
    else if (!said.some((t) => t <= fps * 8))
      problems.push(`no line says what ${product} is in the first 8 seconds: one plain line that names it (\`${product} <does what>\`) with role="what"`);
    else if (Math.min(...said) < fps * 2)
      problems.push(
        `the film opens on its own name, at frame ${Math.min(...said)}, and a stranger doesn't care yet who ${product} is: open on the viewer's own moment, seen and ` +
          `said without the product (the story's \`before\`), and say what ${product} is between 2 and 8 seconds`,
      );
    if (!roles.has('who')) problems.push('no line says who it is for: name the people or teams in one line with role="who" (it can sit with the product, or open the film)');
    if (!roles.has('offer')) problems.push('no line gives the offer: the price or the free start from the brand\'s own pricing, with role="offer"');
    if (durationInFrames < fps * 40 || durationInFrames > fps * 75)
      problems.push(`the film runs ${(durationInFrames / fps).toFixed(0)} s: a launch film runs 40 to 75 s`);
    if (reg.does.length < 4)
      problems.push(
        `the viewer sees ${reg.does.length} thing${reg.does.length === 1 ? '' : 's'} the product does: show 4 or more, each on its own shot, stop or message with ` +
          `\`does="<what it does for the viewer>"\` and said in words on screen while it happens`,
      );
    if (!reg.lockups.length) problems.push('the film has no end card: end on <Lockup> held 4 seconds or more');
    else if (durationInFrames - Math.max(...reg.lockups.map((x) => x.at)) < fps * 4.4)
      problems.push('the end card holds under 4 seconds: start it earlier, or lengthen the film');
    // something changes at least every 2.5 seconds until the end card
    {
      const end = reg.lockups.length ? Math.min(...reg.lockups.map((x) => x.at)) : durationInFrames;
      const events = [0, ...ss.map((x) => x.from), ...reg.lines.map((x) => x.at), ...reg.does.map((x) => x.at), ...reg.cues.filter((c) => c.kind !== 'whoosh').map((c) => c.at), ...reg.moves, ...cues.map((c) => c.at), end]
        .filter((t) => t >= 0 && t <= end)
        .sort((a, b) => a - b);
      for (let i = 1; i < events.length; i++)
        if (events[i] - events[i - 1] > fps * 2.5) {
          problems.push(
            `nothing changes from frame ${events[i - 1]} to ${events[i]} (${((events[i] - events[i - 1]) / fps).toFixed(1)} s): cut the hold, ` +
              `or add the product's next step there (a click, typing, the camera moving on, the next line)`,
          );
          break;
        }
    }
    if (!reg.scored) problems.push('the film has no <Score>: put <Score music={{ src: \'music/bed.mp3\', startFrom }} /> last inside <Stage>');
    const faces = new Set<string>();
    (document.fonts as unknown as { forEach: (fn: (x: FontFace) => void) => void }).forEach((x) => faces.add(firstFace(x.family)));
    // a typeface useBrandFont is still fetching: the words are measured when it is here, and the film draws again then
    const el = Array.from(OWN_FACES).every((face) => faces.has(face)) ? root.current : null;
    if (el) {
      const bad = (el.innerText ?? '').match(PLACEHOLDER);
      if (bad) problems.push(`"${bad[0]}" is on screen at frame ${f}: real products never say it; write what the product really shows`);
      // the words as the viewer sees them: inside the frame, clear of each other and of the cards
      const R = el.getBoundingClientRect();
      const words = Array.from(el.querySelectorAll('[data-say]')).filter((x) => visible(x, el) > 0.5);
      const cards = Array.from(el.querySelectorAll('[data-card]')).filter((x) => visible(x, el) > 0.5).map((x) => boxOf(x, R));
      const pieces = Array.from(el.querySelectorAll('[data-bare]')).flatMap((x) => piecesOf(x, el, R));
      const label = (x: Element) => `"${(x.getAttribute('data-say') ?? '').slice(0, 40)}"`;
      const boxes = words.map((x) => boxOf(x, R));
      words.forEach((x, i) => {
        const b = boxes[i];
        if (b.l < 40 || b.t < 24 || b.r > W - 40 || b.b > H - 24)
          problems.push(`${label(x)} runs to the frame's edge at frame ${f} (${Math.round(b.l)},${Math.round(b.t)} to ${Math.round(b.r)},${Math.round(b.b)}): make it smaller, shorter, or give it a roomier place`);
        for (let j = i + 1; j < words.length; j++) {
          const o = boxes[j];
          if (Math.min(b.r, o.r) - Math.max(b.l, o.l) > 4 && Math.min(b.b, o.b) - Math.max(b.t, o.t) > 4)
            problems.push(`${label(x)} and ${label(words[j])} overprint at frame ${f}: end the first before the second starts, or give them different places`);
        }
        // while it rests: for a frame or two at a cut, one scene may still be going as the next comes
        const { tangled: on, lost } = x.getAttribute('data-rest') === '1' ? crossed(x, el, R) : { tangled: 0, lost: 0 };
        if (lost > LOST)
          problems.push(`${Math.round(lost * 100)}% of ${label(x)} stands at frame ${f} on a box of nearly its own colour and can't be read: give the box a place clear of the words, or the words another place (a <Part>'s box only tells the checks where the scene stands: position what is inside yourself)`);
        if (on > CROSSED) problems.push(`${label(x)} and a drawing or a picture lie on each other at frame ${f} (${Math.round(on * 100)}% of the line): words stand on calm ground. End the line before the thing arrives, or give each its own place. When the thing only passes there (a wall still moving), bring the line in once it has settled`);
        if (x.getAttribute('data-over') === '1') return;
        const meet = (p: typeof b, o: typeof b) => Math.min(p.r, o.r) - Math.max(p.l, o.l) > 10 && Math.min(p.b, o.b) - Math.max(p.t, o.t) > 10;
        if (cards.some((o) => meet(b, o))) problems.push(`${label(x)} sits on the product at frame ${f}: move the words or the shot's \`stage\` so neither covers the other`);
        else if (pieces.length && lettersOf(x, el, R).some((p) => pieces.some((o) => meet(p, o))))
          problems.push(`${label(x)} sits on the product at frame ${f}: a \`bare\` product is not cropped, so what lies outside its focus still shows. Move the words or the shot's \`stage\`, or leave those pieces out while the words stand there`);
      });
      // every word in a typeface the film has the file of
      const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = texts.nextNode(); n; n = texts.nextNode()) {
        const text = (n.textContent ?? '').trim();
        const e = n.parentElement;
        if (!text || !e) continue;
        const face = firstFace(getComputedStyle(e).fontFamily);
        if (faces.has(face) || visible(e, el) < 0.05) continue;
        faces.add(face);
        problems.push(`"${text.slice(0, 40)}" is set in ${face}, which this film has no file of, so every machine draws it in something else: take the family from useLook() (font or display), or load its file with useBrandFont`);
      }
    }
    if (problems.length) refuse(`<Stage>: ${problems.slice(0, 4).join('; ')}.`);
  });
  return (
    <StageContext.Provider value={reg}>
      <LookContext.Provider value={l}>
        <GroundContext.Provider value={{ cues, ink }}>
          {/* lnum: some brand typefaces draw their digits like small letters, and "$10" reads as "$1o". Off where a font has only one kind. */}
          <div ref={root} data-stage="" style={{ position: 'absolute', inset: 0, background: look.ground, overflow: 'hidden', fontFamily: l.font, fontFeatureSettings: '"lnum"' }}>
            <Grounds cues={cues} />
            {children}
          </div>
        </GroundContext.Provider>
      </LookContext.Provider>
    </StageContext.Provider>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The words

/** Where words sit. `top`: over a shot on STAGE. `centre`: alone. `left`, `right`: a column beside a shot. `corner`: low and
 *  left, over a wide shot. `bottom`: under a shot on STAGE_HIGH. Or a box of your own: its words stand at its left and top unless
 *  `align` and `valign` say otherwise. */
export type Place = 'top' | 'centre' | 'left' | 'right' | 'corner' | 'bottom' | (Box & { align?: 'left' | 'center' | 'right'; valign?: 'top' | 'middle' | 'bottom' });
const PLACES: Record<Exclude<Place, object>, Box & { align: 'left' | 'center' | 'right'; valign: 'top' | 'middle' | 'bottom' }> = {
  top: { x: 160, y: 56, w: W - 320, h: 170, align: 'center', valign: 'middle' },
  centre: { x: 160, y: 140, w: W - 320, h: H - 280, align: 'center', valign: 'middle' },
  left: { x: 120, y: 160, w: 640, h: H - 320, align: 'left', valign: 'middle' },
  right: { x: W - 120 - 640, y: 160, w: 640, h: H - 320, align: 'left', valign: 'middle' },
  corner: { x: 110, y: 700, w: 1000, h: 290, align: 'left', valign: 'bottom' },
  bottom: { x: 160, y: H - 210, w: W - 320, h: 160, align: 'center', valign: 'middle' },
};

export type SayLine = {
  /** Frame it starts to arrive, and frame it starts to leave. It is gone by the next line, the next ground or the end of
   *  its scene. */
  at: number;
  until: number;
  /** The words. `*word*` takes the accent; a line break is \n. */
  text: string;
  role?: Role;
  place?: Place;
  /** px. Default: by length and place (one to three words are large). */
  size?: number;
  how?: How;
  color?: string;
  /** Set in the text family instead of the display family. */
  plain?: boolean;
  weight?: number;
  /** A second line, smaller and quieter, arriving a beat later: how it does it, in one line. */
  sub?: string;
  /** Words meant to lie over a picture or a wall of items (they still clear other words). */
  over?: boolean;
};

const sizeFor = (text: string, b: Box, place: Place) => {
  const plain = text.replace(/\*/g, '');
  const n = plain.split(/\s+/).length;
  const want = place === 'centre' || typeof place === 'object' ? (n <= 2 ? 230 : n <= 4 ? 168 : n <= 7 ? 126 : 96) : place === 'left' || place === 'right' || place === 'corner' ? (n <= 4 ? 104 : 84) : n <= 6 ? 84 : 72;
  // the largest size at which the lines fit the box (0.53 em a letter is a safe average for a sans)
  for (let s = want; s > 44; s -= 4) {
    const rows = plain.split('\n').reduce((k, row) => k + Math.max(1, Math.ceil((row.length * s * 0.53) / b.w)), 0);
    const longest = Math.max(...plain.split(/\s+/).map((x) => x.length)) * s * 0.56;
    if (rows * s * 1.08 <= b.h && longest <= b.w) return s;
  }
  return 44;
};

/**
 * How long a line takes to leave: the look's pace, or less when the next line, the next ground or the end of the scene it
 * stands on comes first, so no line is left behind on the next one.
 */
const leavesIn = (film: NonNullable<Registry['film']>, until: number, out: number) =>
  Math.min(out, ...[...film.grounds, ...film.lines.map((x) => x.at), ...film.sections.map((x) => x.to)].filter((a) => a >= until).map((a) => a - until));

/** The words of the film. Several lines may live in one <Say>; two on screen at once need places of their own. */
export const Say: React.FC<{ lines: SayLine[] }> = ({ lines }) => {
  const f = useCurrentFrame();
  const l = useLook();
  const reg = useRegistry();
  const { fps } = useVideoConfig();
  for (const s of lines) {
    if (!reg.lines.some((x) => x.at === s.at && x.text === s.text)) reg.lines.push({ at: s.at, until: s.until, text: `${s.text} ${s.sub ?? ''}`, role: s.role });
    const n = s.text.split(/\s+/).length + (s.sub ? s.sub.split(/\s+/).length * 0.7 : 0);
    // a viewer reads about 4 words a second, after a beat to find the line
    if (s.until - s.at < fps * (0.45 + n / 4.6))
      refuse(`<Say> "${s.text}" is up for ${s.until - s.at} frames: ${Math.ceil(n)} words need ${Math.ceil(fps * (0.45 + n / 4.6))} or more, or fewer words`);
    // the second line arriving is a change of its own
    const later = s.at + Math.round(l.pace.in * 0.6) + 10;
    if (s.sub && !reg.moves.includes(later)) reg.moves.push(later);
    if ((s.how ?? l.words) === 'type') for (let i = 0; i < s.text.length; i++) pushCue(reg, s.at + Math.round((i * fps) / 22), 'key', 0.8);
  }
  return (
    <>
      {lines.map((s, i) => (f >= s.at && f < s.until + leavesIn(reg.film ?? reg, s.until, l.pace.out) ? <SayOne key={i} s={s} /> : null))}
    </>
  );
};

const SayOne: React.FC<{ s: SayLine }> = ({ s }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  // the words follow the ground under them: one line may hold while the ground cuts from colour to colour
  const g = useGround(Math.max(f, s.at + 6));
  const place = s.place ?? 'centre';
  const b = typeof place === 'object' ? { align: 'left' as const, valign: 'top' as const, ...place } : PLACES[place];
  const size = s.size ?? sizeFor(s.text, b, place);
  const how = s.how ?? l.words;
  const { in: IN, curve } = l.pace;
  const reg = useRegistry();
  const film = reg.film ?? reg;
  const OUT = leavesIn(film, s.until, l.pace.out);
  const q = f >= s.until ? at(f, s.until, OUT, ease.in) : 0;
  if (q >= 1) return null;
  const inkNow = s.color ?? g.ink;
  if (!s.over && contrast(inkNow, g.color) < (size >= 100 ? 2.4 : 3))
    refuse(`<Say> "${s.text}" can't be read: ${inkNow} on ${g.color}. Give that ground an \`ink\` that stands out, or the line a \`color\``);
  // the accent marks a word only where it can be seen; on a ground of its own colour the word keeps the ink, underlined
  const marked = contrast(l.accent, g.color) >= 1.9;
  const small = size < 90;
  const track = l.tracking * (small ? 0.7 : 1);
  const typed = how === 'type' ? Math.floor(((f - s.at) * 22) / fps) + 1 : Infinity;
  let k = 0;
  let c = 0;
  const rows = s.text.split('\n').map((row, r) => (
    <div key={r}>
      {row.split(' ').map((raw, i, all) => {
        const hot = /^\*.*\*[.,?!:]?$/.test(raw);
        const word = raw.replace(/\*/g, '');
        const n = k++;
        const from = c;
        c += word.length + 1;
        const d = how === 'words' ? 3 : how === 'mask' ? 2 : 0;
        const p = how === 'cut' || how === 'type' ? 1 : at(f, s.at + n * d, IN, curve);
        const seen = how === 'cut' || how === 'type' ? 1 : at(f, s.at + n * d, Math.min(IN, 8), ease.out);
        const style: React.CSSProperties =
          how === 'mask'
            ? { transform: `translateY(${mix(p, 108, 0)}%)` }
            : how === 'cut' || how === 'type'
              ? {}
              : { opacity: seen, transform: `translateY(${mix(p, size * 0.28, 0)}px)`, filter: p < 1 && how === 'rise' ? `blur(${clamp(1 - p) * 7}px)` : undefined };
        const inner = (
          <span style={{ display: 'inline-block', color: hot && marked ? l.accent : undefined, boxShadow: hot && !marked ? `0 ${-size * 0.02}px 0 0 ${g.color}, 0 ${size * 0.05}px 0 0 ${inkNow}` : undefined, ...style }}>
            {how === 'type'
              ? word.split('').map((ch, j) => (
                  <span key={j} style={{ visibility: from + j < typed ? 'visible' : 'hidden', borderRight: from + j === typed - 1 ? `${Math.max(4, size * 0.05)}px solid ${l.accent}` : undefined, marginRight: from + j === typed - 1 ? -Math.max(4, size * 0.05) : undefined }}>
                    {ch}
                  </span>
                ))
              : word}
          </span>
        );
        return (
          <React.Fragment key={i}>
            {how === 'mask' ? <span style={{ display: 'inline-block', overflow: 'hidden', padding: '0.08em 0.04em 0.16em', margin: '-0.08em -0.04em -0.16em', verticalAlign: 'bottom' }}>{inner}</span> : inner}
            {i < all.length - 1 ? ' ' : ''}
          </React.Fragment>
        );
      })}
    </div>
  ));
  // words grow from the edge they are set on (a cut lands a touch large, a hold comes forward at one pace), and only into the
  // room their box leaves inside the frame's margin. Words alone on their ground are the scene, so they live as a held shot
  // does: they drift, roll and come forward 2% a second, the pace of the film the owner chose. Beside a shot they only creep.
  const alone = !film.sections.some((x) => Math.min(x.to, s.until) - Math.max(x.from, s.at) > 12);
  const [toLeft, toRight] = [b.x - 44, W - 44 - b.x - b.w];
  const sway = alone ? clamp(Math.min(toLeft, toRight) * 0.5, 0, l.pace.drift * 0.6) : 0;
  const room = clamp((b.align === 'center' ? 2 * (Math.min(toLeft, toRight) - sway) : (b.align === 'right' ? toLeft : toRight) - sway) / b.w, 0, 0.12);
  const land = how === 'cut' ? 1 + Math.min(0.035, room) * (1 - at(f, s.at, 7, ease.out)) : 1;
  const push = 1 + (Math.min(alone ? 0.02 : 0.006, room / ((s.until + OUT - s.at) / fps)) * Math.max(0, f - s.at)) / fps;
  const idle = live(f, { fps, drift: sway, push: 0, start: s.at, roll: alone ? l.pace.roll * 0.6 : 0, seed: s.at + 5 });
  const sub = s.sub ? at(f, s.at + Math.round(IN * 0.6) + 10, IN, ease.out) : 0;
  return (
    <div
      style={{
        position: 'absolute',
        left: b.x,
        top: b.y,
        width: b.w,
        height: b.h,
        display: 'flex',
        flexDirection: 'column',
        alignItems: b.align === 'center' ? 'center' : b.align === 'right' ? 'flex-end' : 'flex-start',
        justifyContent: b.valign === 'middle' ? 'center' : b.valign === 'bottom' ? 'flex-end' : 'flex-start',
        textAlign: b.align,
        opacity: 1 - q,
        transform: `translate(${idle.x}px, ${idle.y * 0.5 - (l.motion === 'crisp' ? 0 : q * 18)}px) rotate(${idle.rotate}deg) scale(${land * push})`,
        transformOrigin: b.align === 'center' ? '50% 50%' : b.align === 'right' ? '100% 50%' : '0% 50%',
        color: inkNow,
      }}
    >
      <div
        data-say={s.text}
        data-over={s.over ? '1' : undefined}
        data-rest={f >= s.at + 3 && f < s.until ? '1' : undefined}
        style={{
          fontFamily: s.plain ? l.font : l.display,
          fontSize: size,
          fontWeight: s.weight ?? l.weight,
          letterSpacing: `${track}em`,
          lineHeight: small ? Math.max(1.1, l.leading) : l.leading,
          textTransform: l.upper ? 'uppercase' : undefined,
          textWrap: 'balance' as never,
        }}
      >
        {rows}
      </div>
      {s.sub && (
        <div style={{ fontFamily: l.font, fontSize: Math.max(36, Math.min(62, size * 0.42)), fontWeight: 440, lineHeight: 1.28, marginTop: size * 0.26, maxWidth: Math.min(b.w, 1100), opacity: 0.72 * sub, transform: `translateY(${mix(sub, 12, 0)}px)`, textWrap: 'balance' as never }}>{s.sub}</div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The product

/** Where a shot sits. STAGE: under a line. STAGE_HIGH: over a line. STAGE_RIGHT / STAGE_LEFT: beside a column of words.
 *  STAGE_WIDE: the whole frame with a margin, no words. A box of your own is fine too. */
export const STAGE: Box = { x: 140, y: 250, w: W - 280, h: H - 250 - 70 };
export const STAGE_HIGH: Box = { x: 140, y: 64, w: W - 280, h: 760 };
export const STAGE_RIGHT: Box = { x: 860, y: 100, w: W - 860 - 90, h: H - 200 };
export const STAGE_LEFT: Box = { x: 90, y: 100, w: W - 860 - 90, h: H - 200 };
export const STAGE_WIDE: Box = { x: 90, y: 64, w: W - 180, h: H - 128 };

/** How a shot comes in. rise: up from below. cut: there on the frame, settling. grow: out of `from` (the button, row or
 *  word it came from, px on the frame). slide: in from the right. push: from close, the camera settling back. */
export type ShotIn = 'rise' | 'cut' | 'grow' | 'slide' | 'push';
/** How it goes. lift: up and away. cut: gone on the frame. slide: off to the left. through: the camera goes through it.
 *  sink: down and back. */
export type ShotOut = 'lift' | 'cut' | 'slide' | 'through' | 'sink';
const IN_OF: Record<Character, ShotIn> = { calm: 'rise', crisp: 'cut', heavy: 'push', springy: 'rise' };
const OUT_OF: Record<Character, ShotOut> = { calm: 'sink', crisp: 'cut', heavy: 'through', springy: 'lift' };

type ShotProps = {
  enter: number;
  leave?: number;
  /** What the product does here for the viewer ("finds your competitors"): four or more across the film. */
  does?: string;
  arrive?: ShotIn;
  exit?: ShotOut;
  /** With `arrive="grow"`: the box on the frame it grows out of (`onScreen` gives it). */
  from?: Box;
  stage?: Box;
};
const useShot = ({ enter, leave = Infinity, arrive, exit, from, stage = STAGE }: ShotProps) => {
  const f = useCurrentFrame();
  const l = useLook();
  const how = arrive ?? (from ? 'grow' : IN_OF[l.motion]);
  const out = exit ?? OUT_OF[l.motion];
  const p = at(f, enter, how === 'cut' ? 8 : Math.max(12, l.pace.in + 3), how === 'cut' || how === 'grow' ? ease.out : l.pace.curve);
  const seen = how === 'cut' ? (f >= enter ? 1 : 0) : at(f, enter, 5, ease.out);
  const q = f >= leave ? (out === 'cut' ? 1 : at(f, leave, 10, ease.in)) : 0;
  const gone = f < leave ? 0 : out === 'cut' ? 1 : f >= leave + 3 ? at(f, leave + 3, 4, ease.linear) : 0;
  let x = 0;
  let y = 0;
  let s = 1;
  if (how === 'rise') (y += mix(p, 90, 0)), (s *= logMix(clamp(p, 0, 1.2), 0.95, 1));
  else if (how === 'cut') s *= logMix(p, 1.035, 1);
  else if (how === 'slide') x += mix(p, 520, 0);
  else if (how === 'push') s *= logMix(p, 1.4, 1);
  else if (from) {
    x += mix(p, from.x + from.w / 2 - (stage.x + stage.w / 2), 0);
    y += mix(p, from.y + from.h / 2 - (stage.y + stage.h / 2), 0);
    s *= logMix(p, clamp(from.w / stage.w, 0.08, 1), 1);
  }
  if (q > 0 && out !== 'cut') {
    if (out === 'lift') y -= q * 180;
    else if (out === 'slide') x -= q * 620;
    else if (out === 'sink') (y += q * 90), (s *= 1 - 0.08 * q);
    else s *= logMix(q, 1, 2.1);
  }
  return { p, seen, q, gone, x, y, s, out, leave, blur: (1 - seen) * 8 + (out === 'cut' ? 0 : q * 9) };
};
/** The frame a shot is off the screen. */
const goneAt = (s: { out: ShotOut; leave: number }) => (Number.isFinite(s.leave) ? (s.out === 'cut' ? s.leave : s.leave + 7) : 1e9);

export type Focus = {
  /** Frame the camera starts moving here (it lands about 16 frames later). Move on the product's turn. */
  at: number;
  /** The region of the component to frame, in the component's own px. */
  box: Box;
  /** Tilt toward the viewer in degrees, 0 to 12, while the camera travels. */
  tilt?: number;
  /** Turn left/right in degrees, -12 to 12, while the camera travels. */
  turn?: number;
  /** Camera half-life in frames: 5 snappy, 8 default, 12 slow; held to 4-14. */
  speed?: number;
  /** What the product does at this stop, when it is a new thing. */
  does?: string;
};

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
const rgba = (c: string): [number, number, number, number] => {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return [255, 255, 255, 1];
  const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
};
const lumRgb = ([r, g, b]: number[]) => {
  const c = [r, g, b].map((x) => {
    const y = x / 255;
    return y <= 0.03928 ? y / 12.92 : Math.pow((y + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
/**
 * The text's colour contrast against the surface behind it (its colour's own alpha blended in). Opacity is left out: one
 * frame cannot tell a row fading in from a row left faded, and sections that linger behind the next are caught by <Stage>.
 */
const contrastOf = (el: HTMLElement, root: HTMLElement, surface: string) => {
  let opacity = 1;
  let bg: number[] | null = null;
  for (let e: HTMLElement | null = el; e && e !== root; e = e.parentElement) {
    const st = getComputedStyle(e);
    opacity *= parseFloat(st.opacity);
    if (!bg) {
      const b = rgba(st.backgroundColor);
      if (b[3] > 0.5) bg = b;
    }
  }
  const back = bg ?? rgba(surface.startsWith('#') ? `rgb(${parseInt(surface.slice(1, 3), 16)},${parseInt(surface.slice(3, 5), 16)},${parseInt(surface.slice(5, 7), 16)})` : surface);
  const ink = rgba(getComputedStyle(el).color);
  const a = ink[3];
  const seen = [0, 1, 2].map((i) => ink[i] * a + back[i] * (1 - a));
  const L1 = lumRgb(seen);
  const L2 = lumRgb(back);
  return { ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), opacity };
};

/**
 * What the viewer actually sees of a held product shot, measured on screen (so a transform the film adds around the
 * stage counts too): the card inside the frame, filled with content, and its text at 30 px or more.
 */
const checkShot = (card: HTMLElement, body: HTMLElement, held: boolean, bleed = false, building = false): string[] => {
  const out: string[] = [];
  // measured against the film's own frame (the <Stage> root), wherever the renderer places it on the page
  const frame = (card.closest('[data-stage]') as HTMLElement | null)?.getBoundingClientRect();
  const ox = frame?.left ?? 0;
  const oy = frame?.top ?? 0;
  const K = frame && frame.width ? frame.width / W : 1;
  const own = (r: DOMRect) => new DOMRect((r.left - ox) / K, (r.top - oy) / K, r.width / K, r.height / K);
  const c = own(card.getBoundingClientRect());
  const m = 4;
  if (!bleed && (c.left < -m || c.top < -m || c.right > W + m || c.bottom > H + m))
    out.push(
      `the product card runs off the frame (it sits at ${Math.round(c.left)},${Math.round(c.top)} to ${Math.round(c.right)},${Math.round(c.bottom)} ` +
        `on a ${W} x ${H} frame): nothing may scale or move a <Product> but its own camera; remove the film's own transform around it`,
    );
  // what the card holds: the box around its visible text and pictures
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  let smallest = Infinity;
  let smallLabel = '';
  const take = (y: DOMRect) => {
    const x = own(y);
    const L = Math.max(x.left, c.left), T = Math.max(x.top, c.top), R = Math.min(x.right, c.right), B = Math.min(x.bottom, c.bottom);
    if (R - L < 2 || B - T < 2) return;
    l = Math.min(l, L); t = Math.min(t, T); r = Math.max(r, R); b = Math.max(b, B);
  };
  // how visible an element is: its opacity times every parent's, up to the component
  const seenOf = (el: Element) => {
    let o = 1;
    for (let e: Element | null = el; e && e !== body.parentElement; e = e.parentElement) {
      const st = getComputedStyle(e);
      if (st.visibility === 'hidden' || st.display === 'none') return 0;
      o *= parseFloat(st.opacity);
    }
    return o;
  };
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? '').trim();
    const el = n.parentElement;
    if (!text || !el || seenOf(el) < 0.5) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r0 = range.getBoundingClientRect();
    const rr = own(r0);
    if (rr.width < 1 || rr.bottom < c.top || rr.top > c.bottom || rr.right < c.left || rr.left > c.right) continue;
    take(r0);
    // the size the viewer reads: the font size times every scale on the way to the screen
    const k = el.getBoundingClientRect().width / K / Math.max(1, el.offsetWidth);
    const px = parseFloat(getComputedStyle(el).fontSize) * (Number.isFinite(k) && k > 0 ? k : 1);
    if (px < smallest) {
      smallest = px;
      smallLabel = text.length > 30 ? text.slice(0, 28) + '…' : text;
    }
  }
  // pictures, and the boxes a viewer sees as content (a field, a chip, a tile): a filled or outlined element
  const bw = body.getBoundingClientRect();
  for (const el of Array.from(body.querySelectorAll('*'))) {
    const r = el.getBoundingClientRect();
    if (r.width / K < 16 || r.height / K < 16 || (r.width > bw.width * 0.9 && r.height > bw.height * 0.9)) continue;
    const media = /^(IMG|SVG|VIDEO|CANVAS)$/i.test(el.tagName);
    let boxed = false;
    if (!media) {
      const st = getComputedStyle(el);
      const fill = rgba(st.backgroundColor);
      const line = parseFloat(st.borderTopWidth) + parseFloat(st.borderLeftWidth) > 0 && rgba(st.borderTopColor)[3] > 0.2;
      boxed = fill[3] > 0.5 || line || st.backgroundImage !== 'none';
    }
    if ((media || boxed) && seenOf(el) >= 0.5) take(r);
  }
  if (held && Number.isFinite(smallest) && smallest < MIN_TEXT - 1)
    out.push(`"${smallLabel}" reads at ${smallest.toFixed(0)} px on screen: frame a smaller region (the camera zooms in) or set it larger`);
  if (r > l) {
    const fw = (r - l) / c.width;
    const fh = (b - t) / c.height;
    // held: the content fills most of the card; still building, or moving between regions, it may be roomier, never mostly empty
    if (held && !building ? fw * fh < 0.3 || fw < 0.4 || fh < 0.35 : fw * fh < 0.15)
      out.push(
        `the card is mostly empty: its content spans ${Math.round(fw * 100)}% of its width and ${Math.round(fh * 100)}% of its height. ` +
          `Frame the region around the content (a smaller box), or show more of the product's real content in it`,
      );
  }
  return out;
};

const checkText = (root: HTMLElement, minText: number, panel: Box | null, surface = '#FFFFFF'): string[] => {
  const out: string[] = [];
  const lines: { label: string; x: number; y: number; w: number; h: number; node: number }[] = [];
  let nodeIndex = 0;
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
    if (contrastOf(el, root, surface).opacity <= 0.05) continue; // not shown yet: neither cut nor crowded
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
    const tol = 3;
    const inside = x >= panel.x - tol && y >= panel.y - tol && x + tw <= panel.x + panel.w + tol && y + th <= panel.y + panel.h + tol;
    const outside = x + tw <= panel.x + tol || x >= panel.x + panel.w - tol || y + th <= panel.y + tol || y >= panel.y + panel.h - tol;
    if (!inside && !outside) out.push(`${label} at ${Math.round(x)},${Math.round(y)} ${Math.round(tw)} x ${Math.round(th)} is cut by the region's edge`);
    if (!inside) continue;
    // text shown in the panel: readable against what is behind it, and on its own lines
    const still = !el.closest('[data-step="moving"]');
    if (still) {
      const c = contrastOf(el, root, surface);
      if (c.opacity > 0.05 && c.ratio < 3) out.push(`${label} has a contrast of ${c.ratio.toFixed(1)}:1 against its background; make it 3:1 or more`);
    }
    if (contrastOf(el, root, surface).opacity <= 0.05) continue; // not shown yet
    nodeIndex++;
    for (const lr of Array.from(range.getClientRects())) {
      if (lr.width < 2 || lr.height < 2) continue;
      lines.push({ label, x: lx + (lr.left - er.left) / kx, y: ly + (lr.top - er.top) / ky, w: lr.width / kx, h: lr.height / ky, node: nodeIndex });
    }
  }
  // a picture (a capture, an ad, a photo) is shown no larger than its file: an enlarged bitmap is the blurry-card look
  if (panel)
    for (const img of Array.from(root.querySelectorAll('img'))) {
      const r = img.getBoundingClientRect();
      if (!img.naturalWidth || r.width < 40) continue;
      let o = 1;
      for (let e: Element | null = img; e && e !== root; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity);
      if (o < 0.5) continue; // not shown yet
      const shown = r.width * (window.devicePixelRatio || 1);
      if (shown > img.naturalWidth * 1.15) {
        const name = (img.getAttribute('src') ?? '').split('/').pop();
        out.push(
          `the picture ${name} is ${img.naturalWidth} px wide but shown ${Math.round(shown)} px wide on screen: capture or ` +
            `export it at ${Math.ceil(shown)} px or more (a 2x screenshot), or show it smaller`,
        );
      }
    }
  // two pieces of text never sit on each other (a long title running into the line under it, two chips touching)
  for (let i = 0; i < lines.length; i++)
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i];
      const b = lines[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > 2 && oy > Math.min(a.h, b.h) * 0.25) {
        out.push(a.node === b.node ? `${a.label} wraps onto itself: give it a line height of 1.15 or more` : `${a.label} and ${b.label} overlap: give each its own space (wrap, clamp or move one)`);
        if (out.length > 8) return out;
      }
    }
  return out;
};

/**
 * The product component at work. Build the component at its own size (`w` x `h` px, from the capture's measured
 * layout), and tell the stage the smallest text it holds (`minText`, px). The camera moves between `focus` boxes; at every
 * focus the smallest text is at least 30 px on screen, so a region too big for the stage is cropped around its centre,
 * not shrunk. `stage` sets where on screen it sits (default STAGE, under a line). `enter` is the frame it arrives, `leave`
 * the frame it starts leaving. `bare` draws it straight on the ground with no card (an object, not a panel) and crops
 * nothing: what lies outside the focus stays in view. `bleed` lets it run off the frame (a tall list rising out of the
 * bottom edge).
 */
export const Product: React.FC<
  ShotProps & {
    w: number;
    h: number;
    minText: number;
    focus: Focus[];
    surface?: string;
    radius?: number;
    bare?: boolean;
    bleed?: boolean;
    /** The tightest close-up, as a zoom factor (default 2.4). */
    maxZoom?: number;
    children: React.ReactNode;
  }
> = ({ w, h, minText, focus, enter, leave = Infinity, stage = STAGE, does, arrive, exit, from, surface: surface0, radius: radius0, bare, bleed, maxZoom = 2.4, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const ground = useGround(enter + 8).color;
  const surface = surface0 ?? (bare ? ground : l.surface);
  const radius = radius0 ?? l.radius;
  const shot = useShot({ enter, leave, arrive, exit, from, stage });
  useDoes(enter, does);
  for (const k of focus) useDoes(k.at, k.does);
  if (!focus.length) refuse('<Product> needs at least one focus box');
  const keys = focus.map((k) => {
    const z = zoomFor(k.box, stage, minText, maxZoom);
    // a focus box must fit the stage at the zoom that keeps its text readable; a bigger one would be cropped through
    // its words, so stop the render and say which box to shrink
    // ...and fill it: a thin strip or a small card in an empty frame is the slideshow look
    const sw = (k.box.w + 2 * PAD) * z;
    const sh = (k.box.h + 2 * PAD) * z;
    if (sw < stage.w * 0.6 || sh < stage.h * 0.45) {
      refuse(
        `<Product> focus at frame ${k.at}: a ${k.box.w} x ${k.box.h} region fills only ${Math.round(sw)} x ${Math.round(sh)} px ` +
          `of the ${stage.w} x ${stage.h} stage. Frame a region of at least ${Math.ceil((stage.w * 0.6) / z - 2 * PAD)} x ` +
          `${Math.ceil((stage.h * 0.45) / z - 2 * PAD)} px (a whole card, a list with its header), or build the component larger.`,
      );
    }
    if ((k.box.w + 2 * PAD) * z > stage.w * 1.02 || (k.box.h + 2 * PAD) * z > stage.h * 1.02) {
      refuse(
        `<Product> focus at frame ${k.at}: a ${k.box.w} x ${k.box.h} region shows its ${minText} px text at 30 px only at ` +
          `${Math.round(k.box.w * z)} x ${Math.round(k.box.h * z)} px, larger than the ${stage.w} x ${stage.h} stage. ` +
          `Frame a smaller region (at most ${Math.floor(stage.w / z - 2 * PAD)} x ${Math.floor(stage.h / z - 2 * PAD)} px of the component), ` +
          `or show the rest in the next focus.`,
      );
    }
    return { at: k.at, z, box: k.box, tilt: clamp(k.tilt ?? 0, -12, 12), turn: clamp(k.turn ?? 0, -12, 12), hl: clamp(k.speed ?? 8, 4, 14) };
  });
  // The camera at any frame: each change of focus is a critically damped settle added to the last (a new target
  // mid-move bends, never jumps), and the camera (zoom, centre, tilt) and the panel (the region shown) travel together.
  // A move pulls back and pushes in: early in it the view opens to hold both regions (and the camera eases out until
  // they fit), then it closes on the new one. Nothing is cut mid-move, and text is under 30 px only while travelling.
  const view = (fr: number) => {
    let lz = Math.log(keys[0].z);
    let bx = keys[0].box.x;
    let by = keys[0].box.y;
    let bw = keys[0].box.w;
    let bh = keys[0].box.h;
    let tilt = keys[0].tilt;
    let turn = keys[0].turn;
    let span = { p: 1, a: keys[0].box, b: keys[0].box };
    let active = 0;
    for (let i = 1; i < keys.length; i++) {
      const p = settle(fr, keys[i].at, keys[i].hl);
      const a = keys[i - 1];
      const b = keys[i];
      if (fr >= b.at) {
        active = i;
        span = { p, a: a.box, b: b.box };
      }
      lz += (Math.log(b.z) - Math.log(a.z)) * p;
      bx += (b.box.x - a.box.x) * p;
      by += (b.box.y - a.box.y) * p;
      bw += (b.box.w - a.box.w) * p;
      bh += (b.box.h - a.box.h) * p;
      tilt += (b.tilt - a.tilt) * p;
      turn += (b.turn - a.turn) * p;
    }
    const env = active ? Math.min(1, span.p * 6, clamp((0.92 - span.p) * 3)) : 0;
    const vx = mix(env, bx, Math.min(span.a.x, span.b.x));
    const vy = mix(env, by, Math.min(span.a.y, span.b.y));
    const vw = mix(env, bx + bw, Math.max(span.a.x + span.a.w, span.b.x + span.b.w)) - vx;
    const vh = mix(env, by + bh, Math.max(span.a.y + span.a.h, span.b.y + span.b.h)) - vy;
    const zoom = Math.min(Math.exp(lz), stage.w / (vw + 2 * PAD), stage.h / (vh + 2 * PAD));
    return { vx, vy, vw, vh, cx: vx + vw / 2, cy: vy + vh / 2, zoom, tilt, turn, span, active };
  };
  const { vx, vy, vw, vh, cx, cy, zoom, tilt, turn, span, active } = view(f);
  // Held: what the viewer sees barely moves over the last 4 frames (the zoom within 1.5%, the framed region within
  // 6 px on screen). A held shot is judged as a framing, however the camera got there, a slow drift included.
  const before = view(f - 4);
  const heldNow =
    Math.abs(Math.log(zoom / before.zoom)) < 0.015 &&
    Math.abs(cx - before.cx) * zoom < 6 &&
    Math.abs(cy - before.cy) * zoom < 6 &&
    Math.abs(vw - before.vw) * zoom < 8 &&
    Math.abs(vh - before.vh) * zoom < 8;
  // no long cross-fade: opaque within 5 frames, gone 7 after it starts leaving, so two sections never ghost
  const { p: pIn, seen, q: pOut, gone } = shot;
  const body = React.useRef<HTMLDivElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  // the first 24 frames after a move starts are travel, however steady the panel spanning both framings looks
  const travelling = active > 0 && f - keys[active].at < 24;
  const settled = heldNow && !travelling && f >= enter + 20 && pOut === 0;
  // a card may build line by line: it has 1.5 seconds from the framing, or until just before it moves on, to fill
  const movesOn = Math.min(leave, keys[active + 1]?.at ?? Infinity);
  const building = f < Math.min(Math.max(enter, keys[active].at) + fps * 1.5, movesOn - 6);
  // the region on screen now (the focus box while landing, the view between boxes while drifting)
  const shown = { x: Math.round(vx), y: Math.round(vy), w: Math.round(vw), h: Math.round(vh) };
  // visible (more than a faint trace) from one frame after it enters to the frame before it is gone
  useSection('Product', enter + 1, goneAt(shot), `the product shot entering at frame ${enter}`, stage);
  {
    const r = React.useContext(StageContext);
    if (r) for (let i = 1; i < focus.length; i++) if (!r.moves.includes(focus[i].at)) r.moves.push(focus[i].at);
  }
  if (Number.isFinite(leave) && shot.out !== 'cut') useCue(leave + 2, 'whoosh', 0.7);
  React.useLayoutEffect(() => {
    const root = body.current;
    if (!root) return;
    const problems = checkText(root, minText, settled ? { x: shown.x - PAD, y: shown.y - PAD, w: shown.w + 2 * PAD, h: shown.h + 2 * PAD } : null, surface);
    if (f >= enter + 20 && pOut === 0 && card.current) problems.push(...checkShot(card.current, root, settled, bleed, building));
    if (problems.length) {
      refuse(
        `<Product> at frame ${f} (focus from frame ${keys[active].at}, region ${shown.x},${shown.y} ${shown.w} x ${shown.h}): ` +
          problems.slice(0, 6).join('; ') +
          (problems.some((x) => x.includes('minText') || x.includes("region's edge"))
            ? `. Set every text in the component at minText (${minText} px) or larger, and frame whole elements: move the region's ` +
              `edge outside the element, or leave the element out.`
            : '.'),
      );
    }
  });
  // off screen: the children stay mounted (hidden) so the sounds they place stay in the score on every frame
  if (f < enter || gone >= 1) return <div style={{ display: 'none' }}>{children}</div>;
  const arriveZoom = shot.s;
  // a slow push and drift on top of the camera, so a held shot is never dead still
  const idle = live(f, { fps, drift: l.pace.drift, push: l.pace.push, start: enter, roll: l.pace.roll, seed: w + h });
  const sx = stage.x + stage.w / 2;
  const sy = stage.y + stage.h / 2;
  // Tilt and turn only while the camera travels, arrives or leaves; a held shot is flat, because a panel turned in 3D is
  // drawn flat and then warped, and its text goes soft (measured: about 30% softer edges than the same panel held flat).
  const moving = heldNow ? clamp(Math.max(1 - pIn, pOut)) : 1;
  const tiltNow = tilt * moving;
  const turnNow = turn * moving;
  const turned = Math.abs(tiltNow) > 0.02 || Math.abs(turnNow) > 0.02;
  // The panel: only the focused region of the component shows, on a card `pad` px larger than the region, so nothing is
  // ever cut by the frame's edge (the card and its margin always fit the stage). Words that cross the region's edge are hidden by the card's edge: frame whole elements.
  const L = Math.max(0, vx - PAD);
  const T = Math.max(0, vy - PAD);
  const R = Math.min(w, vx + vw + PAD);
  const B = Math.min(h, vy + vh + PAD);
  const r = radius / Math.max(0.6, zoom);
  return (
    <AbsoluteFill style={{ opacity: seen * (1 - gone) }}>
      <AbsoluteFill style={turned ? { perspective: 2400, perspectiveOrigin: `${sx}px ${sy}px` } : undefined}>
        <div
          data-step={moving > 0.02 ? 'moving' : undefined}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: w,
            height: h,
            transformOrigin: `${cx}px ${cy}px`,
            transform:
              `translate(${sx - cx + idle.x + shot.x}px, ${sy - cy + idle.y * 0.5 + shot.y}px) rotate(${idle.rotate}deg) ` +
              (turned ? `rotateX(${tiltNow}deg) rotateY(${turnNow}deg) ` : '') +
              `scale(${zoom * arriveZoom * idle.scale})`,
            filter: shot.blur > 0.05 ? `blur(${shot.blur}px)` : undefined,
          }}
        >
          {/* the card under the region: its shadow is the product's weight on the ground */}
          <div
            ref={card}
            data-card={bare ? undefined : ''}
            style={{
              position: 'absolute',
              left: L,
              top: T,
              width: R - L,
              height: B - T,
              borderRadius: r,
              background: bare ? undefined : surface,
              boxShadow: bare ? undefined : cardDepth(l, 5, ground),
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: w,
              height: h,
              clipPath: bare ? undefined : `inset(${T}px ${w - R}px ${h - B}px ${L}px round ${r}px)`,
              color: l.onSurface,
            }}
          >
            <div ref={body} data-bare={bare ? '' : undefined} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
              {children}
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The real screen

/** The same thing captured again, a step further on: it takes the place of the one before from frame `at`. */
export type Later = { at: number; of: Shot };
/** The picture that things on a page are measured on: its corner and its size, in the page's own px. */
export const PageContext = React.createContext<Box | null>(null);
const fileOf = (src?: string) => src?.split('/').pop() ?? 'drawn in the film';
/** Which of its states a thing shows: a new one fades in over the last, which goes once it is covered. */
const showing = (f: number, all: Later[]) =>
  all.flatMap((s, i) => (f < s.at || (all[i + 1] && f >= all[i + 1].at + 4) ? [] : [{ ...s, key: i, opacity: i ? at(f, s.at - 1, 4, ease.linear) : 1 }]));
/** Where each page stood in its picture, by file: its address, and how far down it was scrolled (px of the picture). From the manifest. */
const STOOD = new Map<string, { page: string; scrolled: number }>();
/** Two pictures of one page, one turning into the other: taken from different places, the page would jump. */
const checkJump = (block: string, src: string, s: Later) => {
  const [was, is] = [STOOD.get(src), STOOD.get(s.of.src ?? '')];
  if (was && is && was.page === is.page && Math.abs(was.scrolled - is.scrolled) > 2)
    refuse(`${block} ${fileOf(src)} turns into ${fileOf(s.of.src)} at frame ${s.at}, and the page jumps by ${Math.abs(was.scrolled - is.scrolled)} px: one was taken ${was.scrolled} px down the page, the other ${is.scrolled}. Take one again with the same first \`scroll_to\` as the other, or show the second by itself`);
};
/** A page's states are the page again: one of another size, or scrolled elsewhere, would jump. */
export const checkStates = (block: string, src: string, w: number, h: number, states: Later[]) => {
  for (const s of states) {
    if (!s.of.src || Math.abs(s.of.width - w) > 2 || Math.abs(s.of.height - h) > 2)
      refuse(`${block} ${fileOf(src)} turns into ${fileOf(s.of.src)} at frame ${s.at}, which is ${s.of.width} x ${s.of.height} px, and the page is ${w} x ${h}: a state is the same page, taken again at the same size and scrolled to the same place`);
    checkJump(block, src, s);
  }
};
/** A capture filling the place it is given: its whole picture, or the region of a page it was cut from (`around`). */
const Picture: React.FC<{ of: Shot }> = ({ of }) => {
  if (!of.src) return null;
  const whole = of.inside;
  if (!whole) return <Img src={staticFile(of.src)} style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' }} />;
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', overflow: 'hidden', borderRadius: 'inherit' }}>
      <Img
        src={staticFile(of.src)}
        style={{ position: 'absolute', maxWidth: 'none', left: `${(-whole.x / of.width) * 100}%`, top: `${(-whole.y / of.height) * 100}%`, width: `${(whole.w / of.width) * 100}%`, height: `${(whole.h / of.height) * 100}%` }}
      />
    </div>
  );
};
/** A page at its own size, in the state it has now, and what lies on it (px of the page). <Screen> and <Flight> draw theirs with it. */
export const Page: React.FC<{ src: string; w: number; h: number; states?: Later[]; children?: React.ReactNode }> = ({ src, w, h, states = [], children }) => {
  const f = useCurrentFrame();
  return (
    <>
      {showing(f, [{ at: -Infinity, of: { src, width: w, height: h } }, ...states]).map((s) => (
        <div key={s.key} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, opacity: s.opacity }}>
          <Picture of={s.of} />
        </div>
      ))}
      <PageContext.Provider value={{ x: 0, y: 0, w, h }}>{children}</PageContext.Provider>
    </>
  );
};

export type ScreenFocus = {
  /** Frame the camera starts moving here. */
  at: number;
  /** The region of the capture to frame, in the capture's own px (a 2x capture: 2880 x 1800 for a 1440 x 900 page). */
  box: Box;
  /** Camera half-life in frames, 4-14 (default 9). */
  speed?: number;
  /** This move is the page scrolling (down or up the screen): it gets scroll notches. */
  scroll?: boolean;
  /** What the product does at this stop, when it is a new thing. */
  does?: string;
};

/**
 * The product's own screen, exactly as it looks: a 2x capture (`src` in public/, `w` x `h` its pixel size) on a lit card,
 * with the camera moving between regions of it. The first focus may show the whole screen (the viewer sees the real
 * product: its logo, its navigation, its data); every later focus is a close-up where its text reads.
 *
 * Sharpness is kept by construction: the capture is never shown larger than its own pixels (1.15x at most), so a
 * close-up frames at least 1/1.15 of the stage in capture px. Readable text: `textPx` is the capture's body text height
 * in its own px (26 for a 2x capture of a 13 px page); a held close-up shows it at 28 px or more on screen. `children`
 * lie on the page, in capture px: a part that is typed in or pressed where it stands (<InPage>), a <Cursor>, a <Ring>.
 *
 * `states`: the same page further on, each from its frame (the menu open, the word typed, the results in), so the page works while
 * the viewer looks: be close to what changes when it does. `around(page, [parts]).box` is the region that holds some of its parts.
 *
 *   <Screen src="captures/ask.png" w={2560} h={1600} enter={T.ask} leave={T.next} states={[{ at: T.save + 12, of: shot('saved') }]}
 *     focus={[{ at: T.ask, box: around(shot('ask'), [shot('field'), shot('save')], 220).box }]}>
 *     <InPage of={shot('field')}><InPlace of={shot('field').blank?.[0]} text="Ship it on Tuesday" start={T.ask + 14} /></InPage>
 *     <InPage of={shot('save')} press={[T.save + 8]} />
 *     <Cursor path={[{ at: T.save - 30, on: shot('field') }, { at: T.save, on: shot('save'), click: true }]} />
 *   </Screen>
 */
export const Screen: React.FC<
  ShotProps & {
    src: string;
    w: number;
    h: number;
    focus: ScreenFocus[];
    states?: Later[];
    textPx?: number;
    radius?: number;
    children?: React.ReactNode;
  }
> = ({ src, w, h, focus, states = [], enter, leave = Infinity, stage = STAGE, does, arrive, exit, from, textPx = 26, radius: radius0, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const ground = useGround(enter + 8).color;
  const radius = radius0 ?? l.radius;
  const shot = useShot({ enter, leave, arrive, exit, from, stage });
  useDoes(enter, does);
  for (const k of focus) useDoes(k.at, k.does);
  useMove(...states.map((s) => s.at));
  checkStates('<Screen>', src, w, h, states);
  if (!focus.length) refuse('<Screen> needs at least one focus box');
  const MAX = 1.15;
  const keys = focus.map((k, i) => {
    const fit = Math.min((stage.w - 36) / k.box.w, (stage.h - 36) / k.box.h);
    const z = Math.min(fit, MAX);
    const onScreenText = textPx * z;
    // the region fills the stage: at least 60% of its width and 45% of its height on screen, and a held close-up
    // covers 60% of the stage's area (no thin strip on an empty ground)
    if (k.box.w * z < stage.w * 0.6 || k.box.h * z < stage.h * 0.45 || (i > 0 && k.box.w * k.box.h * z * z < stage.w * stage.h * 0.6)) {
      // the smallest region that passes: the first may be a strip, a close-up has the stage's own shape
      const least = i > 0 ? { w: (stage.w * Math.sqrt(0.6)) / MAX, h: (stage.h * Math.sqrt(0.6)) / MAX } : { w: (stage.w * 0.6) / z, h: (stage.h * 0.45) / z };
      refuse(
        `<Screen> ${src} focus at frame ${k.at}: a ${k.box.w} x ${k.box.h} region shows at ${Math.round(k.box.w * z)} x ` +
          `${Math.round(k.box.h * z)} px, too small for the ${stage.w} x ${stage.h} stage (a close-up fills 60% of it; the capture is shown at ${MAX}x at most, to ` +
          `stay sharp). Frame ${i > 0 ? "a region of the stage's own shape," : 'at least'} ${Math.ceil(least.w)} x ${Math.ceil(least.h)} capture px${i > 0 ? ' or more' : ''}, or use a ` +
          `sharper (larger) capture, or take this part by itself (parts in the capture spec) and show it as a <Piece>.`,
      );
    }
    if (i > 0 && onScreenText < 27.5) {
      refuse(
        `<Screen> ${src} focus at frame ${k.at}: its ${textPx} px text shows at ${onScreenText.toFixed(0)} px. A close-up shows ` +
          `text at 28 px or more: frame a region of at most ${Math.floor((stage.w - 36) / (28 / textPx))} x ${Math.floor((stage.h - 36) / (28 / textPx))} ` +
          `capture px (only the first focus may show the whole screen).`,
      );
    }
    return { at: k.at, z, box: k.box, hl: clamp(k.speed ?? 9, 4, 14) };
  });
  if (keys[0].z * textPx < 27.5 && (keys.length < 2 || keys[1].at - Math.max(enter, 0) > 45))
    refuse(
      `<Screen> ${src}: the whole-screen view holds ${keys.length < 2 ? 'to the end of the shot' : `${keys[1].at - Math.max(enter, 0)} frames`}; ` +
        `its text is too small to read, so it is a glimpse: move to a close-up within 45 frames (1.5 s) of the shot's start.`,
    );
  useSection('Product', enter + 1, goneAt(shot), `the screen ${src} entering at frame ${enter}`, stage);
  if (Number.isFinite(leave) && shot.out !== 'cut') useCue(leave + 2, 'whoosh', 0.7);
  // a camera move that travels down the screen sounds like scrolling: a notch every 3 frames while it moves
  const reg0 = React.useContext(StageContext);
  if (reg0) for (let i = 1; i < keys.length; i++) if (!reg0.moves.includes(keys[i].at)) reg0.moves.push(keys[i].at);
  for (let i = 1; i < keys.length; i++)
    if (focus[i].scroll)
      for (let t = 2; t < 24; t += 5) pushCue(reg0, keys[i].at + t, 'scroll', 1 - t / 30);
  // the camera and the card travel together: the card shows the framed region (and a margin), nothing else of the
  // screen, so the region's edges are the shot's edges
  let lz = Math.log(keys[0].z);
  let bx = keys[0].box.x;
  let by = keys[0].box.y;
  let bw = keys[0].box.w;
  let bh = keys[0].box.h;
  for (let i = 1; i < keys.length; i++) {
    const p = settle(f, keys[i].at, keys[i].hl);
    const a = keys[i - 1].box;
    const b = keys[i].box;
    lz += (Math.log(keys[i].z) - Math.log(keys[i - 1].z)) * p;
    bx += (b.x - a.x) * p;
    by += (b.y - a.y) * p;
    bw += (b.w - a.w) * p;
    bh += (b.h - a.h) * p;
  }
  const zoom = Math.exp(lz);
  const { seen, gone } = shot;
  // off screen: the children stay mounted (hidden) so the sounds they place stay in the score on every frame
  if (f < enter || gone >= 1)
    return (
      <div style={{ display: 'none' }}>
        <PageContext.Provider value={{ x: 0, y: 0, w, h }}>{children}</PageContext.Provider>
      </div>
    );
  const idle = live(f, { fps, drift: l.pace.drift, push: l.pace.push, start: enter, roll: l.pace.roll, seed: w });
  const sx = stage.x + stage.w / 2;
  const sy = stage.y + stage.h / 2;
  const vx = bx + bw / 2;
  const vy = by + bh / 2;
  const m = 18 / zoom; // the card's margin around the region: 18 px on screen
  const L = Math.max(0, bx - m);
  const T = Math.max(0, by - m);
  const R = Math.min(w, bx + bw + m);
  const B = Math.min(h, by + bh + m);
  const s = zoom * shot.s * idle.scale;
  return (
    <AbsoluteFill style={{ opacity: seen * (1 - gone) }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: w,
          height: h,
          transformOrigin: `${vx}px ${vy}px`,
          transform: `translate(${sx - vx + idle.x + shot.x}px, ${sy - vy + idle.y * 0.5 + shot.y}px) rotate(${idle.rotate}deg) scale(${s})`,
          filter: shot.blur > 0.05 ? `blur(${shot.blur}px)` : undefined,
        }}
      >
        <div
          data-card=""
          style={{
            position: 'absolute',
            left: L,
            top: T,
            width: R - L,
            height: B - T,
            borderRadius: radius / zoom,
            background: l.surface,
            boxShadow: cardDepth(l, 5, ground),
          }}
        />
        <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, clipPath: `inset(${T}px ${w - R}px ${h - B}px ${L}px round ${radius / zoom}px)` }}>
          <Page src={src} w={w} h={h} states={states}>
            {children}
          </Page>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// A part of the product by itself

/** Words taken out of a part (`blank` in the capture spec): where they stood in its picture, and what they were set in. */
export type Blank = { x: number; y: number; w: number; h: number; line: number; size: number; weight: number; spacing: number; color: string; align: 'left' | 'center' | 'right'; font: string; field: boolean; words: string };
/**
 * A capture as the film uses it. Without `src` it is a thing you draw yourself, `width` x `height` px, as the children of a <Piece>. A
 * part has its place on its page (`box`, in the page's px) and the colour it stands on there (`ground`); `inside` is where in its page a
 * region was cut (`around`), and the page's size.
 */
export type Shot = { src?: string; width: number; height: number; radius?: number | null; text?: number | null; box?: Box; ground?: string | null; blank?: Blank[]; inside?: Box };

/**
 * The captures by their ids, with their sizes, from the manifest they came with (the whole folder goes to public/captures):
 * `import manifest from '../../../public/captures/manifest.json'`, `const shot = capturesOf(manifest)`, then `shot('brief')`.
 */
export const capturesOf = (manifest: { shots: unknown[] }, folder = 'captures') => {
  const all = manifest.shots as (Shot & { id: string; file: string; page?: string; scrolled?: number })[];
  for (const x of all) if (x.page && x.scrolled !== undefined) STOOD.set(`${folder}/${x.file}`, { page: x.page, scrolled: x.scrolled });
  return (id: string): Shot => {
    const found = all.find((x) => x.id === id);
    if (!found) refuse(`no capture "${id}" in the manifest; it has ${all.map((x) => x.id).join(', ')}`);
    return { ...found, src: `${folder}/${found.file}` };
  };
};

/**
 * The region of a page that holds some of its parts, as one capture: a field and its button, a number and its name, a table's head and
 * its rows, together on the ground they share, as the product shows them. `margin`: the page left round them, px of the page.
 *
 *   <Piece of={around(shot('ask'), [shot('field'), shot('save')])} path={[{ at: T.ask, x: 960, y: 500, w: 1400 }]}
 *     states={[{ at: T.save + 12, of: around(shot('saved'), [shot('field'), shot('save')]) }]} />
 *
 * Its `box` is that region on the page, for a <Screen> or a <Flight> to frame.
 */
export const around = (page: Shot, parts: Shot[], margin = 28): Shot & { box: Box } => {
  if (!parts.length) refuse(`around ${fileOf(page.src)}: name the parts it goes round, around(shot('the page'), [shot('a part'), shot('another')])`);
  const boxes = parts.map((p) => {
    const b = p.box;
    if (!b) refuse(`around ${fileOf(page.src)}: ${fileOf(p.src)} has no place on a page; the \`parts\` of a screen have one`);
    if (b.x < -2 || b.y < -2 || b.x + b.w > page.width + 2 || b.y + b.h > page.height + 2)
      refuse(`around ${fileOf(page.src)}: ${fileOf(p.src)} stands at ${b.x},${b.y} ${b.w} x ${b.h}, outside this ${page.width} x ${page.height} picture of its page. Take the page again scrolled to it, or show the part as a <Piece>`);
    return b;
  });
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - margin);
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - margin);
  const w = Math.min(page.width, Math.max(...boxes.map((b) => b.x + b.w)) + margin) - x;
  const h = Math.min(page.height, Math.max(...boxes.map((b) => b.y + b.h)) + margin) - y;
  const words = parts.flatMap((p, i) => (p.text ? [(p.text * boxes[i].w) / p.width] : []));
  return { src: page.src, width: w, height: h, radius: 28, text: words.length ? Math.min(...words) : null, box: { x, y, w, h }, inside: { x, y, w: page.width, h: page.height } };
};

/** Where a part stands in what is shown of its page here. `who` asks for it, and `instead` is what it can do when the part is not there. */
const placeOn = (page: Box | null, of: Shot, who: string, instead: string): Box => {
  const b = of.box;
  if (!page) refuse(`${who} is on no page here: put it on a <Screen>, on a <Flight> plane with a \`src\`, or in a <Piece> cut out with \`around\``);
  if (!b) refuse(`${who} has no place on a page: take it as one of the screen's \`parts\` in the capture spec, or ${instead}`);
  if (b.x < page.x - 2 || b.y < page.y - 2 || b.x + b.w > page.x + page.w + 2 || b.y + b.h > page.y + page.h + 2)
    refuse(`${who} stands at ${b.x},${b.y} ${b.w} x ${b.h} on its page, and the picture here shows ${page.x},${page.y} ${page.w} x ${page.h} of it. Take the page again scrolled to it, or ${instead}`);
  return { ...b, x: b.x - page.x, y: b.y - page.y };
};

/** How far a pressed thing gives, 0 to 1: down over the 3 frames before each press, and back over the 9 after it. */
const pressedBy = (f: number, press: number[]) => Math.max(0, ...press.map((t) => (f <= t - 3 || f >= t + 9 ? 0 : f <= t ? (f - t + 3) / 3 : 1 - (f - t) / 9)));

/** Where a piece stands from frame `at`: its middle on the frame, and how wide it is there (px on the frame). */
export type Spot = {
  at: number;
  x: number;
  y: number;
  w: number;
  /** Degrees it leans there: a slide in a pile, a card in a hand. */
  lean?: number;
  /** Half-life of the way there, in frames: 4 snappy, 8 easy, 12 slow (default: the look's own pace). */
  hl?: number;
};

/**
 * One thing out of the product by itself, large on the film's own ground: a result, a picture, a card, cut out of its page by the
 * capture tool (`parts` in the capture spec); or one region of a page with the parts that belong together (`around(page, [parts])`), a
 * field with its button, a table's head with its rows. Give it something with enough in it to look at. A bare word, a thin strip or a
 * small button alone on an empty ground reads as loose text: show that where it stands, on its page (<Screen>, <InPage>).
 *
 * `path`: where it stands, and when. It arrives at the first and moves to each later one, so the field can step aside as the results
 * come. `states`: the same thing later on (filled, working, done), each from its frame. `press`: the frames a hand presses it (a
 * <Cursor> click lands 8 frames after its `at`): it gives, and comes back. `from`: where it comes out of, such as the button that made
 * it. `children` lie on it: on a region of a page, the page's own parts (<InPage>, and <Cursor> or <Ring> with `on`); on a part,
 * <InPlace>, <Cursor> and <Ring> in its picture's own px. Later pieces lie over earlier ones, or say `z`. How they fit together (the
 * places and times are your film's own):
 *
 *   <Part from={T.ask} to={T.next}>
 *     <Piece of={around(shot('ask'), [shot('field'), shot('save')])} path={[{ at: T.ask, x: 960, y: 500, w: 1400 }, { at: T.go + 6, x: 450, y: 560, w: 640 }]}>
 *       <InPage of={shot('field')}><InPlace of={shot('field').blank?.[0]} text="Ship it on Tuesday" start={T.ask + 8} /></InPage>
 *       <InPage of={shot('save')} press={[T.go]} />
 *       <Cursor path={[{ at: T.ask + 56, on: shot('field') }, { at: T.go - 8, on: shot('save'), click: true }]} />
 *     </Piece>
 *     <Piece of={shot('decision')} path={[{ at: T.go + 6, x: 1330, y: 560, w: 980 }]} from={{ x: 450, y: 700, w: 300 }} />
 *   </Part>
 */
export const Piece: React.FC<{
  of: Shot;
  path: Spot[];
  leave?: number;
  states?: { at: number; of: Shot }[];
  press?: number[];
  arrive?: ShotIn;
  exit?: ShotOut;
  from?: { x: number; y: number; w: number };
  does?: string;
  /** It runs off the frame's edge on purpose. */
  off?: boolean;
  /** No shadow: a mark, an icon, a picture on a clear ground. */
  flat?: boolean;
  z?: number;
  children?: React.ReactNode;
}> = ({ of, path, leave = Infinity, states = [], press = [], arrive, exit, from, does, off, flat, z, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const reg = useRegistry();
  const grown = React.useContext(InScene);
  if (!path.length) refuse('<Piece> needs a `path`: where it stands and from which frame, { at, x, y, w } with x and y its middle');
  const enter = path[0].at;
  const ground = useGround(enter + 8).color;
  const name = fileOf(of.src);
  const tall = of.height / of.width;
  if (of.src && of.inside) for (const s of states) if (s.of.inside) checkJump('<Piece>', of.src, s);
  // how far out an edge comes: the scene drifts and comes forward, and what stands near the frame's edge goes with it
  const sway = grown === 1 ? 0 : l.pace.drift * (grown ? 0.55 : 1);
  const far = (edge: number, mid: number, out: number) => Math.round(mid + (edge - mid) * (grown || 1) + out);
  path.forEach((p, i) => {
    const held = Math.min(path[i + 1]?.at ?? Infinity, leave) - p.at;
    const [left, right] = [far(p.x - p.w / 2, W / 2, -sway), far(p.x + p.w / 2, W / 2, sway)];
    const [top, bottom] = [far(p.y - (p.w * tall) / 2, H / 2, -sway * 0.6), far(p.y + (p.w * tall) / 2, H / 2, sway * 0.6)];
    const here = `<Piece> ${name}, ${Math.round(p.w)} px wide from frame ${p.at}`;
    if (of.src && p.w > of.width * 1.15) refuse(`${here}: its picture is ${of.width} px wide and goes soft there. Show it at ${Math.floor(of.width * 1.15)} px or less`);
    if (!off && held > 20 && (left < 0 || top < 0 || right > W || bottom > H))
      refuse(`${here}: as the scene moves it reaches from ${left},${top} to ${right},${bottom}, partly outside the ${W} x ${H} frame (x and y are its middle). Bring it in or make it smaller, or say \`off\` when it should run off the edge`);
    if (of.text && held > fps * 1.5 && (of.text * p.w) / of.width < 24)
      refuse(`${here}: its words are ${Math.round((of.text * p.w) / of.width)} px high there, too small to read. Give it ${Math.ceil((24 * of.width) / of.text)} px or more, or show a smaller part of the product`);
  });
  const where = (fr: number) => {
    const v = { x: path[0].x, y: path[0].y, w: Math.log(path[0].w), lean: path[0].lean ?? 0 };
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const p = settle(fr, b.at, clamp(b.hl ?? l.pace.hl, 3, 16));
      v.x += (b.x - a.x) * p;
      v.y += (b.y - a.y) * p;
      v.w += (Math.log(b.w) - Math.log(a.w)) * p;
      v.lean += ((b.lean ?? 0) - (a.lean ?? 0)) * p;
    }
    return { ...v, w: Math.exp(v.w) };
  };
  const now = where(f);
  const boxed = (p: { x: number; y: number; w: number }): Box => ({ x: p.x - p.w / 2, y: p.y - (p.w * tall) / 2, w: p.w, h: p.w * tall });
  const shot = useShot({ enter, leave, arrive, exit, from: from && boxed(from), stage: boxed(now) });
  useDoes(enter, does);
  useMove(...path.map((p) => p.at), ...states.map((s) => s.at), ...press);
  useSection('Over', enter, goneAt(shot), `the piece ${name}`, boxed(path[0]));
  // it lands with a pop; one of several that come together, with a tick
  pushCue(reg, enter, reg.cues.some((c) => c.kind === 'pop' && Math.abs(c.at - enter) < 12) ? 'tick' : 'pop', 0.8);
  const page = of.inside ? { x: of.inside.x, y: of.inside.y, w: of.width, h: of.height } : null;
  // off screen: the children stay mounted (hidden) so the sounds they place stay in the score on every frame
  if (f < enter || shot.gone >= 1)
    return (
      <div style={{ display: 'none' }}>
        <PageContext.Provider value={page}>{children}</PageContext.Provider>
      </div>
    );
  // drawn at its largest and scaled down from there, so it stays sharp and its shadow shrinks with it
  const big = Math.max(...path.map((p) => p.w));
  const unit = big / of.width;
  const idle = grown ? { x: 0, y: 0, rotate: 0, scale: 1 } : live(f, { fps, drift: l.pace.drift, push: l.pace.push, start: enter, roll: l.pace.roll, seed: 11 });
  const swing = clamp((where(f + 1).x - where(f - 1).x) * 0.02, -2.5, 2.5); // carried, not slid: it leans into a fast move
  const given = pressedBy(f, press);
  const all: Later[] = [{ at: -Infinity, of }, ...states];
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: big,
        height: big * tall,
        zIndex: z,
        opacity: shot.seen * (1 - shot.gone),
        filter: shot.blur > 0.05 ? `blur(${shot.blur}px)` : undefined,
        transform:
          `translate(${now.x - big / 2 + idle.x + shot.x}px, ${now.y - (big * tall) / 2 + idle.y * 0.5 + shot.y}px) ` +
          `rotate(${now.lean + swing + idle.rotate}deg) scale(${(now.w / big) * shot.s * idle.scale * (1 - 0.035 * given)})`,
      }}
    >
      {showing(f, all).map((s) => {
        // each state keeps its own size on the page
        const w = big * (s.of.box && of.box ? s.of.box.w / of.box.w : 1);
        return (
          <div
            key={s.key}
            data-card=""
            style={{
              position: 'absolute',
              left: (big - w) / 2,
              top: 0,
              width: w,
              height: (w * s.of.height) / s.of.width,
              opacity: s.opacity,
              borderRadius: ((s.of.radius ?? 0) * w) / s.of.width,
              boxShadow: flat || s.of.radius == null ? undefined : cardDepth(l, 5, ground),
            }}
          >
            <Picture of={s.of} />
          </div>
        );
      })}
      <div style={{ position: 'absolute', left: 0, top: 0, width: of.width, height: of.height, transformOrigin: '0 0', transform: `scale(${unit})` }}>
        <UnitContext.Provider value={unit}>
          <PageContext.Provider value={page}>{children}</PageContext.Provider>
        </UnitContext.Provider>
      </div>
    </div>
  );
};

/**
 * One part of a page alive where it stands on it: on a <Screen>, on a <Flight> plane that has a `src`, or in a <Piece> cut out with
 * `around`. It lies exactly over its own place, sharper than the page, so the page stays whole while this one thing works: `press`, the
 * frames a hand presses it; `states`, what it turns into, each from its frame; and as children, in its picture's own px, words written
 * in it (<InPlace>), a <Ring>. It shows from frame `at` until `until`: let a part with words taken out (`blank`) end where the page's next
 * state has them.
 */
export const InPage: React.FC<{ of: Shot; states?: Later[]; press?: number[]; at?: number; until?: number; children?: React.ReactNode }> = ({ of, states = [], press = [], at: since = -Infinity, until = Infinity, children }) => {
  const f = useCurrentFrame();
  const page = React.useContext(PageContext);
  const outer = React.useContext(UnitContext);
  const name = `<InPage> ${fileOf(of.src)}`;
  useMove(...states.map((s) => s.at), ...press, ...(Number.isFinite(since) ? [since] : []));
  const here = placeOn(page, of, name, 'show the part as a <Piece>');
  const b = of.box ?? here;
  if (of.blank?.length && !of.ground)
    refuse(`${name} has words taken out of it and no \`ground\`, the colour it stands on, so the page's own words would show through: take it again with \`launch_assets.py capture\`, or give the colour, of={{ ...shot('the part'), ground: '#ffffff' }}`);
  const given = pressedBy(f, press);
  return (
    <div style={{ position: 'absolute', left: here.x, top: here.y, width: b.w, height: b.h, background: of.ground ?? undefined, visibility: f >= since && f < until ? undefined : 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: b.w, height: b.h, transform: given ? `scale(${1 - 0.035 * given})` : undefined }}>
        {showing(f, [{ at: -Infinity, of }, ...states]).map((s) => {
          const own = s.of.box ?? b;
          return (
            <div key={s.key} style={{ position: 'absolute', left: own.x - b.x, top: own.y - b.y, width: own.w, height: (own.w * s.of.height) / s.of.width, opacity: s.opacity }}>
              <Picture of={s.of} />
            </div>
          );
        })}
        <div style={{ position: 'absolute', left: 0, top: 0, width: of.width, height: of.height, transformOrigin: '0 0', transform: `scale(${b.w / of.width})` }}>
          <UnitContext.Provider value={(outer * b.w) / of.width}>
            <PageContext.Provider value={null}>{children}</PageContext.Provider>
          </UnitContext.Provider>
        </div>
      </div>
    </div>
  );
};

/**
 * Words on a <Piece> exactly where the product's own were taken out, set as those were: `of={shot('brief-blank').blank?.[0]}`. `text` is
 * typed from frame `start`, every key with its sound. For a number that climbs, or words that are simply there, use children (<Count>).
 * They show from frame `at` until `until`: end them where the piece's next state, which has the words in its picture, begins.
 */
export const InPlace: React.FC<{ of: Blank | undefined; text?: string; start?: number; cps?: number; at?: number; until?: number; children?: React.ReactNode }> = ({ of: b, text, start = 0, cps, at: since = -Infinity, until = Infinity, children }) => {
  const f = useCurrentFrame();
  const l = useLook();
  const whole = React.useRef<HTMLDivElement>(null);
  if (!b) refuse('<InPlace> needs the place its words stand: take the part with `blank` in the capture spec, then `of={shot("its id").blank?.[0]}`');
  const one = b.line > b.h * 0.95;
  React.useLayoutEffect(() => {
    const el = whole.current;
    if (!el || !el.offsetWidth || !b.field) return;
    const holds = Math.max(1, Math.floor(b.h / b.line + 0.3));
    const rows = one ? Math.ceil(el.scrollWidth / b.w - 0.02) : Math.round(el.scrollHeight / b.line);
    if (rows > holds) refuse(`<InPlace> "${(text ?? '').slice(0, 40)}" takes ${rows} lines, and the field holds ${holds}: write it shorter`);
  });
  const own = b.font.toLowerCase();
  const family = own && l.display.toLowerCase().includes(own) && !l.font.toLowerCase().includes(own) ? l.display : l.font;
  return (
    <div
      style={{
        position: 'absolute',
        left: b.x,
        top: b.y,
        width: b.w,
        display: one ? 'flex' : undefined,
        justifyContent: b.align === 'center' ? 'center' : b.align === 'right' ? 'flex-end' : 'flex-start',
        visibility: f >= since && f < until ? undefined : 'hidden',
        fontFamily: family,
        fontSize: b.size,
        fontWeight: b.weight,
        letterSpacing: b.spacing,
        lineHeight: `${b.line}px`,
        color: b.color,
        textAlign: b.align,
        whiteSpace: one ? 'pre' : 'pre-wrap',
      }}
    >
      {text === undefined ? children : <Type text={text} start={start} cps={cps} />}
      {text !== undefined && (
        <div ref={whole} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: b.w, visibility: 'hidden' }}>
          {text}
        </div>
      )}
    </div>
  );
};

/** A highlight ring, arriving at `start`: what the viewer should look at. Round a part where it stands on its page (`on`), or round a
 *  region of a <Screen>, a <Flight> page or a <Piece> (`box`, in its own px). */
export const Ring: React.FC<{ on?: Shot; box?: Box; start: number; color?: string; end?: number }> = ({ on, box: box0, start, color: color0, end = Infinity }) => {
  const f = useCurrentFrame();
  const page = React.useContext(PageContext);
  const color = color0 ?? useLook().accent;
  const box = on ? placeOn(page, on, `<Ring> at frame ${start}, round ${fileOf(on.src)},`, 'give a `box`') : box0;
  if (!box) refuse(`<Ring> at frame ${start} needs the part of the page it goes round (\`on\`), or a \`box\``);
  const p = at(f, start, 10, ease.out);
  const q = f >= end ? at(f, end, 8, ease.in) : 0;
  if (p <= 0 || q >= 1) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: box.x - 10,
        top: box.y - 10,
        width: box.w + 20,
        height: box.h + 20,
        borderRadius: 24,
        border: `6px solid ${color}`,
        opacity: p * (1 - q),
        transform: `scale(${mix(p, 1.04, 1)})`,
      }}
    />
  );
};

/** 0..1 progress of a state change inside a component (a row appearing, a tag highlighting): `const p = useStep(120)`. */
export const useStep = (start: number, dur = 12) => at(useCurrentFrame(), start, dur, ease.out);

/** A row or tag that arrives at `start`: rises 14 px and sharpens. Wrap each streamed item. */
export const Arrive: React.FC<{ start: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ start, children, style }) => {
  useCue(start, 'tick', 0.6); // a row arriving: a light tick
  const p = useStep(start, 10);
  return (
    <div data-step={p < 1 ? 'moving' : 'done'} style={{ opacity: p, transform: `translateY(${mix(p, 14, 0)}px)`, filter: p < 1 ? `blur(${(1 - p) * 4}px)` : undefined, ...style }}>
      {children}
    </div>
  );
};

/** A highlight sweeping under a span of text from `start`: the product marking what matters (the hook, the offer). */
export const Mark: React.FC<{ start: number; color: string; children: React.ReactNode; dur?: number }> = ({ start, color, children, dur = 14 }) => {
  const p = useStep(start, dur);
  useCue(start + 2, 'pop', 0.7); // the product reacting: a soft pop as the highlight lands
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
// The end card

/**
 * The end card: the brand's own lockup, its address and the offer, landing together and held 4 seconds or more.
 * `how`: cut (on the beat), flood (its colour opens out of `from`, the last thing on screen), rise, type (the name typed).
 * `layout`: row (mark beside name), stack (mark over name), left (a large name low and left, address and offer to its
 * right). Match the way the brand sets its lockup on its own site. `mark` is the brand's mark (a file in public/, or a
 * node); leave it out for a brand that is a wordmark. `children` is the film's own object coming back, placed by you.
 */
export const Lockup: React.FC<{
  at: number;
  mark?: string | React.ReactNode;
  name: string;
  address: string;
  offer?: string;
  how?: 'cut' | 'flood' | 'rise' | 'type';
  from?: Box;
  color?: string;
  ink?: string;
  layout?: 'row' | 'stack' | 'left';
  /** The app-icon tile behind the mark, when the brand's mark lives on one. */
  tile?: string;
  markSize?: number;
  nameSize?: number;
  children?: React.ReactNode;
}> = ({ at: start, mark, name, address, offer, how, from, color, ink, layout = 'row', tile, markSize, nameSize, children }) => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const l = useLook();
  const reg = useRegistry();
  const g = useGround(start);
  const kind = how ?? (from ? 'flood' : l.motion === 'crisp' ? 'cut' : l.motion === 'calm' ? 'rise' : 'flood');
  if (!reg.lockups.some((x) => x.at === start)) reg.lockups.push({ at: start });
  if (offer && !reg.lines.some((x) => x.at === start && x.text === offer)) reg.lines.push({ at: start, until: 1e9, text: offer, role: 'offer' });
  if (kind === 'flood') pushCue(reg, start + 2, 'whoosh', 0.9);
  if (kind === 'type') for (let i = 0; i < name.length; i++) pushCue(reg, start + 6 + i * 2, 'key', 1);
  pushCue(reg, start + (kind === 'cut' ? 0 : kind === 'type' ? 8 + name.length * 2 : Math.round(fps * 0.45)), 'impact', kind === 'cut' ? 0.9 : 0.65);
  if (f < start) return null;
  const bg = color ?? g.color;
  const fg = ink ?? (color ? inkOn(color, l.ink) : g.ink);
  const flood = kind === 'flood' ? at(f, start, Math.round(fps * 0.6), ease.inOut) : 1;
  const d = kind === 'cut' ? 0 : kind === 'flood' ? Math.round(fps * 0.38) : 4;
  const land = kind === 'cut' ? 1 : at(f, start + d, l.pace.in + 5, l.pace.curve);
  const words = kind === 'cut' ? at(f, start + 5, 7, ease.out) : at(f, start + d + 6, l.pace.in + 2, ease.out);
  const box = from ?? { x: W / 2 - 60, y: H / 2 - 60, w: 120, h: 120 };
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 40;
  const settle0 = kind === 'cut' ? 1 + 0.05 * (1 - at(f, start, 9, ease.out)) : 1;
  // held for 4 seconds or more, so it drifts, rolls and comes forward (2% a second, less when it is wide or held long), from
  // exactly where it lands
  const push = Math.min(0.02, (layout === 'left' ? 0.06 : 0.16) / Math.max(1, (durationInFrames - start) / fps));
  const idle = live(f, { fps, drift: l.pace.drift * 0.6, push, start, roll: l.pace.roll * 0.6, seed: start + 11 });
  const sway = at(f, start, 45, ease.inOut);
  const held = `translate(${idle.x * sway}px, ${idle.y * 0.5 * sway}px) rotate(${idle.rotate * sway}deg) scale(${settle0 * idle.scale})`;
  const S = markSize ?? (layout === 'stack' ? 190 : 132);
  const N = nameSize ?? (layout === 'left' ? Math.min(300, 2100 / Math.max(4, name.length)) : layout === 'stack' ? 132 : 156);
  const typed = kind === 'type' ? clamp(Math.floor((f - start - 6) / 2) + 1, 0, name.length) : name.length;
  const markNode = mark ? (
    <div
      style={{
        width: S,
        height: S,
        borderRadius: tile ? S * 0.25 : 0,
        background: tile,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: clamp(land * 1.6),
        transform: kind === 'cut' ? undefined : `translateY(${mix(land, 36, 0)}px) scale(${mix(land, 0.82, 1)})`,
        flex: 'none',
      }}
    >
      {typeof mark === 'string' ? <Img src={staticFile(mark)} style={{ width: tile ? S * 0.62 : S, height: tile ? S * 0.62 : S, objectFit: 'contain' }} /> : mark}
    </div>
  ) : null;
  const nameNode = (
    <div style={{ fontFamily: l.display, fontSize: N, fontWeight: Math.max(l.weight, 500), letterSpacing: `${l.tracking * 1.2}em`, lineHeight: 1, opacity: kind === 'type' ? 1 : clamp(land * 1.4), transform: kind === 'cut' ? undefined : `translateY(${mix(land, 26, 0)}px)`, textTransform: l.upper ? 'uppercase' : undefined, whiteSpace: 'nowrap' }}>
      {name.slice(0, typed)}
      {kind === 'type' && <span style={{ display: 'inline-block', width: '0.07em', height: '0.8em', marginLeft: '0.06em', background: l.accent, opacity: typed < name.length || Math.floor((f - start) / 14) % 2 === 0 ? 1 : 0 }} />}
    </div>
  );
  const foot = (
    // large enough to read in Product Hunt's own player, a third of this size
    <div style={{ opacity: words, transform: `translateY(${mix(words, 14, 0)}px)`, fontFamily: l.font, maxWidth: layout === 'left' ? 640 : undefined }}>
      <div style={{ fontSize: 80, fontWeight: 540, letterSpacing: '-0.02em', lineHeight: 1.1, whiteSpace: 'nowrap' }}>{address}</div>
      {offer && <div style={{ fontSize: 56, fontWeight: 460, letterSpacing: '-0.01em', lineHeight: 1.15, marginTop: 16, opacity: 0.84, textWrap: 'balance' }}>{offer}</div>}
    </div>
  );
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: bg, clipPath: flood >= 1 ? undefined : `circle(${mix(flood, Math.min(box.w, box.h) / 2, R)}px at ${cx}px ${cy}px)` }} />
      {children}
      {layout === 'left' ? (
        <div style={{ position: 'absolute', left: 110, right: 110, bottom: 100, color: fg, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 60, transform: held, transformOrigin: '50% 100%' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 34 }}>
            {markNode}
            {nameNode}
          </div>
          <div style={{ textAlign: 'right', paddingBottom: N * 0.06 }}>{foot}</div>
        </div>
      ) : (
        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', color: fg, textAlign: 'center', transform: held }}>
          <div style={{ display: 'flex', flexDirection: layout === 'stack' ? 'column' : 'row', alignItems: 'center', gap: layout === 'stack' ? 40 : 34, marginBottom: 54 }}>
            {markNode}
            {nameNode}
          </div>
          {foot}
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// Interaction: the product being used, each action with its own sound

export type CursorStep = {
  /** Frame the cursor arrives here (it travels from the previous step and rests). */
  at: number;
  x?: number;
  y?: number;
  /** On a page, instead of x and y: the middle of this part of it, `on: shot('save')`. */
  on?: Shot;
  /** Click on arrival: the press lands `at + 8` frames, after a short rest, and the click sound with it. */
  click?: boolean;
};

/**
 * A cursor using the product, inside a <Screen>, <Piece> or <Product> (its x, y are the capture's or component's own px), or
 * straight in a <Part> (px on the frame), where it can go from one piece to the next. It
 * travels on a slight arc with an eased arrival, rests, and on a click dips 15 % and comes back while a ring spreads
 * from its tip; the click sound lands on the press. Make the product react 3-5 frames after the press (`useStep(at + 12)`).
 * `size` is its height in the component's px (the camera's zoom scales it: about 40 px on screen; on a <Piece> it is so by itself).
 */
export const Cursor: React.FC<{ path: CursorStep[]; size?: number; color?: string; from?: number; to?: number }> = ({ path: steps, size: size0, color = '#0E1116', from, to }) => {
  const f = useCurrentFrame();
  const reg = React.useContext(StageContext);
  const unit = React.useContext(UnitContext);
  const page = React.useContext(PageContext);
  const size = size0 ?? 44 / unit;
  if (!steps.length) return null;
  const path = steps.map((s) => {
    if (s.on) {
      const b = placeOn(page, s.on, `<Cursor> at frame ${s.at}, going to ${fileOf(s.on.src)},`, 'give x and y');
      return { ...s, x: b.x + b.w / 2, y: b.y + b.h / 2 };
    }
    if (s.x === undefined || s.y === undefined) refuse(`<Cursor> at frame ${s.at} needs x and y, or the part of the page it goes to (\`on\`)`);
    return { ...s, x: s.x, y: s.y };
  });
  for (const p of path)
    if (p.click) {
      pushCue(reg, p.at + 8, 'click');
      if (reg) reg.uses++;
    }
  const start = from ?? path[0].at - 12;
  const end = to ?? path[path.length - 1].at + 30;
  if (f < start || f > end) return null;
  // where it is: travelling between steps over the 16 frames before each arrival
  let x = path[0].x;
  let y = path[0].y;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const p = at(f, b.at - 16, 16, ease.inOut);
    if (p <= 0) break;
    const arc = Math.sin(p * Math.PI) * Math.min(60, Math.hypot(b.x - a.x, b.y - a.y) * 0.12);
    x = mix(p, a.x, b.x) + arc * 0.4;
    y = mix(p, a.y, b.y) - arc;
  }
  let press = 0;
  let ring = -1;
  for (const p of path)
    if (p.click) {
      const t = f - (p.at + 8);
      if (t >= -3 && t < 0) press = Math.max(press, (t + 3) / 3);
      else if (t >= 0 && t < 6) press = Math.max(press, 1 - t / 6);
      if (t >= 0 && t < 16) ring = t / 16;
    }
  const appear = at(f, start, 6, ease.out) * (1 - at(f, end - 6, 6, ease.in));
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: 0, height: 0, opacity: appear, pointerEvents: 'none', zIndex: 50 }}>
      {ring >= 0 && (
        <div
          style={{
            position: 'absolute',
            left: -size * 0.7,
            top: -size * 0.7,
            width: size * 1.4,
            height: size * 1.4,
            borderRadius: '50%',
            border: `${size * 0.08}px solid ${color}`,
            opacity: 0.35 * (1 - ring),
            transform: `scale(${0.3 + ring * 0.9})`,
          }}
        />
      )}
      <svg
        width={size * 0.72}
        height={size}
        viewBox="0 0 18 25"
        style={{ position: 'absolute', left: -size * 0.06, top: -size * 0.04, transformOrigin: '10% 6%', transform: `scale(${1 - press * 0.15})`, filter: `drop-shadow(0 ${size * 0.06}px ${size * 0.1}px rgba(0,0,0,.3))` }}
      >
        <path d="M1.5 1.5 L1.5 20.5 L6.2 16.2 L9.4 23.2 L12.6 21.8 L9.5 14.9 L15.8 14.9 Z" fill={color} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </div>
  );
};

/**
 * Text typed into a field, one key sound per character on the frame it appears (spaces softer). `cps` 12-20 reads as a
 * person typing; the caret blinks once it is done. Put it inside the field's own box so the field is there before the
 * first key.
 */
export const Type: React.FC<{ text: string; start: number; cps?: number; caret?: string }> = ({ text, start, cps = 16, caret = 'currentColor' }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const reg = React.useContext(StageContext);
  const per = fps / cps;
  if (reg) reg.uses++;
  for (let i = 0; i < text.length; i++) pushCue(reg, Math.round(start + i * per), 'key', text[i] === ' ' ? 0.6 : 1);
  const n = clamp(Math.floor((f - start) / per) + 1, 0, text.length);
  const done = f >= start + text.length * per;
  const blink = done ? Math.floor((f - start - text.length * per) / 15) % 2 === 0 : true;
  return (
    <span>
      {text.slice(0, f < start ? 0 : n)}
      <span style={{ display: 'inline-block', width: '0.06em', height: '1em', marginLeft: '0.04em', verticalAlign: '-0.12em', background: caret, opacity: blink && f >= start - 10 ? 1 : 0 }} />
    </span>
  );
};

/** A number counting to its value, a light tick every few frames while it climbs. `format` writes it (default: 1,234). */
export const Count: React.FC<{ to: number; start: number; dur?: number; from?: number; format?: (n: number) => string }> = ({ to, start, dur = 24, from = 0, format }) => {
  const f = useCurrentFrame();
  const reg = React.useContext(StageContext);
  for (let t = 0; t < dur; t += 3) pushCue(reg, start + t, 'tick', 0.5 + 0.5 * (t / dur));
  const v = mix(at(f, start, dur, ease.out), from, to);
  // as many decimals as the numbers it runs between: a sum of money ends on its cents
  const places = Math.max(...[to, from].map((x) => (String(x).split('.')[1] ?? '').length));
  const shown = Number(v.toFixed(places));
  return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{format ? format(shown) : shown.toLocaleString('en-US')}</span>;
};

// ---------------------------------------------------------------------------------------------------------------------
// The score: the music bed and every placed sound, mixed at house levels

/** The sound files (`python3 -I scripts/ui_sounds.py public/sfx` writes them and public/sfx/ui-sounds.json). */
export type Sounds = Record<'click' | 'key1' | 'key2' | 'key3' | 'key4' | 'scroll' | 'tick' | 'pop' | 'whoosh' | 'success' | 'riser' | 'impact', { src: string; leadMs: number }>;

/** The files `scripts/ui_sounds.py public/sfx` writes, with the silence before each hit. */
export const UI_SOUNDS: Sounds = {
  click: { src: 'sfx/ui-click.wav', leadMs: 0 },
  key1: { src: 'sfx/ui-key1.wav', leadMs: 0 },
  key2: { src: 'sfx/ui-key2.wav', leadMs: 0 },
  key3: { src: 'sfx/ui-key3.wav', leadMs: 0 },
  key4: { src: 'sfx/ui-key4.wav', leadMs: 0 },
  scroll: { src: 'sfx/ui-scroll.wav', leadMs: 0 },
  tick: { src: 'sfx/ui-tick.wav', leadMs: 0 },
  pop: { src: 'sfx/ui-pop.wav', leadMs: 2 },
  whoosh: { src: 'sfx/ui-whoosh.wav', leadMs: 220 },
  success: { src: 'sfx/ui-success.wav', leadMs: 3 },
  riser: { src: 'sfx/ui-riser.wav', leadMs: 1600 },
  impact: { src: 'sfx/ui-impact.wav', leadMs: 2 },
};

// house levels: the music carries the film; the effects sit under it and sell the picture (the click and the one
// impact the loudest; keys and ticks well under; whooshes under the clicks)
const LEVEL: Record<CueKind, number> = { click: 0.5, key: 0.16, scroll: 0.1, tick: 0.14, pop: 0.3, whoosh: 0.2, success: 0.38, riser: 0.32, impact: 0.85 };

/**
 * The film's sound, last inside <Stage>: the music bed (from cinetic's licensed shortlist: `sfx.mjs shortlist` then
 * `sfx.mjs music <id> --as bed`), and every sound the blocks placed. The bed dips under the reveal and the end card and
 * fades out at the end. Keys, ticks and scroll notches are thinned to a texture: launch films carry two or three clear
 * sounds a second, not one for every letter and row. It stops the render on more than one reveal, or more than 6 clear
 * sounds in a second.
 */
export const Score: React.FC<{ sounds?: Sounds; music?: { src: string; startFrom?: number; volume?: number } }> = ({ sounds = UI_SOUNDS, music }) => {
  const reg = useRegistry();
  const { fps, durationInFrames } = useVideoConfig();
  reg.scored = true;
  // keys, ticks and notches are texture: one in any few frames, so they read as one quick run instead of a buzz
  const sorted = [...reg.cues].sort((a, b) => a.at - b.at || a.seq - b.seq);
  const GAP: Partial<Record<CueKind, number>> = { tick: 7, key: 4, scroll: 6, pop: 5 };
  const last: Partial<Record<CueKind, number>> = {};
  const cues = sorted.filter((c) => {
    const gap = GAP[c.kind];
    if (!gap) return true;
    if (c.at - (last[c.kind] ?? -1e9) < gap) return false;
    last[c.kind] = c.at;
    return true;
  });
  const problems: string[] = [];
  if (cues.filter((c) => c.kind === 'riser').length > 1) problems.push('more than one reveal: keep `reveal` on the one result the film builds to');
  for (const c of cues) {
    if (c.kind === 'key' || c.kind === 'tick' || c.kind === 'scroll') continue;
    const near = cues.filter((d) => d.kind !== 'key' && d.kind !== 'tick' && d.kind !== 'scroll' && d.at >= c.at && d.at < c.at + fps);
    if (near.length > 6) {
      problems.push(`${near.length} sounds in the second from frame ${c.at}: keep to the actions that change something`);
      break;
    }
  }
  if (problems.length) refuse(`<Score>: ${problems.join('; ')}.`);
  const hits = cues.filter((c) => c.kind === 'impact').map((c) => c.at);
  // keys: a different key each time, a touch of pitch variation, so typing never sounds like one sample repeated
  let k = 0;
  return (
    <>
      {music && (
        <Sequence from={0} durationInFrames={durationInFrames} layout="none" name="music">
          <Audio
            src={staticFile(music.src)}
            startFrom={Math.round((music.startFrom ?? 0) * fps)}
            volume={(fr) => {
              const fade = interpolate(fr, [0, 8, durationInFrames - 45, durationInFrames - 1], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
              let d = 1;
              for (const h of hits) {
                const t = fr - h;
                if (t > -3 && t < 20) d = Math.min(d, 1 - 0.4 * (t < 0 ? (t + 3) / 3 : 1 - t / 20));
              }
              return (music.volume ?? 0.5) * fade * d;
            }}
          />
        </Sequence>
      )}
      {cues.map((c, i) => {
        const file = c.kind === 'key' ? sounds[(['key1', 'key2', 'key3', 'key4'] as const)[k++ % 4]] : sounds[c.kind];
        if (!file) return null;
        const from = Math.round(c.at - (file.leadMs / 1000) * fps);
        const rate = c.kind === 'key' || c.kind === 'tick' || c.kind === 'scroll' ? 0.96 + ((c.at * 7919) % 9) / 100 : 1;
        return (
          <Sequence key={i} from={from} durationInFrames={Math.round(fps * 2)} layout="none" name={`${c.kind} ${c.at}`}>
            <Audio src={staticFile(file.src)} volume={Math.min(1, LEVEL[c.kind] * c.gain)} playbackRate={rate} />
          </Sequence>
        );
      })}
    </>
  );
};
