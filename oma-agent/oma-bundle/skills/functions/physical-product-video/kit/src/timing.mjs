// When things happen inside a scene, in frames from the scene's start. The scenes draw by these numbers and the sound is
// placed by them, so a landing is heard on the frame it is seen. Plain JavaScript: the scenes and Node both read it.

/** How long a new scene takes to cover the last one, and how much of that happens before its beat. */
export const TURN = 9;
export const LEAD = 5;

const every = (from, step, count, until) =>
  Array.from({ length: count }, (_, i) => Math.round(from + i * step)).filter((f) => f < until);

/** Frames of each scene's visible events, by scene type. `b` is the length of a beat in frames, `n` the scene's length. */
const EVENTS = {
  drop: (s, b, n) => ({ land: [LEAD + 7], hops: every(LEAD + Math.ceil(26 / b) * b, 2 * b, 8, n - 8) }),
  slide: (s, b, n) => ({ brake: 13, go: n - 7 }),
  swap: (s, b, n) => {
    const step = (n - LEAD) / s.photos.length;
    return { swaps: every(LEAD + step, step, s.photos.length - 1, n) };
  },
  duo: () => ({ meet: 13 }),
  pile: (s, b, n) => ({ lands: every(LEAD + 5, Math.min(b / 2, (n * 0.62) / 6), 6, n) }),
  snap: (s, b, n) => {
    const count = Math.max(1, s.photos[0].parts.length);
    return { snaps: every(LEAD + 10, Math.min(Math.max(b / 2, 7), (n * 0.55) / count), count, n) };
  },
  split: (s, b, n) => ({ left: LEAD + 6, right: Math.round(n * 0.36), even: Math.round(n * 0.7) }),
  step: (s, b, n) => ({ act: LEAD + 9, done: Math.round(n * 0.74) }),
  bands: (s, b, n) => ({ bands: every(-6, Math.min(b / 2, (n * 0.45) / s.photos.length), s.photos.length, n) }),
  end: (s, b, n) => ({ land: [LEAD + 8], hops: every(LEAD + Math.ceil(30 / b) * b, 2 * b, 12, n - 16) }),
};

export const eventsOf = (scene, beat) => EVENTS[scene.type]?.(scene, beat, scene.frames) ?? {};

const STEP_SOUND = { wash: 'water', brush: 'cloth', wipe: 'cloth', squeeze: 'land', measure: 'slide' };
const SOUNDS = {
  drop: (e) => e.land.map((f) => [f, 'land']),
  slide: () => [[2, 'slide']],
  swap: (e) => e.swaps.map((f) => [f, 'switch']),
  duo: (e) => [[e.meet - 8, 'slide']],
  pile: (e) => [[e.lands[0], 'land'], [e.lands.at(-1), 'land']],
  snap: (e) => e.snaps.map((f) => [f, 'snap']),
  split: (e) => [[e.right, 'switch']],
  step: (e, s) => (STEP_SOUND[s.action] ? [[e.act, STEP_SOUND[s.action]]] : []),
  bands: (e) => [[Math.max(0, e.bands[0]), 'slide']],
};

/** Every sound the film may use, in film frames. The end scene has none: the music closes the film. */
export const soundsOf = (film) =>
  film.scenes.flatMap((s) => (SOUNDS[s.type]?.(eventsOf(s, film.beat), s) ?? []).map(([f, kind]) => ({ frame: s.from + f, kind })));
