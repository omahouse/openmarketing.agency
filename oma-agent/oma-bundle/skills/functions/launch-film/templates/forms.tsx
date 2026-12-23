// The set pieces a launch film's form is built from (references/forms.md says which form suits which product).
// Copy beside stage.tsx as src/films/main/forms.tsx and use the ones your form needs, with the stage's own blocks and any
// piece of cinetic's library. Every piece reads the film's `Look`, so the same piece looks different in every brand.
//
//   <Big>      one large thing doing what the words beside it say                                   (any form)
//   <Ask>      the request at full size: typed, sent, then kept small over the work it started      (form: run)
//   <Flight>   the camera inside the interface: tilted planes of real screens, flown detail to detail (form: flight)
//   <Talk>     a conversation, in a phone or straight on the ground: typed, sent, answered            (form: thread)
//   <Rapid>    the work, full frame, one after another                                               (form: work)
//   <Wall>     the work, all of it: the camera pulls from one item to the wall and lands on another   (form: work)
//   <Sheet>    a real object of the old way (a form, a list, a note), landing with weight             (form: turn)
//   <Lift>     the words leaving the old object and becoming the product's own rows                   (form: turn)
//   <Wires>    a drawing that builds itself: boxes, lines, light running along them, a break, a fix   (form: system)
//
// Each takes `does` where the product does something for the viewer; a film shows four or more.
import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { at, clamp, ease, live, logMix, luminance, mix, settle, softShadow } from '../../kit';
import { Act, actStyle, Box, cardDepth, COLUMN, CueKind, H, LASTS, MIN_TEXT, pushCue, refuse, useDoes, useGround, useLook, useMove, useRegistry, useSection, W } from './stage';

const FULL: Box = { x: 0, y: 0, w: W, h: H };

/** A camera key over a flat world: the world point (x, y) comes to the middle of the frame at `zoom`. */
export type View = {
  at: number;
  x: number;
  y: number;
  zoom: number;
  tilt?: number;
  turn?: number;
  roll?: number;
  /** Half-life in frames: 5 snappy, 9 default, 14 slow. */
  hl?: number;
  /** Jump there on the frame instead of travelling: a cut on the beat. */
  cut?: boolean;
  does?: string;
};
/** Where the camera is. Each key is a settle added to the last, so a new move bends out of the one before it; between keys
 *  it keeps gliding the way it was going, so a hold is never dead still. */
const viewAt = (f: number, keys: View[], glide = 1) => {
  const v = { x: keys[0].x, y: keys[0].y, z: Math.log(keys[0].zoom), tilt: keys[0].tilt ?? 0, turn: keys[0].turn ?? 0, roll: keys[0].roll ?? 0 };
  let i0 = 0;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (f >= b.at) i0 = i;
    const p = b.cut ? (f >= b.at ? 1 : 0) : settle(f, b.at, b.hl ?? 9);
    v.x += (b.x - a.x) * p;
    v.y += (b.y - a.y) * p;
    v.z += (Math.log(b.zoom) - Math.log(a.zoom)) * p;
    v.tilt += ((b.tilt ?? 0) - (a.tilt ?? 0)) * p;
    v.turn += ((b.turn ?? 0) - (a.turn ?? 0)) * p;
    v.roll += ((b.roll ?? 0) - (a.roll ?? 0)) * p;
  }
  const t = Math.max(0, f - keys[i0].at);
  return { ...v, zoom: Math.exp(v.z + glide * Math.min(0.09, t * 0.0007)) };
};
/** How far a set piece has gone. It fades over 8 frames from `leave`; with `cut` it is gone on that frame, for a cut to the
 *  next shot on the beat. */
const leaving = (f: number, leave: number, cut?: boolean) => (f < leave ? 0 : cut ? 1 : at(f, leave, 8, ease.in));
/** The frame it is off the screen, for the checks. */
const offBy = (leave: number, cut?: boolean) => leave + (cut ? 0 : 6);
/** What is inside a piece while the piece is off the screen: mounted and hidden, so the clicks, keys, counts and changes in it
 *  stay in the score and in the checks. */
const Offstage: React.FC<{ children?: React.ReactNode }> = ({ children }) => (children ? <div style={{ display: 'none' }}>{children}</div> : null);

// ---------------------------------------------------------------------------------------------------------------------
// run: the request

/**
 * The request at full size: the viewer reads it as their own. It types from `at`, is sent at `send`, then travels to `to`
 * (small, over the work it started) and stays there until `leave`. `kind`: field (a card with a send button), terminal
 * (a prompt sign, the mono face), line (straight on the ground). `children`: what comes straight back (a terminal's replies),
 * placed by you on the frame; it shows from `send`, moves with the request and leaves with it.
 */
export const Ask: React.FC<{
  text: string;
  at: number;
  send: number;
  leave: number;
  /** Gone on the frame `leave`, for a cut to the next shot; default: it fades over 8 frames. */
  cut?: boolean;
  kind?: 'field' | 'terminal' | 'line';
  size?: number;
  box?: Box;
  to?: Box;
  cps?: number;
  hint?: string;
  prompt?: string;
  mono?: string;
  children?: React.ReactNode;
}> = ({ text, at: start, send, leave, cut, kind = 'field', size = 76, box = { x: 230, y: 380, w: 1460, h: 320 }, to = { x: 140, y: 56, w: 1640, h: 112 }, cps = 20, hint, prompt = '$', mono = 'Geist Mono Variable, ui-monospace, monospace', children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const g = useGround(start);
  const reg = useRegistry();
  const per = fps / cps;
  const typedBy = start + Math.ceil(text.length * per);
  if (typedBy > send - 4) refuse(`<Ask> "${text.slice(0, 40)}" is still typing when it is sent: send it at frame ${typedBy + 8} or later, or raise cps`);
  reg.uses++;
  for (let i = 0; i < text.length; i++) pushCue(reg, start + Math.round(i * per), 'key', 1);
  pushCue(reg, send, 'click', 1.1);
  useMove(start, send + 4);
  useSection('Ask', Math.max(0, start - 16), children ? leave : send + 12, 'the request', children ? FULL : box);
  // off screen: what comes back stays mounted (hidden) so its sounds and changes stay in the score and the checks
  if (f < start - 16 || f > leave + 8) return children ? <div style={{ display: 'none' }}>{children}</div> : null;
  const pIn = at(f, start - 16, l.pace.in, l.pace.curve);
  const go = at(f, send + 4, 18, ease.inOut);
  const q = leaving(f, leave, cut);
  const n = clamp(Math.floor((f - start) / per) + 1, 0, text.length);
  const s1 = clamp((to.h * 0.4) / size, 34 / size, 1);
  const s = mix(go, size, size * s1);
  const b = { x: mix(go, box.x, to.x), y: mix(go, box.y, to.y), w: mix(go, box.w, to.w), h: mix(go, box.h, to.h) };
  const press = f >= send - 2 && f < send + 6 ? 1 - Math.abs(f - send - 1) / 7 : 0;
  const field = kind === 'field';
  const btn = Math.min(104, b.h * 0.62);
  const caret = f < send && Math.floor(Math.max(0, f - typedBy) / 14) % 2 === 0;
  // held, it drifts, rolls and comes forward from its own middle, as every shot does
  const idle = live(f, { fps, drift: l.pace.drift, push: l.pace.push, start: start - 16, roll: l.pace.roll, seed: start + 5 });
  const life = `translate(${idle.x}px, ${idle.y * 0.5}px) rotate(${idle.rotate}deg) scale(${Math.min(1.04, idle.scale)})`;
  const request = (
    <div style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, opacity: clamp(pIn * 1.5) * (1 - q), transform: `translateY(${mix(pIn, 50, 0)}px) scale(${mix(clamp(pIn, 0, 1.1), 0.96, 1) - press * 0.012})` }}>
      <div
        data-card={field || kind === 'terminal' ? '' : undefined}
        style={{
          position: 'absolute',
          inset: 0,
          boxSizing: 'border-box',
          display: 'flex',
          alignItems: mix(go, 0, 1) > 0.5 ? 'center' : field ? 'flex-start' : 'center',
          padding: field ? `${mix(go, 52, 0)}px ${mix(go, 60, 30)}px` : kind === 'terminal' ? '0 56px' : 0,
          borderRadius: field || kind === 'terminal' ? Math.min(l.radius * 1.5, b.h / 2) : 0,
          background: field ? l.surface : kind === 'terminal' ? (l.dark ? 'rgba(255,255,255,.05)' : l.ink) : undefined,
          color: field ? l.onSurface : kind === 'terminal' ? (l.dark ? g.ink : l.ground) : g.ink,
          boxShadow: field || (l.depth === 'outline' && kind === 'terminal') ? cardDepth(l, 5, g.color) : undefined,
          fontFamily: kind === 'terminal' ? mono : field ? l.font : l.display,
          fontSize: s,
          fontWeight: kind === 'terminal' ? 450 : field ? 460 : l.weight,
          letterSpacing: kind === 'terminal' ? '-0.02em' : `${l.tracking * 0.7}em`,
          lineHeight: 1.2,
          whiteSpace: go > 0.4 ? 'nowrap' : 'pre-wrap',
          overflow: 'hidden',
        }}
      >
        {kind === 'terminal' && <span style={{ color: l.accent, marginRight: '0.6em' }}>{prompt}</span>}
        <span style={{ paddingRight: field ? btn + 30 : 0 }}>
          {n === 0 && hint && f < start ? <span style={{ opacity: 0.38 }}>{hint}</span> : text.slice(0, f < start ? 0 : n)}
          <span style={{ display: 'inline-block', width: Math.max(4, s * 0.055), height: s * 0.98, marginLeft: s * 0.05, verticalAlign: '-0.14em', background: l.accent, opacity: caret ? 1 : 0 }} />
        </span>
      </div>
      {field && (
        <div
          style={{
            position: 'absolute',
            right: mix(go, 40, 22),
            bottom: mix(go, 36, (b.h - btn) / 2),
            width: btn,
            height: btn,
            borderRadius: l.radius < 6 ? l.radius : l.radius < 20 ? btn * 0.28 : btn / 2,
            background: l.accent,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${1 - press * 0.14})`,
            opacity: 1 - go * 0.0,
          }}
        >
          <svg width={btn * 0.46} height={btn * 0.46} viewBox="0 0 24 24" fill="none" stroke={luminance(l.accent) > 0.5 ? '#111318' : '#fff'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            {go > 0.6 ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <path d="M12 19V5M6 11l6-6 6 6" />}
          </svg>
        </div>
      )}
    </div>
  );
  return (
    <AbsoluteFill style={{ transform: life, transformOrigin: `${b.x + b.w / 2}px ${b.y + b.h / 2}px` }}>
      {request}
      {children && <div style={{ display: f < send ? 'none' : undefined, opacity: 1 - q }}>{children}</div>}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// flight: the camera inside the interface

export type Plane = {
  id: string;
  /** Its size, and where its top left corner sits in the world, px. `z` lifts it toward the viewer. */
  w: number;
  h: number;
  x: number;
  y: number;
  z?: number;
  /** A 2x capture in public/ (then w, h are its pixel size), or the panel rebuilt as a node. */
  src?: string;
  node?: React.ReactNode;
  /** Its smallest text, px. */
  minText: number;
  bare?: boolean;
  /** Frame it arrives (rising into its place); default: there from the start. */
  enter?: number;
};
export type Stop = {
  at: number;
  /** The plane, and the region of it to frame, in the plane's own px. */
  on: string;
  box: Box;
  /** Degrees. tilt leans the far edge away (20 to 55 reads as flying over it), turn and roll bank the camera. */
  tilt?: number;
  turn?: number;
  roll?: number;
  hl?: number;
  cut?: boolean;
  does?: string;
  /** Where on the frame the region rests. Default: the middle of what `clear` leaves free. */
  to?: { x: number; y: number };
  /** The side of the frame kept clear for words: the interface falls away into the ground there, and the camera fits the
   *  region into the rest. */
  clear?: 'left' | 'right' | 'top' | 'bottom';
  /** A passing wide view, its text not meant to be read: the next stop follows within 1.7 s. */
  wide?: boolean;
};
/**
 * One continuous flight over the product's own surface. The camera banks from stop to stop and keeps gliding while it
 * rests; everything outside the stop falls into the dark (or the paper) of the ground. Give it three or more stops, no two
 * at the same angle, and let the words sit in the empty side of the frame.
 */
export const Flight: React.FC<{
  planes: Plane[];
  stops: Stop[];
  enter: number;
  leave: number;
  /** Gone on the frame `leave`, for a cut to the next shot; default: it fades over 8 frames. */
  cut?: boolean;
  /** How much of the frame stays lit round the stop, 0.4 (a pool of light) to 1.2 (all of it). */
  light?: number;
  perspective?: number;
}> = ({ planes, stops, enter, leave, cut, light = 0.95, perspective = 2600 }) => {
  const f = useCurrentFrame();
  const l = useLook();
  const g = useGround(enter + 4);
  const reg = useRegistry();
  const { fps } = useVideoConfig();
  const byId = Object.fromEntries(planes.map((p) => [p.id, p]));
  const keys = stops.map((s) => {
    const p = byId[s.on];
    if (!p) refuse(`<Flight> stop at frame ${s.at}: no plane has the id "${s.on}"`);
    const side = s.clear === 'left' || s.clear === 'right';
    const room = { w: W * (side ? 0.62 : 0.9), h: H * (s.clear && !side ? 0.72 : 0.86) };
    const zoom = Math.min(room.w / s.box.w, room.h / s.box.h);
    if (p.src && zoom > 1.3) refuse(`<Flight> stop at frame ${s.at}: the capture would show at ${zoom.toFixed(2)}x its pixels. Frame at least ${Math.ceil(room.w / 1.3)} px across or ${Math.ceil(room.h / 1.3)} px down`);
    const next = stops[stops.indexOf(s) + 1];
    if (s.wide && (!next || next.at - s.at > 52)) refuse(`<Flight> the wide view at frame ${s.at} stays ${next ? next.at - s.at : leave - s.at} frames: its text is too small to read, so move on within 52`);
    if (!s.wide && zoom * p.minText < MIN_TEXT - 4) refuse(`<Flight> stop at frame ${s.at}: its ${p.minText} px text shows at ${(zoom * p.minText).toFixed(0)} px. Frame a smaller region (at most ${Math.floor((room.w * p.minText) / 26)} px across)`);
    const to = s.to ?? { x: W * (s.clear === 'left' ? 0.67 : s.clear === 'right' ? 0.33 : 0.5), y: H * (s.clear === 'top' ? 0.6 : s.clear === 'bottom' ? 0.4 : 0.5) };
    return { ...s, to, x: p.x + s.box.x + s.box.w / 2, y: p.y + s.box.y + s.box.h / 2, zoom, z0: p.z ?? 0 };
  });
  for (const s of stops) useDoes(s.at, s.does);
  useMove(...stops.map((s) => s.at));
  for (const s of stops.slice(1)) pushCue(reg, s.at + (s.cut ? 0 : 5), s.cut ? 'pop' : 'whoosh', s.cut ? 1 : 0.8);
  useSection('Flight', enter + 1, offBy(leave, cut), `the flight entering at frame ${enter}`, FULL);
  // off screen: the panels stay mounted (hidden) so the counts, clicks and changes in them stay in the score and the checks
  if (f < enter || f > leave + 8) return <div style={{ display: 'none' }}>{planes.map((p) => <React.Fragment key={p.id}>{p.node}</React.Fragment>)}</div>;
  const v = viewAt(f, keys, 1.3);
  let tx = keys[0].to.x;
  let ty = keys[0].to.y;
  let zz = keys[0].z0;
  for (let i = 1; i < keys.length; i++) {
    const p = keys[i].cut ? (f >= keys[i].at ? 1 : 0) : settle(f, keys[i].at, keys[i].hl ?? 9);
    tx += (keys[i].to.x - keys[i - 1].to.x) * p;
    ty += (keys[i].to.y - keys[i - 1].to.y) * p;
    zz += (keys[i].z0 - keys[i - 1].z0) * p;
  }
  const idle = live(f, { fps, drift: l.pace.drift, push: 0, start: enter, roll: 0.35, seed: planes.length });
  const pIn = enter <= 0 ? mix(at(f, enter, 24, ease.soft), 0.7, 1) : at(f, enter, 24, ease.soft);
  const q = leaving(f, leave, cut);
  const sides = { left: 0, right: 0, top: 0, bottom: 0 };
  keys.forEach((k, i) => {
    const p = i === 0 ? 1 : k.cut ? (f >= k.at ? 1 : 0) : settle(f, k.at, k.hl ?? 9);
    const before = i ? keys[i - 1].clear : undefined;
    if (before) sides[before] -= p;
    if (k.clear) sides[k.clear] += p;
  });
  const deg = { left: 90, right: 270, top: 180, bottom: 0 };
  const fog = `radial-gradient(ellipse ${light * 78}% ${light * 92}% at ${(tx / W) * 100}% ${(ty / H) * 100}%, transparent 46%, ${g.color} 104%)`;
  return (
    <AbsoluteFill style={{ opacity: clamp(pIn * 1.6) * (1 - q), overflow: 'hidden' }}>
      <AbsoluteFill style={{ perspective, perspectiveOrigin: `${tx}px ${ty}px` }}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 1,
            height: 1,
            transformStyle: 'preserve-3d',
            transform:
              `translate3d(${tx + idle.x}px, ${ty + idle.y}px, ${mix(pIn, 260, 0) + q * 500}px) rotateX(${v.tilt}deg) rotateY(${v.turn}deg) rotateZ(${v.roll + idle.rotate}deg) ` +
              `scale(${v.zoom}) translate3d(${-v.x}px, ${-v.y}px, ${-zz}px)`,
          }}
        >
          {planes.map((p) => {
            const a = p.enter === undefined ? 1 : at(f, p.enter, 18, l.pace.curve);
            if (a <= 0) return <div key={p.id} style={{ display: 'none' }}>{p.node}</div>;
            const off = Math.abs((p.z ?? 0) - zz);
            return (
              <div
                key={p.id}
                style={{
                  position: 'absolute',
                  left: p.x,
                  top: p.y,
                  width: p.w,
                  height: p.h,
                  transform: `translateZ(${(p.z ?? 0) + mix(a, 220, 0)}px)`,
                  opacity: clamp(a * 1.5),
                  filter: off > 60 ? `blur(${Math.min(9, off / 45)}px)` : undefined,
                  background: p.bare ? undefined : l.surface,
                  color: l.onSurface,
                  borderRadius: l.radius,
                  boxShadow: p.bare ? undefined : l.dark ? `0 0 0 1.5px ${l.line}, 0 60px 120px rgba(0,0,0,.5)` : softShadow(5, g.color),
                  overflow: 'hidden',
                  fontFamily: l.font,
                }}
              >
                {p.src ? <Img src={staticFile(p.src)} style={{ width: p.w, height: p.h, display: 'block' }} /> : p.node}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: fog, pointerEvents: 'none' }} />
      {(Object.keys(sides) as (keyof typeof sides)[]).map((k) =>
        sides[k] > 0.01 ? <AbsoluteFill key={k} style={{ opacity: clamp(sides[k]), background: `linear-gradient(${deg[k]}deg, ${g.color} ${k === 'left' || k === 'right' ? 22 : 15}%, transparent ${k === 'left' || k === 'right' ? 44 : 38}%)`, pointerEvents: 'none' }} /> : null,
      )}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// thread: told in messages

export type Msg = {
  /** Frame the message lands. */
  at: number;
  from: 'me' | 'them';
  text?: string;
  /** A card in the message (a ticket, a map, a photo, a result), drawn 560 px wide in a phone, 900 on the ground. */
  card?: React.ReactNode;
  /** `them`: frames the typing dots show before it lands (default 16). `me`: it is typed into the composer first. */
  typing?: number;
  does?: string;
  /** Frame the message is taken away from the thread again (rare). */
  meta?: string;
};
export type TalkView = { at: number; x: number; y: number; zoom: number; roll?: number; turn?: number; hl?: number; cut?: boolean };

const Dots: React.FC<{ f: number; color: string }> = ({ f, color }) => (
  <div style={{ display: 'flex', gap: 12, padding: '12px 4px' }}>
    {[0, 1, 2].map((i) => (
      <div key={i} style={{ width: 16, height: 16, borderRadius: 8, background: color, opacity: 0.35 + 0.5 * Math.max(0, Math.sin((f - i * 4) * 0.42)), transform: `translateY(${-5 * Math.max(0, Math.sin((f - i * 4) * 0.42))}px)` }} />
    ))}
  </div>
);

/**
 * A conversation with the product. `frame="phone"`: a phone that stays on screen (its own px: 760 x 1560, text 46 px, so a
 * zoom of 0.66 or more reads); `frame="bare"`: the bubbles alone on the ground, large. `me` messages type in the composer
 * and send; `them` messages arrive after the dots; the thread pushes itself up. `views` moves the phone (its centre on the
 * frame, and its zoom): beside a line of words, close on one message, back out.
 */
export const Talk: React.FC<{
  messages: Msg[];
  enter: number;
  leave: number;
  /** Gone on the frame `leave`, for a cut to the next shot; default: it fades over 8 frames. */
  cut?: boolean;
  title?: string;
  avatar?: React.ReactNode;
  frame?: 'phone' | 'bare';
  views?: TalkView[];
  /** Bubble colours: the viewer's, and the product's. */
  me?: string;
  them?: string;
  screen?: string;
  body?: string;
}> = ({ messages, enter, leave, cut, title, avatar, frame = 'phone', views, me, them, screen, body = '#101114' }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const g = useGround(enter + 4);
  const reg = useRegistry();
  const phone = frame === 'phone';
  const vs = views ?? [{ at: enter, x: phone ? 1370 : W / 2, y: H / 2, zoom: phone ? 0.66 : 1 }];
  const typedFrames = (m: Msg) => (m.from === 'me' ? (m.typing ?? Math.round(((m.text ?? '').length * fps) / 24)) : (m.typing ?? 16));
  for (const m of messages) {
    useDoes(m.at, m.does);
    useMove(m.at);
    pushCue(reg, m.at, 'pop', m.from === 'me' ? 0.8 : 1.2);
    if (m.from === 'me' && m.text && phone) {
      reg.uses++;
      const n = m.text.length;
      const d = typedFrames(m);
      for (let i = 0; i < n; i++) pushCue(reg, m.at - 6 - d + Math.round((i * d) / n), 'key', 0.8);
    }
  }
  useMove(...vs.map((v) => v.at));
  const PW = 760;
  const PH = 1560;
  const v = viewAt(f, vs.map((k) => ({ ...k, tilt: 0 })), 0.6);
  // the thread's box on the frame at its widest, for the overlap check with other shots
  const x0 = Math.min(...vs.map((k) => k.x - (phone ? (PW / 2) * k.zoom : 600)));
  const x1 = Math.max(...vs.map((k) => k.x + (phone ? (PW / 2) * k.zoom : 600)));
  useSection('Talk', enter + 1, offBy(leave, cut), `the thread entering at frame ${enter}`, { x: x0, y: 0, w: x1 - x0, h: H });
  const small = vs.find((k) => phone && k.zoom * 46 < MIN_TEXT - 1);
  if (small) refuse(`<Talk> view at frame ${small.at}: a zoom of ${small.zoom} shows its messages at ${(small.zoom * 46).toFixed(0)} px; use 0.65 or more`);
  if (f < enter || f > leave + 8) return <Offstage>{messages.map((m, i) => <React.Fragment key={i}>{m.card}</React.Fragment>)}</Offstage>;
  const pIn = at(f, enter, l.pace.in + 8, l.pace.curve);
  const q = leaving(f, leave, cut);
  const mine = me ?? l.accent;
  const theirs = them ?? (phone ? (l.dark ? '#2A2C33' : '#EDEEF1') : l.surface);
  const onMine = luminance(mine) > 0.45 ? '#111318' : '#FFFFFF';
  const onTheirs = luminance(theirs.startsWith('color-mix') ? g.color : theirs) > 0.4 ? '#15171C' : '#FFFFFF';
  const size = phone ? 46 : 66;
  const typing = messages.find((m) => m.from === 'me' && m.text && f >= m.at - 6 - typedFrames(m) && f < m.at);
  const typedText = typing ? (typing.text ?? '').slice(0, Math.max(0, Math.min((typing.text ?? '').length, Math.ceil(((f - (typing.at - 6 - typedFrames(typing))) / typedFrames(typing)) * (typing.text ?? '').length)))) : '';
  const list = messages.map((m, i) => {
    const waitFrom = m.from === 'them' ? m.at - typedFrames(m) : m.at;
    if (f < waitFrom) return <Offstage key={i}>{m.card}</Offstage>;
    const open = at(f, waitFrom, 9, ease.out);
    const pop = f >= m.at ? at(f, m.at, 12, l.pace.curve) : 1;
    const right = m.from === 'me';
    const prev = messages[i - 1];
    const gap = prev && prev.from === m.from ? 10 : 26;
    const dots = m.from === 'them' && f < m.at;
    const bubble: React.CSSProperties = {
      maxWidth: phone ? 560 : 1000,
      padding: m.card && !dots ? 0 : phone ? '20px 30px' : '30px 44px',
      borderRadius: l.radius < 6 ? 6 : phone ? 40 : 54,
      background: m.card && !dots ? undefined : right ? mine : theirs,
      color: right ? onMine : onTheirs,
      fontSize: size,
      lineHeight: 1.22,
      letterSpacing: '-0.012em',
      transformOrigin: right ? '100% 100%' : '0% 100%',
      transform: `scale(${mix(dots ? open : clamp(pop, 0, 1.2), 0.7, 1)})`,
      opacity: clamp((dots ? open : pop) * 1.6),
      textWrap: 'pretty' as never,
    };
    return (
      <div key={i} style={{ display: 'grid', gridTemplateRows: `${clamp(open)}fr`, width: '100%' }}>
        <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: right ? 'flex-end' : 'flex-start', paddingTop: gap }}>
          <div style={bubble}>{dots ? <Dots f={f} color={onTheirs} /> : (m.card ?? m.text)}</div>
          {dots && <Offstage>{m.card}</Offstage>}
          {m.meta && f >= m.at + 10 && <div style={{ fontSize: phone ? 30 : 38, opacity: 0.55 * at(f, m.at + 10, 8, ease.out), padding: '8px 12px 0', color: phone ? (l.dark ? '#fff' : '#333') : g.ink }}>{m.meta}</div>}
        </div>
      </div>
    );
  });
  const idle = live(f, { fps, drift: l.pace.drift * 0.6, push: 0, start: enter, roll: l.pace.roll, seed: 5 });
  if (!phone)
    return (
      <AbsoluteFill style={{ opacity: clamp(pIn * 1.5) * (1 - q), transform: `translate(${v.x - W / 2 + idle.x}px, ${v.y - H / 2}px) scale(${v.zoom})` }}>
        <div data-card="" style={{ position: 'absolute', left: (W - 1240) / 2, width: 1240, bottom: 120, top: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', overflow: 'hidden', maskImage: 'linear-gradient(to bottom, transparent 0, black 160px)', WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, black 160px)' }}>{list}</div>
      </AbsoluteFill>
    );
  const scr = screen ?? (l.dark ? '#0B0C0F' : '#FFFFFF');
  const onScr = luminance(scr) > 0.4 ? '#111318' : '#FFFFFF';
  return (
    <AbsoluteFill style={{ opacity: clamp(pIn * 1.8) * (1 - clamp(q * 1.4)), perspective: 3200 }}>
      <div
        data-card=""
        style={{
          position: 'absolute',
          left: -PW / 2,
          top: -PH / 2,
          width: PW,
          height: PH,
          transform: `translate(${v.x + idle.x}px, ${v.y + idle.y + mix(pIn, 760, 0) + q * 500}px) scale(${v.zoom}) rotateY(${v.turn}deg) rotate(${v.roll + idle.rotate + mix(clamp(pIn), 5, 0)}deg)`,
          borderRadius: 112,
          background: body,
          boxShadow: `inset 0 0 0 3px rgba(255,255,255,.16), inset 0 0 0 9px ${body}, ${softShadow(6, g.color)}`,
        }}
      >
        <div style={{ position: 'absolute', inset: 20, borderRadius: 94, background: scr, color: onScr, overflow: 'hidden', fontFamily: l.font }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 190, zIndex: 3, background: scr, borderBottom: `2px solid ${luminance(scr) > 0.4 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.1)'}`, display: 'flex', alignItems: 'flex-end', padding: '0 40px 24px', gap: 22, boxSizing: 'border-box' }}>
            {avatar && <div style={{ width: 78, height: 78, borderRadius: 39, overflow: 'hidden', flex: 'none' }}>{avatar}</div>}
            <div style={{ fontSize: 44, fontWeight: 640, letterSpacing: '-0.02em', paddingBottom: avatar ? 12 : 0 }}>{title}</div>
          </div>
          <div style={{ position: 'absolute', top: 26, left: '50%', width: 210, height: 58, marginLeft: -105, borderRadius: 30, background: '#000', zIndex: 4 }} />
          {/* it fills from the top, then scrolls: the auto margin takes the free space, and none once it is full */}
          <div style={{ position: 'absolute', left: 32, right: 32, top: 190, bottom: 156, display: 'flex', flexDirection: 'column-reverse' }}>
            <div style={{ marginBottom: 'auto', width: '100%' }}>{list}</div>
          </div>
          <div style={{ position: 'absolute', left: 28, right: 28, bottom: 42, minHeight: 92, borderRadius: 48, border: `2.5px solid ${luminance(scr) > 0.4 ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.2)'}`, background: scr, display: 'flex', alignItems: 'center', padding: '16px 100px 16px 34px', boxSizing: 'border-box', fontSize: 42, lineHeight: 1.18, zIndex: 3 }}>
            {typedText ? (
              <span>
                {typedText}
                <span style={{ display: 'inline-block', width: 4, height: 44, background: mine, marginLeft: 3, verticalAlign: -8 }} />
              </span>
            ) : (
              <span style={{ opacity: 0.35 }}>Message</span>
            )}
            <div style={{ position: 'absolute', right: 12, bottom: 11, width: 66, height: 66, borderRadius: 33, background: mine, opacity: typedText ? 1 : 0.28, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={onMine} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M6 11l6-6 6 6" />
              </svg>
            </div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// any form: one large thing

/** Where a <Big> with these settings stands at its full size, so something can land on it, point at it or fly off it: `x`, `y`, `w`,
 *  `h` on the frame, and `k`, how much its drawing is enlarged (a point at 40, 60 of the drawing is at x + 40 * k, y + 60 * k). */
export const bigBox = ({ w, h, side = 'right', box, fill = 0.8 }: { w: number; h: number; side?: 'left' | 'right' | 'centre'; box?: Box; fill?: number }): Box & { k: number } => {
  // beside a line it keeps to its own part of the frame: the words' half ends 90 px before the thing begins
  const room: Box = box ?? { x: side === 'right' ? 1040 : 60, y: 0, w: side === 'centre' ? W - 120 : W - 1100, h: H };
  const bleeds = fill > 1;
  const k = Math.min((room.h * fill) / h, bleeds ? Infinity : room.w / w);
  // a bleeding thing keeps its inner edge clear of the words and runs off the outer one
  const cx = !bleeds || box || side === 'centre' ? room.x + room.w / 2 : side === 'right' ? room.x + (w * k) / 2 : room.x + room.w - (w * k) / 2;
  return { x: cx - (w * k) / 2, y: room.y + room.h / 2 - (h * k) / 2, w: w * k, h: h * k, k };
};

/**
 * One thing, as large as the frame allows, doing what the words beside it say: the loaf rises on the frame "rise" grows, the
 * parcel lands as "land" does. `children` is the thing the product handles or makes (a loaf, an invoice, a ticket, a parcel, a
 * chart), drawn in its own px, `w` x `h`; make it a function of its frame when it moves by itself. Give its line `place:
 * 'half-left'` (or `'half-right'` when the thing stands left) and the same act on the same frame:
 *
 *   <Big at={0} until={54} w={320} h={240} act={{ how: 'grow', at: 20 }}><Loaf /></Big>
 *   <Say lines={[{ at: 2, until: 54, text: 'Bread should rise.', place: 'half-left', acts: { rise: { how: 'grow', at: 20 } } }]} />
 *
 * `fill` is the share of the frame's height it takes: 0.8 stands whole, up to 1.15 runs off the edge on purpose. It cuts in and
 * out, so change the ground on the same frame. Beside a line is only one of the pictures it makes: `side="centre"` with no line, or
 * with its line set `around` it; `box={ABOVE}` with its line `under` it; `box` of your own. It comes up to its size over the shot
 * (`grow`: from how much smaller), so a held thing never stands still.
 */
export const Big: React.FC<{
  at: number;
  until: number;
  w: number;
  h: number;
  side?: 'left' | 'right' | 'centre';
  box?: Box;
  fill?: number;
  grow?: number;
  act?: { how: Exclude<Act, 'become'>; at: number; cue?: CueKind };
  arrive?: 'cut' | 'drop' | 'rise' | 'left' | 'right';
  does?: string;
  children: React.ReactNode | ((f: number) => React.ReactNode);
}> = ({ at: start, until, w, h, side = 'right', box, fill = 0.8, grow = 0.1, act, arrive = 'cut', does, children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const reg = useRegistry();
  const { k, ...shown } = bigBox({ w, h, side, box, fill });
  if (Math.max(shown.h / H, shown.w / W) < 0.44) refuse(`<Big> at frame ${start} is ${Math.round(shown.w)} x ${Math.round(shown.h)} px on the frame: too small to carry it. Raise \`fill\`, give it a larger \`box\`, or a wide thing \`side="centre"\``);
  if (fill > 1.15) refuse(`<Big> at frame ${start}: with a fill of ${fill} so much of it is cut off that nobody can tell what it is; use 1.15 or less`);
  pushCue(reg, start, 'pop', 0.9);
  if (act) pushCue(reg, act.at, act.cue ?? 'tick', 1.2);
  useMove(start, ...(act ? [act.at] : []));
  useDoes(act?.at ?? start, does);
  useSection('Big', start, until, `the large thing at frame ${start}`, box ?? (side === 'centre' ? FULL : { x: side === 'right' ? 1040 : 0, y: 0, w: W - 1040, h: H }));
  const inside = typeof children === 'function' ? children(clamp(f - start, 0, until - start)) : children;
  if (f < start || f >= until) return <Offstage>{inside}</Offstage>;
  const cx = shown.x + shown.w / 2;
  const cy = shown.y + shown.h / 2;
  const p = at(f, start, arrive === 'cut' ? 8 : l.pace.in + 4, arrive === 'drop' ? ease.in : l.pace.curve);
  const away = 1 - p;
  const from = { cut: '', drop: `translateY(${-H * 0.9 * away}px)`, rise: `translateY(${H * 0.5 * away}px)`, left: `translateX(${-W * 0.5 * away}px)`, right: `translateX(${W * 0.5 * away}px)` }[arrive];
  const idle = live(f, { fps, drift: l.pace.drift * 0.7, push: 0, start, roll: l.pace.roll * 0.8, seed: start + 7 });
  const size = k * mix(clamp((f - start) / Math.max(1, until - start)), 1 - grow, 1) * (arrive === 'cut' ? 1 + 0.05 * away : 1);
  const moving = act ? actStyle(act.how, clamp((f - act.at) / (fps * LASTS[act.how])), f >= act.at, h / 3, '100%') : {};
  // a thing on the left leaves to the left, away from the words
  const mirrored = act?.how === 'leave' && (box ? cx < W / 2 : side === 'left') ? 'scaleX(-1)' : '';
  return (
    <div data-big="" style={{ position: 'absolute', left: cx - w / 2, top: cy - h / 2, width: w, height: h, transform: `${from} translate(${idle.x}px, ${idle.y}px) rotate(${idle.rotate}deg) scale(${size})` }}>
      <div style={{ width: w, height: h, transform: mirrored }}>
        <div style={{ width: w, height: h, ...moving }}>
          <div style={{ width: w, height: h, transform: mirrored }}>{inside}</div>
        </div>
      </div>
    </div>
  );
};

/** The places of the things in a <Row> with these settings, left to right, so something can go from one to the next. */
export const rowBoxes = ({ n, w, h, y = 640 }: { n: number; w: number; h: number; y?: number }): Box[] => {
  const slot = (W - 220) / n;
  const k = Math.min((slot * 0.74) / w, 420 / h);
  return Array.from({ length: n }, (_, i) => ({ x: 110 + slot * (i + 0.5) - (w * k) / 2, y: y - (h * k) / 2, w: w * k, h: h * k }));
};
/**
 * Three to twelve things on one line across the frame, changing one after another: rooms that light up, orders that ship, days that
 * fill. Its words stand over it (`place: 'top'`). An item is a function of its frame, counted from its own turn (below 0 before
 * it), so it shows both states: `(f) => <Door open={f >= 0} />`, drawn `w` x `h` px. The turns start at `first`, `every` frames apart;
 * each thing jumps a little on its turn. `labels`: a word under each, when they are different things.
 *
 *   <Row at={300} until={420} w={120} h={160} first={312} every={9} items={ROOMS.map((r) => (f) => <Door room={r} open={f >= 0} />)} />
 */
export const Row: React.FC<{ at: number; until: number; w: number; h: number; items: ((f: number) => React.ReactNode)[]; first?: number; every?: number; y?: number; labels?: string[]; does?: string }> = ({ at: start, until, w, h, items, first = start + 10, every = 9, y = 640, labels, does }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const reg = useRegistry();
  const g = useGround(Math.max(f, start + 2));
  const boxes = rowBoxes({ n: items.length, w, h, y });
  if (items.length < 3 || items.length > 12) refuse(`<Row> at frame ${start} has ${items.length} things: three to twelve; for more of them use <Wall>`);
  if (boxes[0].h < 72) refuse(`<Row> at frame ${start}: ${items.length} things of ${w} x ${h} come out ${Math.round(boxes[0].h)} px high, too small to see: fewer, or drawn taller`);
  const turn = (i: number) => first + i * every;
  if (turn(items.length - 1) + 6 > until) refuse(`<Row> at frame ${start}: its last thing changes at frame ${turn(items.length - 1)}, and the row ends at ${until}: start sooner, a smaller \`every\`, or end later`);
  items.forEach((_, i) => pushCue(reg, turn(i), 'tick', 1.2));
  useMove(start, ...items.map((_, i) => turn(i)));
  useDoes(start, does);
  useSection('Row', start, until, `the row at frame ${start}`, { x: 0, y: boxes[0].y - 30, w: W, h: boxes[0].h + 60 + (labels ? 90 : 0) });
  if (f < start || f >= until) return <Offstage>{items.map((item, i) => <React.Fragment key={i}>{item(f - turn(i))}</React.Fragment>)}</Offstage>;
  const idle = live(f, { fps, drift: l.pace.drift * 0.5, push: l.pace.push, start, roll: l.pace.roll * 0.4, seed: start + 11 });
  return (
    <AbsoluteFill style={{ transform: `translate(${idle.x}px, ${idle.y * 0.5}px) rotate(${idle.rotate}deg) scale(${idle.scale})`, color: g.ink }}>
      {items.map((item, i) => {
        const b = boxes[i];
        const hit = clamp((f - turn(i)) / 9);
        const jump = f >= turn(i) ? Math.sin(hit * Math.PI) : 0;
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: b.x + b.w / 2 - w / 2, top: b.y + b.h / 2 - h / 2, width: w, height: h, transform: `translateY(${-jump * b.h * 0.12}px) scale(${(b.w / w) * (1 + jump * 0.1)})` }}>{item(f - turn(i))}</div>
            {labels?.[i] && <div style={{ position: 'absolute', left: b.x + b.w / 2 - 300, top: b.y + b.h + 36, width: 600, textAlign: 'center', fontFamily: l.font, fontSize: 40, fontWeight: 560, letterSpacing: '-0.01em' }}>{labels[i]}</div>}
          </React.Fragment>
        );
      })}
    </AbsoluteFill>
  );
};

/** The rest of the frame beside a column of colour, given to a ground as its `art`: `grounds={[{ at: 300, color: ACCENT, art: <Rest
 *  color={PAPER} /> }]}`. The line stands in `place: 'column'`, the product on `stage={BESIDE_COLUMN}`. */
export const Rest: React.FC<{ color: string }> = ({ color }) => <div style={{ position: 'absolute', top: 0, bottom: 0, left: COLUMN, right: 0, background: color }} />;

// ---------------------------------------------------------------------------------------------------------------------
// work: what it makes

/**
 * The work, full frame, one after another. `every` is the frames each holds: a number, or a list that speeds up or slows
 * down ([14, 10, 8, 6, 5, 4, 4, 4, 20]). `inset` keeps a margin of the ground round each (px); 0 fills the frame. An item
 * may be a function of its own frame, counted from its cut: `(f) => <Loaf baked={f / 12} />`.
 */
export const Rapid: React.FC<{ items: (React.ReactNode | ((f: number) => React.ReactNode))[]; enter: number; every: number | number[]; inset?: number; radius?: number; does?: string }> = ({ items, enter, every, inset = 0, radius, does }) => {
  const f = useCurrentFrame();
  const l = useLook();
  const reg = useRegistry();
  const len = (i: number) => (Array.isArray(every) ? (every[i] ?? every[every.length - 1]) : every);
  const starts: number[] = [];
  let t = enter;
  items.forEach((_, i) => (starts.push(t), (t += len(i))));
  starts.forEach((s, i) => pushCue(reg, s, i ? 'tick' : 'pop', 1.4));
  useMove(...starts);
  useDoes(enter, does);
  useSection('Rapid', enter, t, `the run of work entering at frame ${enter}`, FULL);
  if (f < enter || f >= t) return null;
  let i = 0;
  while (i < items.length - 1 && f >= starts[i + 1]) i++;
  const p = at(f, starts[i], Math.max(6, len(i)), ease.out);
  const item = items[i];
  return (
    <div style={{ position: 'absolute', inset, overflow: 'hidden', borderRadius: inset ? (radius ?? l.radius) : 0 }}>
      <div style={{ position: 'absolute', inset: 0, transform: `scale(${mix(p, 1.07, 1)})` }}>{typeof item === 'function' ? item(f - starts[i]) : item}</div>
    </div>
  );
};

/** Frames a <Rapid> with these holds lasts. */
export const rapidLength = (n: number, every: number | number[]) => Array.from({ length: n }, (_, i) => (Array.isArray(every) ? (every[i] ?? every[every.length - 1]) : every)).reduce((a, b) => a + b, 0);

/**
 * The work, all of it: a wall of items, its columns sliding past each other. The camera moves between items and the whole:
 * `cam` keys name an item by its number, or 'all'. Start close on one (it fills the frame), pull back to the wall, land on
 * another. `tilt`, `turn`, `roll` lay the wall over in space.
 */
export const Wall: React.FC<{
  items: React.ReactNode[];
  cols: number;
  /** One item's size and the gap between them, px. */
  cell: { w: number; h: number };
  gap?: number;
  cam: { at: number; on: number | 'all'; fill?: number; tilt?: number; turn?: number; roll?: number; hl?: number; cut?: boolean; to?: { x: number; y: number }; does?: string }[];
  enter: number;
  leave: number;
  /** Gone on the frame `leave`, for a cut to the next shot; default: it fades over 8 frames. */
  cut?: boolean;
  /** Px a second the columns slide, alternating up and down (default 36; 0 holds them). */
  slide?: number;
  radius?: number;
  fade?: boolean;
}> = ({ items, cols, cell, gap = 36, cam, enter, leave, cut, slide = 36, radius, fade = true }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const g = useGround(enter + 2);
  const reg = useRegistry();
  const rows = Math.ceil(items.length / cols);
  const full = { w: cols * cell.w + (cols - 1) * gap, h: rows * cell.h + (rows - 1) * gap };
  const shift = (c: number, fr: number) => (c % 2 ? 1 : -1) * slide * ((fr - enter) / fps);
  const pos = (i: number, fr: number) => ({ x: (i % cols) * (cell.w + gap), y: Math.floor(i / cols) * (cell.h + gap) + shift(i % cols, fr) });
  const keys = cam.map((k, n) => {
    const until = cam[n + 1]?.at ?? leave;
    if (k.on === 'all') return { ...k, x: full.w / 2, y: full.h / 2, zoom: Math.min(W / full.w, H / full.h) * (k.fill ?? 1.12) };
    // follow the item while it slides: aim at where it is halfway through the hold
    const p = pos(k.on, Math.min(leave, (k.at + until) / 2 + 6));
    return { ...k, x: p.x + cell.w / 2, y: p.y + cell.h / 2, zoom: Math.min(W / cell.w, H / cell.h) * (k.fill ?? 0.82) };
  });
  for (const k of cam) useDoes(k.at, k.does);
  useMove(...cam.map((k) => k.at));
  for (const k of cam.slice(1)) pushCue(reg, k.at + 4, 'whoosh', 0.9);
  useSection('Wall', enter + 1, offBy(leave, cut), `the wall entering at frame ${enter}`, FULL);
  if (f < enter || f > leave + 8) return null;
  const v = viewAt(f, keys, 1);
  let tx = keys[0].to?.x ?? W / 2;
  let ty = keys[0].to?.y ?? H / 2;
  for (let i = 1; i < keys.length; i++) {
    const p = keys[i].cut ? (f >= keys[i].at ? 1 : 0) : settle(f, keys[i].at, keys[i].hl ?? 9);
    tx += ((keys[i].to?.x ?? W / 2) - (keys[i - 1].to?.x ?? W / 2)) * p;
    ty += ((keys[i].to?.y ?? H / 2) - (keys[i - 1].to?.y ?? H / 2)) * p;
  }
  const q = leaving(f, leave, cut);
  const flat = Math.abs(v.tilt) + Math.abs(v.turn) < 0.05;
  return (
    <AbsoluteFill style={{ opacity: 1 - q, overflow: 'hidden' }}>
      <AbsoluteFill style={flat ? undefined : { perspective: 2400 }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, transform: `translate(${tx}px, ${ty}px) ${flat ? '' : `rotateX(${v.tilt}deg) rotateY(${v.turn}deg)`} rotate(${v.roll}deg) scale(${v.zoom * (1 + q * 0.4)}) translate(${-v.x}px, ${-v.y}px)` }}>
          {items.map((it, i) => {
            const p = pos(i, f);
            return (
              <div key={i} style={{ position: 'absolute', left: 0, top: 0, width: cell.w, height: cell.h, transform: `translate(${p.x}px, ${p.y}px)`, borderRadius: radius ?? l.radius, overflow: 'hidden' }}>
                {it}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
      {fade && <AbsoluteFill style={{ background: `radial-gradient(ellipse 80% 86% at 50% 50%, transparent 62%, ${g.color} 116%)`, pointerEvents: 'none' }} />}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// turn: the old way becomes the product

/**
 * A real object of the old way: a form, a list, a sticky note, a printout. It lands with weight (turned, then settling),
 * lies there, and goes. Draw what is on it as `children` in its own px: handwriting, ruled lines, a stamp. x, y is its
 * centre on the frame.
 */
export const Sheet: React.FC<{
  w: number;
  h: number;
  x: number;
  y: number;
  at: number;
  leave?: number;
  rotate?: number;
  color?: string;
  scale?: number;
  /** Where it goes when it leaves. */
  exit?: 'fall' | 'left' | 'right' | 'fade' | 'cut';
  /** Moves while it lies there: [frame, x, y, rotate, scale]. */
  moves?: [number, number, number, number, number][];
  children?: React.ReactNode;
}> = ({ w, h, x, y, at: start, leave = Infinity, rotate = 0, color = '#FBF8F0', scale = 1, exit = 'fall', moves = [], children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const reg = useRegistry();
  const g = useGround(start + 4);
  pushCue(reg, start + 7, 'tick', 2.4);
  useMove(start, ...moves.map((m) => m[0]));
  if (f < start) return <Offstage>{children}</Offstage>;
  const p = at(f, start, 12, ease.out);
  const q = f >= leave ? (exit === 'cut' ? 1 : at(f, leave, 14, ease.in)) : 0;
  if (q >= 1) return <Offstage>{children}</Offstage>;
  let X = x;
  let Y = y;
  let R = rotate;
  let S = scale;
  let from = [x, y, rotate, scale];
  for (const m of moves) {
    const s = settle(f, m[0], 7);
    X += (m[1] - from[0]) * s;
    Y += (m[2] - from[1]) * s;
    R += (m[3] - from[2]) * s;
    S += (m[4] - from[3]) * s;
    from = m.slice(1);
  }
  const idle = live(f, { fps, drift: 10, push: 0.003, start, roll: 0.14, seed: Math.round(x + y) });
  return (
    <div
      style={{
        position: 'absolute',
        left: -w / 2,
        top: -h / 2,
        width: w,
        height: h,
        background: color,
        backgroundImage: 'linear-gradient(115deg, rgba(255,255,255,.5), rgba(255,255,255,0) 45%, rgba(70,50,20,.05))',
        borderRadius: 5,
        boxShadow: p < 1 ? softShadow(6, g.color) : softShadow(4, g.color),
        transform:
          `translate(${X + idle.x + (exit === 'left' ? -q * 1700 : exit === 'right' ? q * 1700 : 0)}px, ${Y + idle.y + (exit === 'fall' ? q * 1300 : 0)}px) ` +
          `rotate(${R + idle.rotate + mix(p, 9, 0) + q * (exit === 'left' ? -14 : 9)}deg) scale(${S * mix(p, 1.32, 1) * idle.scale})`,
        opacity: clamp(p * 2.4) * (exit === 'fade' ? 1 - q : 1),
        color: '#1E2430',
      }}
    >
      {children}
    </div>
  );
};

/**
 * Pieces leaving the old object and becoming the product's own: each flies from its box on the paper to its place in the
 * interface (both px on the frame), changing from `old` (the handwriting) to `now` (the row) on the way. This is the
 * second the film is about: give it 2 to 3 seconds, one piece every 6 to 10 frames.
 */
export const Lift: React.FC<{ pieces: { at: number; from: Box; to: Box; old: React.ReactNode; now: React.ReactNode; dur?: number }[]; until: number; does?: string }> = ({ pieces, until, does }) => {
  const f = useCurrentFrame();
  const reg = useRegistry();
  const l = useLook();
  pieces.forEach((p) => pushCue(reg, p.at + (p.dur ?? 22) - 2, 'pop', 0.9));
  useMove(...pieces.map((p) => p.at));
  useDoes(pieces[0]?.at ?? 0, does);
  if (f >= until) return <Offstage>{pieces.map((p, i) => <React.Fragment key={i}>{p.old}{p.now}</React.Fragment>)}</Offstage>;
  return (
    <>
      {pieces.map((p, i) => {
        if (f < p.at) return <Offstage key={i}><>{p.old}{p.now}</></Offstage>;
        const d = p.dur ?? 22;
        const t = at(f, p.at, d, ease.inOut);
        const arc = Math.sin(t * Math.PI) * 90;
        const cx = mix(t, p.from.x + p.from.w / 2, p.to.x + p.to.w / 2);
        const cy = mix(t, p.from.y + p.from.h / 2, p.to.y + p.to.h / 2) - arc;
        const turned = at(f, p.at + d * 0.35, d * 0.35, ease.inOut);
        const lift = 1 + 0.1 * Math.sin(t * Math.PI);
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: cx - p.from.w / 2, top: cy - p.from.h / 2, width: p.from.w, height: p.from.h, opacity: 1 - turned, transform: `scale(${mix(t, 1, p.to.h / p.from.h) * lift})`, transformOrigin: '50% 50%' }}>{p.old}</div>
            <div style={{ position: 'absolute', left: cx - p.to.w / 2, top: cy - p.to.h / 2, width: p.to.w, height: p.to.h, opacity: turned, transform: `scale(${mix(t, p.from.h / p.to.h, 1) * lift})`, transformOrigin: '50% 50%', color: l.onSurface }}>{p.now}</div>
          </React.Fragment>
        );
      })}
    </>
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// system: the drawing

export type Tone = 'plain' | 'accent' | 'bad' | 'good' | 'quiet';
export type WireNode = {
  id: string;
  /** Its centre in the drawing's own px, and its size. */
  x: number;
  y: number;
  w?: number;
  h?: number;
  at: number;
  label?: string;
  sub?: string;
  icon?: React.ReactNode;
  /** Draws the node itself, in place of a labelled box. */
  node?: React.ReactNode;
  tone?: Tone;
  /** Changes: the tone and label from a frame on. */
  then?: { at: number; tone?: Tone; label?: string; sub?: string }[];
};
export type Wire = { from: string; to: string; at: number; dur?: number; tone?: Tone; dash?: boolean; shape?: 'curve' | 'square' | 'straight'; then?: { at: number; tone: Tone }[]; cutAt?: number };
/** Light running along a wire: `wire` is its number in the list; `n` runs, one every `every` frames. */
export type Run = { wire: number; at: number; dur?: number; n?: number; every?: number; tone?: Tone };

/**
 * A drawing that builds itself and comes alive. Boxes appear, lines draw themselves between them, light runs along the
 * lines; one breaks and turns red; the product's path draws round it. The camera (`cam`) moves over the drawing: close on
 * the first box, along the line, out to the whole. `label` is the labels' size in the drawing (default 44 px; the render
 * stops when a view shows them under 28), `stroke` the weight of its lines: a thin drawing disappears on a phone.
 */
export const Wires: React.FC<{
  nodes: WireNode[];
  wires: Wire[];
  runs?: Run[];
  cam: View[];
  enter: number;
  leave: number;
  /** Gone on the frame `leave`, for a cut to the next shot; default: it fades over 8 frames. */
  cut?: boolean;
  colors?: Partial<Record<Tone, string>>;
  mono?: string;
  stroke?: number;
  label?: number;
}> = ({ nodes, wires, runs = [], cam, enter, leave, cut, colors, mono, stroke = 6, label: LS = 44 }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const l = useLook();
  const g = useGround(enter + 4);
  const reg = useRegistry();
  const tone: Record<Tone, string> = { plain: g.ink, accent: l.accent, bad: '#FF4B3A', good: '#22B573', quiet: `color-mix(in srgb, ${g.ink} 38%, transparent)`, ...colors };
  for (const n of nodes) pushCue(reg, n.at, 'tick', 1.4);
  for (const n of nodes) for (const t of n.then ?? []) pushCue(reg, t.at, t.tone === 'bad' ? 'impact' : 'pop', t.tone === 'bad' ? 0.35 : 1);
  for (const k of cam) useDoes(k.at, k.does);
  useMove(...nodes.map((n) => n.at), ...wires.map((w) => w.at), ...runs.map((r) => r.at), ...cam.map((k) => k.at));
  const low = cam.find((k) => k.zoom * LS < 28);
  if (low) refuse(`<Wires> camera at frame ${low.at}: a zoom of ${low.zoom} shows its labels at ${(low.zoom * LS).toFixed(0)} px; use ${(28 / LS).toFixed(2)} or more, a larger \`label\`, or draw the boxes closer together`);
  useSection('Wires', enter + 1, offBy(leave, cut), `the drawing entering at frame ${enter}`, FULL);
  if (f < enter || f > leave + 8) return <Offstage>{nodes.map((n) => <React.Fragment key={n.id}>{n.node ?? n.icon}</React.Fragment>)}</Offstage>;
  const v = viewAt(f, cam, 1);
  const idle = live(f, { fps, drift: l.pace.drift, push: 0, start: enter, roll: 0, seed: 11 });
  const q = leaving(f, leave, cut);
  const at0 = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const toneAt = (base: Tone | undefined, then: { at: number; tone?: Tone }[] | undefined) => {
    let t = base ?? 'plain';
    for (const s of then ?? []) if (f >= s.at && s.tone) t = s.tone;
    return t;
  };
  const size = (n: WireNode) => ({ w: n.w ?? Math.max(LS * 6.5, (n.label ?? '').length * LS * 0.6 + (n.icon ? LS * 4.2 : LS * 2.4)), h: n.h ?? (n.sub ? LS * 3.7 : LS * 2.6) });
  const paths = wires.map((e) => {
    const a = at0[e.from];
    const b = at0[e.to];
    if (!a || !b) refuse(`<Wires> a wire joins "${e.from}" and "${e.to}": one of them is not in \`nodes\``);
    const sa = size(a);
    const sb = size(b);
    const across = Math.abs(b.x - a.x) - (sa.w + sb.w) / 2 > Math.abs(b.y - a.y) - (sa.h + sb.h) / 2;
    const dx = Math.sign(b.x - a.x) || 1;
    const dy = Math.sign(b.y - a.y) || 1;
    const p = across ? { x: a.x + (dx * sa.w) / 2, y: a.y } : { x: a.x, y: a.y + (dy * sa.h) / 2 };
    const r = across ? { x: b.x - (dx * sb.w) / 2, y: b.y } : { x: b.x, y: b.y - (dy * sb.h) / 2 };
    const shape = e.shape ?? (l.radius < 8 ? 'square' : 'curve');
    if (shape === 'straight') return `M${p.x} ${p.y} L${r.x} ${r.y}`;
    if (shape === 'curve') return across ? `M${p.x} ${p.y} C${(p.x + r.x) / 2} ${p.y} ${(p.x + r.x) / 2} ${r.y} ${r.x} ${r.y}` : `M${p.x} ${p.y} C${p.x} ${(p.y + r.y) / 2} ${r.x} ${(p.y + r.y) / 2} ${r.x} ${r.y}`;
    return across ? `M${p.x} ${p.y} H${(p.x + r.x) / 2} V${r.y} H${r.x}` : `M${p.x} ${p.y} V${(p.y + r.y) / 2} H${r.x} V${r.y}`;
  });
  return (
    <AbsoluteFill style={{ opacity: 1 - q, overflow: 'hidden' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, transform: `translate(${W / 2 + idle.x}px, ${H / 2 + idle.y}px) rotate(${v.roll}deg) scale(${v.zoom * (1 + q * 0.5)}) translate(${-v.x}px, ${-v.y}px)` }}>
        <svg width={1} height={1} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
          {wires.map((e, i) => {
            const p = at(f, e.at, e.dur ?? 16, ease.inOut);
            if (p <= 0) return null;
            const c = tone[toneAt(e.tone, e.then)];
            const gone = e.cutAt !== undefined ? at(f, e.cutAt, 8, ease.out) : 0;
            return <path key={i} d={paths[i]} pathLength={1} fill="none" stroke={c} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={e.dash ? '0.018 0.018' : `${mix(gone, p, 0.42)} ${gone > 0 ? mix(gone, 0, 0.16) : 2} ${gone > 0 ? 0.42 : 0} 2`} opacity={e.dash ? p : 1} />;
          })}
          {runs.flatMap((r, i) =>
            Array.from({ length: r.n ?? 1 }, (_, k) => {
              const t = (f - r.at - k * (r.every ?? 12)) / (r.dur ?? 24);
              if (t <= 0 || t >= 1) return null;
              const e = ease.inOut(t);
              const L = 0.13;
              return <path key={`${i}-${k}`} d={paths[r.wire]} pathLength={1} fill="none" stroke={tone[r.tone ?? 'accent']} strokeWidth={stroke * 2.6} strokeLinecap="round" strokeDasharray={`${L} 3`} strokeDashoffset={-(e * (1 + L) - L)} />;
            }),
          )}
        </svg>
        {nodes.map((n) => {
          if (f < n.at) return <Offstage key={n.id}>{n.node ?? n.icon}</Offstage>;
          const p = at(f, n.at, l.pace.in, l.pace.curve);
          const s = size(n);
          const t = toneAt(n.tone, n.then);
          let label = n.label;
          let sub = n.sub;
          let hit = 0;
          for (const c of n.then ?? []) if (f >= c.at) (label = c.label ?? label), (sub = c.sub ?? sub), (hit = 1 - at(f, c.at, 14, ease.out));
          const c = tone[t];
          const solid = t === 'accent' || t === 'bad' || t === 'good';
          return (
            <div
              key={n.id}
              style={{
                position: 'absolute',
                left: n.x - s.w / 2,
                top: n.y - s.h / 2,
                width: s.w,
                height: s.h,
                boxSizing: 'border-box',
                opacity: clamp(p * 2),
                transform: `translate(${t === 'bad' ? Math.sin(f * 2.4) * hit * 12 : 0}px, 0) scale(${mix(p, 0.8, 1) * (1 + hit * 0.05)})`,
                ...(n.node
                  ? {}
                  : {
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: n.icon ? 'flex-start' : 'center',
                      gap: 20,
                      padding: '0 34px',
                      borderRadius: Math.min(l.radius, s.h / 2),
                      border: `${stroke}px solid ${solid ? c : t === 'quiet' ? c : g.ink}`,
                      background: solid ? c : g.color,
                      color: solid ? (luminance(c.startsWith('#') ? c : '#888888') > 0.42 ? '#111318' : '#FFFFFF') : t === 'quiet' ? c : g.ink,
                    }),
              }}
            >
              {n.node ?? (
                <>
                  {n.icon}
                  <div style={{ fontFamily: mono ?? l.font, whiteSpace: 'nowrap', textAlign: n.icon ? 'left' : 'center' }}>
                    <div style={{ fontSize: LS, fontWeight: 560, letterSpacing: '-0.02em', lineHeight: 1.15 }}>{label}</div>
                    {sub && <div style={{ fontSize: LS * 0.86, opacity: 0.72, marginTop: 4 }}>{sub}</div>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
