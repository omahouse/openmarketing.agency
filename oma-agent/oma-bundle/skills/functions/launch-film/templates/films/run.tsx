// A worked film in the form `run`: one request goes in, the product does the job, the result comes out
// (references/forms.md). Tidewell, the made-up meeting-notes product of the play's example.md. Read it for how the pieces
// fit; never reuse its words, data, colours or timings.
//
// What makes it this product's film: one sentence. It is said out loud, and every later shot is that same sentence, in a
// new place: the decision, the issue, the message, the shipped button. The voice line under it is the only ornament.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { at, clamp, ease, fonts, mix, rand } from '../../kit';
import { Arrive, Cursor, Lockup, Look, Part, Product, Say, Score, Stage, STAGE_RIGHT, Type, useCue, useGround, useMove, useStep, W } from './stage';

const LOOK: Look = { ground: '#0F3A2D', ink: '#F1F5E9', accent: '#BDF08A', font: fonts.geist, display: fonts.geist, weight: 420, tracking: -0.035, leading: 1.08, surface: '#F6F8F0', onSurface: '#12281F', line: '#DDE5D6', radius: 26, depth: 'soft', motion: 'calm' };
const MUTE = '#5E7268';

const T = { say: 0, heard: 128, pull: 176, card: 190, issue: 288, file: 370, tell: 446, sent: 514, ship: 568, press: 636, who: 732, ask: 806, found: 878, offer: 974, lockup: 1058, end: 1230 } as const;
export const JOINS: ({ at: number; len: number } | number)[] = [{ at: T.pull, len: 24 }, { at: T.issue - 10, len: 24 }, { at: T.tell - 10, len: 24 }, { at: T.ship - 10, len: 24 }, { at: T.who, len: 20 }, { at: T.ask, len: 16 }, T.offer, { at: T.lockup, len: 24 }];
export const LOCKUP = T.lockup;

// the voice: a row of bars that speaks while the sentence is said, and lies flat when no one talks
const Voice: React.FC<{ y: number; until: number; talk: [number, number][]; w?: number; x?: number }> = ({ y, until, talk, w = W, x = 0 }) => {
  const f = useCurrentFrame();
  const g = useGround();
  if (f >= until) return null;
  const n = Math.round(w / 24);
  const loud = talk.reduce((k, [a, b]) => Math.max(k, at(f, a, 8, ease.out) * (1 - at(f, b, 16, ease.inOut))), 0);
  const out = at(f, until - 12, 12, ease.in);
  return (
    <div style={{ position: 'absolute', left: x, top: y - 90, width: w, height: 180, display: 'flex', alignItems: 'center', gap: 14, opacity: 1 - out }}>
      {Array.from({ length: n }, (_, i) => {
        const env = Math.exp(-(((i - n / 2) / (n * 0.3)) ** 2));
        const v = Math.abs(Math.sin(f * 0.31 + i * 0.7) * Math.sin(f * 0.17 + i * 1.9 + rand(i) * 3));
        return <div key={i} style={{ width: 10, flex: 'none', height: 8 + 160 * env * v * loud, borderRadius: 5, background: i % 7 === 0 ? LOOK.accent : g.ink, opacity: 0.3 + 0.7 * loud }} />;
      })}
    </div>
  );
};

// the sentence as it is heard: words land as they are spoken, then the ones that matter light up. It has begun before the
// film does, so the first frame is already someone talking
const SPOKEN: [string, number, boolean][] = [['So', -14, false], ['let’s', -6, false], ['ship', 8, true], ['the', 14, true], ['export', 19, true], ['button', 29, true], ['on', 41, true], ['Friday.', 45, true], ['Maya,', 66, true], ['can', 75, false], ['you', 79, false], ['take', 83, false], ['it?', 89, false]];
const Heard: React.FC = () => {
  const f = useCurrentFrame();
  const g = useGround();
  const lit = at(f, T.heard, 16, ease.out);
  useMove(T.heard, ...SPOKEN.filter((_, i) => i % 4 === 0).map(([, d]) => T.say + d));
  useCue(T.heard, 'success', 0.9);
  const go = at(f, T.pull, 14, ease.in);
  return (
    <div style={{ position: 'absolute', left: 150, top: 250, width: 1620, color: g.ink, fontSize: 138, lineHeight: 1.12, letterSpacing: '-0.045em', fontWeight: 420, opacity: 1 - go, transform: `translateY(${-go * 60}px)` }}>
      {SPOKEN.map(([w, d, key], i) => {
        const p = at(f, T.say + d, 12, ease.out);
        return <span key={i} style={{ opacity: p * (key ? 1 : mix(lit, 1, 0.3)), color: key && lit > 0.02 ? `color-mix(in srgb, ${LOOK.accent} ${lit * 100}%, ${g.ink})` : undefined, filter: p < 1 ? `blur(${(1 - p) * 8}px)` : undefined }}>{w}{' '}</span>;
      })}
    </div>
  );
};

const Face: React.FC<{ s: number; c: string; t: string }> = ({ s, c, t }) => <div style={{ width: s, height: s, borderRadius: s / 2, background: c, color: '#12281F', fontSize: s * 0.56, fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{t}</div>;

// the decision card (920 x 620, smallest text 32 px)
const Decision: React.FC = () => (
  <div style={{ width: 920, height: 620, padding: 54, boxSizing: 'border-box' }}>
    <div style={{ fontSize: 34, color: MUTE }}>Decided at 10:14</div>
    <div style={{ fontSize: 84, fontWeight: 520, letterSpacing: '-0.04em', lineHeight: 1.04, marginTop: 18 }}>Ship the export button</div>
    <div style={{ marginTop: 44 }}>
      {([['Owner', <span key="o" style={{ display: 'flex', alignItems: 'center', gap: 18 }}><Face s={62} c="#F2B8A0" t="M" />Maya</span>], ['Due', 'Friday'], ['Heard in', 'Monday planning']] as [string, React.ReactNode][]).map(([k, v], i) => (
        <Arrive key={k} start={T.card + 8 + i * 8}>
          <div style={{ display: 'flex', alignItems: 'center', height: 88, borderTop: `2px solid ${LOOK.line}`, fontSize: 40 }}><span style={{ width: 250, color: MUTE }}>{k}</span><span style={{ fontWeight: 520 }}>{v}</span></div>
        </Arrive>
      ))}
    </div>
  </div>
);

// the issue it becomes (1240 x 640, smallest text 32 px)
const Issue: React.FC = () => {
  const filed = useStep(T.file + 11, 12);
  return (
    <div style={{ width: 1240, height: 640, padding: 54, boxSizing: 'border-box', position: 'relative' }}>
      <div style={{ fontSize: 34, color: MUTE }}>New issue in Product</div>
      <div style={{ fontSize: 66, fontWeight: 540, letterSpacing: '-0.035em', marginTop: 20, height: 84 }}><Type text="Ship the export button" start={T.issue + 12} cps={24} caret="#2E7D5B" /></div>
      <div style={{ fontSize: 38, lineHeight: 1.4, color: '#3A5148', marginTop: 16, width: 1080 }}>
        <Arrive start={T.issue + 44}>Agreed on Monday. Exports CSV and PDF from the reports page.</Arrive>
      </div>
      <div style={{ display: 'flex', gap: 18, marginTop: 40 }}>
        {['Maya', 'Friday', 'High'].map((t, i) => <Arrive key={t} start={T.issue + 54 + i * 6}><div style={{ fontSize: 36, padding: '14px 28px', border: `2.5px solid ${LOOK.line}`, borderRadius: 40 }}>{t}</div></Arrive>)}
      </div>
      <div style={{ position: 'absolute', right: 54, bottom: 50, height: 104, padding: '0 48px', borderRadius: 52, background: filed > 0.5 ? '#CFEFC0' : '#12281F', color: filed > 0.5 ? '#12281F' : '#F6F8F0', fontSize: 42, fontWeight: 540, display: 'flex', alignItems: 'center' }}>{filed > 0.5 ? 'Filed as PRO-218' : 'File it'}</div>
      <Cursor path={[{ at: T.issue + 50, x: 560, y: 560 }, { at: T.file, x: 1090, y: 545, click: true }]} size={58} />
    </div>
  );
};

// the note everyone gets (920 x 660, smallest text 32 px)
const Note: React.FC = () => (
  <div style={{ width: 920, height: 680, padding: 50, boxSizing: 'border-box' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}><div style={{ width: 76, height: 76, borderRadius: 22, background: '#0F3A2D', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Tide s={50} c={LOOK.accent} /></div><div><div style={{ fontSize: 40, fontWeight: 560 }}>Tidewell</div><div style={{ fontSize: 32, color: MUTE }}>to everyone in Monday planning</div></div></div>
    <div style={{ marginTop: 36, fontSize: 44, lineHeight: 1.36, letterSpacing: '-0.015em' }}>
      {['Three things you decided:', 'Export ships Friday, with Maya', 'SSO moves to the Team plan', 'Pricing goes to Ravi by Wednesday'].map((t, i) => (
        <Arrive key={t} start={T.tell + 14 + i * 12}><div style={{ height: 92, display: 'flex', alignItems: 'center', gap: 22, borderTop: i ? `2px solid ${LOOK.line}` : undefined, fontWeight: i === 1 ? 560 : 420 }}>{i > 0 && <span style={{ width: 18, height: 18, borderRadius: 9, background: i === 1 ? '#2E9C6A' : '#B9C8BE', flex: 'none' }} />}{t}</div></Arrive>
      ))}
    </div>
  </div>
);

// Friday: the button itself, pressed. The sentence has become the thing
const Shipped: React.FC = () => {
  const f = useCurrentFrame();
  const hit = T.press + 8;
  const press = f >= hit - 2 && f < hit + 7 ? 1 - Math.abs(f - hit - 1) / 7 : 0;
  const go = at(f, hit + 3, 22, ease.inOut);
  const drop = at(f, hit + 14, 18, ease.out);
  useMove(hit + 16);
  useCue(hit + 3, 'riser');
  useCue(hit + 3, 'impact', 0.9);
  const p = at(f, T.ship, 24, ease.soft);
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 900, height: 250, borderRadius: 125, background: go > 0.5 ? '#2E9C6A' : '#12281F', color: '#F6F8F0', fontSize: 118, fontWeight: 520, letterSpacing: '-0.04em', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 40, transform: `translateY(${mix(p, 160, 60)}px) scale(${mix(p, 0.86, 1) - press * 0.05})`, opacity: clamp(p * 1.8), boxShadow: '0 50px 90px rgba(18,40,31,.25)' }}>
        <svg width={108} height={108} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">{go > 0.5 ? <path d="M4.5 12.5l5 5L19.5 7" /> : <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />}</svg>
        {go > 0.5 ? 'Shipped' : 'Export'}
      </div>
      {['reports.csv', 'reports.pdf'].map((t, i) => (
        <div key={t} style={{ position: 'absolute', left: 560 + i * 430, top: mix(drop, 660, 800 + i * 0), fontSize: 46, color: '#12281F', background: '#fff', borderRadius: 18, padding: '20px 40px', opacity: drop, boxShadow: '0 20px 40px rgba(18,40,31,.16)', transform: `rotate(${mix(drop, 0, i ? 2.5 : -2.5)}deg)` }}>{t}</div>
      ))}
      <Cursor path={[{ at: T.ship + 34, x: 1560, y: 900 }, { at: T.press, x: 1090, y: 640, click: true }]} size={86} />
    </AbsoluteFill>
  );
};

// ask it later: the memory of every meeting
const Later: React.FC = () => {
  const f = useCurrentFrame();
  useMove(T.found, T.found + 32);
  useCue(T.found, 'success', 1.1);
  const a = at(f, T.found, 20, ease.soft);
  const box = at(f, T.ask, 22, ease.soft);
  return (
    <>
      <div data-card="" style={{ position: 'absolute', left: 260, top: 330 + mix(box, 60, 0) - a * 70, width: 1400, height: 176, borderRadius: 88, background: LOOK.surface, color: LOOK.onSurface, display: 'flex', alignItems: 'center', padding: '0 70px', boxSizing: 'border-box', fontSize: 68, letterSpacing: '-0.03em', opacity: box, boxShadow: '0 40px 80px rgba(0,0,0,.2)' }}><Type text="Why did we wait on SSO?" start={T.ask + 14} cps={20} caret="#2E7D5B" /></div>
      <div data-card="" style={{ position: 'absolute', left: 260, top: 500 + mix(a, 60, 0), width: 1400, height: 330, borderRadius: 44, background: LOOK.accent, color: '#12281F', padding: '44px 70px', boxSizing: 'border-box', opacity: a }}>
        <div style={{ fontSize: 62, lineHeight: 1.18, letterSpacing: '-0.03em', fontWeight: 480 }}>Two customers asked for audit logs first. Ravi raised it on 4 February.</div>
        <div style={{ fontSize: 36, marginTop: 26, opacity: 0.75 * at(f, T.found + 32, 14, ease.out) }}>From Pricing review, 21 minutes in</div>
      </div>
    </>
  );
};

const Tide: React.FC<{ s: number; c: string }> = ({ s, c }) => (
  <svg width={s} height={s} viewBox="0 0 100 100" fill="none" stroke={c} strokeWidth={12} strokeLinecap="round"><path d="M10 36C24 18 38 18 50 36S76 54 90 36" /><path d="M10 68C24 50 38 50 50 68S76 86 90 68" /></svg>
);

export const Film: React.FC = () => (
  <Stage
    look={LOOK}
    product="Tidewell"
    grounds={[{ at: T.issue - 10, color: '#DCE8D0', ink: '#12281F', how: 'up', dur: 22 }, { at: T.tell - 10, color: '#F2B8A0', ink: '#2B120A', how: 'up', dur: 22 }, { at: T.ship - 8, color: '#BDF08A', ink: '#12281F', how: 'circle', from: { x: 960, y: 600 }, dur: 20 }, { at: T.who, color: '#0F3A2D' }]}
  >
    <Voice y={900} until={T.issue - 10} talk={[[T.say - 8, T.say + 96]]} />
    <Part from={0} to={T.pull + 14}><Heard /></Part>
    <Product w={920} h={620} minText={34} stage={STAGE_RIGHT} enter={T.card} leave={T.issue - 16} does="catches decisions while you talk" focus={[{ at: T.card, box: { x: 20, y: 20, w: 880, h: 580 } }]}><Decision /></Product>
    <Product w={1240} h={640} minText={34} stage={{ x: 340, y: 270, w: 1240, h: 760 }} enter={T.issue} leave={T.tell - 16} does="files the issue where work happens" focus={[{ at: T.issue, box: { x: 20, y: 20, w: 1168, h: 600 } }]}><Issue /></Product>
    <Product w={920} h={680} minText={32} stage={STAGE_RIGHT} enter={T.tell} leave={T.ship - 14} does="tells everyone who was there" focus={[{ at: T.tell, box: { x: 20, y: 20, w: 880, h: 640 } }]}><Note /></Product>
    <Part from={T.ship} to={T.who}><Shipped /></Part>
    <Part from={T.ask} to={T.offer} does="answers for every meeting you ever had"><Later /></Part>
    <Say
      lines={[
        { at: T.card + 14, until: T.issue - 18, text: 'Tidewell hears the *decision*', role: 'what', place: 'left', size: 112 },
        { at: T.issue + 4, until: T.tell - 18, text: 'Files it where the work is', place: { x: 160, y: 70, w: W - 320, h: 160, align: 'center', valign: 'middle' }, size: 104 },
        { at: T.tell + 6, until: T.ship - 14, text: 'Tells everyone who was there', place: 'left', size: 108 },
        { at: T.ship + 6, until: T.who - 8, text: 'And on Friday, it ships', place: { x: 160, y: 110, w: W - 320, h: 200, align: 'center', valign: 'middle' }, size: 132 },
        { at: T.who + 2, until: T.ask - 12, text: 'For product teams with too many meetings', role: 'who', size: 156 },
        { at: T.ask + 2, until: T.found - 2, text: 'Ask it anything you agreed', place: { x: 160, y: 90, w: W - 320, h: 180, align: 'center', valign: 'middle' }, size: 104 },
        { at: T.offer, until: T.lockup - 6, text: 'Free for teams of ten', role: 'offer', size: 200, sub: 'Then $8 a person a month' },
      ]}
    />
    <Lockup at={T.lockup} how="rise" mark={<Tide s={170} c={LOOK.accent} />} markSize={170} name="Tidewell" nameSize={200} address="tidewell.app" offer="Free for teams of ten" />
    <Score music={{ src: 'music/run.mp3', startFrom: 0, volume: 0.6 }} />
  </Stage>
);

export const duration = T.end;
