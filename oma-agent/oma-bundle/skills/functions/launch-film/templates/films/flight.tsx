// A worked film in the form `flight`: the camera never leaves the interface (references/forms.md).
// Kestrel, a made-up error tracker for software teams. Read it for how the pieces fit; never reuse its words, data,
// colours or timings: with real captures, each plane takes `src` and its boxes are measured on the capture.
//
// What makes it this product's film: one broken line of a log, found among thousands, followed to the commit and undone.
// The clock on screen runs from 14:02 to 14:04; the film is those two minutes.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { at, clamp, ease, fonts, mix, rand } from '../../kit';
import { Count, Cursor, Lockup, Look, Say, Score, Stage, useCue, useMove, useSection, W } from './stage';
import { Flight, Plane } from './forms';

const LOOK: Look = { ground: '#08090B', ink: '#ECEFF1', accent: '#C9F24B', font: fonts.geist, weight: 520, tracking: -0.04, surface: '#101215', onSurface: '#D5D9DE', line: 'rgba(255,255,255,.11)', radius: 14, depth: 'outline', motion: 'crisp' };
const RED = '#FF5147';
const DIM = '#79808A';

const T = { row: 0, wide: 66, issue: 104, trace: 210, diff: 322, alert: 436, roll: 540, press: 588, graph: 690, who: 792, clock: 862, offer: 972, lockup: 1058, end: 1222 } as const;
export const JOINS: ({ at: number; len: number } | number)[] = [T.who, T.clock, T.offer, T.lockup];
export const LOCKUP = T.lockup;

const mono: React.CSSProperties = { fontFamily: fonts.mono, letterSpacing: '-0.03em' };
const Pill: React.FC<{ c: string; children: React.ReactNode }> = ({ c, children }) => <span style={{ color: c, border: `2px solid ${c}`, borderRadius: 8, padding: '4px 14px', fontSize: 28 }}>{children}</span>;

// ---- the log: thousands of lines, one of them broken --------------------------------------------------------------
const HOT = 17;
const ROUTES = ['GET /products', 'POST /cart', 'GET /search?q=lamp', 'POST /login', 'GET /orders', 'PUT /cart/2', 'GET /health', 'POST /reviews', 'GET /stores/near', 'GET /account'];
const Log: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <div style={{ ...mono, fontSize: 30, padding: '26px 44px' }}>
      {Array.from({ length: 46 }, (_, i) => {
        const hot = i === HOT;
        const ms = 8 + Math.floor(rand(i + 3) * 140);
        const beat = hot ? 0.75 + 0.25 * Math.sin(f * 0.35) : 1;
        return (
          <div key={i} style={{ height: 66, display: 'flex', alignItems: 'center', gap: 34, color: hot ? '#FFD9D5' : DIM, background: hot ? `rgba(255,81,71,${0.2 * beat})` : undefined, margin: '0 -44px', padding: '0 44px', boxShadow: hot ? `inset 6px 0 0 ${RED}` : undefined }}>
            <span style={{ width: 214 }}>14:02:{String(11 + Math.floor(i / 9)).padStart(2, '0')}.{String(Math.floor(rand(i) * 900) + 100)}</span>
            <span style={{ width: 64, color: hot ? RED : '#4F9A6A' }}>{hot ? 500 : 200}</span>
            <span style={{ width: 460, color: hot ? '#fff' : '#A6ADB6' }}>{hot ? 'POST /checkout' : ROUTES[Math.floor(rand(i * 7) * ROUTES.length)]}</span>
            <span>{hot ? "TypeError: cannot read 'total' of undefined" : `${ms} ms`}</span>
          </div>
        );
      })}
    </div>
  );
};

const Issue: React.FC = () => {
  const f = useCurrentFrame();
  const cells: [string, React.ReactNode][] = [
    ['Times', <Count key="a" to={8412} start={T.issue + 16} dur={36} />],
    ['People', <Count key="b" to={1284} start={T.issue + 22} dur={36} />],
    ['First seen', '14:02'],
    ['Release', '8f3c2a'],
  ];
  return (
    <div style={{ padding: 56 }}>
      <Pill c={RED}>New</Pill>
      <div style={{ ...mono, fontSize: 52, color: '#fff', lineHeight: 1.25, marginTop: 34 }}>TypeError: cannot read 'total' of undefined</div>
      <div style={{ fontSize: 32, color: DIM, marginTop: 16 }}>checkout-service · POST /checkout</div>
      <div style={{ display: 'flex', marginTop: 54, borderTop: `2px solid ${LOOK.line}`, paddingTop: 40 }}>
        {cells.map(([k, v]) => (
          <div key={k} style={{ flex: 1 }}>
            <div style={{ fontSize: 30, color: DIM }}>{k}</div>
            <div style={{ fontSize: 62, fontWeight: 540, color: '#fff', letterSpacing: '-0.03em', marginTop: 8 }}>{v}</div>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 7, height: 120, marginTop: 50 }}>
        {Array.from({ length: 60 }, (_, i) => {
          const h = i < 43 ? 5 + rand(i) * 8 : 60 + rand(i) * 56;
          const p = at(f, T.issue + 8 + i * 0.7, 10, ease.out);
          return <div key={i} style={{ flex: 1, height: h * p, background: i < 43 ? '#3A3F46' : RED }} />;
        })}
      </div>
    </div>
  );
};

const SPANS: [string, number, number, number][] = [['POST /checkout', 0, 100, 0], ['auth.verify', 2, 9, 1], ['cart.load', 12, 26, 1], ['db.select carts', 14, 19, 2], ['pricing.quote', 40, 22, 1], ['cart.total()', 63, 11, 1], ['render error page', 76, 22, 1]];
const Trace: React.FC = () => {
  const f = useCurrentFrame();
  useMove(...SPANS.map((_, i) => T.trace + 14 + i * 7), T.trace + 66);
  return (
    <div style={{ padding: 52 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 34, color: '#fff', fontWeight: 540 }}><span>One request, 412 ms</span><span style={{ ...mono, color: DIM }}>req_7Qm2x</span></div>
      <div style={{ marginTop: 40 }}>
        {SPANS.map(([name, x, w, d], i) => {
          const p = at(f, T.trace + 14 + i * 7, 14, ease.out);
          const bad = i === 5;
          const hit = bad ? at(f, T.trace + 66, 10, ease.out) : 0;
          return (
            <div key={name} style={{ height: 96, display: 'flex', alignItems: 'center', borderTop: `2px solid ${LOOK.line}`, opacity: 0.25 + 0.75 * p }}>
              <span style={{ ...mono, width: 380, fontSize: 30, paddingLeft: d * 26, boxSizing: 'border-box', color: bad ? '#fff' : '#A6ADB6' }}>{name}</span>
              <div style={{ position: 'relative', flex: 1, height: 40 }}>
                <div style={{ position: 'absolute', left: `${x}%`, width: `${w * p}%`, top: 0, bottom: 0, background: bad ? RED : '#2E343C', borderRadius: 6, boxShadow: hit ? `0 0 ${60 * hit}px ${RED}` : undefined }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const CODE: [string, string, string][] = [[' ', '41', 'export async function checkout(req) {'], [' ', '42', '  const cart = await carts.load(req.user)'], ['-', '43', '  if (!cart) return empty()'], ['+', '43', '  const { total } = cart.summary'], [' ', '44', '  const quote = await pricing.quote(total)'], [' ', '45', '  return pay(quote, req.card)'], [' ', '46', '}']];
const Diff: React.FC = () => {
  const f = useCurrentFrame();
  useMove(T.diff + 44);
  const hit = at(f, T.diff + 44, 12, ease.out);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 26, padding: '34px 48px', borderBottom: `2px solid ${LOOK.line}` }}>
        <div style={{ width: 64, height: 64, borderRadius: 32, background: '#E9B872', color: '#2A1A05', fontSize: 30, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>IR</div>
        <div>
          <div style={{ fontSize: 34, color: '#fff', fontWeight: 540 }}>Show the cart total earlier</div>
          <div style={{ ...mono, fontSize: 28, color: DIM, marginTop: 2 }}>8f3c2a · Ines Rocha · 13:58</div>
        </div>
      </div>
      <div style={{ ...mono, fontSize: 33, padding: '24px 0' }}>
        {CODE.map(([m, n, code], i) => (
          <div key={i} style={{ display: 'flex', height: 70, alignItems: 'center', background: m === '+' ? `rgba(255,81,71,${0.13 + 0.17 * hit})` : m === '-' ? 'rgba(255,255,255,.05)' : undefined, color: m === '+' ? '#fff' : m === '-' ? DIM : '#B9C0C8', boxShadow: m === '+' ? `inset ${8 * hit}px 0 0 ${RED}` : undefined }}>
            <span style={{ width: 110, textAlign: 'right', paddingRight: 30, color: '#565C65' }}>{n}</span>
            <span style={{ width: 44, color: m === '+' ? RED : DIM }}>{m}</span>
            <span style={{ whiteSpace: 'pre', textDecoration: m === '-' ? 'line-through' : undefined }}>{code}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const Alert: React.FC = () => {
  const f = useCurrentFrame();
  useCue(T.alert + 14, 'pop', 1.2);
  useCue(T.alert + 56, 'pop', 1.2);
  const p = at(f, T.alert + 14, 9, ease.out);
  const r = at(f, T.alert + 56, 9, ease.out);
  return (
    <div style={{ padding: 50 }}>
      <div style={{ fontSize: 34, color: DIM }}># checkout-oncall</div>
      <div style={{ marginTop: 34, display: 'flex', gap: 28, opacity: p, transform: `translateY(${mix(p, 24, 0)}px)` }}>
        <div style={{ width: 82, height: 82, borderRadius: 18, background: LOOK.accent, flex: 'none' }}><Bird s={82} c="#08090B" /></div>
        <div>
          <div style={{ fontSize: 34, fontWeight: 600, color: '#fff' }}>Kestrel <span style={{ color: DIM, fontWeight: 400 }}>14:03</span></div>
          <div style={{ fontSize: 40, lineHeight: 1.32, marginTop: 8, color: '#E6E9EC' }}>Checkout is failing for 1 in 3 people. It started with <span style={{ ...mono, color: LOOK.accent }}>8f3c2a</span> by <span style={{ color: LOOK.accent }}>@ines</span>.</div>
        </div>
      </div>
      <div style={{ marginTop: 34, display: 'flex', gap: 28, opacity: r, transform: `translateY(${mix(r, 24, 0)}px)` }}>
        <div style={{ width: 82, height: 82, borderRadius: 18, background: '#E9B872', color: '#2A1A05', fontSize: 36, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>IR</div>
        <div><div style={{ fontSize: 34, fontWeight: 600, color: '#fff' }}>Ines <span style={{ color: DIM, fontWeight: 400 }}>14:03</span></div><div style={{ fontSize: 40, marginTop: 8, color: '#E6E9EC' }}>That's mine. Rolling it back.</div></div>
      </div>
    </div>
  );
};

const Rollback: React.FC = () => {
  const f = useCurrentFrame();
  const hit = T.press + 8;
  const run = at(f, hit + 4, 46, ease.inOut);
  const done = f >= hit + 52;
  const press = f >= hit - 2 && f < hit + 6 ? 1 : 0;
  useCue(hit + 52, 'success', 1.2);
  return (
    <div style={{ padding: 54, position: 'relative', height: '100%', boxSizing: 'border-box' }}>
      <div style={{ fontSize: 34, color: DIM }}>checkout-service</div>
      <div style={{ ...mono, fontSize: 62, color: '#fff', marginTop: 12 }}>{f < hit ? '8f3c2a' : done ? '51de07' : `8f3c2a → 51de07`}</div>
      <div style={{ marginTop: 60, height: 124, borderRadius: 16, position: 'relative', overflow: 'hidden', background: f < hit ? LOOK.accent : '#1B1F1A', transform: `scale(${1 - press * 0.03})` }}>
        {f >= hit && <div style={{ position: 'absolute', inset: 0, width: `${run * 100}%`, background: LOOK.accent }} />}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 46, fontWeight: 600, color: f < hit || run > 0.5 ? '#0B0D08' : '#E6E9EC' }}>{f < hit ? 'Roll back' : done ? 'Rolled back in 11 s' : 'Rolling back'}</div>
      </div>
      <Cursor path={[{ at: T.roll + 16, x: 940, y: 620 }, { at: T.press, x: 520, y: 330, click: true }]} size={64} color="#fff" />
    </div>
  );
};

const Graph: React.FC = () => {
  const f = useCurrentFrame();
  useMove(T.graph + 48);
  // it is already drawing as the camera arrives, so the panel never lands empty
  const p = at(f, T.graph - 16, 62, ease.inOut);
  const pts = Array.from({ length: 81 }, (_, i) => {
    const t = i / 80;
    const v = t < 0.3 ? 0.03 + rand(i) * 0.03 : t < 0.62 ? 0.72 + rand(i) * 0.2 : Math.max(0.02, 0.8 * Math.exp(-(t - 0.62) * 26)) + rand(i) * 0.015;
    return `${60 + t * 1380},${640 - v * 520}`;
  });
  return (
    <div style={{ padding: 48 }}>
      <div style={{ fontSize: 34, color: '#fff', fontWeight: 540 }}>Errors a minute</div>
      <svg width={1500} height={700} style={{ position: 'absolute', left: 0, top: 90 }}>
        <polyline points={pts.join(' ')} fill="none" stroke={f > T.graph + 48 ? LOOK.accent : RED} strokeWidth={7} strokeLinejoin="round" pathLength={1} strokeDasharray={`${p} 2`} />
        {['13:58', '14:00', '14:02', '14:04'].map((t, i) => <text key={t} x={60 + i * 430} y={694} fill={DIM} fontSize={30} fontFamily={fonts.mono}>{t}</text>)}
      </svg>
    </div>
  );
};

const PLANES: Plane[] = [
  { id: 'log', w: 1720, h: 3088, x: 0, y: 0, minText: 30, node: <Log /> },
  { id: 'issue', w: 1420, h: 720, x: 1960, y: 560, z: 160, minText: 28, node: <Issue /> },
  { id: 'trace', w: 1220, h: 860, x: 2060, y: 1500, z: 40, minText: 30, node: <Trace /> },
  { id: 'diff', w: 1300, h: 680, x: 3820, y: 1420, z: 200, minText: 28, node: <Diff /> },
  { id: 'alert', w: 1140, h: 660, x: 3900, y: 520, z: 90, minText: 34, node: <Alert /> },
  { id: 'roll', w: 1040, h: 460, x: 5500, y: 620, z: 220, minText: 34, node: <Rollback /> },
  { id: 'graph', w: 1500, h: 830, x: 5400, y: 1420, z: 60, minText: 30, node: <Graph /> },
];

const Bird: React.FC<{ s: number; c: string }> = ({ s, c }) => (
  <svg width={s} height={s} viewBox="0 0 100 100"><path d="M18 30L50 50L82 30L62 62L50 80L38 62Z" fill={c} /></svg>
);

// the film's own clock: two minutes, counted
const Clock: React.FC = () => {
  const f = useCurrentFrame();
  useSection('Clock', T.clock, T.offer, 'the clock');
  useMove(T.clock, T.clock + 60);
  useCue(T.clock + 60, 'impact', 0.8);
  useCue(T.clock + 60, 'riser');
  if (f < T.clock || f >= T.offer) return null;
  const s = Math.round(mix(at(f, T.clock + 4, 56, ease.inOut), 0, 104));
  const done = f >= T.clock + 60;
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ ...mono, fontSize: 372, fontWeight: 500, letterSpacing: '-0.08em', lineHeight: 1, color: done ? LOOK.accent : LOOK.ink, transform: `scale(${done ? 1 + 0.03 * (1 - at(f, T.clock + 60, 10, ease.out)) : 1}) translateY(-60px)` }}>
        14:0{2 + Math.floor((s + 16) / 60)}:{String((s + 16) % 60).padStart(2, '0')}
      </div>
    </AbsoluteFill>
  );
};

export const Film: React.FC = () => (
  <Stage look={LOOK} product="Kestrel" grounds={[{ at: T.who, color: '#C9F24B', ink: '#0B0D08' }, { at: T.clock, color: '#08090B' }]}>
    <Flight
      planes={PLANES}
      enter={0}
      leave={T.who - 6}
      stops={[
        { at: 0, on: 'log', box: { x: 0, y: HOT * 66 - 210, w: 1560, h: 560 }, tilt: 36, turn: -8, roll: -8, clear: 'bottom' },
        { at: T.wide, on: 'log', box: { x: 0, y: 260, w: 1720, h: 1900 }, tilt: 50, turn: 4, roll: -24, wide: true, hl: 8 },
        { at: T.issue, on: 'issue', box: { x: 0, y: 0, w: 1420, h: 720 }, tilt: 18, turn: 14, roll: 3, clear: 'bottom', does: 'groups thousands of errors into one issue' },
        { at: T.trace, on: 'trace', box: { x: 0, y: 0, w: 1220, h: 860 }, tilt: 28, turn: -16, roll: -4, clear: 'left', does: 'follows the request to the call that failed' },
        { at: T.diff, on: 'diff', box: { x: 0, y: 0, w: 1300, h: 680 }, tilt: 20, turn: 13, roll: 4, clear: 'top', does: 'names the commit that did it' },
        { at: T.alert, on: 'alert', box: { x: 0, y: 0, w: 1140, h: 660 }, tilt: 26, turn: -12, roll: -5, clear: 'left', does: 'tells the person who wrote it' },
        { at: T.roll, on: 'roll', box: { x: 0, y: 0, w: 1040, h: 460 }, tilt: 12, turn: 10, roll: 2, clear: 'top', does: 'rolls back in one press' },
        { at: T.graph, on: 'graph', box: { x: 0, y: 0, w: 1500, h: 830 }, tilt: 30, turn: -10, roll: -5, clear: 'bottom', does: 'watches the fix hold' },
      ]}
    />
    <Clock />
    <Say
      lines={[
        { at: 8, until: T.wide - 2, text: 'Something just broke', role: 'problem', place: { x: 110, y: 790, w: 1400, h: 200, valign: 'bottom' }, size: 118 },
        { at: T.issue + 6, until: T.trace - 4, text: 'Kestrel finds *what* broke production', role: 'what', place: { x: 110, y: 800, w: 1700, h: 190, valign: 'bottom' }, size: 98 },
        { at: T.trace + 8, until: T.diff - 4, text: 'The call\nthat failed', place: 'left', size: 104 },
        { at: T.diff + 8, until: T.alert - 4, text: 'The commit that did it', place: { x: 110, y: 90, w: 1500, h: 140 }, size: 112 },
        { at: T.alert + 8, until: T.roll - 4, text: 'The person\nwho wrote it', place: 'left', size: 104 },
        { at: T.roll + 8, until: T.graph - 4, text: 'And the *way back*', place: { x: 110, y: 90, w: 1500, h: 140 }, size: 112 },
        { at: T.graph + 26, until: T.who - 8, text: 'Quiet again', place: { x: 110, y: 830, w: 1400, h: 160, valign: 'bottom' }, size: 118 },
        { at: T.who + 2, until: T.clock - 2, text: 'For teams that ship all day', role: 'who', size: 250 },
        { at: T.clock + 34, until: T.offer - 2, text: 'From broken to fixed, on one screen', place: { x: 160, y: 760, w: W - 320, h: 160, align: 'center' }, size: 76 },
        { at: T.offer, until: T.lockup - 2, text: 'Free for three engineers', role: 'offer', size: 190, sub: 'Then $20 a seat a month' },
      ]}
    />
    <Lockup at={T.lockup} how="type" layout="left" mark={<Bird s={170} c={LOOK.accent} />} markSize={170} name="Kestrel" address="kestrel.dev" offer="Free for three engineers" />
    <Score music={{ src: 'music/flight.mp3', startFrom: 0, volume: 0.6 }} />
  </Stage>
);

export const duration = T.end;
