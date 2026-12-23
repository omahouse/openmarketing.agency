// What is done to the product in a how-to step: washed, brushed, wiped, dried, kept from the sun, measured, squeezed.
// `behind` is drawn before the product, `on` inside its box (in its shape), `front` after it.
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { Pose, Scene, file, inOut, mix, out, see, shade, speck, useShape } from './basics';

type Props = { s: Scene; pose: Pose; h: number; act: number; done: number; layer: 'behind' | 'on' | 'front' };

const WATER = '#8fd3e6';
const many = <T,>(n: number, of: (i: number) => T) => Array.from({ length: n }, (_, i) => of(i));

const Bubble: React.FC<{ x: number; y: number; r: number; opacity?: number }> = ({ x, y, r, opacity = 1 }) => (
  <div style={{ position: 'absolute', left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: '50%', opacity, background: 'radial-gradient(circle at 34% 28%, #fff 0 9%, rgba(255,255,255,.55) 14%, rgba(255,255,255,.2) 52%, rgba(190,232,245,.62) 84%, rgba(255,255,255,.95) 97%)', boxShadow: `0 ${r * 0.16}px ${r * 0.3}px rgba(20,60,80,.16)` }} />
);

/** Dried mud on the product, gone up to `clean` (0..1, left to right). */
const Dirt: React.FC<{ s: Scene; w: number; h: number; clean: number }> = ({ s, w, h, clean }) => {
  if (clean >= 1) return null;
  return (
    <div style={{ position: 'absolute', inset: 0, WebkitMaskImage: `url(${file(s.photos[0], 'cut.webp')})`, WebkitMaskSize: '100% 100%', clipPath: `inset(0 0 0 ${clean * 104 - 2}%)` }}>
      <svg width={w} height={h}>
        {many(58, (i) => {
          const low = speck(`dy${i}`, 0, 1);
          const x = speck(`dx${i}`, 0.02, 0.98) * w;
          const y = h * (0.98 - 0.62 * low * low);
          const r = w * speck(`dr${i}`, 0.006, 0.034) * (1.15 - low * 0.6);
          return <ellipse key={i} cx={x} cy={y} rx={r * speck(`de${i}`, 1, 1.7)} ry={r} transform={`rotate(${speck(`da${i}`, -30, 30)} ${x} ${y})`} fill={i % 3 ? '#6d4f35' : '#8a6847'} opacity={0.88} />;
        })}
        <rect x={0} y={h * 0.8} width={w} height={h * 0.2} fill="#6d4f35" opacity={0.42} />
      </svg>
    </div>
  );
};

const Foam: React.FC<{ from?: number; to?: number; w: number; h: number; f: number; seed: string; n: number; high: number }> = ({ from = 0, to = 1, w, h, f, seed, n, high }) => (
  <>
    {many(n, (i) => (
      <Bubble key={i} x={(from + (to - from) * speck(`${seed}x${i}`, 0, 1)) * w + Math.sin(f / 7 + i) * w * 0.006} y={h * speck(`${seed}y${i}`, 1 - high, 0.95) + Math.cos(f / 9 + i * 2) * 4} r={w * speck(`${seed}r${i}`, 0.013, 0.052)} />
    ))}
  </>
);

const Wash: React.FC<Props> = ({ s, pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  const w = pose.w;
  const clean = inOut(f, act + 4, done);
  if (layer === 'on') return <Dirt s={s} w={w} h={h} clean={clean} />;
  const tap = H * (tall ? 0.385 : 0.1) - (1 - out(f, act - 14, act)) * H * 0.5 - inOut(f, done + 4, done + 16) * H * 0.6; // under the words
  const surface = pose.y - h * 0.3;
  const wave = (k: number, up: number) => {
    const points = many(25, (i) => `${(i / 24) * W * 1.1 - W * 0.05} ${up + Math.sin(i * 0.9 + f / (5 + k) + k * 2) * H * 0.005 + Math.sin(i * 0.37 - f / 9) * H * 0.006}`);
    return `M ${points.join(' L ')} L ${W * 1.05} ${H} L ${-W * 0.05} ${H} Z`;
  };
  if (layer === 'behind') return <svg width={W} height={H} style={{ position: 'absolute' }}><path d={wave(0, surface - H * 0.035)} fill={shade(WATER, -0.12)} opacity={0.9} /></svg>;
  const flow = out(f, act - 10, act + 2) * (1 - inOut(f, done - 4, done + 8));
  const jet = pose.x - w / 2 + w * (0.12 + 0.72 * clean);
  const wide = w * 0.1 * flow;
  const hit = pose.y - h * 0.62;
  const wob = Math.sin(f / 2) * 5;
  return (
    <>
      {flow > 0.02 ? (
        <svg width={W} height={H} style={{ position: 'absolute' }}>
          <defs><linearGradient id="jet" x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".35" stopColor={WATER} stopOpacity=".7" /><stop offset=".7" stopColor="#fff" stopOpacity=".75" /><stop offset="1" stopColor={WATER} stopOpacity=".85" /></linearGradient></defs>
          <path d={`M ${jet - wide / 2} ${tap} C ${jet - wide * 0.6} ${mix(tap, hit, 0.4)} ${jet - wide * 0.36 + wob} ${mix(tap, hit, 0.7)} ${jet - wide * 0.8} ${hit} L ${jet + wide * 0.8} ${hit} C ${jet + wide * 0.36 - wob} ${mix(tap, hit, 0.7)} ${jet + wide * 0.6} ${mix(tap, hit, 0.4)} ${jet + wide / 2} ${tap} Z`} fill="url(#jet)" />
          {many(30, (i) => {
            const life = ((f + speck(`l${i}`, 0, 14)) % 14) / 14;
            const a = speck(`a${i}`, -2.9, -0.25);
            const v = w * speck(`v${i}`, 0.12, 0.34) * life;
            return <circle key={i} cx={jet + Math.cos(a) * v} cy={hit + Math.sin(a) * v * 0.8 + life * life * h * 0.32} r={w * speck(`s${i}`, 0.004, 0.013) * (1 - life * 0.5)} fill="#fff" opacity={flow * (1 - life * 0.6)} />;
          })}
        </svg>
      ) : null}
      <svg width={W} height={H} style={{ position: 'absolute' }}>
        <path d={wave(1, surface)} fill={WATER} opacity={0.5} />
        <path d={wave(3, surface + H * 0.05)} fill={shade(WATER, 0.35)} opacity={0.34} />
        <path d={wave(6, surface + H * 0.12)} fill={shade(WATER, -0.2)} opacity={0.24} />
      </svg>
      <div style={{ position: 'absolute', left: -W * 0.04, top: surface - h * 0.34, width: W * 1.08, height: h * 0.5 }}><Foam w={W * 1.08} h={h * 0.5} f={f} seed="tub" n={34} high={0.42} /></div>
      <div style={{ position: 'absolute', left: jet - w * 0.115, top: tap - w * 0.075, width: w * 0.23, height: w * 0.095, borderRadius: `${w * 0.05}px ${w * 0.05}px ${w * 0.018}px ${w * 0.018}px`, background: 'linear-gradient(180deg, #fbfcfd, #b9c4cc 45%, #7e8b95)', boxShadow: `0 ${w * 0.012}px ${w * 0.02}px rgba(0,20,40,.25)` }} />
      {many(9, (i) => {
        const life = ((f + i * 13) % 80) / 80;
        return <Bubble key={i} x={W * speck(`bx${i}`, 0.04, 0.96) + Math.sin(f / 11 + i) * 16} y={surface - life * H * 0.42} r={W * speck(`br${i}`, 0.012, 0.03)} opacity={Math.min(1, (1 - life) * 2.4)} />;
      })}
    </>
  );
};

const Brush: React.FC<Props> = ({ s, pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const w = pose.w;
  const clean = inOut(f, act, done - 2);
  if (layer === 'behind') return null;
  if (layer === 'on') return <><Dirt s={s} w={w} h={h} clean={clean} /><Foam from={0.03} to={Math.max(0.05, clean * 0.96)} w={w} h={h} f={f} seed="br" n={Math.round(34 * clean * (1 - inOut(f, done, done + 14)))} high={0.62} /></>;
  const rub = f > act && f < done ? Math.sin(f / 1.9) * w * 0.045 : 0;
  const away = 1 - out(f, act - 12, act);
  const size = w * 0.52;
  const x = pose.x - w / 2 + w * (0.06 + 0.8 * clean) + rub;
  const y = pose.y - h * (0.62 + 0.1 * Math.sin(clean * 9) + away * 1.3 + inOut(f, done, done + 12) * 2.2);
  const wood = '#c98f56';
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 520 320" style={{ position: 'absolute', left: x - size * 0.42, top: y - size * 0.3, overflow: 'visible', transform: `rotate(${-16 + rub * 0.06}deg)`, filter: `drop-shadow(0 ${h * 0.03}px ${h * 0.03}px rgba(0,0,0,.28))` }}>
      <defs><linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={shade(wood, 0.45)} /><stop offset=".45" stopColor={wood} /><stop offset="1" stopColor={shade(wood, -0.35)} /></linearGradient></defs>
      {many(34, (i) => <path key={i} d={`M ${36 + i * 13.4} 118 q ${-rub * 0.12} 60 ${speck(`h${i}`, -8, 8) - rub * 0.35} ${speck(`hl${i}`, 96, 116)}`} stroke={i % 2 ? '#e6dac0' : '#fbf4e4'} strokeWidth="14" strokeLinecap="round" fill="none" />)}
      <path d="M 18 96 Q 12 26 120 20 L 400 14 Q 512 16 508 80 Q 506 128 440 130 L 70 134 Q 22 134 18 96 Z" fill="url(#wood)" />
      <path d="M 60 50 Q 250 26 450 44" stroke={shade(wood, 0.7)} strokeWidth="9" strokeLinecap="round" fill="none" opacity=".7" />
    </svg>
  );
};

const FOLDS: [string, number, number, number][] = [
  ['M 78 96 Q 150 160 126 330', -0.32, 15, 0.5], ['M 100 92 Q 176 160 154 326', 0.65, 11, 0.7], ['M 214 78 Q 196 190 262 338', -0.32, 17, 0.5],
  ['M 238 76 Q 224 188 288 326', 0.65, 11, 0.7], ['M 330 96 Q 290 180 334 268', -0.32, 12, 0.45],
];

const Wipe: React.FC<Props> = ({ s, pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const w = pose.w;
  const clean = inOut(f, act, done - 2);
  if (layer === 'behind') return null;
  if (layer === 'on') return <Dirt s={s} w={w} h={h} clean={clean} />;
  const away = 1 - out(f, act - 12, act);
  const size = w * 0.46;
  const x = pose.x - w / 2 + w * (0.02 + 0.92 * clean);
  const y = pose.y - h * (0.5 + 0.26 * Math.sin(clean * Math.PI * 5) - away * 1.2 + inOut(f, done, done + 12) * 2.4);
  const cloth = s.set.accent;
  return (
    <svg width={size} height={size} viewBox="0 0 400 400" style={{ position: 'absolute', left: x - size / 2, top: y - size / 2, overflow: 'visible', transform: `rotate(${Math.cos(clean * Math.PI * 5) * 12}deg)`, filter: `drop-shadow(0 ${h * 0.035}px ${h * 0.035}px rgba(0,0,0,.28))` }}>
      <defs><linearGradient id="cloth" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={shade(cloth, 0.4)} /><stop offset="1" stopColor={shade(cloth, -0.14)} /></linearGradient></defs>
      <path d="M 40 70 Q 120 20 210 48 Q 300 14 366 78 Q 398 160 360 226 Q 388 310 320 356 Q 226 392 160 350 Q 70 380 34 300 Q 4 210 44 160 Q 20 110 40 70 Z" fill="url(#cloth)" />
      {FOLDS.map(([d, tone, wide, opacity]) => <path key={d} d={d} stroke={shade(cloth, tone)} strokeWidth={wide} opacity={opacity} strokeLinecap="round" fill="none" />)}
    </svg>
  );
};

const Dry: React.FC<Props> = ({ s, pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const { W, H } = useShape();
  const w = pose.w;
  if (layer === 'behind') return null;
  if (layer === 'on') {
    return (
      <div style={{ position: 'absolute', inset: 0, WebkitMaskImage: `url(${file(s.photos[0], 'cut.webp')})`, WebkitMaskSize: '100% 100%' }}>
        {many(46, (i) => {
          const gone = inOut(f, act + speck(`g${i}`, 0, 0.7) * (done - act), act + speck(`g${i}`, 0.25, 1) * (done - act));
          const r = w * speck(`q${i}`, 0.007, 0.022) * (1 - gone);
          return <div key={i} style={{ position: 'absolute', left: w * speck(`px${i}`, 0.04, 0.94), top: h * speck(`py${i}`, 0.16, 0.92) + gone * h * 0.05, width: r * 2, height: r * 2.3, borderRadius: '50%', background: 'radial-gradient(circle at 32% 26%, #fff 0 16%, rgba(255,255,255,.18) 40%, rgba(255,255,255,.5) 90%)', boxShadow: `0 ${r * 0.4}px ${r * 0.5}px rgba(0,30,50,.34)` }} />;
        })}
      </div>
    );
  }
  const len = W * 0.42;
  return (
    <svg width={W} height={H} style={{ position: 'absolute' }}>
      {many(6, (i) => {
        const run = ((f * 1.5 + i * 21) % 84) / 84;
        return <path key={i} d={`M ${-W * 0.4 + run * W * 1.8} ${pose.y - h * (0.05 + i * 0.19)} q ${len * 0.25} ${-h * 0.09} ${len * 0.5} 0 t ${len * 0.5} 0`} stroke="#fff" strokeWidth={h * 0.02} strokeLinecap="round" fill="none" opacity={0.75 * Math.sin(run * Math.PI)} />;
      })}
    </svg>
  );
};

const Avoid: React.FC<Props> = ({ pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const { W, H, tall } = useShape();
  if (layer === 'on') return null;
  const r = W * (tall ? 0.165 : 0.1);
  const x = W * (tall ? 0.76 : 0.86);
  const y = H * (tall ? 0.47 : 0.21);
  if (layer === 'behind') {
    const cross = out(f, act + 6, act + 18) * 2;
    const arm = (from: number) => r * 1.7 * Math.min(1, Math.max(0, cross - from));
    return (
      <svg width={W} height={H} style={{ position: 'absolute' }}>
        <circle cx={x} cy={y} r={r * 2.3} fill="#ffb02e" opacity={0.2 + 0.05 * Math.sin(f / 6)} />
        <g transform={`translate(${x} ${y}) rotate(${f * 0.7})`}>{many(12, (i) => <rect key={i} x={-r * 0.085} y={-r * (1.62 + 0.09 * Math.sin(f / 4 + i))} width={r * 0.17} height={r * 0.42} rx={r * 0.085} fill="#ff9d1e" transform={`rotate(${i * 30})`} />)}</g>
        <circle cx={x} cy={y} r={r} fill="#ffc23d" />
        <circle cx={x - r * 0.2} cy={y - r * 0.24} r={r * 0.68} fill="#ffd873" opacity={0.7} />
        <g stroke="#d92d20" strokeWidth={r * 0.27} strokeLinecap="round">
          {cross > 0 ? <path d={`M ${x - r * 0.85} ${y - r * 0.85} l ${arm(0)} ${arm(0)}`} /> : null}
          {cross > 1 ? <path d={`M ${x + r * 0.85} ${y - r * 0.85} l ${-arm(1)} ${arm(1)}`} /> : null}
        </g>
      </svg>
    );
  }
  // heat rises from it, then the shade comes over
  const cover = inOut(f, done - 12, done + 4);
  return (
    <svg width={W} height={H} style={{ position: 'absolute' }}>
      {f < done ? many(5, (i) => {
        const life = ((f * 1.3 + i * 12) % 60) / 60;
        return <path key={i} d={`M ${pose.x + pose.w * (i * 0.18 - 0.36)} ${pose.y - h * (0.62 + life * 0.55)} q ${h * 0.06} ${-h * 0.07} 0 ${-h * 0.14} t 0 ${-h * 0.14}`} stroke="#ff7a1a" strokeWidth={h * 0.028} strokeLinecap="round" fill="none" opacity={0.85 * Math.sin(life * Math.PI)} />;
      }) : null}
      <path d={`M ${-W * 0.1} ${H * 0.36} L ${W * 1.1} ${H * 0.24} L ${W * 1.1} ${H * 1.1} L ${-W * 0.1} ${H * 1.1} Z`} fill="#16324a" opacity={0.26 * cover} transform={`translate(${(cover - 1) * W * 1.2} 0)`} />
    </svg>
  );
};

const Measure: React.FC<Props> = ({ s, pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const { W, H } = useShape();
  if (layer !== 'front') return null;
  const w = pose.w;
  const left = pose.x - w / 2;
  const y = pose.y + h * 0.1;
  const deep = h * 0.2;
  const come = out(f, act - 6, act + 14);
  const seen = inOut(f, act + 6, done);
  return (
    <svg width={W} height={H} style={{ position: 'absolute' }}>
      <g transform={`translate(${(come - 1) * W} 0)`}>
        <rect x={left - w * 0.02} y={y} width={w * 1.04} height={deep} rx={deep * 0.12} fill={s.set.accent} />
        <rect x={left - w * 0.02} y={y + deep * 0.8} width={w * 1.04} height={deep * 0.2} rx={deep * 0.1} fill={see('#000000', 0.14)} />
        {many(41, (i) => <rect key={i} x={left + (i / 40) * w - w * 0.002} y={y} width={w * 0.0045} height={deep * (i % 10 === 0 ? 0.62 : i % 5 === 0 ? 0.46 : 0.28)} fill={s.set.onAccent} opacity={i / 40 <= seen ? 1 : 0.35} />)}
      </g>
      {[0, seen].map((k, i) => <path key={i} d={`M ${left + w * k} ${y + deep * 0.2} L ${left + w * k} ${pose.y - h * 0.92}`} stroke={s.set.ink} strokeWidth={h * 0.012} strokeDasharray={`${h * 0.035} ${h * 0.028}`} strokeLinecap="round" opacity={come} />)}
    </svg>
  );
};

const Squeeze: React.FC<Props> = ({ s, pose, h, act, done, layer }) => {
  const f = useCurrentFrame();
  const { W, H } = useShape();
  if (layer !== 'front') return null;
  const press = f > act && f < done ? Math.max(0, Math.sin(((f - act) / 13) * Math.PI)) : 0;
  const come = out(f, act - 12, act) * (1 - inOut(f, done, done + 10));
  const w = pose.w * 0.72;
  const x = pose.x + pose.w * 0.08;
  const y = pose.y - h * 1.0 + press * h * 0.2 - (1 - come) * H * 0.8;
  return (
    <svg width={W} height={H} style={{ position: 'absolute', filter: `drop-shadow(0 ${h * 0.03}px ${h * 0.02}px rgba(0,0,0,.25))` }}>
      <rect x={x - w * 0.09} y={y - h * 0.34} width={w * 0.18} height={h * 0.24} fill={shade(s.set.accent, -0.25)} />
      <rect x={x - w * 0.2} y={y - h * 0.4} width={w * 0.4} height={h * 0.1} rx={h * 0.05} fill={shade(s.set.accent, -0.1)} />
      <rect x={x - w / 2} y={y - h * 0.16} width={w} height={h * 0.17} rx={h * 0.08} fill={s.set.accent} />
      <rect x={x - w * 0.44} y={y - h * 0.14} width={w * 0.88} height={h * 0.045} rx={h * 0.02} fill={shade(s.set.accent, 0.6)} opacity={0.7} />
    </svg>
  );
};

const ACTIONS: Record<string, React.FC<Props>> = { wash: Wash, brush: Brush, wipe: Wipe, dry: Dry, avoid: Avoid, measure: Measure, squeeze: Squeeze };

export const Action: React.FC<Props> = (props) => {
  const Kind = ACTIONS[props.s.action ?? ''];
  return Kind ? <Kind {...props} /> : null;
};
