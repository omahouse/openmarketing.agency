// The launch-film stage: building blocks that keep a product film from turning into slides.
// Copy into the film project as src/films/main/stage.tsx (launch-film SKILL.md, step 4) and build the film from them.
//
//   <Steps>     how it works, in 3 or 4 numbered steps lighting up in turn.
//   <Feature>   one of the product's features: its number and name, and one line on what it does for the viewer,
//               above or beside its screen at work. A film names at least 3.
//   <Stage>     the film's root: the ground, and the checks that stop a render when two sections overlap, the end card
//               grows from nothing, a word on screen reads as placeholder, or no line names the product in 4 seconds.
//   <Line>      the one line of copy, above the product. One line at a time: the next arrives only after the last has left.
//   <Screen>    the product's real screen (a 2x capture), sharp, with the camera moving to where things happen. Use it to
//               show the product as it really looks; <Ring> marks a region on it.
//   <Product>   the product component, rebuilt at its own size, on a lit surface with depth. A camera moves between focus
//               boxes inside it, and never lets its smallest text fall under 30 px on screen.
//   <Result>    the product's output big: the main words at 120 px or more.
//   <Run>       real alternatives passing one fixed line, one every few frames.
//   <Lockup>    the end card, grown from the last object on screen: mark, name, address and offer together, held.
//
// Times are frames at the film's fps. Sizes are px on a 1920 x 1080 frame.
import React from 'react';
import { AbsoluteFill, Audio, continueRender, delayRender, Img, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { at, clamp, ease, live, logMix, mix, settle, softShadow, useTextWidth } from '../../kit';

/**
 * Load the brand's own typeface from public/ before the first frame renders: `useBrandFont('DM Sans', 'brand/dm-sans.ttf')`
 * once at the top of the film, then use the family name in `Brand.font`. A variable font (.ttf/.otf with weight axes)
 * serves every weight from the one file, so bold is the typeface's real bold, never one the browser fakes. A static file is
 * one weight: pass it (`useBrandFont('Inter', 'brand/inter-bold.ttf', '700')`) and load each weight the film uses.
 */
export const useBrandFont = (family: string, file: string, weight?: string) => {
  const [handle] = React.useState(() => delayRender(`font ${family}`));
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
        continueRender(handle);
      })
      .catch((err) => {
        console.error(`could not load ${file}`, err);
        continueRender(handle);
      });
  }, [family, file, weight, handle]);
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
// The stage: the film's root, and the checks across sections

/** Words that make a film read as fake: never on screen, in any section. */
const PLACEHOLDER = /\b(sample|samples|mock|mocked|mockup|placeholder|lorem|ipsum|dummy|fictional|made[- ]up|fake|test data)\b/i;

type Section = { kind: string; from: number; to: number; label: string };
/**
 * What a line does in the launch story. A film says each: the `problem` its viewer has (in their words), `who` it is
 * for, `how` it works (a <Steps> says it), and the `offer` (the price or the free start). The render names any missing.
 */
export type Role = 'problem' | 'who' | 'how' | 'offer';

export type CueKind = 'click' | 'key' | 'scroll' | 'tick' | 'pop' | 'whoosh' | 'success' | 'riser' | 'impact';
type SoundCue = { at: number; kind: CueKind; gain: number; seq: number };
type Registry = {
  sections: Section[];
  lockups: { at: number }[];
  lines: { at: number; text: string; role?: Role; until?: number }[];
  features: { n: number; name: string; at: number; until: number }[];
  moves: number[];
  cues: SoundCue[];
  clicks: number;
  scored: boolean;
};

/**
 * Places a sound on frame `at` (its hit lands on the frame). Interaction blocks call it themselves: a <Cursor> click, a
 * <Type> key, a <Count> tick. Use it directly only for an event no block covers (a toggle flipping: 'pop'; a real result
 * landing: 'success'). `gain` leans on the house level (1), 0.5-2.
 */
export const useCue = (at: number, kind: CueKind, gain = 1) => {
  const reg = React.useContext(StageContext);
  if (!reg) return;
  if (!reg.cues.some((c) => c.at === at && c.kind === kind)) reg.cues.push({ at, kind, gain, seq: reg.cues.length });
};
const pushCue = (reg: Registry | null, at: number, kind: CueKind, gain = 1) => {
  if (reg && !reg.cues.some((c) => c.at === at && c.kind === kind)) reg.cues.push({ at, kind, gain, seq: reg.cues.length });
};
const StageContext = React.createContext<Registry | null>(null);

/** Registers a section's on-screen window (the frames it is clearly visible) with the stage. */
const useSection = (kind: string, from: number, to: number, label: string) => {
  const reg = React.useContext(StageContext);
  if (!reg) throw new Error(`<${kind}> must be inside <Stage>: make <Stage brand={BRAND}> the root of Film.tsx`);
  if (!reg.sections.some((x) => x.kind === kind && x.from === from && x.to === to)) reg.sections.push({ kind, from, to, label });
};

/**
 * The film's root: `<Stage brand={BRAND}>` around every section. It paints the brand's ground and checks every frame:
 * no two sections (products, results, runs) clearly on screen together for more than 4 frames (one leaves before the
 * next lands; no ghost behind the next shot), the end card's flood starts on an object still on screen, and no text on
 * screen reads as placeholder ("sample", "mock", "dummy"...). A failed check stops the render and names the fix.
 */
export const Stage: React.FC<{
  brand: Brand;
  /** The product's name. A line names it in the first 4 seconds: the viewer learns what this is before anything else. */
  product: string;
  children: React.ReactNode;
}> = ({ brand, product, children }) => {
  const f = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const reg: Registry = { sections: [], lockups: [], lines: [], features: [], moves: [], cues: [], clicks: 0, scored: false };
  const root = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const problems: string[] = [];
    const ss = reg.sections;
    for (let i = 0; i < ss.length; i++)
      for (let j = i + 1; j < ss.length; j++) {
        const a = ss[i];
        const b = ss[j];
        // a line of copy sits with a product shot; over a result or a run (which carries its own line) it overprints
        const lines = Number(a.kind === 'Line') + Number(b.kind === 'Line');
        if (lines === 2) continue;
        if (lines === 1 && (a.kind === 'Product' || b.kind === 'Product')) continue;
        const overlap = Math.min(a.to, b.to) - Math.max(a.from, b.from);
        if (overlap > 2) {
          const [first, second] = a.from <= b.from ? [a, b] : [b, a];
          problems.push(
            `${first.label} (on screen to frame ${first.to}) and ${second.label} (from frame ${second.from}) are on screen ` +
              `together for ${overlap} frames: let the first leave by frame ${second.from + 2}, or start the second later`,
          );
        }
      }
    for (const l of reg.lockups)
      if (!ss.some((x) => x.kind !== 'Line' && x.from <= l.at && x.to >= l.at))
        problems.push(`the end card floods at frame ${l.at}, when no section is on screen: start it while its \`from\` object is still there`);
    if (!product?.trim()) problems.push('give <Stage> the product\'s name: <Stage brand={BRAND} product="Name">');
    else if (!reg.lines.some((l) => l.at <= fps * 8 && l.text.toLowerCase().includes(product.trim().toLowerCase())))
      problems.push(
        `no line names ${product} in the first 8 seconds: after the problem, say what it is in one plain line that names ` +
          `it (\`${product} <does what>\`), over the product at work`,
      );
    // a launch film tells the whole story: a viewer who has never heard of the product leaves knowing what it is
    if (durationInFrames < fps * 40 || durationInFrames > fps * 75)
      problems.push(
        `the film runs ${(durationInFrames / fps).toFixed(0)} s: a launch film runs 40 to 75 s, long enough to show the ` +
          `problem, what the product is and who it is for, how it works, 4 to 6 features explained, the outcome and the offer`,
      );
    const roles = new Set(reg.lines.map((l) => l.role).filter(Boolean));
    const missing = (['problem', 'who', 'how', 'offer'] as Role[]).filter((r) => !roles.has(r));
    if (missing.length)
      problems.push(
        `the story leaves out ${missing.join(', ')}: ` +
          missing
            .map((r) =>
              r === 'problem'
                ? 'open on the problem the viewer has, in their words (a <Line> or <Run> with role="problem")'
                : r === 'who'
                  ? 'say who it is for (a line with role="who")'
                  : r === 'how'
                    ? 'show how it works in 3 steps (<Steps>)'
                    : 'end on the offer: the price or the free start, from the brand\'s own pricing (a line with role="offer")',
            )
            .join('; '),
      );
    const names = new Set(reg.features.map((x) => x.name.toLowerCase()));
    if (names.size < 4)
      problems.push(
        `the film names ${names.size} of the product's features: show 4 to 6, each with a <Feature> (its name, what it ` +
          `does for the viewer, and one line of how) over its own screen at work, so the viewer learns what the product does`,
      );
    // a feature's words arrive once the screen before it has gone: never over a screen still leaving
    for (const x of reg.features) {
      const arrive = x.at - LINE_IN;
      const prev = reg.sections.find((p) => (p.kind === 'Product' || p.kind === 'Result' || p.kind === 'Run') && p.from < arrive - 20 && p.to > arrive + 2 && p.to < x.until - fps);
      if (prev) {
        problems.push(
          `the feature "${x.name}" arrives at frame ${arrive} while ${prev.label} is still on screen until frame ${prev.to}: ` +
            `start it at frame ${prev.to + LINE_IN - 2} or later`,
        );
        break;
      }
    }
    for (const x of reg.features)
      if (x.until - x.at < fps * 3.5)
        problems.push(`the feature "${x.name}" is up for ${x.until - x.at} frames: hold each feature 3.5 seconds or more, so its two lines read`);
    // something happens at least every 2.5 seconds until the end card: a shot arrives or its camera moves, a line or
    // a feature arrives, or the product reacts (a click, a key, a tick)
    {
      const end = reg.lockups.length ? Math.min(...reg.lockups.map((l) => l.at)) : durationInFrames;
      const events = [
        0,
        ...reg.sections.filter((x) => x.kind !== 'Line').map((x) => x.from),
        ...reg.lines.map((l) => l.at),
        ...reg.cues.filter((c) => c.kind !== 'whoosh').map((c) => c.at),
        ...reg.moves,
        end,
      ]
        .filter((t) => t <= end)
        .sort((a, b) => a - b);
      for (let i = 1; i < events.length; i++)
        if (events[i] - events[i - 1] > fps * 2.5) {
          problems.push(
            `nothing happens from frame ${events[i - 1]} to ${events[i]} (${((events[i] - events[i - 1]) / fps).toFixed(1)} s): ` +
              `in every 2.5 seconds the product does something (a click, typing, the camera moving to the next part) or the ` +
              `film moves on; cut the hold or add the product's next step`,
          );
          break;
        }
    }
    if (!reg.scored) problems.push('the film has no <Score>: put <Score music={{ src: \'music/bed.mp3\', startFrom }} /> last inside <Stage>');
    // the blocks move only by their own camera: a film's own drift, roll or scale around a block resamples its text
    // every frame (soft, swimming text). The blocks already keep every hold alive.
    if (root.current)
      for (const el of Array.from(root.current.querySelectorAll<HTMLElement>('[data-block]'))) {
        for (let e = el.parentElement; e && e !== root.current; e = e.parentElement) {
          const t = getComputedStyle(e).transform;
          if (t && t !== 'none' && t !== 'matrix(1, 0, 0, 1, 0, 0)') {
            problems.push(
              `a transform wraps the ${el.dataset.block} at frame ${f} (${t.slice(0, 40)}): nothing may move, turn or scale a ` +
                `block but its own camera; remove the film's own wrapper (the stage already drifts every hold)`,
            );
            break;
          }
        }
        if (problems.length) break;
      }
    {
      const prob = reg.lines.filter((l) => l.role === 'problem');
      if (prob.length) {
        const from = Math.min(...prob.map((l) => l.at));
        const to = Math.max(...prob.map((l) => l.until ?? l.at));
        if (to - from < fps * 3.5)
          problems.push(
            `the problem is on screen for ${((to - from) / fps).toFixed(1)} s: give it 3.5 s or more (a run of what the viewer ` +
              `is up against, then the question it leaves them with), so the film opens on something they feel`,
          );
      }
    }
    const text = root.current?.innerText ?? '';
    const bad = text.match(PLACEHOLDER);
    if (bad) problems.push(`"${bad[0]}" is on screen at frame ${f}: real products never say it; write what the product really shows`);
    if (problems.length) throw new Error(`<Stage>: ${problems.slice(0, 4).join('; ')}.`);
  });
  return (
    <StageContext.Provider value={reg}>
      <div ref={root} data-stage="" style={{ position: 'absolute', inset: 0, background: brand.ground, overflow: 'hidden' }}>
        {children}
      </div>
    </StageContext.Provider>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// The line

export type LineCue = {
  /** Frame the line is fully in. */
  at: number;
  text: string;
  /** Frame it starts leaving; default: when the next cue starts arriving. */
  until?: number;
  /** The line's part in the story: 'problem', 'who' or 'offer' (see Role). */
  role?: Role;
};

/**
 * How a held shot moves: a slow hand-held drift (px), a push (scale a second) and a slight roll (degrees). Viewers read a
 * film that never sits still as alive; one that holds dead still between events reads as stalled.
 */
export const IDLE = { drift: 32, push: 0.006, roll: 0.22 };
// the up-and-down share of the drift on a product shot: it sits 18 px from the line above it, and never reaches it
const IDLE_Y = 0.5;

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
  const reg = React.useContext(StageContext);
  cues.forEach((c, k) => {
    const nx = cues[k + 1];
    const until = c.until ?? (nx ? nx.at - LINE_IN - LINE_GAP - LINE_OUT : 1e9);
    useSection('Line', c.at - LINE_IN + 3, until + LINE_OUT - 2, `the line "${c.text}"`);
    if (reg && !reg.lines.some((l) => l.at === c.at && l.text === c.text)) reg.lines.push({ at: c.at, text: c.text, role: c.role, until: c.until ?? (cues[k + 1] ? cues[k + 1].at - LINE_IN - LINE_GAP - LINE_OUT : undefined) });
  });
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
  // a centred line may stand alone on the ground: a slow push while it holds keeps the frame alive (a line beside the
  // product stays still; the product moves)
  const push = align === 'center' ? 1 + 0.03 * at(f, arrive + LINE_IN, 90, ease.linear) : 1;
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
        transform: `translateY(calc(-50% + ${rise}px)) scale(${fit * push})`,
        ...style,
      }}
    >
      {text}
    </div>
  );
};

/**
 * One of the product's features, named: a small numbered label (`02  Competitors`) and one line on what it does for the
 * viewer (`Finds the brands you compete with`), while the feature's own screen works under or beside it. `place="top"`
 * sits above a product on STAGE; `place="left"` sits beside a product on STAGE_RIGHT. Takes the line's place: no <Line>
 * cue overlaps it. Name 3 or more features in a film, each held 2 seconds or more, in the order a user meets them.
 */
export const Feature: React.FC<{
  brand: Brand;
  n: number;
  name: string;
  line: string;
  /** One line of how, plainer and smaller, arriving a second after the main line ("Hook, offer and call to action, counted"). */
  detail: string;
  at: number;
  until: number;
  place?: 'top' | 'left';
}> = ({ brand, n, name, line, detail, at: start, until, place = 'top' }) => {
  const f = useCurrentFrame();
  const reg = React.useContext(StageContext);
  useSection('Line', start - LINE_IN + 3, until + LINE_OUT - 2, `the feature "${name}"`);
  if (reg && !reg.features.some((x) => x.at === start && x.name === name)) reg.features.push({ n, name, at: start, until });
  if (reg && !reg.lines.some((l) => l.at === start && l.text === line)) reg.lines.push({ at: start, text: line });
  const big: React.CSSProperties = { fontFamily: brand.font, fontSize: place === 'left' ? 80 : 66, fontWeight: 560, letterSpacing: '-0.025em' };
  const measured = useTextWidth(line, big);
  const pIn = at(f, start - LINE_IN, LINE_IN + 3, ease.out);
  const pOut = f >= until ? at(f, until, LINE_OUT, ease.in) : 0;
  if (f < start - LINE_IN || pOut >= 1) return null;
  const chipIn = at(f, start - LINE_IN - 2, LINE_IN, ease.out);
  const dIn = at(f, start + 26, 12, ease.out);
  const rise = mix(pIn, 22, 0) - mix(pOut, 0, 14);
  const fit = place === 'top' && measured > 1560 ? Math.max(52 / 66, 1560 / measured) : 1;
  const chip = (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 14,
        padding: '8px 20px 8px 10px',
        borderRadius: 999,
        background: `color-mix(in srgb, ${brand.accent} 11%, white)`,
        color: brand.accent,
        fontFamily: brand.font,
        fontSize: 30,
        fontWeight: 600,
        opacity: chipIn * (1 - pOut),
        transform: `translateY(${mix(chipIn, 10, 0)}px)`,
      }}
    >
      <span style={{ background: brand.accent, color: '#fff', borderRadius: 999, padding: '2px 14px', fontVariantNumeric: 'tabular-nums' }}>
        {String(n).padStart(2, '0')}
      </span>
      {name}
    </div>
  );
  const words = (
    <div
      style={{
        ...big,
        color: brand.ink,
        lineHeight: 1.06,
        marginTop: place === 'left' ? 30 : 18,
        whiteSpace: place === 'top' ? 'nowrap' : 'normal',
        opacity: pIn * (1 - pOut),
        filter: `blur(${(1 - pIn) * 6 + pOut * 4}px)`,
        transform: `translateY(${rise}px) scale(${fit})`,
        transformOrigin: place === 'top' ? 'center top' : 'left top',
      }}
    >
      {line}
    </div>
  );
  const how = (
    <div
      style={{
        fontFamily: brand.font,
        fontSize: place === 'left' ? 40 : 36,
        fontWeight: 450,
        color: brand.ink,
        opacity: 0.66 * dIn * (1 - pOut),
        marginTop: place === 'left' ? 26 : 12,
        whiteSpace: place === 'top' ? 'nowrap' : 'normal',
        lineHeight: 1.2,
        transform: `translateY(${mix(dIn, 10, 0)}px)`,
      }}
    >
      {detail}
    </div>
  );
  return place === 'top' ? (
    <div style={{ position: 'absolute', left: 0, width: W, top: 34, textAlign: 'center' }}>
      {chip}
      {words}
      {how}
    </div>
  ) : (
    <div style={{ position: 'absolute', left: LEFT_LINE.x, width: LEFT_LINE.width, top: '50%', transform: 'translateY(-50%)' }}>
      {chip}
      {words}
      {how}
    </div>
  );
};

/**
 * How it works, in 3 (or 4) steps: numbered cards in a row, each lighting up in turn with a click, the arrow between
 * them drawing on. Short plain steps in the viewer's words ("Describe your brand", "Adlume finds your competitors and
 * their ads", "Write ads that stand apart"). Shown on its own between the opening and the features, 4 to 6 seconds.
 */
export const Steps: React.FC<{
  brand: Brand;
  title?: string;
  steps: string[];
  enter: number;
  leave: number;
  /** Frames between steps lighting up (default 24). */
  every?: number;
}> = ({ brand, title = 'How it works', steps, enter, leave, every = 24 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const reg = React.useContext(StageContext);
  useSection('Product', enter + 1, leave + 9, `the steps entering at frame ${enter}`);
  if (reg && !reg.lines.some((l) => l.at === enter && l.text === title)) reg.lines.push({ at: enter, text: title, role: 'how' });
  if (steps.length < 3 || steps.length > 4) throw new Error('<Steps> shows 3 or 4 steps');
  if (leave - enter < 120) throw new Error(`<Steps> is up for ${leave - enter} frames: hold it 4 seconds or more, so each step reads`);
  const first = enter + 14;
  steps.forEach((_, i) => pushCue(reg, first + i * every, 'click', 0.8));
  const pIn = at(f, enter, 14, ease.out);
  const pOut = f >= leave ? at(f, leave, 10, ease.in) : 0;
  if (f < enter - 1 || pOut >= 1) return null;
  const idle = live(f, { fps, drift: IDLE.drift, push: IDLE.push, start: enter, roll: IDLE.roll, seed: 7 });
  const n = steps.length;
  const gap = 56;
  const cw = (W - 2 * 150 - (n - 1) * gap) / n;
  return (
    <AbsoluteFill
      data-block="steps"
      style={{
        opacity: pIn * (1 - pOut),
        // a slow drift and push while the steps hold, so the shot is never dead still between clicks
        transform: `translate(${idle.x}px, ${idle.y + mix(pIn, 30, 0) - mix(pOut, 0, 60)}px) scale(${idle.scale}) rotate(${idle.rotate}deg)`,
      }}
    >
      <div style={{ position: 'absolute', top: 190, width: W, textAlign: 'center', fontFamily: brand.font, fontSize: 72, fontWeight: 560, letterSpacing: '-0.025em', color: brand.ink }}>
        {title}
      </div>
      {steps.map((text, i) => {
        const on = at(f, first + i * every, 10, ease.out);
        const x = 150 + i * (cw + gap);
        return (
          <React.Fragment key={i}>
            <div
              style={{
                position: 'absolute',
                left: x,
                top: 380,
                width: cw,
                height: 400,
                boxSizing: 'border-box',
                padding: 44,
                borderRadius: 32,
                background: '#fff',
                boxShadow: softShadow(on > 0.5 ? 5 : 3, brand.ground),
                outline: `3px solid color-mix(in srgb, ${brand.accent} ${Math.round(on * 100)}%, transparent)`,
                transform: `translateY(${mix(on, 16, 0)}px) scale(${mix(on, 0.97, 1)})`,
                opacity: mix(on, 0.5, 1),
                fontFamily: brand.font,
                color: brand.ink,
              }}
            >
              <div
                style={{
                  width: 76,
                  height: 76,
                  borderRadius: 999,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 38,
                  fontWeight: 650,
                  color: on > 0.5 ? '#fff' : brand.accent,
                  background: on > 0.5 ? brand.accent : `color-mix(in srgb, ${brand.accent} 12%, white)`,
                }}
              >
                {i + 1}
              </div>
              <div style={{ fontSize: 50, fontWeight: 560, lineHeight: 1.12, letterSpacing: '-0.02em', marginTop: 40 }}>{text}</div>
            </div>
            {i < n - 1 && (
              <div
                style={{
                  position: 'absolute',
                  left: x + cw + 8,
                  top: 572,
                  width: (gap - 16) * at(f, first + i * every + 8, 10, ease.out),
                  height: 4,
                  borderRadius: 2,
                  background: brand.accent,
                }}
              />
            )}
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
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
  /** Camera half-life in frames: 5 snappy, 8 default, 12 slow; held to 4-14 (a slower camera never lands, and the shot
   *  is a drift between two framings instead of a framing). */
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
const rgba = (c: string): [number, number, number, number] => {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return [255, 255, 255, 1];
  const v = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
};
const luminance = ([r, g, b]: number[]) => {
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
  const L1 = luminance(seen);
  const L2 = luminance(back);
  return { ratio: (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05), opacity };
};

/**
 * What the viewer actually sees of a held product shot, measured on screen (so a transform the film adds around the
 * stage counts too): the card inside the frame, filled with content, and its text at 30 px or more.
 */
const checkShot = (card: HTMLElement, body: HTMLElement, held: boolean): string[] => {
  const out: string[] = [];
  // measured against the film's own frame (the <Stage> root), wherever the renderer places it on the page
  const frame = (card.closest('[data-stage]') as HTMLElement | null)?.getBoundingClientRect();
  const ox = frame?.left ?? 0;
  const oy = frame?.top ?? 0;
  const raw = card.getBoundingClientRect();
  const c = new DOMRect(raw.left - ox, raw.top - oy, raw.width, raw.height);
  const m = 4;
  if (c.left < -m || c.top < -m || c.right > W + m || c.bottom > H + m)
    out.push(
      `the product card runs off the frame (it sits at ${Math.round(c.left)},${Math.round(c.top)} to ${Math.round(c.right)},${Math.round(c.bottom)} ` +
        `on a ${W} x ${H} frame): nothing may scale or move a <Product> but its own camera; remove the film's own transform around it`,
    );
  // what the card holds: the box around its visible text and pictures
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  let smallest = Infinity;
  let smallLabel = '';
  const take = (y: DOMRect) => {
    const x = new DOMRect(y.left - ox, y.top - oy, y.width, y.height);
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
    const rr = new DOMRect(r0.left - ox, r0.top - oy, r0.width, r0.height);
    if (rr.width < 1 || rr.bottom < c.top || rr.top > c.bottom || rr.right < c.left || rr.left > c.right) continue;
    take(r0);
    // the size the viewer reads: the font size times every scale on the way to the screen
    const k = el.getBoundingClientRect().width / Math.max(1, el.offsetWidth);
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
    if (r.width < 16 || r.height < 16 || (r.width > bw.width * 0.9 && r.height > bw.height * 0.9)) continue;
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
    // held: the content fills most of the card; moving between regions the card may be roomier, never mostly empty
    if (held ? fw * fh < 0.3 || fw < 0.4 || fh < 0.35 : fw * fh < 0.15)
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
    // ...and fill it: a thin strip or a small card in an empty frame is the slideshow look
    const sw = (k.box.w + 2 * PAD) * z;
    const sh = (k.box.h + 2 * PAD) * z;
    if (sw < stage.w * 0.6 || sh < stage.h * 0.45) {
      throw new Error(
        `<Product> focus at frame ${k.at}: a ${k.box.w} x ${k.box.h} region fills only ${Math.round(sw)} x ${Math.round(sh)} px ` +
          `of the ${stage.w} x ${stage.h} stage. Frame a region of at least ${Math.ceil((stage.w * 0.6) / z - 2 * PAD)} x ` +
          `${Math.ceil((stage.h * 0.45) / z - 2 * PAD)} px (a whole card, a list with its header), or build the component larger.`,
      );
    }
    if ((k.box.w + 2 * PAD) * z > stage.w * 1.02 || (k.box.h + 2 * PAD) * z > stage.h * 1.02) {
      throw new Error(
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
  // arrive: up from below, sharp and opaque within 6 frames; leave: an accelerating lift that ends at speed, gone in 10
  // frames, opaque until its last 4. No long cross-fade: two sections never ghost through each other.
  const pIn = at(f, enter, 16, ease.out);
  const seen = at(f, enter, 6, ease.out);
  const pOut = f >= leave ? at(f, leave, 10, ease.in) : 0;
  // gone 7 frames after it starts leaving: the next shot never fades in over it
  const gone = f >= leave + 3 ? at(f, leave + 3, 4, ease.linear) : 0;
  const body = React.useRef<HTMLDivElement>(null);
  const card = React.useRef<HTMLDivElement>(null);
  // the first 24 frames after a move starts are travel, however steady the panel spanning both framings looks
  const travelling = active > 0 && f - keys[active].at < 24;
  const settled = heldNow && !travelling && pIn >= 1 && pOut === 0;
  // the region on screen now (the focus box while landing, the view between boxes while drifting)
  const shown = { x: Math.round(vx), y: Math.round(vy), w: Math.round(vw), h: Math.round(vh) };
  // visible (more than a faint trace) from one frame after it enters to the frame before it is gone
  useSection('Product', enter + 1, Number.isFinite(leave) ? leave + 7 : 1e9, `the product shot entering at frame ${enter}`);
  {
    const r = React.useContext(StageContext);
    if (r) for (let i = 1; i < focus.length; i++) if (!r.moves.includes(focus[i].at)) r.moves.push(focus[i].at);
  }
  if (Number.isFinite(leave)) useCue(leave + 2, 'whoosh', 0.8);
  React.useLayoutEffect(() => {
    const root = body.current;
    if (!root) return;
    const problems = checkText(root, minText, settled ? { x: shown.x - PAD, y: shown.y - PAD, w: shown.w + 2 * PAD, h: shown.h + 2 * PAD } : null, surface);
    if (pIn >= 1 && pOut === 0 && card.current) problems.push(...checkShot(card.current, root, settled));
    if (problems.length) {
      throw new Error(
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
  if (f < enter - 1 || pOut >= 1) return <div style={{ display: 'none' }}>{children}</div>;
  const arriveZoom = logMix(pIn, 0.94, 1) * logMix(pOut, 1, 1.05);
  // a slow push and drift on top of the camera, so a held shot is never dead still
  const idle = live(f, { fps, drift: IDLE.drift, push: IDLE.push, start: enter, roll: IDLE.roll, seed: w + h });
  const sx = stage.x + stage.w / 2;
  const sy = stage.y + stage.h / 2;
  // Tilt and turn only while the camera travels, arrives or leaves; a held shot is flat, because a panel turned in 3D is
  // drawn flat and then warped, and its text goes soft (measured: about 30% softer edges than the same panel held flat).
  const moving = heldNow ? Math.max(1 - pIn, pOut) : 1;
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
    <AbsoluteFill data-block="product shot" style={{ opacity: seen * (1 - gone) }}>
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
              `translate(${sx - cx + idle.x}px, ${sy - cy + idle.y * IDLE_Y + mix(pIn, 60, 0) - mix(pOut, 0, 160)}px) ` +
              (turned ? `rotateX(${tiltNow}deg) rotateY(${turnNow}deg) ` : '') +
              `scale(${zoom * arriveZoom * idle.scale}) rotate(${idle.rotate}deg)`,
            filter: seen < 1 || pOut > 0 ? `blur(${(1 - seen) * 8 + pOut * 10}px)` : undefined,
          }}
        >
          {/* the card under the region: its shadow is the product's weight on the ground */}
          <div
            ref={card}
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

// ---------------------------------------------------------------------------------------------------------------------
// The real screen

export type ScreenFocus = {
  /** Frame the camera starts moving here. */
  at: number;
  /** The region of the capture to frame, in the capture's own px (a 2x capture: 2880 x 1800 for a 1440 x 900 page). */
  box: Box;
  /** Camera half-life in frames, 4-14 (default 9). */
  speed?: number;
  /** This move is the page scrolling (down or up the screen): it gets scroll notches. */
  scroll?: boolean;
};

// ------------------------------------------------------------------------------- text cut by a card's edge
// A capture is a picture, so the words in it are found in its own pixels: a card edge cuts a line of text (or a
// control) when strokes darker or lighter than the ground lie on both sides of the edge, over a text-high run.

type Lum = { w: number; h: number; px: Uint8Array };
type Crop = { L: number; T: number; R: number; B: number };

const lumCache = new Map<string, Promise<Lum>>();
const loadLum = (src: string) => {
  let p = lumCache.get(src);
  if (!p) {
    p = new Promise<Lum>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const g = c.getContext('2d', { willReadFrequently: true });
        if (!g) return reject(new Error(`<Screen> cannot read ${src}`));
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const px = new Uint8Array(c.width * c.height);
        for (let i = 0, j = 0; j < px.length; i += 4, j++) px[j] = (d[i] * 54 + d[i + 1] * 183 + d[i + 2] * 19) >> 8;
        resolve({ w: c.width, h: c.height, px });
      };
      img.onerror = () => reject(new Error(`<Screen> cannot load ${src}`));
      img.src = staticFile(src);
    });
    lumCache.set(src, p);
  }
  return p;
};

/** The capture's grey levels, loaded once per file; the render waits for them. */
const useLum = (src: string) => {
  const [state, setState] = React.useState<{ lum?: Lum; err?: Error }>({});
  const [handle] = React.useState(() => delayRender(`capture ${src}`));
  React.useEffect(() => {
    loadLum(src).then(
      (lum) => setState({ lum }),
      (err) => setState({ err }),
    );
  }, [src]);
  React.useEffect(() => {
    if (state.lum || state.err) continueRender(handle);
  }, [state, handle]);
  if (state.err) throw state.err;
  return state.lum;
};

/** The first line of text (or control) that one of the crop's edges slices, as a sentence; null when none does. */
const textCut = (lum: Lum, c: Crop, textPx: number, m: number): string | null => {
  const { w, h, px } = lum;
  const BAND = 5;
  const INK = 70;
  const maxH = textPx * 3.5;
  const r = (v: number) => Math.round(v);
  const edges = [
    { name: 'left', at: Math.round(c.L), n0: c.T, n1: c.B, horiz: false, out: -1 },
    { name: 'right', at: Math.round(c.R), n0: c.T, n1: c.B, horiz: false, out: 1 },
    { name: 'top', at: Math.round(c.T), n0: c.L, n1: c.R, horiz: true, out: -1 },
    { name: 'bottom', at: Math.round(c.B), n0: c.L, n1: c.R, horiz: true, out: 1 },
  ];
  for (const e of edges) {
    const lim = e.horiz ? h : w;
    const outFirst = e.out < 0 ? e.at - 1 : e.at;
    const inFirst = e.out < 0 ? e.at : e.at - 1;
    if (outFirst < 0 || outFirst >= lim || outFirst + e.out * (BAND - 1) < 0 || outFirst + e.out * (BAND - 1) >= lim) continue;
    const n0 = Math.max(0, Math.floor(e.n0));
    const n1 = Math.min(e.horiz ? w : h, Math.ceil(e.n1));
    const get = (u: number, p: number) => (e.horiz ? px[p * w + u] : px[u * w + p]);
    const span = n1 - n0;
    if (span <= 0) continue;
    // the ground: the most common grey across the edge, per 64 px along it (and its exact value, for flatness)
    const ground = new Uint8Array(span);
    const exact = new Uint8Array(span);
    for (let s = 0; s < span; s += 64) {
      const hist = new Uint32Array(32);
      const fine = new Uint32Array(256);
      const end = Math.min(span, s + 64);
      for (let i = s; i < end; i++)
        for (let k = 0; k < BAND; k++) {
          const a = get(n0 + i, outFirst + e.out * k);
          const b = get(n0 + i, inFirst - e.out * k);
          hist[a >> 3]++;
          hist[b >> 3]++;
          fine[a]++;
          fine[b]++;
        }
      let best = 0;
      for (let b = 1; b < 32; b++) if (hist[b] > hist[best]) best = b;
      let top = 0;
      for (let b = 1; b < 256; b++) if (fine[b] > fine[top]) top = b;
      for (let i = s; i < end; i++) {
        ground[i] = best * 8 + 4;
        exact[i] = top;
      }
    }
    const ink = (u: number, p: number) => p >= 0 && p < lim && Math.abs(get(u, p) - ground[u - n0]) > INK;
    const cross = new Uint8Array(span);
    for (let i = 0; i < span; i++) {
      let a = false;
      let b = false;
      for (let k = 0; k < BAND && !(a && b); k++) {
        a = a || ink(n0 + i, outFirst + e.out * k);
        b = b || ink(n0 + i, inFirst - e.out * k);
      }
      cross[i] = a && b ? 1 : 0;
    }
    // runs of crossing along the edge; a text line is a short run across a side edge, or a long sparse one across
    // the top or bottom edge
    const join = e.horiz ? Math.round(textPx * 0.9) : 2;
    let i = 0;
    while (i < span) {
      if (!cross[i]) {
        i++;
        continue;
      }
      let j = i;
      let hits = 0;
      let last = i;
      while (j < span && j - last <= join) {
        if (cross[j]) {
          hits++;
          last = j;
        }
        j++;
      }
      const u0 = n0 + i;
      const u1 = n0 + last;
      i = last + 1;
      const len = u1 - u0 + 1;
      if (e.horiz ? len < textPx * 1.5 || hits / len < 0.12 : len < textPx * 0.45 || len > maxH) continue;
      // text sits on a flat ground, one exact grey (a page is painted flat); a photo (an ad's picture, a product
      // shot) has no such ground: skip crossings where little of the strip around them is exactly the ground
      {
        const pad = Math.round(textPx);
        let n = 0;
        let flat = 0;
        for (let u = Math.max(n0, u0 - pad); u <= Math.min(n1 - 1, u1 + pad); u++)
          for (let k = 0; k < BAND; k++)
            for (const p of [outFirst + e.out * k, inFirst - e.out * k]) {
              n++;
              if (Math.abs(get(u, p) - exact[u - n0]) <= 2) flat++;
            }
        if (n && flat / n < 0.4) continue;
      }
      // how far the line reaches on each side of the edge: a position holds ink when a pixel differs from that
      // position's own ground (the commonest grey across the line), so panels of another colour don't count
      const lineInk = (p: number) => {
        if (p < 0 || p >= lim) return false;
        const hist = new Uint16Array(32);
        for (let u = u0; u <= u1; u++) hist[get(u, p) >> 3]++;
        let best = 0;
        for (let b = 1; b < 32; b++) if (hist[b] > hist[best]) best = b;
        const g = best * 8 + 4;
        for (let u = u0; u <= u1; u++) if (Math.abs(get(u, p) - g) > INK) return true;
        return false;
      };
      const reach = (first: number, dir: number, gapN: number, maxK: number) => {
        let lastK = 0;
        for (let k = 0, miss = 0; k < maxK && miss < gapN; k++) {
          if (lineInk(first + dir * k)) {
            lastK = k;
            miss = 0;
          } else miss++;
        }
        return lastK;
      };
      const gapN = e.horiz ? Math.max(3, Math.round(textPx * 0.25)) : Math.round(textPx * 1.2);
      const kOut = reach(outFirst, e.out, gapN, e.horiz ? maxH : w);
      const kIn = reach(inFirst, -e.out, gapN, e.horiz ? maxH : c.R - c.L);
      if (e.horiz && kOut + kIn + 2 > maxH) continue; // a picture or a panel, taller than a line of text
      const outer = outFirst + e.out * kOut;
      const inner = inFirst - e.out * kIn;
      const where = e.horiz ? `x ${u0}–${u1}` : `y ${u0}–${u1}`;
      const axis = e.horiz ? 'y' : 'x';
      const side = { left: 'x', right: 'x + w', top: 'y', bottom: 'y + h' }[e.name];
      const whole = e.out < 0 ? `${side} ≤ ${r(outer - 8 + m)}` : `${side} ≥ ${r(outer + 8 - m)}`;
      const none = e.out < 0 ? `${side} ≥ ${r(inner + 8 + m)}` : `${side} ≤ ${r(inner - 8 - m)}`;
      return (
        `the card's ${e.name} edge (${axis} ${r(e.at)}) cuts a line of text or a control at ${where} (it runs from ` +
        `${axis} ${r(Math.min(outer, inner))} to ${r(Math.max(outer, inner))}): set the focus box's ${whole} to show it whole, ` +
        `or ${none} to leave it out`
      );
    }
  }
  return null;
};

/**
 * The product's own screen, exactly as it looks: a 2x capture (`src` in public/, `w` x `h` its pixel size) on a lit card,
 * with the camera moving between regions of it. The first focus may show the whole screen (the viewer sees the real
 * product: its logo, its navigation, its data); every later focus is a close-up where its text reads.
 *
 * Sharpness is kept by construction: the capture is never shown larger than its own pixels (1.15x at most), so a
 * close-up frames at least 1/1.15 of the stage in capture px. Readable text: `textPx` is the capture's body text height
 * in its own px (26 for a 2x capture of a 13 px page); a held close-up shows it at 28 px or more on screen. `children`
 * are overlays in capture px (a highlight, a cursor, a pinned note), drawn sharp over the picture.
 */
export const Screen: React.FC<{
  src: string;
  w: number;
  h: number;
  focus: ScreenFocus[];
  enter: number;
  leave?: number;
  stage?: Box;
  textPx?: number;
  ground: string;
  radius?: number;
  children?: React.ReactNode;
}> = ({ src, w, h, focus, enter, leave = Infinity, stage = STAGE, textPx = 26, ground, radius = 22, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (!focus.length) throw new Error('<Screen> needs at least one focus box');
  const MAX = 1.15;
  const keys = focus.map((k, i) => {
    const fit = Math.min((stage.w - 36) / k.box.w, (stage.h - 36) / k.box.h);
    const z = Math.min(fit, MAX);
    const onScreenText = textPx * z;
    // the region fills the stage: at least 60% of its width and 45% of its height on screen; every readable view (a
    // close-up, the first view included unless it is the whole-screen glimpse) covers 70% of the stage's area: a
    // region of the stage's own wide shape, never a narrow box on a wide empty ground
    const glimpse = i === 0 && onScreenText < 27.5;
    const cover = (k.box.w * z * k.box.h * z) / (stage.w * stage.h);
    if (k.box.w * z < stage.w * 0.6 || k.box.h * z < stage.h * 0.45 || (!glimpse && cover < 0.7)) {
      const tw = Math.round((stage.w - 36) / MAX);
      const th = Math.round((stage.h - 36) / MAX);
      throw new Error(
        `<Screen> ${src} focus at frame ${k.at}: a ${k.box.w} x ${k.box.h} region shows at ${Math.round(k.box.w * z)} x ` +
          `${Math.round(k.box.h * z)} px, ${Math.round(cover * 100)}% of the ${stage.w} x ${stage.h} stage (a readable view fills 70% of it; ` +
          `the capture is shown at ${MAX}x at most, to stay sharp). Frame a region of the stage's shape, about ${tw} x ${th} ` +
          `capture px (widen the box around the same content), or use a sharper (larger) capture, or rebuild this part as a <Product>.`,
      );
    }
    if (i > 0 && onScreenText < 27.5) {
      throw new Error(
        `<Screen> ${src} focus at frame ${k.at}: its ${textPx} px text shows at ${onScreenText.toFixed(0)} px. A close-up shows ` +
          `text at 28 px or more: frame a region of at most ${Math.floor(stage.w / (28 / textPx))} x ${Math.floor(stage.h / (28 / textPx))} ` +
          `capture px (only the first focus may show the whole screen).`,
      );
    }
    return { at: k.at, z, box: k.box, hl: clamp(k.speed ?? 9, 4, 14) };
  });
  if (keys[0].z * textPx < 27.5 && (keys.length < 2 || keys[1].at - Math.max(enter, 0) > 45))
    throw new Error(
      `<Screen> ${src}: the whole-screen view holds ${keys.length < 2 ? 'to the end of the shot' : `${keys[1].at - Math.max(enter, 0)} frames`}; ` +
        `its text is too small to read, so it is a glimpse: move to a close-up within 45 frames (1.5 s) of the shot's start.`,
    );
  // every held view frames whole lines: no card edge slices a word or a control (read from the capture's pixels)
  const lum = useLum(src);
  const cut = React.useMemo(() => {
    if (!lum) return null;
    if (lum.w !== w || lum.h !== h) return `<Screen> ${src} is ${lum.w} x ${lum.h} px: set w={${lum.w}} h={${lum.h}}, its own size.`;
    for (const k of keys) {
      const m = 18 / k.z;
      const crop = {
        L: Math.max(0, k.box.x - m),
        T: Math.max(0, k.box.y - m),
        R: Math.min(w, k.box.x + k.box.w + m),
        B: Math.min(h, k.box.y + k.box.h + m),
      };
      const why = textCut(lum, crop, textPx, m);
      if (why) return `<Screen> ${src} focus at frame ${k.at} (box ${k.box.x},${k.box.y} ${k.box.w} x ${k.box.h}): ${why}.`;
    }
    return null;
    // the focus boxes are fixed for the film: checked once, when the capture has loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lum]);
  if (cut) throw new Error(cut);
  useSection('Product', enter + 1, Number.isFinite(leave) ? leave + 7 : 1e9, `the screen ${src} entering at frame ${enter}`);
  if (Number.isFinite(leave)) useCue(leave + 2, 'whoosh', 0.8);
  // a camera move that travels down the screen sounds like scrolling: a notch every 3 frames while it moves
  const reg0 = React.useContext(StageContext);
  if (reg0) for (let i = 1; i < keys.length; i++) if (!reg0.moves.includes(keys[i].at)) reg0.moves.push(keys[i].at);
  for (let i = 1; i < keys.length; i++)
    if (focus[i].scroll)
      for (let t = 2; t < 24; t += 3) pushCue(reg0, keys[i].at + t, 'scroll', 1 - t / 30);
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
  const pIn = at(f, enter, 16, ease.out);
  const seen = at(f, enter, 6, ease.out);
  const pOut = f >= leave ? at(f, leave, 10, ease.in) : 0;
  // gone 7 frames after it starts leaving: the next shot never fades in over it
  const gone = f >= leave + 3 ? at(f, leave + 3, 4, ease.linear) : 0;
  // off screen: the children stay mounted (hidden) so the sounds they place stay in the score on every frame
  if (f < enter - 1 || pOut >= 1) return <div style={{ display: 'none' }}>{children}</div>;
  const idle = live(f, { fps, drift: IDLE.drift, push: IDLE.push, start: enter, roll: IDLE.roll, seed: w });
  const sx = stage.x + stage.w / 2;
  const sy = stage.y + stage.h / 2;
  const vx = bx + bw / 2;
  const vy = by + bh / 2;
  const m = 18 / zoom; // the card's margin around the region: 18 px on screen
  const L = Math.max(0, bx - m);
  const T = Math.max(0, by - m);
  const R = Math.min(w, bx + bw + m);
  const B = Math.min(h, by + bh + m);
  const s = zoom * logMix(pIn, 0.96, 1) * idle.scale;
  return (
    <AbsoluteFill data-block={`screen ${src}`} style={{ opacity: seen * (1 - gone) }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: w,
          height: h,
          transformOrigin: `${vx}px ${vy}px`,
          transform: `translate(${sx - vx + idle.x}px, ${sy - vy + idle.y * IDLE_Y + mix(pIn, 50, 0) - mix(pOut, 0, 160)}px) scale(${s}) rotate(${idle.rotate}deg)`,
          filter: seen < 1 || pOut > 0 ? `blur(${(1 - seen) * 8 + pOut * 10}px)` : undefined,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: L,
            top: T,
            width: R - L,
            height: B - T,
            borderRadius: radius / zoom,
            background: '#fff',
            boxShadow: softShadow(5, ground),
          }}
        />
        <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, clipPath: `inset(${T}px ${w - R}px ${h - B}px ${L}px round ${radius / zoom}px)` }}>
          <Img src={staticFile(src)} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} />
          {children}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** A highlight ring drawn over a region of a <Screen> (capture px), arriving at `start`: what the viewer should look at. */
export const Ring: React.FC<{ box: Box; start: number; color: string; end?: number }> = ({ box, start, color, end = Infinity }) => {
  const f = useCurrentFrame();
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
// The result, big

/**
 * The output the viewer came for, filling the frame: `main` at 120 px or more, one or two lines, saying the finding in
 * words with its number inside ("A shared opening across 7 ads"), never a bare count; an optional `sub` line. Pass `from` (the screen box of the row or tag it came from; `onScreen` gives it) and the card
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
  /** The film's one big reveal (default): a riser builds into a low hit as it lands. Other results get a soft pop. */
  reveal?: boolean;
}> = ({ brand, main, sub, enter, leave = Infinity, size = 200, surface = '#FFFFFF', inkOnSurface = '#0E1116', from, highlight, reveal = true }) => {
  const f = useCurrentFrame();
  if (size < 120) throw new Error(`<Result> main text is ${size} px: set it 120 px or more (default 200; two lines at most), the film's biggest words`);
  if (typeof main === 'string' && /^\s*[\d.,]+[%x]?\s+(of|out of|in)\s+[\d.,]+\s+\w+\s*$/i.test(main))
    throw new Error(
      `<Result> "${main}" is a count without its meaning: say the finding in words, with the number inside it ` +
        `("A shared opening across 7 ads"), and put the count in \`sub\` ("Topo Athletic: 7 of 20 ads")`,
    );
  useSection('Result', enter + 1, Number.isFinite(leave) ? leave + 7 : 1e9, `the result entering at frame ${enter}`);
  // the reveal: a build into one low hit as the result lands
  if (reveal) {
    useCue(enter + 4, 'riser');
    useCue(enter + 4, 'impact');
  } else useCue(enter + 4, 'pop', 1.4);
  const p = at(f, enter, 22, ease.soft);
  // it leaves in 8 frames, lifting away at speed: no slow fade for the next shot to show through
  const q = f >= leave ? at(f, leave, 8, ease.in) : 0;
  if (f < enter - 1 || q >= 1) return null;
  const dx = from ? from.x + from.w / 2 - W / 2 : 0;
  const dy = from ? from.y + from.h / 2 - H / 2 : 30;
  const s0 = from ? Math.max(0.15, Math.min(1, from.h / 330)) : 0.55;
  const push = 1 + 0.03 * at(f, enter + 22, 90, ease.out);
  return (
    <AbsoluteFill data-block="result" style={{ justifyContent: 'center', alignItems: 'center', opacity: Math.min(1, p * 2.2) * (1 - q * q) }}>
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
          transform: `translate(${mix(p, dx, 0)}px, ${mix(p, dy, 0) - mix(q, 0, 220)}px) scale(${logMix(p, s0, 1) * push})`,
        }}
      >
        <div style={{ fontSize: size, fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1.05 }}>
          <span style={{ background: highlight, borderRadius: 18, padding: highlight ? '0 0.18em' : undefined }}>{main}</span>
        </div>
        {sub && <div style={{ fontSize: 52, fontWeight: 500, marginTop: 30, opacity: 0.62 }}>{sub}</div>}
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
  /** The line's part in the story ('problem' for an opening run of what the viewer is up against). */
  role?: Role;
}> = ({ brand, line, items, enter, leave, every = 8, itemW = 760, itemH = 260, role }) => {
  const f = useCurrentFrame();
  useSection('Run', enter, leave + 6, `the run entering at frame ${enter}`);
  {
    const r = React.useContext(StageContext);
    if (r && !r.lines.some((l) => l.at === enter && l.text === line)) r.lines.push({ at: enter, text: line, role, until: leave });
  }
  // each tile entering the frame: a light tick
  {
    const reg1 = React.useContext(StageContext);
    for (let i = 0; i < items.length; i++) {
      const lane = i % 2;
      const k = Math.floor(i / 2);
      const speed = lane ? 32 : 26;
      const tEnter = (k * (itemW + 56) + lane * every * speed) / speed; // frames after `enter - 18` the tile's edge enters
      const fr = Math.round(enter - 18 + tEnter);
      if (fr >= enter && fr < leave) pushCue(reg1, fr, 'tick', 0.6);
    }
  }
  // the run is full to its end: the last tile of each lane is still crossing the frame when the run leaves
  for (const lane of [0, 1]) {
    const n = Math.ceil((items.length - lane) / 2);
    if (n <= 0) continue;
    const speed = lane ? 32 : 26;
    const t = leave - enter + 18;
    const lastX = W + 40 + (n - 1) * (itemW + 56) + lane * every * speed - t * speed;
    if (lastX < W * 0.35) {
      const perSecond = (30 * speed) / (itemW + 56);
      const need = Math.ceil((W * 0.35 - lastX) / (itemW + 56));
      throw new Error(
        `<Run> entering at frame ${enter}: its ${lane ? 'lower' : 'upper'} lane runs out of tiles ${Math.round((W * 0.35 - lastX) / speed)} ` +
          `frames before it leaves, leaving an empty frame. Add ${need * 2} more real items (a lane passes about ` +
          `${perSecond.toFixed(1)} tiles a second), or make the run shorter.`,
      );
    }
  }
  if (f < enter - 1 || f > leave + 8) return null;
  // the tiles are already moving on the first frame; the line lands 6 frames later; both clear in 6 frames at the end
  const out = f >= leave ? at(f, leave, 6, ease.in) : 0;
  const lineIn = at(f, enter + 6, 9, ease.out);
  return (
    <AbsoluteFill
      style={{
        opacity: 1 - out,
        // tiles slide in and out of soft frame edges, never a word cut by the frame
        maskImage: 'linear-gradient(to right, transparent 0px, black 90px, black 1830px, transparent 1920px)',
        WebkitMaskImage: 'linear-gradient(to right, transparent 0px, black 90px, black 1830px, transparent 1920px)',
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
  const reg = React.useContext(StageContext);
  if (!reg) throw new Error('<Lockup> must be inside <Stage>: make <Stage brand={BRAND}> the root of Film.tsx');
  if (!reg.lockups.some((l) => l.at === start)) reg.lockups.push({ at: start });
  pushCue(reg, start + 2, 'whoosh', 0.9);
  pushCue(reg, start + Math.round(fps * 0.5), 'impact', 0.7);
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
  // the end card holds for seconds: a slow push keeps it alive (the flood reaches past the frame, so it stays covered)
  const hold = 1 + 0.025 * at(f, start + Math.round(fps * 1.2), Math.round(fps * 5), ease.linear);
  return (
    <AbsoluteFill data-block="end card" style={{ transform: `scale(${hold})` }}>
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

// ---------------------------------------------------------------------------------------------------------------------
// Interaction: the product being used, each action with its own sound

export type CursorStep = {
  /** Frame the cursor arrives here (it travels from the previous step and rests). */
  at: number;
  x: number;
  y: number;
  /** Click on arrival: the press lands `at + 8` frames, after a short rest, and the click sound with it. */
  click?: boolean;
};

/**
 * A cursor using the product, inside a <Screen> or <Product> (its x, y are the component's or capture's own px). It
 * travels on a slight arc with an eased arrival, rests, and on a click dips 15 % and comes back while a ring spreads
 * from its tip; the click sound lands on the press. Make the product react 3-5 frames after the press (`useStep(at + 12)`).
 * `size` is its height in the component's px (the camera's zoom scales it: about 40 px on screen).
 */
export const Cursor: React.FC<{ path: CursorStep[]; size?: number; color?: string; from?: number; to?: number }> = ({ path, size = 44, color = '#0E1116', from, to }) => {
  const f = useCurrentFrame();
  const reg = React.useContext(StageContext);
  if (path.length < 2 || path[1].at - path[0].at < 10)
    throw new Error(
      `<Cursor> at frame ${path[0]?.at}: a cursor travels to the control it uses: give it a start point and then the control, ` +
        `10 frames or more apart (it never pops in on the button)`,
    );
  for (const p of path)
    if (p.click) {
      pushCue(reg, p.at + 8, 'click');
      if (reg) reg.clicks++;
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
  const shown = Number.isInteger(to) && Number.isInteger(from) ? Math.round(v) : Math.round(v * 10) / 10;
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
 * fades out at the end. It stops the render when the sound breaks the house rules: more than one reveal, more than
 * 8 sounds in any second (keys excepted), or a film whose product is never used (no <Cursor> click and no <Type>).
 */
export const Score: React.FC<{ sounds?: Sounds; music?: { src: string; startFrom?: number; volume?: number } }> = ({ sounds = UI_SOUNDS, music }) => {
  const reg = React.useContext(StageContext);
  const { fps, durationInFrames } = useVideoConfig();
  if (!reg) throw new Error('<Score> must be inside <Stage>, as its last child');
  reg.scored = true;
  // ticks are texture: when several blocks tick together (counters climbing side by side, rows arriving), keep one
  // in any 3 frames, so they read as one quick run instead of a buzz
  const sorted = [...reg.cues].sort((a, b) => a.at - b.at || a.seq - b.seq);
  let lastTick = -1e9;
  const cues = sorted.filter((c) => {
    if (c.kind !== 'tick') return true;
    if (c.at - lastTick < 3) return false;
    lastTick = c.at;
    return true;
  });
  const problems: string[] = [];
  if (cues.filter((c) => c.kind === 'riser').length > 1) problems.push('more than one reveal: keep `reveal` on the one result the film builds to');
  if (!cues.some((c) => c.kind === 'click' || c.kind === 'key'))
    problems.push('no one uses the product: show a <Cursor> clicking or <Type> typing in at least one product shot');
  for (const c of cues) {
    if (c.kind === 'key' || c.kind === 'tick' || c.kind === 'scroll') continue;
    const near = cues.filter((d) => d.kind !== 'key' && d.kind !== 'tick' && d.kind !== 'scroll' && d.at >= c.at && d.at < c.at + fps);
    if (near.length > 8) {
      problems.push(`${near.length} sounds in the second from frame ${c.at}: keep to the actions that change something`);
      break;
    }
  }
  if (problems.length) throw new Error(`<Score>: ${problems.join('; ')}.`);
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
