// A worked film in the form `system`: a drawing builds itself and comes alive (references/forms.md).
// Hookline, a made-up service that delivers webhooks. Read it for how the pieces fit; never reuse its words, data,
// colours or timings.
//
// What makes it this product's film: one line between two boxes. It carries light, it snaps, the events pile up, and
// the product is the box that catches them. Everything after is the same line, drawn on. No screen until the terminal.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { at, clamp, ease, fonts, mix, rand } from '../../kit';
import { Lockup, Look, Part, Say, Score, Stage, useCue, useDoes, useMove, useSection, W } from './stage';
import { Ask, Wire, WireNode, Wires } from './forms';

const LOOK: Look = { ground: '#1A3BE0', ink: '#FFFFFF', accent: '#FFE14A', font: fonts.geist, weight: 500, tracking: -0.045, radius: 0, depth: 'outline', motion: 'heavy', line: 'rgba(255,255,255,.4)' };

const T = { order: 4, flow: 34, down: 96, pile: 104, what: 176, hold: 196, up: 268, retry: 356, fan: 486, again: 612, install: 712, send: 796, who: 878, count: 952, offer: 1046, lockup: 1120, end: 1290 } as const;
export const JOINS: ({ at: number; len: number } | number)[] = [T.retry, T.fan, T.again, T.install, T.who, T.count, T.offer, { at: T.lockup, len: 20 }];
export const LOCKUP = T.lockup;

const Grid: React.FC = () => (
  <AbsoluteFill style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.09) 1.5px, transparent 1.5px), linear-gradient(90deg, rgba(255,255,255,.09) 1.5px, transparent 1.5px)', backgroundSize: '96px 96px', backgroundPosition: 'center' }} />
);

// events that have nowhere to go: they fall and heap up under the broken line, then the box takes them in, in order
const N = 54;
const Events: React.FC = () => {
  const f = useCurrentFrame();
  useSection('Over', T.pile, T.retry, 'the events');
  useMove(T.pile + 10, T.pile + 40, T.hold + 20, T.up + 20);
  for (let i = 0; i < 9; i++) useCue(T.pile + i * 8, 'tick', 2);
  if (f < T.pile || f >= T.retry) return null;
  return (
    <>
      {Array.from({ length: N }, (_, i) => {
        const born = T.pile + i * 1.35;
        if (f < born) return null;
        const t = f - born;
        const col = Math.floor(rand(i * 3) * 13);
        const under = Array.from({ length: i }, (_, j) => j).filter((j) => Math.floor(rand(j * 3) * 13) === col).length;
        const restX = 960 + (col - 6) * 58;
        const restY = 1000 - under * 34;
        const fall = Math.min(1, (t / 17) ** 2);
        const inn = at(f, T.hold + i * 1.1, 14, ease.inOut);
        const out = at(f, T.up + 8 + i * 1.15, 18, ease.inOut);
        if (out >= 1) return null;
        // resting heap, then a queue inside the box, then along the line to the server
        const qx = 800 + (i % 9) * 40;
        const qy = 496 + Math.floor(i / 9) * 22;
        const x = mix(out, mix(inn, mix(fall, 1000 + rand(i) * 60, restX), qx), 1620);
        const y = mix(out, mix(inn, mix(fall, 540, restY), qy), 540);
        return <div key={i} style={{ position: 'absolute', left: x - 13, top: y - 13, width: 34 - inn * 12, height: 34 - inn * 12, background: LOOK.accent, transform: `rotate(${(1 - inn) * (rand(i + 9) * 80 - 40) * fall}deg)`, opacity: 1 - out * out }} />;
      })}
    </>
  );
};

const nodes: WireNode[] = [
  { id: 'shop', x: 340, y: 540, w: 440, h: 210, at: -10, label: 'Your shop', sub: 'order.paid' },
  { id: 'server', x: 1580, y: 540, w: 440, h: 210, at: T.order + 8, label: 'Your server', sub: '200 OK', then: [{ at: T.down, tone: 'bad', label: 'Your server', sub: '503 down' }, { at: T.up, tone: 'plain', sub: '200 OK' }] },
];
const first: Wire[] = [{ from: 'shop', to: 'server', at: T.order + 14, dur: 14, shape: 'straight', cutAt: T.down }];
const Broken: React.FC = () => {
  const f = useCurrentFrame();
  const box = at(f, T.what, 16, ease.out);
  useCue(T.what, 'impact', 0.8);
  useDoes(T.hold, 'holds every event while you are down');
  useDoes(T.up, 'delivers them in order when you are back');
  const seen = f >= T.what && f < T.retry;
  const kept = Math.round(clamp((f - T.hold) / 60) * 212);
  return (
    <>
      <Wires
        enter={0}
        leave={T.retry - 8}
        stroke={9}
        label={56}
        nodes={[...nodes, { id: 'hook', x: 960, y: 540, w: 460, h: 250, at: T.what, node: <div /> }]}
        wires={[...first, { from: 'hook', to: 'server', at: T.up - 8, dur: 10, shape: 'straight' }]}
        runs={[{ wire: 0, at: T.flow, n: 6, every: 10, dur: 22 }, { wire: 1, at: T.up + 4, n: 8, every: 9, dur: 18 }]}
        cam={[{ at: 0, x: 620, y: 540, zoom: 1.6 }, { at: T.flow - 4, x: 960, y: 540, zoom: 1, hl: 10 }, { at: T.down + 6, x: 960, y: 600, zoom: 1, hl: 8 }, { at: T.what, x: 960, y: 600, zoom: 1, hl: 12 }]}
      />
      {seen && (
        <div style={{ position: 'absolute', left: 960 - 230, top: 540 - 60 - 125, width: 460, height: 250, border: `9px solid ${LOOK.accent}`, boxSizing: 'border-box', transform: `scale(${mix(box, 1.5, 1)})`, opacity: clamp(box * 2), background: LOOK.ground, color: '#fff', padding: '18px 28px', display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 52, fontWeight: 560, letterSpacing: '-0.03em' }}>Hookline</span>
          <span style={{ fontSize: 52, fontFamily: fonts.mono, color: LOOK.accent }}>{f < T.up + 10 ? kept : Math.max(0, 212 - Math.round(((f - T.up - 10) / 58) * 212))}</span>
        </div>
      )}
      <Events />
    </>
  );
};

// the waits between tries, drawn to scale on one line
const TRIES: [number, string, number][] = [[0, '1 s', 200], [16, '5 s', 380], [32, '30 s', 680], [50, '2 min', 1090], [72, '10 min', 1640]];
const Retry: React.FC = () => {
  const f = useCurrentFrame();
  useMove(...TRIES.map(([t]) => T.retry + 10 + t));
  TRIES.forEach(([t], i) => useCue(T.retry + 10 + t, i === 4 ? 'success' : 'tick', i === 4 ? 1 : 2.4));
  const p = at(f, T.retry + 4, 78, ease.inOut);
  return (
    <svg width={W} height={1080} style={{ position: 'absolute', inset: 0 }}>
      <path d={`M110 720H${mix(p, 110, 1810)}`} stroke="#fff" strokeWidth={9} />
      {TRIES.map(([t, label, x], i) => {
        const a = at(f, T.retry + 10 + t, 10, ease.out);
        if (a <= 0) return null;
        const last = i === 4;
        const prev = i ? TRIES[i - 1][2] : 110;
        return (
          <g key={label}>
            <path d={`M${prev} 720 A${(x - prev) / 2} ${Math.min(210, (x - prev) / 2)} 0 0 1 ${x} 720`} fill="none" stroke={last ? LOOK.accent : '#fff'} strokeWidth={9} pathLength={1} strokeDasharray={`${a} 2`} />
            <rect x={x - 24 * a} y={720 - 24 * a} width={48 * a} height={48 * a} fill={last ? LOOK.accent : LOOK.ground} stroke={last ? LOOK.accent : '#fff'} strokeWidth={9} />
            <text x={x} y={830} fill={last ? LOOK.accent : '#fff'} fontSize={64} fontFamily={fonts.mono} textAnchor="middle" opacity={a}>{label}</text>
          </g>
        );
      })}
    </svg>
  );
};

const SERVICES = ['Email', 'Warehouse', 'Ledger', 'Search', 'Analytics'];
const Fan: React.FC = () => (
  <Wires
    enter={T.fan}
    leave={T.again - 8}
    stroke={8}
    label={50}
    nodes={[
      { id: 'in', x: 180, y: 640, w: 300, h: 120, at: T.fan + 2, label: 'order.paid' },
      { id: 'h', x: 800, y: 640, w: 300, h: 200, at: T.fan + 8, label: 'Hookline', tone: 'accent' },
      ...SERVICES.map((s, i) => ({ id: s, x: 1570, y: 640 + (i - 2) * 190, w: 380, h: 120, at: T.fan + 22 + i * 6, label: s, then: [{ at: T.fan + 58 + i * 5, tone: 'accent' as const }] })),
    ]}
    wires={[{ from: 'in', to: 'h', at: T.fan + 6, dur: 10, shape: 'straight' }, ...SERVICES.map((s, i) => ({ from: 'h', to: s, at: T.fan + 14 + i * 5, dur: 14 }))]}
    runs={[{ wire: 0, at: T.fan + 24, n: 5, every: 14, dur: 16 }, ...SERVICES.map((_, i) => ({ wire: i + 1, at: T.fan + 40 + i * 5, n: 4, every: 16, dur: 20 }))]}
    cam={[{ at: T.fan, x: 520, y: 640, zoom: 1.24 }, { at: T.fan + 16, x: 960, y: 640, zoom: 0.94, hl: 11, does: 'sends one event to every service' }]}
  />
);

// a day of traffic as bars, one hour picked and played again
const Again: React.FC = () => {
  const f = useCurrentFrame();
  useMove(T.again + 34, T.again + 56);
  useCue(T.again + 34, 'click');
  useCue(T.again + 56, 'whoosh');
  const pick = at(f, T.again + 34, 10, ease.out);
  const run = at(f, T.again + 52, 34, ease.inOut);
  return (
    <>
      {Array.from({ length: 24 }, (_, i) => {
        const h = (120 + 330 * Math.sin((i / 23) * Math.PI) ** 1.5 + rand(i * 5) * 60) * at(f, T.again + i * 0.9, 12, ease.out);
        const on = i === 14 || i === 15;
        return (
          <div key={i} style={{ position: 'absolute', left: 112 + i * 71, bottom: 170, width: 57, height: h, background: on && pick > 0 ? LOOK.accent : 'rgba(255,255,255,.9)', opacity: on ? 1 : mix(pick, 1, 0.34) }}>
            {on && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${run * 100}%`, background: '#fff' }} />}
          </div>
        );
      })}
      <div style={{ position: 'absolute', left: 112 + 14 * 71 - 14, bottom: 150, width: 156, height: 540, border: `5px solid ${LOOK.accent}`, boxSizing: 'border-box', opacity: pick, transform: `scale(${mix(pick, 1.2, 1)})` }} />
      <div style={{ position: 'absolute', left: 112 + 14 * 71 - 14, bottom: 84, width: 156, textAlign: 'center', fontFamily: fonts.mono, fontSize: 40, color: LOOK.accent, opacity: pick }}>14:00</div>
    </>
  );
};

const Hook: React.FC<{ s: number; c: string }> = ({ s, c }) => (
  <svg width={s} height={s} viewBox="0 0 100 100" fill="none" stroke={c} strokeWidth={13}><path d="M8 28H62V74H30V52" /><rect x={74} y={16} width={18} height={24} fill={c} stroke="none" /></svg>
);

const Total: React.FC = () => {
  const f = useCurrentFrame();
  useCue(T.count + 46, 'impact', 0.9);
  useCue(T.count + 46, 'riser');
  useMove(T.count + 46);
  const n = Math.round(mix(at(f, T.count, 46, ease.inOut), 0, 1204811));
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ fontFamily: fonts.mono, fontSize: 268, fontWeight: 500, letterSpacing: '-0.075em', lineHeight: 1, color: '#1A3BE0', transform: 'translateY(-90px)' }}>{n.toLocaleString('en-US')}</div>
    </AbsoluteFill>
  );
};

export const Film: React.FC = () => (
  <Stage
    look={LOOK}
    product="Hookline"
    grounds={[{ at: 0, color: '#1A3BE0', art: <Grid /> }, { at: T.install, color: '#0A0F2C' }, { at: T.who, color: '#1A3BE0', art: <Grid /> }, { at: T.count, color: '#FFE14A', ink: '#0A0F2C', how: 'left', dur: 12 }, { at: T.offer, color: '#1A3BE0', art: <Grid /> }]}
  >
    <Broken />
    <Part from={T.retry} to={T.fan} does="tries again on its own"><Retry /></Part>
    <Fan />
    <Part from={T.again} to={T.install} does="plays any hour again"><Again /></Part>
    <Ask kind="terminal" at={T.install + 16} send={T.send} leave={T.who - 8} text="npx hookline listen 3000" cps={12} size={92} box={{ x: 160, y: 440, w: 1600, h: 220 }} to={{ x: 160, y: 300, w: 1600, h: 170 }} mono={fonts.mono} />
    <Part from={T.send + 14} to={T.who} over>
      <Ready />
    </Part>
    <Part from={T.count} to={T.offer}><Total /></Part>
    <Say
      lines={[
        { at: T.down + 6, until: T.what - 6, text: 'Your server blinks. The orders *vanish.*', role: 'problem', place: { x: 110, y: 90, w: 1700, h: 200 }, size: 104 },
        { at: T.what + 8, until: T.up - 6, text: 'Hookline catches every event', role: 'what', place: { x: 110, y: 90, w: 1700, h: 180 }, size: 116 },
        { at: T.up + 2, until: T.retry - 6, text: 'And delivers them, in order', place: { x: 110, y: 90, w: 1700, h: 180 }, size: 116 },
        { at: T.retry + 4, until: T.fan - 6, text: 'It tries again,\nso you *don’t have to*', place: { x: 110, y: 90, w: 1600, h: 330 }, size: 136 },
        { at: T.fan + 6, until: T.again - 6, text: 'One event in, five services told', place: { x: 110, y: 70, w: 1100, h: 270 }, size: 104 },
        { at: T.again + 4, until: T.install - 6, text: 'Lost an hour? Play it again', place: { x: 110, y: 90, w: 1700, h: 180 }, size: 124 },
        { at: T.who + 2, until: T.count - 4, text: 'For backend teams who like to sleep', role: 'who', place: { x: 110, y: 200, w: 1600, h: 680, valign: 'bottom' }, size: 210 },
        { at: T.count + 40, until: T.offer - 4, text: 'events delivered before breakfast', place: { x: 160, y: 640, w: W - 320, h: 140, align: 'center' }, size: 80 },
        { at: T.offer + 2, until: T.lockup - 4, text: '100,000 events a month, free', role: 'offer', place: { x: 110, y: 200, w: 1600, h: 680, valign: 'bottom' }, size: 210 },
      ]}
    />
    <Lockup at={T.lockup} how="flood" from={{ x: 1500, y: 700, w: 120, h: 120 }} color="#FFE14A" ink="#0A0F2C" layout="left" mark={<Hook s={210} c="#0A0F2C" />} markSize={210} name="Hookline" nameSize={280} address="hookline.sh" offer="100,000 events a month, free" />
    <Score music={{ src: 'music/system.mp3', startFrom: 0, volume: 0.6 }} />
  </Stage>
);

const LINES: [string, string, number][] = [['Forwarding to localhost:3000', '#8F9BFF', 0], ['order.paid', '200', 12], ['order.shipped', '200', 20], ['refund.created', '200', 27]];
const Ready: React.FC = () => {
  const f = useCurrentFrame();
  LINES.forEach(([, , d]) => useCue(T.send + 22 + d, 'tick', 2));
  useMove(...LINES.map(([, , d]) => T.send + 22 + d));
  return (
    <div style={{ position: 'absolute', left: 216, top: 520, fontFamily: fonts.mono, fontSize: 60, letterSpacing: '-0.03em', lineHeight: 1.62, color: '#fff' }}>
      {LINES.map(([a, b, d], i) => {
        const p = at(f, T.send + 22 + d, 6, ease.out);
        return (
          <div key={a} style={{ opacity: p, display: 'flex', gap: 40 }}>
            <span style={{ color: i ? '#fff' : '#8F9BFF', width: i ? 620 : undefined }}>{a}</span>
            {i > 0 && <span style={{ color: '#5CE59A' }}>{b}</span>}
          </div>
        );
      })}
    </div>
  );
};

export const duration = T.end;
