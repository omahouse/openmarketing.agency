// A worked film in the form `thread`: told in messages (references/forms.md).
// Paloma, a made-up service that answers a hair salon's texts and books the chair. Read it for how the pieces fit; never
// reuse its words, data, colours or timings.
//
// What makes it this product's film: the salon is closed and the phone is not. The ground is the time of day, from 11:42
// at night to Saturday morning, and the clock in the corner is the only other thing on screen.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { at, clamp, ease, fonts, mix } from '../../kit';
import { Lockup, Look, Part, Say, Score, Stage, useCue, useGround, W } from './stage';
import { Talk } from './forms';

const LOOK: Look = { ground: '#171B3A', ink: '#FFF3E4', accent: '#FF6F4E', font: fonts.inter, display: fonts.serif, weight: 460, tracking: -0.03, leading: 1.0, radius: 34, depth: 'soft', motion: 'springy', words: 'words' };

const T = { hi: 40, slots: 104, pick: 168, card: 226, late: 330, moved: 392, gap: 488, filled: 560, morning: 670, diary: 676, who: 806, offer: 911, lockup: 1011, end: 1212 } as const;
export const JOINS: ({ at: number; len: number } | number)[] = [{ at: T.late - 30, len: 24 }, { at: T.gap - 24, len: 24 }, T.diary, T.who, T.offer, { at: T.lockup, len: 24 }];
export const LOCKUP = T.lockup;

const Dove: React.FC<{ s: number; c: string }> = ({ s, c }) => (
  <svg width={s} height={s} viewBox="0 0 100 100"><path d="M14 58C30 58 40 50 46 34C50 22 60 16 70 20C76 22 80 27 80 33L92 38L80 43C78 66 62 82 40 82C34 82 28 81 23 79L36 70C27 69 19 65 14 58Z" fill={c} /></svg>
);

// the time, large and quiet; it is the film's second voice
const TIMES: [number, string, string][] = [[0, '11:42', 'Thursday night'], [T.late - 26, '6:15', 'Friday morning'], [T.gap - 20, '8:50', 'Saturday morning'], [T.diary, '', '']];
const Time: React.FC = () => {
  const f = useCurrentFrame();
  const g = useGround();
  const i = TIMES.filter(([t]) => f >= t).length - 1;
  const p = at(f, TIMES[i][0], 14, ease.out);
  return (
    <div style={{ position: 'absolute', left: 120, top: 92, color: g.ink, fontFamily: fonts.inter, display: 'flex', alignItems: 'baseline', gap: 26, opacity: p }}>
      <span style={{ fontSize: 56, fontWeight: 560, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{TIMES[i][1]}</span>
      <span style={{ fontSize: 36, opacity: 0.7 }}>{TIMES[i][2]}</span>
    </div>
  );
};

// the sky: the ground's own art, a low sun that climbs behind the phone as the hours pass
const Sun: React.FC<{ c: string; y: number; r: number }> = ({ c, y, r }) => {
  const f = useCurrentFrame();
  return <div style={{ position: 'absolute', left: 1370 - r, top: y - r - f * 0.05, width: r * 2, height: r * 2, borderRadius: '50%', background: c }} />;
};

const Booked: React.FC<{ time: string; tone: string }> = ({ time, tone }) => (
  <div style={{ width: 560, borderRadius: 40, background: '#fff', color: '#1E1A2B', overflow: 'hidden', boxShadow: '0 0 0 2px rgba(0,0,0,.08)' }}>
    <div style={{ background: tone, color: '#fff', padding: '24px 32px', fontSize: 46, fontWeight: 620, letterSpacing: '-0.02em' }}>Booked</div>
    <div style={{ padding: '24px 32px 30px' }}>
      <div style={{ fontSize: 48, fontWeight: 620, letterSpacing: '-0.025em' }}>Cut and colour</div>
      <div style={{ fontSize: 46, marginTop: 8, lineHeight: 1.3 }}>Saturday, {time}<br />with Nadia</div>
      <div style={{ fontSize: 44, marginTop: 18, paddingTop: 18, borderTop: '2px solid #E8E4EE', display: 'flex', justifyContent: 'space-between' }}><span>Deposit paid</span><span style={{ fontWeight: 620 }}>$30</span></div>
    </div>
  </div>
);

// what the owner finds in the morning: Saturday, full
const DAY: [string, string, string, number, number, string][] = [
  ['Nadia', 'Cut and colour', 'Ana B.', 0.9, 2, '#FF6F4E'], ['Nadia', 'Blow-dry', 'Priya S.', 3.1, 1, '#F2B544'], ['Nadia', 'Balayage', 'Jo K.', 4.3, 2.2, '#7C8CF8'],
  ['Theo', 'Skin fade', 'Marcus L.', 0, 0.9, '#7C8CF8'], ['Theo', 'Beard trim', 'Sam W.', 1.1, 0.8, '#F2B544'], ['Theo', 'Cut', 'Leo P.', 2.2, 1.2, '#FF6F4E'], ['Theo', 'Cut and wash', 'Ivy D.', 3.7, 1.4, '#41B58A'], ['Theo', 'Skin fade', 'Omar R.', 5.4, 1, '#7C8CF8'],
  ['Bea', 'Highlights', 'Tess M.', 0.4, 2.3, '#41B58A'], ['Bea', 'Fringe trim', 'Kim H.', 2.9, 0.8, '#F2B544'], ['Bea', 'Colour', 'Rosa V.', 4.0, 2.4, '#FF6F4E'],
];
const Diary: React.FC = () => {
  const f = useCurrentFrame();
  DAY.forEach((_, i) => useCue(T.diary + 14 + i * 5, 'pop', 0.8));
  const col = (n: string) => ['Nadia', 'Theo', 'Bea'].indexOf(n);
  const u = 112;
  const rise = at(f, T.diary, 22, ease.soft);
  return (
    <div data-card="" style={{ position: 'absolute', left: 800, top: 90 + mix(rise, 260, 0) - (f - T.diary) * 0.16, width: 1010, height: 1040, background: '#fff', borderRadius: 40, color: '#1E1A2B', boxShadow: '0 60px 120px rgba(120,60,20,.22), 0 0 0 2px rgba(60,30,10,.05)', fontFamily: fonts.inter, overflow: 'hidden' }}>
      <div style={{ padding: '34px 44px 22px', fontSize: 46, fontWeight: 640, letterSpacing: '-0.025em' }}>Saturday</div>
      {['Nadia', 'Theo', 'Bea'].map((n, i) => <div key={n} style={{ position: 'absolute', left: 130 + i * 290, top: 118, fontSize: 34, color: '#6E6880' }}>{n}</div>)}
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} style={{ position: 'absolute', left: 0, right: 0, top: 184 + i * u, borderTop: '2px solid #EFEBF3' }}><span style={{ position: 'absolute', left: 36, top: 8, fontSize: 30, color: '#8D879C' }}>{9 + i}</span></div>
      ))}
      {DAY.map(([who, what, name, from, len, c], i) => {
        const p = at(f, T.diary + 14 + i * 5, 14, (t) => 1 - Math.exp(-6 * t) * Math.cos(7 * t));
        return (
          <div key={i} style={{ position: 'absolute', left: 116 + col(who) * 290, top: 190 + from * u, width: 276, height: len * u - 12, borderRadius: 18, background: c, color: c === '#F2B544' ? '#2B1B00' : '#fff', padding: '12px 18px', boxSizing: 'border-box', transform: `scale(${mix(p, 0.6, 1)})`, opacity: clamp(p * 2), overflow: 'hidden' }}>
            <div style={{ fontSize: 32, fontWeight: 620, letterSpacing: '-0.02em', lineHeight: 1.1 }}>{what}</div>
            {len >= 1 && <div style={{ fontSize: 30, opacity: 0.85, marginTop: 4 }}>{name}</div>}
          </div>
        );
      })}
    </div>
  );
};

export const Film: React.FC = () => (
  <Stage
    look={LOOK}
    product="Paloma"
    grounds={[
      { at: 0, color: '#171B3A', art: <Sun c="#242A57" y={980} r={430} /> },
      { at: T.late - 30, color: '#FFB08F', ink: '#3A1420', how: 'up', dur: 26, art: <Sun c="#FF8A66" y={880} r={450} /> },
      { at: T.gap - 24, color: '#FFE3BE', ink: '#3A1420', how: 'up', dur: 26, art: <Sun c="#FFC978" y={620} r={470} /> },
      { at: T.who, color: '#FF6F4E', ink: '#FFF3E4', how: 'circle', from: { x: 1300, y: 560 }, dur: 20 },
      { at: T.offer, color: '#FFE3BE', ink: '#3A1420' },
    ]}
  >
    <Part from={0} to={T.diary} over><Time /></Part>
    <Talk
      enter={-14}
      leave={T.diary - 8}
      title="Studio Nadia"
      avatar={<div style={{ width: 78, height: 78, background: LOOK.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Dove s={58} c="#fff" /></div>}
      me="#4C5BE8"
      them="#EDEBF5"
      screen="#FFFFFF"
      views={[
        { at: -14, x: 1380, y: 640, zoom: 0.8, roll: -3 },
        { at: T.slots - 10, x: 1380, y: 540, zoom: 0.72, roll: 2 },
        { at: T.card - 6, x: 1330, y: 430, zoom: 0.96, roll: -2 },
        { at: T.late - 20, x: 1390, y: 560, zoom: 0.72, roll: 3 },
        { at: T.moved - 4, x: 1360, y: 470, zoom: 0.86, roll: -1 },
        { at: T.gap - 16, x: 1380, y: 560, zoom: 0.72, roll: -3 },
        { at: T.filled - 4, x: 1340, y: 430, zoom: 0.94, roll: 2 },
      ]}
      messages={[
        { at: T.hi, from: 'me', text: 'hi! any chance of a cut and colour this saturday?', typing: 34 },
        { at: T.slots, from: 'them', text: 'Yes! Nadia has 10:30, Theo has 2:15. Which suits you?', typing: 26, does: 'answers every text in seconds' },
        { at: T.pick, from: 'me', text: 'nadia please 🙏', typing: 22 },
        { at: T.card, from: 'them', card: <Booked time="10:30" tone="#4C5BE8" />, typing: 24, does: 'books the chair and takes the deposit' },
        { at: T.late, from: 'me', text: 'sorry, could we make it 11?', typing: 24 },
        { at: T.moved, from: 'them', text: 'Done. 11:00 with Nadia. See you Saturday!', typing: 26, does: 'moves it when plans change' },
        { at: T.gap, from: 'them', text: 'Theo is free at 1:10 today if you know someone?', typing: 24 },
        { at: T.gap + 40, from: 'me', text: 'my brother! yes', typing: 22 },
        { at: T.filled, from: 'them', text: "He's in. 1:10 with Theo.", typing: 20, does: 'fills the gap when someone cancels' },
        { at: T.filled + 50, from: 'me', text: 'you’re a lifesaver', typing: 20 },
      ]}
    />
    <Part from={T.diary} to={T.who} does="fills Saturday before you open"><Diary /></Part>
    <Say
      lines={[
        { at: 8, until: 92, text: 'The salon is closed.\nThe phone is *not.*', role: 'problem', place: 'left', size: 108 },
        { at: T.slots, until: T.card - 14, text: 'Paloma answers your salon’s texts', role: 'what', place: 'left', size: 108 },
        { at: T.card, until: T.late - 34, text: 'Books the chair', place: 'left', size: 124, sub: 'and takes the deposit' },
        { at: T.late + 4, until: T.gap - 30, text: 'Moves it when plans do', place: 'left', size: 116 },
        { at: T.gap + 6, until: T.diary - 10, text: 'Fills the gap when someone cancels', place: 'left', size: 104 },
        { at: T.diary + 6, until: T.who - 6, text: 'You open to a full Saturday', place: { x: 120, y: 190, w: 620, h: 700, valign: 'middle' }, size: 116 },
        { at: T.who + 10, until: T.offer - 4, text: 'For salons with their hands full', role: 'who', size: 200, sub: 'One number for every chair in the shop' },
        { at: T.offer + 4, until: T.lockup - 4, text: 'The first month is on us', role: 'offer', size: 176, sub: 'Then $29 a month, no contract' },
      ]}
    />
    <Lockup at={T.lockup} how="flood" from={{ x: W / 2 - 80, y: 460, w: 160, h: 160 }} color="#171B3A" ink="#FFF3E4" layout="stack" mark={<Dove s={230} c={LOOK.accent} />} markSize={230} name="Paloma" nameSize={190} address="paloma.chat" offer="First month free" />
    <Score music={{ src: 'music/thread.mp3', startFrom: 0, volume: 0.6 }} />
  </Stage>
);

export const duration = T.end;
