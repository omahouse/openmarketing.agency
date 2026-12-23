// The film: the storyboard's scenes one after another, each arriving over the last one on a beat of the music.
import React from 'react';
import { AbsoluteFill, Composition, Sequence, registerRoot, useCurrentFrame } from 'remotion';
import { Film, FilmContext, Scene, inOut, useBrandFont } from './basics';
import { SCENES } from './scenes';
import { TURN } from './timing.mjs';

type Way = { scene: Scene; film: Film; children: React.ReactNode };

/** How the next scene arrives. The one leaving keeps moving until it is covered: no fades, no empty frames. */
const Arrive: React.FC<Way> = ({ scene, film, children }) => {
  const p = inOut(useCurrentFrame(), -1, TURN);
  if (scene.first || p >= 1) return <AbsoluteFill>{children}</AbsoluteFill>;
  const { width: W, height: H } = film;
  const side = scene.seed % 2 ? 1 : -1;
  if (scene.turn === 'push') return <AbsoluteFill style={{ transform: `translateX(${side * (1 - p) * W}px)` }}>{children}</AbsoluteFill>;
  if (scene.turn === 'lift') return <AbsoluteFill style={{ transform: `translateY(${(1 - p) * H}px)` }}>{children}</AbsoluteFill>;
  const r = Math.hypot(W, H) * 0.62;
  const slab = (k: number) => (side > 0 ? `polygon(${100 - k * 135}% 0, 135% 0, 135% 100%, ${135 - k * 135}% 100%)` : `polygon(0 0, ${k * 135}% 0, ${k * 135 - 35}% 100%, 0 100%)`);
  const [rim, clip] = scene.turn === 'iris'
    ? [`circle(${r * p * 1.09 + 12}px at 50% 58%)`, `circle(${r * p}px at 50% 58%)`]
    : [slab(Math.min(1, p * 1.06 + 0.05)), slab(p)];
  return (
    <>
      <AbsoluteFill style={{ clipPath: rim, background: scene.set.accent }} />
      <AbsoluteFill style={{ clipPath: clip }}>{children}</AbsoluteFill>
    </>
  );
};

/** The scene on its way out: pushed along when the next one pushes in. */
const Leave: React.FC<Way & { next?: Scene }> = ({ scene, next, film, children }) => {
  const f = useCurrentFrame() - scene.frames;
  if (!next || f <= 0 || !['push', 'lift'].includes(next.turn)) return <AbsoluteFill>{children}</AbsoluteFill>;
  const p = inOut(f, -1, TURN);
  const move = next.turn === 'push' ? `translateX(${(next.seed % 2 ? -1 : 1) * p * film.width * 0.55}px)` : `translateY(${-p * film.height * 0.4}px)`;
  return <AbsoluteFill style={{ transform: move }}>{children}</AbsoluteFill>;
};

const SocialVideo: React.FC<{ film: Film }> = ({ film }) => {
  const ready = useBrandFont(film.brand.font, film.brand.fontFile);
  if (!ready) return null;
  return (
    <FilmContext.Provider value={film}>
      <AbsoluteFill style={{ background: film.scenes[0].set.wall, fontKerning: 'normal' }}>
        {film.scenes.map((scene, i) => {
          const View = SCENES[scene.type];
          const way = { scene, film };
          return (
            <Sequence key={i} from={scene.from} durationInFrames={scene.frames + (scene.last ? 0 : TURN)}>
              <Leave {...way} next={film.scenes[i + 1]}><Arrive {...way}><View s={scene} /></Arrive></Leave>
            </Sequence>
          );
        })}
      </AbsoluteFill>
    </FilmContext.Provider>
  );
};

const Root: React.FC = () => (
  <Composition
    id="film" component={SocialVideo as React.FC<any>} width={1080} height={1920} fps={30} durationInFrames={300} defaultProps={{ film: null }}
    calculateMetadata={({ props }) => {
      const { width, height, fps, frames } = (props as unknown as { film: Film }).film;
      return { width, height, fps, durationInFrames: frames };
    }}
  />
);

registerRoot(Root);
