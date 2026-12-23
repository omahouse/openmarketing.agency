// A worked film in the form `turn`: an object of the old way becomes the product (references/forms.md).
// Shoebox, a made-up bookkeeping app for trades and small shops. Read it for how the pieces fit; never reuse its words,
// data, colours or timings.
//
// What makes it this product's film: receipts. They fall on the bench, their own printed lines lift off the paper and
// become the books, the words of the film are printed like a till prints them, and the end card is the last receipt.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { at, clamp, ease, fonts, mix } from '../../kit';
import { Arrive, Box, Count, Cursor, Lockup, Look, Part, Product, Say, Score, Stage, useCue, useMove, useStep, W } from './stage';
import { Lift, Sheet } from './forms';

const KRAFT = '#C99F6B';
const LOOK: Look = { ground: KRAFT, ink: '#22160A', accent: '#C2371F', font: fonts.inter, display: fonts.mono, weight: 560, tracking: -0.055, leading: 1.08, surface: '#FFFDF7', onSurface: '#22160A', line: '#E6DCC8', radius: 10, depth: 'soft', motion: 'calm', words: 'type' };

const T = { fall: 0, one: 104, lift: 156, books: 156, match: 312, press: 368, tax: 440, ask: 562, sent: 652, who: 732, year: 806, offer: 914, lockup: 1006, end: 1206 } as const;
export const JOINS: ({ at: number; len: number } | number)[] = [{ at: T.one, len: 20 }, { at: T.lift, len: 60 }, T.match, T.tax, T.ask, T.who, T.year, T.offer, T.lockup];
export const LOCKUP = T.lockup;

// ---- the bench and the paper on it ------------------------------------------------------------------------------------
const Bench: React.FC = () => (
  <AbsoluteFill style={{ backgroundImage: 'repeating-linear-gradient(90deg, rgba(90,50,15,.07) 0 3px, transparent 3px 17px), radial-gradient(ellipse at 30% 10%, rgba(255,240,210,.45), transparent 60%)' }} />
);
const paper: React.CSSProperties = { fontFamily: fonts.mono, color: '#2B2620', letterSpacing: '-0.04em' };
type Slip = { shop: string; date: string; lines: [string, string][]; total: string; note?: string };
const SLIPS: Slip[] = [
  { shop: 'HARBOUR TIMBER', date: '03 MAR  08:12', lines: [['2x4 CLS x12', '51.60'], ['SCREWS 5x80', '9.40']], total: '61.00' },
  { shop: 'FUEL STOP 24', date: '03 MAR  17:40', lines: [['DIESEL 41.2 L', '63.86']], total: '63.86' },
  { shop: 'TILE & STONE CO', date: '05 MAR  10:05', lines: [['WHITE METRO x4', '88.00'], ['GROUT GREY', '14.50']], total: '102.50', note: 'mrs patel bathroom' },
  { shop: 'CAFE LINO', date: '05 MAR  12:31', lines: [['ROLL + TEA', '7.80']], total: '7.80' },
  { shop: 'TOOL HIRE', date: '06 MAR  07:55', lines: [['WET SAW 1 DAY', '45.00'], ['DEPOSIT', '20.00']], total: '65.00' },
  { shop: 'CITY PARKING', date: '06 MAR  09:14', lines: [['4 HRS', '12.00']], total: '12.00', note: 'van' },
];
const SW = 420;
const SH = 620;
const Receipt: React.FC<{ s: Slip; empty?: number }> = ({ s, empty = 0 }) => (
  <div style={{ ...paper, padding: '40px 34px', height: '100%', boxSizing: 'border-box' }}>
    <div style={{ fontSize: 38, fontWeight: 700, textAlign: 'center', opacity: 1 - empty * 0.85 }}>{s.shop}</div>
    <div style={{ fontSize: 28, textAlign: 'center', marginTop: 10, opacity: 0.7 * (1 - empty * 0.8) }}>{s.date}</div>
    <div style={{ borderTop: '3px dashed #B8AF9E', margin: '26px 0' }} />
    {s.lines.map(([a, b]) => <div key={a} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 29, marginBottom: 12 }}><span>{a}</span><span>{b}</span></div>)}
    <div style={{ borderTop: '3px dashed #B8AF9E', margin: '24px 0' }} />
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 42, fontWeight: 700, opacity: 1 - empty * 0.85 }}><span>TOTAL</span><span>{s.total}</span></div>
    {s.note && <div style={{ fontFamily: fonts.hand, fontSize: 62, letterSpacing: 0, color: '#2C4BA8', marginTop: 24, transform: 'rotate(-4deg)', lineHeight: 0.9, opacity: 1 - empty * 0.85 }}>{s.note}</div>}
  </div>
);
// where each slip lies on the bench: [slip, x, y, turn, frame it lands]. They fall from the edges in, over the words
const PILE: [number, number, number, number, number][] = [
  [0, 1720, 820, 17, 24], [1, 180, 820, 6, 28], [1, 1510, 380, 9, 33], [0, 380, 420, -11, 37], [4, 700, 800, 13, 41], [5, 1240, 790, -8, 44], [3, 960, 250, 5, 47], [4, 540, 300, 8, 50], [3, 1080, 560, -15, 53], [5, 1640, 560, -4, 56], [2, 930, 560, -3, 60],
];

// ---- the books, rebuilt at their own size (1080 x 860, smallest text 30 px) --------------------------------------------
const ROWS: [string, string, string, string][] = [
  ['Tile & Stone Co', 'Mrs Patel, bathroom', 'Materials', '$102.50'],
  ['Harbour Timber', 'Unassigned', 'Materials', '$61.00'],
  ['Fuel Stop 24', 'Van', 'Fuel', '$63.86'],
  ['Tool Hire', 'Mrs Patel, bathroom', 'Hire', '$65.00'],
  ['City Parking', 'Van', 'Travel', '$12.00'],
];
const RowIn: React.FC<{ r: [string, string, string, string]; hide?: boolean; tag?: React.ReactNode }> = ({ r, hide, tag }) => (
  <div style={{ height: 124, borderTop: `2px solid ${LOOK.line}`, display: 'flex', alignItems: 'center', padding: '0 44px', gap: 24 }}>
    <div style={{ flex: 1, opacity: hide ? 0 : 1 }}>
      <div style={{ fontSize: 38, fontWeight: 620, letterSpacing: '-0.02em' }}>{r[0]}</div>
      <div style={{ fontSize: 30, color: '#75664F', marginTop: 2 }}>{tag ?? r[1]}</div>
    </div>
    <div style={{ fontSize: 30, color: '#75664F', width: 170, opacity: hide ? 0 : 1 }}>{r[2]}</div>
    <div style={{ fontSize: 40, fontWeight: 620, fontVariantNumeric: 'tabular-nums', width: 180, textAlign: 'right', opacity: hide ? 0 : 1 }}>{r[3]}</div>
  </div>
);
const HEAD = 150;
// the books' half of the frame; the words take the other
const LEFT: Box = { x: 60, y: 80, w: 1130, h: 920 };
const Books: React.FC = () => {
  const f = useCurrentFrame();
  const landed = f >= T.lift + 62;
  return (
    <div style={{ width: 1080, height: 860 }}>
      <div style={{ height: HEAD, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 44px' }}>
        <div style={{ fontSize: 50, fontWeight: 660, letterSpacing: '-0.03em' }}>March</div>
        <div style={{ fontSize: 50, fontWeight: 660, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em' }}>$<Count to={304.36} from={201.86} start={T.lift + 62} dur={36} format={(n) => n.toFixed(2)} /></div>
      </div>
      <RowIn r={ROWS[0]} hide={!landed} />
      {ROWS.slice(1).map((r) => <RowIn key={r[0]} r={r} />)}
    </div>
  );
};

// the receipt tied to its line at the bank, and stamped
const Match: React.FC = () => {
  const f = useCurrentFrame();
  const hit = T.press + 8;
  const tie = at(f, hit + 2, 12, ease.inOut);
  const st = at(f, hit + 14, 7, ease.in);
  const thud = f >= hit + 21 ? 1 - at(f, hit + 21, 10, ease.out) : 0;
  useCue(hit + 21, 'impact', 0.8);
  useMove(hit + 21);
  const line = (y: number, d: string, who: string, sum: string, hot: boolean) => (
    <div style={{ position: 'absolute', left: 860, top: y, width: 960, height: 128, background: '#FFFDF7', borderRadius: 12, display: 'flex', alignItems: 'center', padding: '0 40px', gap: 30, boxSizing: 'border-box', opacity: hot ? 1 : 0.5, boxShadow: hot ? '0 18px 40px rgba(70,35,5,.16)' : undefined }}>
      <span style={{ fontSize: 36, color: '#75664F', width: 120 }}>{d}</span>
      <span style={{ fontSize: 42, fontWeight: 580, flex: 1, letterSpacing: '-0.02em' }}>{who}</span>
      <span style={{ fontSize: 42, fontWeight: 620, fontVariantNumeric: 'tabular-nums' }}>{sum}</span>
    </div>
  );
  return (
    <>
      <div style={{ transform: `translate(${Math.sin(f * 3) * thud * 7}px, ${thud * 9}px)`, position: 'absolute', inset: 0 }}>
        <Sheet w={SW} h={SH} x={440} y={560} rotate={-5} scale={1.34} at={T.match}><Receipt s={SLIPS[2]} />
          {st > 0 && <div style={{ position: 'absolute', left: 30, top: 236, fontFamily: fonts.mono, fontSize: 74, fontWeight: 700, letterSpacing: '-0.03em', color: '#1E7A4C', border: '9px solid #1E7A4C', padding: '10px 18px', transform: `rotate(-14deg) scale(${mix(st, 2.6, 1)})`, opacity: st * 0.88, mixBlendMode: 'multiply' }}>MATCHED</div>}
        </Sheet>
      </div>
      {line(470, '3 Mar', 'Fuel Stop 24', '$63.86', false)}
      {line(618, '5 Mar', 'Tile & Stone Co', '$102.50', true)}
      {line(766, '6 Mar', 'Tool Hire', '$65.00', false)}
      <svg width={W} height={1080} style={{ position: 'absolute', inset: 0 }}><path d="M640 742C740 760 760 682 860 682" fill="none" stroke={LOOK.accent} strokeWidth={8} strokeLinecap="round" pathLength={1} strokeDasharray={`${tie} 2`} />{tie > 0.9 && <circle cx={860} cy={682} r={15} fill={LOOK.accent} />}</svg>
      <Cursor path={[{ at: T.match + 20, x: 1500, y: 980 }, { at: T.press, x: 1240, y: 690, click: true }]} size={70} />
    </>
  );
};

// the month's sums, printed; the tax is torn off and put away
const PRINT: [string, string, number][] = [['MARCH', '', 0], ['EARNED', '8,420.00', 9], ['SPENT', '3,610.00', 18], ['LEFT', '4,810.00', 27]];
const Tax: React.FC = () => {
  const f = useCurrentFrame();
  PRINT.forEach(([, , d]) => useCue(T.tax + 6 + d, 'tick', 2.6));
  useCue(T.tax + 44, 'tick', 2.6);
  useCue(T.tax + 72, 'whoosh', 1.4);
  useMove(T.tax + 15, T.tax + 24, T.tax + 33, T.tax + 44, T.tax + 72, T.tax + 92);
  const rows = PRINT.filter(([, , d]) => f >= T.tax + 6 + d).length + (f >= T.tax + 44 ? 1 : 0);
  const feed = rows * 128 + at(f, T.tax, 8, ease.out) * 40;
  const tear = at(f, T.tax + 72, 22, ease.inOut);
  const cut: React.CSSProperties = { background: '#FFFDF7', width: 640, boxSizing: 'border-box', padding: '0 44px', ...paper };
  const row = (a: string, b: string, big = false, c?: string) => <div style={{ height: 128, display: 'flex', alignItems: 'center', justifyContent: a === 'MARCH' ? 'center' : 'space-between', fontSize: big ? 58 : 54, fontWeight: 700, color: c, whiteSpace: 'nowrap', gap: 30 }}><span>{a}</span><span>{b}</span></div>;
  return (
    <>
      <div style={{ position: 'absolute', left: 1050, top: 0, width: 700, height: 54, background: '#0F0903', borderRadius: '0 0 18px 18px', zIndex: 3 }} />
      <div style={{ position: 'absolute', left: 1080, top: 30, width: 640, height: Math.min(feed, 552), overflow: 'hidden' }}>
        <div style={{ ...cut, paddingTop: 40 }}>{PRINT.map(([a, b]) => <React.Fragment key={a}>{row(a, b)}</React.Fragment>)}</div>
      </div>
      {rows >= 5 && (
        <div style={{ ...cut, position: 'absolute', left: 1080 - tear * 40, top: 582 + tear * 200, height: 190, borderTop: '4px dashed #B8AF9E', transform: `rotate(${tear * -6}deg)`, display: 'flex', flexDirection: 'column', justifyContent: 'center', boxShadow: tear ? '0 30px 60px rgba(0,0,0,.4)' : undefined }}>
          {row('FOR TAX', '1,202.00', true, LOOK.accent)}
        </div>
      )}
      <div style={{ position: 'absolute', left: 1000, top: 960 + mix(at(f, T.tax + 60, 16, ease.out), 260, 0), width: 720, height: 300, background: KRAFT, borderRadius: 14, boxShadow: '0 -10px 40px rgba(0,0,0,.35)', zIndex: 4, ...paper, fontSize: 62, fontWeight: 700, padding: '18px 40px', boxSizing: 'border-box' }}>APRIL</div>
    </>
  );
};

const Ask: React.FC = () => {
  const go = useStep(T.sent + 11, 12);
  return (
    <div style={{ width: 1080, height: 660, padding: '46px 50px', boxSizing: 'border-box', position: 'relative' }}>
      <div style={{ fontSize: 34, color: '#75664F' }}>To Dana, your accountant</div>
      <div style={{ fontSize: 54, fontWeight: 660, letterSpacing: '-0.03em', marginTop: 10 }}>March, ready to file</div>
      <div style={{ marginTop: 34 }}>
        {[['43 receipts, each with its photo', 0], ['Every line matched to the bank', 9], ['Tax worked out, notes included', 18]].map(([t, d]) => (
          <Arrive key={t as string} start={T.ask + 14 + (d as number)}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 22, fontSize: 40, height: 78 }}>
              <svg width={42} height={42} viewBox="0 0 24 24" fill="none" stroke="#2F7D52" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5.5 5.5L20 7" /></svg>
              {t}
            </div>
          </Arrive>
        ))}
      </div>
      <div style={{ position: 'absolute', left: 50, bottom: 46, width: 400, height: 108, borderRadius: 12, background: go > 0.5 ? '#2F7D52' : '#22160A', color: '#FFFDF7', fontSize: 42, fontWeight: 620, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{go > 0.5 ? 'Sent to Dana' : 'Send March'}</div>
      <Cursor path={[{ at: T.ask + 40, x: 900, y: 300 }, { at: T.sent, x: 300, y: 570, click: true }]} size={58} />
    </div>
  );
};

// a year of months, each a stack of slips turned into a filed page
const Year: React.FC = () => {
  const f = useCurrentFrame();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  months.forEach((_, i) => useCue(T.year + 8 + i * 5, 'tick', 1.6));
  return (
    <AbsoluteFill>
      {months.map((m, i) => {
        const p = at(f, T.year + 6 + i * 5, 12, ease.out);
        const x = 160 + (i % 6) * 272;
        const y = 470 + Math.floor(i / 6) * 270;
        return (
          <div key={m} style={{ position: 'absolute', left: x, top: y, width: 240, height: 236, background: '#FFFDF7', borderRadius: 8, padding: 24, boxSizing: 'border-box', opacity: clamp(p * 2), transform: `translateY(${mix(p, -120, 0)}px) rotate(${mix(p, 8, (i % 3) - 1)}deg)`, boxShadow: '0 16px 30px rgba(70,35,5,.2)' }}>
            <div style={{ ...paper, fontSize: 44, fontWeight: 700 }}>{m}</div>
            <div style={{ position: 'absolute', left: 24, bottom: 24, display: 'flex', alignItems: 'center', gap: 12, fontSize: 30, fontWeight: 620, color: '#2F7D52', opacity: at(f, T.year + 26 + i * 5, 6, ease.out) }}>
              <svg width={34} height={34} viewBox="0 0 24 24" fill="none" stroke="#2F7D52" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5.5 5.5L20 7" /></svg>Filed
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Mrk: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s} viewBox="0 0 100 100"><path d="M12 40H88V86H12Z" fill="#22160A" /><path d="M6 24H94V42H6Z" fill="#C2371F" /><path d="M34 4H66V30H34Z" fill="#FFFDF7" stroke="#22160A" strokeWidth={4} /><path d="M41 13H59M41 20H54" stroke="#22160A" strokeWidth={3.4} /></svg>
);

export const Film: React.FC = () => {
  const f = useCurrentFrame();
  // the hero slip: it comes up out of the pile, straightens on the right, and gives its lines to the books on the left
  const hx = 1500;
  const hy = 540;
  const k = 1.42;
  const onSlip = (x: number, y: number, w: number, h: number): Box => ({ x: hx - (SW * k) / 2 + x * k, y: hy - (SH * k) / 2 + y * k, w: w * k, h: h * k });
  const emptied = clamp((f - T.lift) / 26);
  // the first row of the books, where the camera rests: the stage's left half, the whole component in view
  const z = Math.min(LEFT.w / (1040 + 72), LEFT.h / (800 + 72));
  const inBooks = (x: number, y: number, w: number, h: number): Box => ({ x: LEFT.x + LEFT.w / 2 + (x - 540) * z, y: LEFT.y + LEFT.h / 2 + (y - 430) * z, w: w * z, h: h * z });
  const tx = (t: string, size: number, w = 560, color = '#22160A') => <div style={{ fontFamily: fonts.inter, fontSize: size, fontWeight: w, letterSpacing: '-0.02em', color, whiteSpace: 'nowrap' }}>{t}</div>;
  return (
    <Stage look={LOOK} product="Shoebox" grounds={[{ at: 0, color: KRAFT, art: <Bench /> }, { at: T.match, color: '#F3E9D6' }, { at: T.tax, color: '#22160A', ink: '#FFF6E6' }, { at: T.ask, color: '#F3E9D6' }, { at: T.who, color: '#C2371F', ink: '#FFF6E6' }, { at: T.year, color: KRAFT, art: <Bench /> }, { at: T.offer, color: '#F3E9D6' }]}>
      {/* typed on the bare bench, then buried by the receipts: the line lies under them, and is gone before they are swept off */}
      <Say lines={[{ at: 0, until: 88, text: 'Friday, 6 pm.', role: 'problem', place: { x: 160, y: 340, w: W - 320, h: 400, align: 'center', valign: 'middle' }, size: 200, over: true }]} />
      {PILE.slice(0, -1).map(([s, x, y, r, t], i) => <Sheet key={i} w={SW} h={SH} x={x} y={y} rotate={r} at={t} leave={T.one + (i % 5) * 2} exit={i % 2 ? 'right' : 'left'} scale={0.92}><Receipt s={SLIPS[s]} /></Sheet>)}
      <Sheet w={SW} h={SH} x={930} y={560} rotate={-3} at={60} leave={T.lift + 54} exit="fall" moves={[[T.one - 4, hx, hy, 2, k]]}><Receipt s={SLIPS[2]} empty={emptied} /></Sheet>
      <Product w={1080} h={860} minText={30} stage={LEFT} enter={T.lift - 10} leave={T.match - 12} exit="slide" does="reads every receipt from a photo" focus={[{ at: T.lift - 10, box: { x: 20, y: 30, w: 1040, h: 800 } }, { at: T.lift + 100, box: { x: 20, y: 30, w: 1040, h: 800 }, does: 'files it under the right job' }]}><Books /></Product>
      <Lift
        until={T.lift + 62}
        pieces={[
          { at: T.lift, from: onSlip(34, 40, 352, 50), to: inBooks(44, HEAD + 22, 300, 46), old: <div style={{ ...paper, fontSize: 54, fontWeight: 700, whiteSpace: 'nowrap' }}>TILE & STONE CO</div>, now: tx('Tile & Stone Co', 38 * z, 620), dur: 26 },
          { at: T.lift + 12, from: onSlip(34, 470, 352, 70), to: inBooks(44, HEAD + 68, 300, 38), old: <div style={{ fontFamily: fonts.hand, fontSize: 88, color: '#2C4BA8', whiteSpace: 'nowrap', lineHeight: 0.9 }}>mrs patel bathroom</div>, now: tx('Mrs Patel, bathroom', 30 * z, 440, '#75664F'), dur: 26 },
          { at: T.lift + 24, from: onSlip(250, 395, 140, 50), to: inBooks(880, HEAD + 40, 156, 48), old: <div style={{ ...paper, fontSize: 60, fontWeight: 700 }}>102.50</div>, now: <div style={{ textAlign: 'right' }}>{tx('$102.50', 40 * z, 620)}</div>, dur: 26 },
        ]}
      />
      <Part from={T.match} to={T.tax} does="matches each one to the bank"><Match /></Part>
      <Part from={T.tax} to={T.ask} does="puts the tax aside"><Tax /></Part>
      <Product w={1080} h={660} minText={34} stage={LEFT} enter={T.ask} leave={T.who - 4} arrive="cut" exit="cut" does="sends your accountant a finished month" focus={[{ at: T.ask, box: { x: 20, y: 20, w: 1040, h: 620 } }]}><Ask /></Product>
      <Part from={T.year} to={T.offer}><Year /></Part>
      <Say
        lines={[
          { at: T.lift + 62, until: T.match - 10, text: 'Shoebox turns receipts into books', role: 'what', place: { x: 1250, y: 140, w: 610, h: 800, valign: 'middle' }, size: 92, over: true, how: 'cut' },
          { at: T.match + 6, until: T.tax - 6, text: 'Matched to the bank', place: { x: 860, y: 130, w: 1000, h: 280, valign: 'middle' }, size: 124, over: true },
          { at: T.tax + 6, until: T.ask - 6, text: 'Tax put aside as you earn', place: { x: 110, y: 240, w: 820, h: 600, valign: 'middle' }, size: 136 },
          { at: T.ask + 6, until: T.who - 6, text: 'Your accountant gets a finished month', place: { x: 1250, y: 200, w: 610, h: 700, valign: 'middle' }, size: 84 },
          { at: T.who + 2, until: T.year - 4, text: 'For people who work with their *hands*', role: 'who', size: 170, how: 'cut', color: '#FFF6E6' },
          { at: T.year + 4, until: T.offer - 4, text: 'A year with no shoebox', place: { x: 160, y: 130, w: W - 320, h: 230, align: 'center', valign: 'middle' }, size: 140, how: 'cut' },
          { at: T.offer + 2, until: T.lockup - 4, text: 'Free for 30 receipts a month', role: 'offer', size: 150, sub: 'Then $12, cancel any time' },
        ]}
      />
      <Lockup at={T.lockup} how="cut" color="#F3E9D6" mark={<Mrk s={220} />} markSize={220} layout="stack" name="Shoebox" nameSize={180} address="shoebox.tax" offer="Free for 30 receipts a month" />
      <Score music={{ src: 'music/turn.mp3', startFrom: 0, volume: 0.6 }} />
    </Stage>
  );
};

export const duration = T.end;
