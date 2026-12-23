// The page a film is drawn on. HyperFrames asks for a moment (its `hf-seek` event) and waits until the frame is ready;
// scripts/engine.mjs calls the same thing directly for stills, sheets and the sound (`window.film`).
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { entries, fail, FilmFrame, heard, limits, pass, project, settled, type Heard, type VideoConfig } from './frame';

/** What a video render draws: film `id`, `count` frames from frame `from`. Written into the page by scripts/engine.mjs. */
type Job = { id: string; props: Record<string, unknown>; from: number; count: number };
declare global {
  interface Window {
    film: { open: typeof open; show: typeof show; sounds: typeof sounds };
    FILM_JOB?: Job;
    FILM_WAIT?: number;
  }
}

if (window.FILM_WAIT) limits.wait = window.FILM_WAIT;
window.addEventListener('error', (e) => e.error && fail(e.error));
window.addEventListener('unhandledrejection', (e) => fail(e.reason));

const inside = (stack = '') => [...stack.matchAll(/^\s*at (?!FilmFrame\b)([A-Z]\w*)/gm)].map((m) => m[1]).slice(0, 5);
const broke = (error: unknown, info: { componentStack?: string }) => {
  const e = error instanceof Error ? error : new Error(String(error));
  const where = inside(info.componentStack);
  if (where.length) e.message += `\n  in ${where.join(' < ')}`;
  fail(e);
};
const stage = createRoot(document.getElementById('film') as HTMLElement, { onUncaughtError: broke });

let film: { config: VideoConfig; view: React.ReactNode } | null = null;

/** Choose the film to draw. Resolves to its size and length. */
const open = async (id: string, props: Record<string, unknown> = {}): Promise<VideoConfig> => {
  if (!entries.size) {
    if (!project.root) throw new Error('src/index.ts does not call registerRoot');
    flushSync(() => createRoot(document.createElement('div'), { onUncaughtError: broke }).render(React.createElement(project.root as React.ComponentType)));
  }
  const entry = entries.get(id);
  if (!entry) throw new Error(`no film "${id}" here (films: ${[...entries.keys()].join(', ')})`);
  const all = { ...entry.defaultProps, ...props };
  const { width, height, fps, durationInFrames } = { ...entry, ...(await entry.calculateMetadata?.({ props: all })) };
  film = { config: { id, width, height, fps, durationInFrames }, view: <entry.component {...all} /> };
  return film.config;
};

/** Draw one frame. Resolves when it is ready for its picture. */
const show = async (frame: number): Promise<void> => {
  if (!film) throw new Error('no film is open');
  const { config, view } = film;
  flushSync(() => stage.render(<FilmFrame frame={Math.min(config.durationInFrames - 1, Math.max(0, frame))} config={config}>{view}</FilmFrame>));
  await settled();
};

/** Step through frames and note what is heard on each. */
const sounds = async (from: number, to: number): Promise<Heard[][]> => {
  const out: Heard[][] = [];
  pass.picture = false;
  for (let f = from; f <= to; f++) {
    await show(f);
    out.push([...heard]);
  }
  pass.picture = true;
  return out;
};

window.film = { open, show, sounds };

/**
 * HyperFrames gives the page film time: a timer or an animation frame waits for the next frame of the video. What a scene
 * loads or measures needs them now, so while a frame is drawn the browser's own timers are back.
 */
type Clock = { originalSetTimeout: typeof setTimeout; originalClearTimeout: typeof clearTimeout };
const clock = (window as unknown as { __HF_VIRTUAL_TIME__?: Clock }).__HF_VIRTUAL_TIME__;
let drawing = 0;
let theirs: Record<string, unknown> = {};
const onRealTime = async (work: () => Promise<void>) => {
  if (!clock) return work();
  if (!drawing++) {
    const { setTimeout, clearTimeout, requestAnimationFrame, cancelAnimationFrame } = window;
    theirs = { setTimeout, clearTimeout, requestAnimationFrame, cancelAnimationFrame };
    const [set, clear] = [clock.originalSetTimeout, clock.originalClearTimeout];
    Object.assign(window, { setTimeout: set, clearTimeout: clear, requestAnimationFrame: (f: FrameRequestCallback) => set(f, 0, performance.now()), cancelAnimationFrame: clear });
  }
  try {
    await work();
  } finally {
    if (!--drawing) Object.assign(window, theirs);
  }
};

const job = window.FILM_JOB;
if (job) {
  const ready = open(job.id, job.props);
  window.addEventListener('hf-seek', (e) => {
    const { time, waitUntil } = (e as CustomEvent<{ time: number; waitUntil: (p: Promise<unknown>) => void }>).detail;
    waitUntil(ready.then(({ fps }) => onRealTime(() => show(job.from + Math.min(job.count - 1, Math.max(0, Math.round(time * fps)))))));
  });
}
