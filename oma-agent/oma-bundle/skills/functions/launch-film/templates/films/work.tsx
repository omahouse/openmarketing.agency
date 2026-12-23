// A worked film in the form `work`: what the product makes fills the frame (references/forms.md).
// Motif, a made-up pattern maker for textile and packaging designers. Read it for how the pieces fit; never reuse its
// words, colours, shapes or timings: your film's look is your brand's, and its pictures are your product's own output.
//
// What makes it this product's film and no other's: one drawn petal opens the story, becomes the pattern, the colours, the
// goods, and closes it as the mark. The interface shows only where a hand changes the pattern.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { at, clamp, ease, fonts, mix, settle } from '../../kit';
import { Box, Cursor, H, Lockup, Look, Part, Say, Score, Stage, useCue, useDoes, useMove, useSection, W } from './stage';
import { Rapid, Wall } from './forms';

const LOOK: Look = { ground: '#F4EDE0', ink: '#1B1712', accent: '#E4432A', font: fonts.inter, weight: 720, tracking: -0.045, leading: 0.96, radius: 0, depth: 'flat', motion: 'springy', words: 'mask' };

const T = { petal: 72, open: 146, repeat: 172, full: 268, colour: 312, scale: 478, goods: 616, wall: 784, who: 900, print: 996, offer: 1128, lockup: 1201, end: 1371 } as const;
export const JOINS: ({ at: number; len: number } | number)[] = [T.petal, T.full, T.colour, T.scale, T.goods, T.wall, T.who, T.print, T.offer, T.lockup];
export const LOCKUP = T.lockup;

// ---- the product's output: patterns, drawn as repeating tiles ----------------------------------------------------
type Pal = [string, string, string, string, string]; // ground, first, second, dot, line
const PALS: Pal[] = [
  ['#F7B5C4', '#E4432A', '#8E1B3A', '#FFE9C9', '#5B0F24'],
  ['#12355B', '#F2B632', '#F4EDE0', '#E4432A', '#7FB7D9'],
  ['#1F6B4A', '#F6D34B', '#F4EDE0', '#F28AA0', '#0E3B28'],
  ['#F28A1D', '#FFF1D6', '#7A1E12', '#12355B', '#FFD27A'],
  ['#CFE3F1', '#2B50C8', '#E4432A', '#F2B632', '#12235B'],
  ['#2A1B3D', '#F28AA0', '#F2B632', '#8AD0C2', '#5C3C86'],
];
const PETAL = 'M0 -66 C40 -50 46 -18 0 0 C-46 -18 -40 -50 0 -66Z';
const Flower: React.FC<{ pal: Pal; open?: number; turn?: number }> = ({ pal, open = 1, turn = 0 }) => (
  <g transform={`rotate(${turn})`}>
    {[0, 1, 2, 3].map((i) => (
      <path key={i} d={PETAL} transform={`rotate(${i * 90 * open})`} fill={i % 2 ? pal[2] : pal[1]} />
    ))}
    <circle r={11 * clamp(open * 1.4 - 0.4)} fill={pal[3]} />
  </g>
);
// each kind draws one 150 px tile
const TILES: ((p: Pal) => React.ReactNode)[] = [
  (p) => (
    <>
      <g transform="translate(75 75)"><Flower pal={p} /></g>
      {[[0, 0], [150, 0], [0, 150], [150, 150]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r={14} fill={p[3]} />)}
    </>
  ),
  (p) => <>{[[0, 150], [150, 150], [75, 112], [0, 75], [150, 75], [75, 37], [0, 0], [150, 0]].reverse().map(([x, y], i) => [75, 54, 33, 13].map((r, k) => <circle key={`${i}${k}`} cx={x} cy={y} r={r} fill={p[[1, 0, 2, 3][k]]} />))}</>,
  (p) => <><path d="M0 0H75A75 75 0 0 1 0 75Z" fill={p[1]} /><path d="M150 150H75A75 75 0 0 1 150 75Z" fill={p[1]} /><path d="M150 0V75A75 75 0 0 1 75 0Z" fill={p[2]} /><path d="M0 150V75A75 75 0 0 1 75 150Z" fill={p[2]} /><circle cx={75} cy={75} r={17} fill={p[3]} /></>,
  (p) => <><path d="M48 92C52 50 78 34 104 24M96 96C96 62 98 40 104 24" stroke={p[4]} strokeWidth={6} fill="none" strokeLinecap="round" /><path d="M104 24C122 6 142 14 146 22C130 38 114 34 104 24Z" fill={p[2]} /><circle cx={44} cy={108} r={25} fill={p[1]} /><circle cx={96} cy={114} r={25} fill={p[1]} /><circle cx={36} cy={100} r={6} fill={p[3]} /><circle cx={88} cy={106} r={6} fill={p[3]} /></>,
  (p) => <>{[0, 50, 100].map((y, i) => <path key={y} d={`M-10 ${y + 25}C15 ${y - 5} 45 ${y - 5} 75 ${y + 25}S135 ${y + 55} 160 ${y + 25}`} stroke={p[[1, 2, 3][i]]} strokeWidth={21} fill="none" />)}</>,
  (p) => <>{[0, 75].flatMap((x) => [0, 75].map((y) => ({ x, y }))).map(({ x, y }, i) => <g key={i} transform={`translate(${x} ${y})`}><path d="M4 71A33.5 33.5 0 0 1 71 71Z" fill={p[(i % 3) + 1]} /><path d="M18 71A19.5 19.5 0 0 1 57 71Z" fill={p[0]} /><path d="M28 71A9.5 9.5 0 0 1 47 71Z" fill={p[((i + 1) % 3) + 1]} /></g>)}</>,
  (p) => <>{[0, 1].flatMap((i) => [0, 1].map((j) => ({ i, j }))).map(({ i, j }) => <g key={`${i}${j}`} transform={`translate(${i * 75} ${j * 75})`}><rect width={75} height={75} fill={(i + j) % 2 ? p[1] : p[0]} />{[0, 60, 120, 180, 240, 300].map((a) => <ellipse key={a} cx={37.5} cy={21} rx={8.5} ry={14} transform={`rotate(${a} 37.5 37.5)`} fill={(i + j) % 2 ? p[3] : p[2]} />)}<circle cx={37.5} cy={37.5} r={8} fill={(i + j) % 2 ? p[2] : p[1]} /></g>)}</>,
  (p) => <><path d="M10 28L52 8L60 40L26 52Z" fill={p[1]} /><path d="M92 14L132 30L118 58L84 44Z" fill={p[2]} /><path d="M66 66L104 74L92 110L58 98Z" fill={p[3]} /><path d="M12 86L42 78L48 118L20 126Z" fill={p[2]} /><path d="M112 96L142 88L146 132L108 134Z" fill={p[1]} /><path d="M70 126L88 122L92 144L68 142Z" fill={p[4]} /><circle cx={74} cy={30} r={7} fill={p[4]} /></>,
  (p) => <><g transform="translate(40 42) rotate(-30)"><ellipse rx={33} ry={24} fill={p[1]} /><path d="M30 0L42 -4L42 4Z" fill={p[1]} /><ellipse rx={23} ry={15} fill={p[3]} /></g><g transform="translate(112 112) rotate(28)"><ellipse rx={33} ry={24} fill={p[1]} /><path d="M30 0L42 -4L42 4Z" fill={p[1]} /></g><path d="M98 40C112 18 136 22 142 30C130 48 112 50 98 40Z" fill={p[2]} /><path d="M10 118C22 96 46 100 52 108C42 126 22 128 10 118Z" fill={p[2]} /></>,
  (p) => <>{[0, 50, 100].map((y, i) => <path key={y} d={`M0 ${y + 40}L37.5 ${y + 8}L75 ${y + 40}L112.5 ${y + 8}L150 ${y + 40}V${y + 62}L112.5 ${y + 30}L75 ${y + 62}L37.5 ${y + 30}L0 ${y + 62}Z`} fill={p[(i % 3) + 1]} />)}</>,
];
const Cloth: React.FC<{ kind: number; pal: number; size?: number; turn?: number }> = ({ kind, pal, size = 150, turn = 0 }) => {
  const id = `p${React.useId().replace(/[^a-z0-9]/gi, '')}`;
  const p = PALS[pal % PALS.length];
  return (
    <svg width="100%" height="100%" style={{ display: 'block' }}>
      <defs>
        <pattern id={id} width={150} height={150} patternUnits="userSpaceOnUse" patternTransform={`rotate(${turn}) scale(${size / 150})`}>
          <rect width={150} height={150} fill={p[0]} />
          {TILES[kind % TILES.length](p)}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
};

// ---- the pattern being made: the petal, the flower, the repeat, the colours, the scale ----------------------------
const CLICKS = [T.colour + 34, T.colour + 68, T.colour + 102, T.colour + 134];
const REGION: [number, Box][] = [
  [0, { x: 820, y: 0, w: 1100, h: H }],
  [T.full, { x: 0, y: 0, w: W, h: H }],
  [T.colour, { x: 0, y: 236, w: W, h: H - 236 }],
  [T.scale, { x: 0, y: 0, w: 1090, h: H }],
];
const Making: React.FC = () => {
  const f = useCurrentFrame();
  useDoes(T.repeat, 'repeats one drawing without a seam');
  useDoes(T.colour, 'recolours the whole pattern in a click');
  useDoes(T.scale, 'scales, turns and loosens the repeat');
  useSection('Making', T.petal, T.goods, 'the pattern being made');
  useMove(T.petal, T.open, T.repeat, T.repeat + 40, T.full, T.colour, T.scale, T.scale + 40, T.scale + 84);
  useCue(T.open, 'pop', 1.4);
  useCue(T.repeat, 'riser');
  useCue(T.repeat + 4, 'impact', 0.8);
  useCue(T.full, 'whoosh');
  for (const c of [T.scale + 26, T.scale + 60, T.scale + 94]) useCue(c, 'tick', 2);
  if (f < T.petal || f >= T.goods) return null;
  let r = REGION[0][1];
  for (let i = 1; i < REGION.length; i++) {
    const p = settle(f, REGION[i][0], 5);
    const [a, b] = [REGION[i - 1][1], REGION[i][1]];
    r = { x: r.x + (b.x - a.x) * p, y: r.y + (b.y - a.y) * p, w: r.w + (b.w - a.w) * p, h: r.h + (b.h - a.h) * p };
  }
  const repeating = f >= T.repeat;
  // one petal, large; it opens into a flower; the flower drops to its place in the repeat
  const zoom = mix(at(f, T.repeat - 8, 20, ease.inOut), 6.4, 1.5) * mix(settle(f, T.scale + 22, 7), 1, 0.55) * mix(settle(f, T.scale + 58, 7), 1, 1.5);
  const turn = mix(settle(f, T.scale + 58, 8), 0, 30) + (f - T.petal) * 0.02;
  const loose = mix(settle(f, T.scale + 92, 7), 1, 1.42);
  const S = 150;
  const reach = Math.ceil(1300 / (S * zoom)) + 1;
  const cells: React.ReactNode[] = [];
  if (repeating)
    for (let i = -reach; i <= reach; i++)
      for (let j = -reach; j <= reach; j++) {
        const d = Math.hypot(i, j);
        const born = T.repeat + 2 + d * 3.4;
        const p = f < born ? 0 : at(f, born, 11, ease.out);
        if (p <= 0) continue;
        let k = 0;
        let flip = 1;
        CLICKS.forEach((c, n) => {
          const t = c + 8 + d * 1.1;
          if (f >= t) k = n + 1;
          if (f >= t && f < t + 8) flip = mix(at(f, t, 8, ease.out), 0.2, 1);
        });
        const pal = PALS[k];
        cells.push(
          <g key={`${i},${j}`} transform={`translate(${i * S} ${j * S})`}>
            <rect x={-S / 2 - 0.6} y={-S / 2 - 0.6} width={(S + 1.2) * p} height={S + 1.2} fill={pal[0]} />
            <g transform={`scale(${(p * flip) / loose})`}><Flower pal={pal} turn={mix(p, -80, 0)} /></g>
            <circle cx={-S / 2} cy={-S / 2} r={14 * p / loose} fill={pal[3]} />
          </g>,
        );
      }
  const draw = at(f, T.petal - 4, 22, ease.inOut);
  const fill = at(f, T.petal + 18, 12, ease.out);
  const open = at(f, T.open, 22, ease.soft);
  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, overflow: 'hidden' }}>
      <svg width={r.w} height={r.h} style={{ display: 'block', overflow: 'visible' }}>
        <g transform={`translate(${r.w / 2} ${r.h / 2}) rotate(${turn}) scale(${zoom})`}>
          {repeating ? (
            cells
          ) : (
            <g transform={`translate(0 ${mix(open, 33, 0)})`}>
              {fill > 0 && <g opacity={fill}><Flower pal={PALS[0]} open={open} /></g>}
              <path d={PETAL} pathLength={1} strokeDasharray={`${draw} 2`} fill="none" stroke={LOOK.ink} strokeWidth={2.4} strokeLinecap="round" opacity={1 - open} />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};

// the product's own palette bar and sliders: where a hand changes the pattern
const Bar: React.FC = () => {
  const f = useCurrentFrame();
  const p = at(f, T.colour + 6, 12, ease.out);
  const on = CLICKS.reduce((k, c, n) => (f >= c + 8 ? n + 1 : k), 0);
  return (
    <div data-card="" style={{ position: 'absolute', left: (W - 1130) / 2, top: H - 218 + mix(p, 220, 0), width: 1130, height: 150, background: '#fff', display: 'flex', alignItems: 'center', gap: 26, padding: '0 36px', boxSizing: 'border-box' }}>
      <div style={{ fontSize: 34, fontWeight: 600, width: 150 }}>Colours</div>
      {PALS.slice(0, 5).map((c, i) => (
        <div key={i} style={{ width: 150, height: 86, display: 'flex', outline: `${on === i ? 6 : 0}px solid ${LOOK.ink}`, outlineOffset: 5 }}>
          {c.slice(0, 4).map((x) => <div key={x} style={{ flex: 1, background: x }} />)}
        </div>
      ))}
      <Cursor path={[{ at: T.colour + 14, x: 620, y: -180 }, ...CLICKS.map((c, i) => ({ at: c, x: 460 + i * 176, y: 84, click: true }))]} size={64} />
    </div>
  );
};
const Sliders: React.FC = () => {
  const f = useCurrentFrame();
  const v = [settle(f, T.scale + 22, 7), settle(f, T.scale + 58, 7), settle(f, T.scale + 92, 7)];
  const seen = at(f, T.scale + 8, 10, ease.out);
  const rows: [string, number, number, string][] = [['Scale', 0.82, 0.36, `${Math.round(mix(v[0], 100, 55))}%`], ['Turn', 0.1, 0.52, `${Math.round(mix(v[1], 0, 30))}°`], ['Space', 0.2, 0.7, `${Math.round(mix(v[2], 0, 42))}%`]];
  return (
    <div style={{ position: 'absolute', left: 1210, top: 560, width: 560, opacity: seen }}>
      {rows.map(([name, a, b, val], i) => (
        <div key={name} style={{ marginBottom: 46 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 38, fontWeight: 600 }}><span>{name}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{val}</span></div>
          <div style={{ position: 'relative', height: 8, background: 'rgba(27,23,18,.16)', marginTop: 20 }}>
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${mix(v[i], a, b) * 100}%`, background: LOOK.ink }} />
            <div style={{ position: 'absolute', left: `${mix(v[i], a, b) * 100}%`, top: -17, width: 26, height: 42, marginLeft: -13, background: LOOK.accent }} />
          </div>
        </div>
      ))}
    </div>
  );
};

// ---- the goods: the pattern on what the viewer sells, one flat colour a cut ----------------------------------------
const Shade: React.FC<{ id: string; children: React.ReactNode; d: string; kind: number; pal: number; size: number; turn?: number }> = ({ id, d, kind, pal, size, turn = 0, children }) => (
  <>
    <clipPath id={id}><path d={d} /></clipPath>
    <g clipPath={`url(#${id})`}>
      <foreignObject x={0} y={0} width={900} height={900}><Cloth kind={kind} pal={pal} size={size} turn={turn} /></foreignObject>
      {children}
    </g>
  </>
);
const GOODS: { bg: string; ink: string; art: React.ReactNode }[] = [
  { bg: '#F2B632', ink: '#1B1712', art: (<><path d="M300 330C300 120 600 120 600 330" fill="none" stroke="#1B1712" strokeWidth={26} /><Shade id="tote" d="M190 300H710L760 850H140Z" kind={0} pal={0} size={170}><path d="M190 300H330L290 850H140Z" fill="#000" opacity={0.1} /></Shade></>) },
  { bg: '#12355B', ink: '#F4EDE0', art: (<><Shade id="b1" d="M450 180L800 330L450 480L100 330Z" kind={8} pal={3} size={120} turn={30}><path d="M450 180L800 330L450 480L100 330Z" fill="#fff" opacity={0.18} /></Shade><Shade id="b2" d="M100 330L450 480V860L100 700Z" kind={8} pal={3} size={120}><></></Shade><Shade id="b3" d="M800 330L450 480V860L800 700Z" kind={8} pal={3} size={120}><path d="M800 330L450 480V860L800 700Z" fill="#000" opacity={0.24} /></Shade></>) },
  { bg: '#F28AA0', ink: '#1B1712', art: (<><path d="M640 380C810 350 810 660 630 640" fill="none" stroke="#F4EDE0" strokeWidth={46} /><Shade id="mug" d="M210 260H660V700C660 790 600 830 520 830H350C270 830 210 790 210 700Z" kind={3} pal={4} size={130}><path d="M210 260H300V830H210Z" fill="#000" opacity={0.12} /><path d="M540 260H600V830H540Z" fill="#fff" opacity={0.2} /></Shade><ellipse cx={435} cy={262} rx={225} ry={36} fill="#3A2417" /></>) },
  { bg: '#1F6B4A', ink: '#F4EDE0', art: (<><Shade id="wal" d="M0 0H900V690H0Z" kind={2} pal={2} size={150}><></></Shade><path d="M0 690H900V900H0Z" fill="#B9793F" /><path d="M250 470C250 390 640 390 640 470V600H250Z" fill="#E4432A" /><path d="M200 540H300V740H590V540H690V800H200Z" fill="#C7351F" /><path d="M230 800V860M660 800V860" stroke="#1B1712" strokeWidth={20} /></>) },
];
const Goods: React.FC = () => {
  const f = useCurrentFrame();
  const L = 42;
  useDoes(T.goods, 'shows the pattern on the thing you sell');
  useSection('Goods', T.goods, T.wall, 'the goods');
  useMove(...GOODS.map((_, i) => T.goods + i * L));
  GOODS.forEach((_, i) => useCue(T.goods + i * L, i ? 'pop' : 'impact', i ? 1.4 : 0.6));
  if (f < T.goods || f >= T.wall) return null;
  const i = Math.min(GOODS.length - 1, Math.floor((f - T.goods) / L));
  const g = GOODS[i];
  const p = at(f, T.goods + i * L, 14, ease.out);
  return (
    <AbsoluteFill>
      <svg viewBox="0 0 900 900" width={1000} height={1000} style={{ position: 'absolute', left: 850, top: 40, transform: `scale(${mix(p, 1.16, 1)}) rotate(${mix(p, i % 2 ? 7 : -7, i % 2 ? 2 : -2)}deg)` }}>{g.art}</svg>
    </AbsoluteFill>
  );
};

// ---- print: one tile, three sizes -----------------------------------------------------------------------------------
const Print: React.FC = () => {
  const f = useCurrentFrame();
  useDoes(T.print, 'exports print-ready at any size');
  useSection('Print', T.print, T.offer, 'the print sizes');
  const cuts = [T.print, T.print + 40, T.print + 80];
  useMove(...cuts);
  for (const c of cuts) useCue(c, 'pop', 1.3);
  if (f < T.print || f >= T.offer) return null;
  const i = cuts.filter((c) => f >= c).length - 1;
  const p = at(f, cuts[i], 10, ease.out);
  const side = [300, 620, 900][i] * mix(p, 0.86, 1);
  const x = 1330;
  return (
    <>
      <div style={{ position: 'absolute', left: x - side / 2, top: H / 2 - side / 2, width: side, height: side, overflow: 'hidden' }}><Cloth kind={0} pal={i + 1} size={[150, 100, 62][i]} /></div>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => (
        <React.Fragment key={`${a}${b}`}>
          <div style={{ position: 'absolute', left: x + (a * side) / 2 + (a < 0 ? -46 : 14), top: H / 2 + (b * side) / 2 - 1.5, width: 32, height: 3, background: LOOK.ink }} />
          <div style={{ position: 'absolute', left: x + (a * side) / 2 - 1.5, top: H / 2 + (b * side) / 2 + (b < 0 ? -46 : 14), width: 3, height: 32, background: LOOK.ink }} />
        </React.Fragment>
      ))}
    </>
  );
};

// who it is for, in the things they make
const Trades: React.FC = () => {
  const f = useCurrentFrame();
  useMove(T.who + 20, T.who + 32, T.who + 44);
  [20, 32, 44].forEach((d) => useCue(T.who + d, 'pop', 1.2));
  return (
    <>
      {[[0, 0], [8, 3], [2, 2]].map(([k, p], i) => {
        const a = at(f, T.who + 20 + i * 12, 14, ease.out);
        return <div key={i} style={{ position: 'absolute', left: 160 + i * 545, top: 640 + mix(a, 460, 0), width: 510, height: 520, overflow: 'hidden' }}><Cloth kind={k} pal={p} size={[170, 150, 170][i]} /></div>;
      })}
    </>
  );
};

const Mark: React.FC<{ s: number; pal?: Pal }> = ({ s, pal = PALS[0] }) => (
  <svg width={s} height={s} viewBox="-75 -75 150 150"><Flower pal={pal} /></svg>
);

export const Film: React.FC = () => {
  return (
    <Stage look={LOOK} product="Motif" grounds={[...GOODS.map((g, i) => ({ at: T.goods + i * 42, color: g.bg, ink: g.ink })), { at: T.wall, color: LOOK.ground }, { at: T.offer, color: '#E4432A', ink: '#FFF4E4' }]}>
      <Rapid enter={0} every={[11, 10, 9, 8, 7, 6, 6, 5, 5, 5]} items={[[8, 3], [1, 1], [3, 0], [5, 4], [2, 2], [9, 5], [6, 1], [4, 3], [7, 0], [0, 2]].map(([k, p], i) => <Cloth key={i} kind={k} pal={p} size={[330, 300, 380, 280, 330, 260, 300, 320, 340, 300][i]} />)} />
      <Making />
      <Part from={T.colour + 6} to={T.scale} over><Bar /></Part>
      <Part from={T.scale + 8} to={T.goods} over><Sliders /></Part>
      <Goods />
      <Wall
        enter={T.wall}
        leave={T.who - 8}
        cols={7}
        cell={{ w: 420, h: 420 }}
        gap={24}
        slide={60}
        items={Array.from({ length: 35 }, (_, i) => <Cloth key={i} kind={i * 3 + Math.floor(i / 7)} pal={i * 5 + Math.floor(i / 3)} size={[130, 170, 110][i % 3]} />)}
        cam={[{ at: T.wall, on: 17, fill: 1.5 }, { at: T.wall + 12, on: 'all', fill: 1.5, tilt: 38, roll: -18, hl: 10 }, { at: T.wall + 70, on: 23, fill: 1.9, tilt: 0, roll: 0, hl: 6 }]}
      />
      <Part from={T.who} to={T.print} box={{ x: 160, y: 640, w: 1600, h: 440 }}><Trades /></Part>
      <Print />
      <Say
        lines={[
          { at: T.petal, until: T.repeat - 4, text: 'It starts with\none shape', place: 'left', size: 104 },
          { at: T.repeat + 6, until: T.full - 4, text: 'Motif turns it into a *pattern*', role: 'what', place: 'left', size: 104 },
          { at: T.colour + 8, until: T.scale - 4, text: 'Recolour all of it in *one* click', place: { x: 60, y: 40, w: W - 120, h: 160, align: 'center', valign: 'middle' }, size: 104 },
          { at: T.scale + 8, until: T.goods - 2, text: 'Scale it.\nTurn it.\nLet it breathe.', place: { x: 1210, y: 120, w: 660, h: 380 }, size: 96 },
          { at: T.goods + 2, until: T.goods + 166, text: 'See it on the thing you sell', place: { x: 110, y: 240, w: 700, h: 600, valign: 'middle' }, size: 128, how: 'cut' },
          { at: T.who - 2, until: T.print - 4, text: 'For textile, packaging and wallpaper designers', role: 'who', place: { x: 160, y: 130, w: W - 320, h: 440, align: 'left', valign: 'middle' }, size: 138 },
          { at: T.print + 4, until: T.offer - 4, text: 'Print-ready at any size', place: 'left', size: 118, sub: 'Vector tiles with bleed, from a label to a shopfront' },
          { at: T.offer + 4, until: T.lockup - 4, text: 'Your first ten patterns are free', role: 'offer', size: 168 },
        ]}
      />
      <Lockup at={T.lockup} how="cut" color="#F7B5C4" ink="#5B0F24" mark={<Mark s={250} />} markSize={250} name="Motif" nameSize={250} address="motif.studio" offer="Ten patterns free, then $14 a month" />
      <Score music={{ src: 'music/work.mp3', startFrom: 0, volume: 0.55 }} />
    </Stage>
  );
};

export const duration = T.end;
