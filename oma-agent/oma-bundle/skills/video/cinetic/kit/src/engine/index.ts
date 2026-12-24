// What a scene is written with: the frame, the film's size, time windows, pictures, sound and the curves between numbers.
// Import it as '#engine' (tsconfig.json and scripts/engine.mjs point that name here). HyperFrames draws the film
// (host.tsx); everything here is this kit's own code.
export { AbsoluteFill, Audio, cancelRender, Composition, continueRender, delayRender, Freeze, Img, isDrawn, Loop, registerRoot, Sequence, staticFile, useCurrentFrame, useVideoConfig } from './frame';
export type { VideoConfig } from './frame';
export { Easing, interpolate, interpolateColors, noise2D, random, spring } from './maths';
export type { Ease, SpringConfig } from './maths';
