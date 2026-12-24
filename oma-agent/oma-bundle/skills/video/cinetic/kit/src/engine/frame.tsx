// The frame and everything placed on it. The host (host.tsx) sets the frame; a scene is a function of it and nothing else.
import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react';

export type VideoConfig = { id: string; width: number; height: number; fps: number; durationInFrames: number };

const Frame = createContext(0);
const Start = createContext(0); // the film frame on which the sequence around us starts
const Config = createContext<VideoConfig | null>(null);

/** The frame to draw, counted from the start of the `Sequence` around the component. */
export const useCurrentFrame = () => useContext(Frame);

/** Size, rate and length of the film. Inside a `Sequence` the length is the sequence's own. */
export const useVideoConfig = (): VideoConfig => {
  const config = useContext(Config);
  if (!config) throw new Error('useVideoConfig works only inside a film');
  return config;
};

/** One frame of a film: what the host draws. */
export const FilmFrame: React.FC<{ frame: number; config: VideoConfig; children: React.ReactNode }> = ({ frame, config, children }) => (
  <Config.Provider value={config}>
    <Frame.Provider value={frame}>{children}</Frame.Provider>
  </Config.Provider>
);

// ------------------------------------------------------------------------------------------------ waiting

const waits = new Map<number, number>(); // the handle and its alarm
let count = 0;
let failure: Error | null = null;
let wake = () => {};
/** How long a frame may wait for what it loads, in ms (CINETIC_TIMEOUT). */
export const limits = { wait: 30000 };
const late = (what: string) => fail(new Error(`the frame waited too long for: ${what} (CINETIC_TIMEOUT sets the limit in ms)`));

/** Hold the frame until `continueRender` gets the handle back: for a font, a measurement, a picture. */
export const delayRender = (label = 'something without a label', { timeoutInMilliseconds = 0 }: { timeoutInMilliseconds?: number } = {}): number => {
  waits.set(++count, window.setTimeout(late, Math.max(timeoutInMilliseconds, limits.wait), label));
  return count;
};
export const continueRender = (handle: number): void => {
  window.clearTimeout(waits.get(handle));
  waits.delete(handle);
  wake();
};
/** The film cannot be drawn: stop the render with this error. */
export const fail = (error: unknown) => {
  failure ??= error instanceof Error ? error : new Error(String(error));
  wake();
};
export const cancelRender = (error: unknown): never => {
  fail(error);
  throw failure;
};

/** One turn of the browser's own queue. React puts its next render there, so state set by what just loaded is drawn. */
const turn = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });

/** Resolves when nothing on the frame is still loading and React has drawn all of it; rejects when the film failed. */
export const settled = async () => {
  for (let quiet = 0; quiet < 2; ) {
    if (failure) throw failure;
    void document.body.offsetHeight; // lays the page out, which is what makes the browser ask for a font
    if (!waits.size && document.fonts.status !== 'loading') {
      await turn();
      quiet++;
      continue;
    }
    quiet = 0;
    const fonts = waits.size ? 0 : window.setTimeout(late, limits.wait, 'a font');
    await new Promise<void>((done) => {
      wake = done;
      if (!waits.size) void document.fonts.ready.then(() => done());
    });
    window.clearTimeout(fonts);
  }
};

// ------------------------------------------------------------------------------------------------ layout and time

/** A layer over the whole frame: a flex column. */
export const AbsoluteFill = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(({ style, ...rest }, ref) => (
  <div ref={ref} {...rest} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', ...style }} />
));
AbsoluteFill.displayName = 'AbsoluteFill';

type SequenceProps = {
  children?: React.ReactNode;
  /** The frame its children count from. Negative: they are already that far in. */
  from?: number;
  durationInFrames?: number;
  /** `none` puts no layer around the children. */
  layout?: 'absolute-fill' | 'none';
  /** The size its children read from `useVideoConfig`. */
  width?: number;
  height?: number;
  name?: string;
  style?: React.CSSProperties;
};

/** Shows its children from frame `from` for `durationInFrames`, on their own clock. Its layer is a flex row over the whole frame. */
export const Sequence: React.FC<SequenceProps> = ({ children, from = 0, durationInFrames = Infinity, layout = 'absolute-fill', width, height, style }) => {
  const frame = useContext(Frame) - from;
  const start = useContext(Start) + from;
  const around = useVideoConfig();
  const length = Math.max(0, Math.min(durationInFrames, around.durationInFrames - from));
  const own = useMemo(() => ({ ...around, width: width ?? around.width, height: height ?? around.height, durationInFrames: length }), [around, width, height, length]);
  if (frame < 0 || frame >= length) return null;
  const inside = (
    <Config.Provider value={own}>
      <Start.Provider value={start}>
        <Frame.Provider value={frame}>{children}</Frame.Provider>
      </Start.Provider>
    </Config.Provider>
  );
  return layout === 'none' ? inside : <AbsoluteFill style={{ flexDirection: 'row', ...style }}>{inside}</AbsoluteFill>;
};

/** Plays its children again and again, `durationInFrames` at a time. */
export const Loop: React.FC<{ children?: React.ReactNode; durationInFrames: number; times?: number; layout?: 'absolute-fill' | 'none'; name?: string; style?: React.CSSProperties }> = ({ durationInFrames, times = Infinity, ...rest }) => {
  const round = Math.floor(useContext(Frame) / durationInFrames);
  return round < 0 || round >= times ? null : <Sequence from={round * durationInFrames} durationInFrames={durationInFrames} {...rest} />;
};

/** Holds its children on one frame. */
export const Freeze: React.FC<{ frame: number; children?: React.ReactNode }> = ({ frame, children }) => <Frame.Provider value={frame}>{children}</Frame.Provider>;

// ------------------------------------------------------------------------------------------------ files

/** The address of a file in public/: `staticFile('img/desk.jpg')`. */
export const staticFile = (file: string): string => {
  if (typeof file !== 'string') throw new Error(`staticFile needs a path inside public/, it got ${file}`);
  const path = file.replace(/^\/+/, '');
  if (/^([a-z]+:|\.\.?\/|public\/)/i.test(path)) throw new Error(`staticFile('${file}'): give the path inside public/, like 'img/desk.jpg'`);
  return `public/${path.split('/').map(encodeURIComponent).join('/')}`;
};

/** A picture. The frame waits until it is loaded and decoded, and the render stops when it cannot be. */
export const Img = React.forwardRef<HTMLImageElement, React.ImgHTMLAttributes<HTMLImageElement>>(({ src, ...rest }, ref) => {
  const own = useRef<HTMLImageElement | null>(null);
  useLayoutEffect(() => {
    const img = own.current;
    if (!img) return;
    if (!src) return fail(new Error('<Img> has no src'));
    const handle = delayRender(`the picture ${src}`);
    let current = true;
    img.decode().then(
      () => continueRender(handle),
      () => {
        if (current) fail(new Error(`the picture ${src.slice(0, 200)} cannot be loaded: is the file there, and is it a picture?`));
        continueRender(handle);
      },
    );
    return () => {
      current = false;
      continueRender(handle);
    };
  }, [src]);
  const both = useCallback((el: HTMLImageElement | null) => {
    own.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  }, [ref]);
  return <img {...rest} src={src} ref={both} />;
});
Img.displayName = 'Img';

// ------------------------------------------------------------------------------------------------ sound

export const pass = { picture: true };
/** False while the film is only listened to, to mix its sound: a scene may leave out slow drawing then. */
export const isDrawn = (): boolean => pass.picture;

/** One sound on one frame: which file, the film frame it started on, and how loud it is now. */
export type Heard = { src: string; start: number; trim: number; rate: number; volume: number };
/** Every sound on the page. The host reads it frame by frame, and scripts/engine.mjs mixes the file. */
export const heard = new Set<Heard>();

/** A sound, heard while it is on the page. `startFrom` skips frames of the file; `volume` may change with the frame. */
export const Audio: React.FC<{ src: string; volume?: number | ((frame: number) => number); startFrom?: number; playbackRate?: number }> = ({ src, volume = 1, startFrom = 0, playbackRate = 1 }) => {
  const start = useContext(Start);
  const frame = useContext(Frame);
  const now = typeof volume === 'function' ? volume(frame) : volume;
  useLayoutEffect(() => {
    const sound = { src, start, trim: startFrom, rate: playbackRate, volume: now };
    heard.add(sound);
    return () => {
      heard.delete(sound);
    };
  }, [src, start, startFrom, playbackRate, now]);
  return null;
};

// ------------------------------------------------------------------------------------------------ the films of a project

type Size = { width: number; height: number; fps: number; durationInFrames: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = any;
export type Entry = Size & { id: string; component: React.ComponentType<Props>; defaultProps?: Props; calculateMetadata?: (o: { props: Props }) => Partial<Size> | Promise<Partial<Size>> };

export const entries = new Map<string, Entry>();
export const project: { root: React.ComponentType | null } = { root: null };

/** Names a film: its component, size, rate and length. `calculateMetadata` may work them out from the props. */
export const Composition: React.FC<Entry> = (entry) => {
  entries.set(entry.id, entry);
  return null;
};
/** Hands over the component that lists the films (src/index.ts). */
export const registerRoot = (root: React.ComponentType): void => {
  project.root = root;
};
