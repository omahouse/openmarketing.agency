# The kit behind physical-product-video

For maintainers. The agent only needs `SKILL.md`.

| File | Job |
|---|---|
| `src/timing.mjs` | When things happen in each scene. The scenes and the sound both read it |
| `src/basics.tsx` | The room, the light, the block, the product with its shadows, the words, the motion curves |
| `src/scenes.tsx` | The 15 scenes, each for both shapes |
| `src/actions.tsx` | What is done to the product in a `step` |
| `src/index.tsx` | The film: scenes in order and how one arrives over the last |
| `render.mjs` | Builds the scenes once, draws stills and the film, with Cinetic's engine: `film.py` puts `engine.mjs` and `src/engine` (`#engine`) from Cinetic's kit beside it |
| `cutout.mjs` | Finds the product in a photo |

A new scene needs a component in `scenes.tsx`, its events in `timing.mjs`, a `Kind` in `scripts/sv/storyboard.py` and a line in
`SKILL.md`; a test checks that the last two agree. Look at it in both shapes, with a wide and a tall product.

## What is installed, once per machine, in the cache folder

`~/.cache/oma-social-video` (or `SOCIAL_VIDEO_CACHE`). Nothing of it is in this repository.

| What | Version | Licence |
|---|---|---|
| HyperFrames, `puppeteer-core`, `esbuild` | the ones in Cinetic's `kit/package.json` | Apache-2.0; Apache-2.0; MIT |
| React, `@fontsource-variable/inter` | the ones in Cinetic's `kit/package.json` | MIT; SIL OFL 1.1 |
| `onnxruntime-node` | 1.31.1 | MIT |
| ISNet general-use model (170 MB, pinned by SHA-256) | rembg release `v0.0.0` | Apache-2.0 ([DIS](https://github.com/xuebinqin/DIS)) |
| Chrome Headless Shell | the one HyperFrames pins, in its own cache folder | BSD-3-Clause |

A photo is cut out once and kept under its fingerprint. Raise `VERSION` in `scripts/sv/photos.py` when that work changes.

Needs Node 22.19+, ffmpeg 6+, a Python with numpy and Pillow, and on Linux the browser's system libraries (the command names them when they
are missing). `SOCIAL_VIDEO_WORKERS` sets how many pages draw at once: 2, or 1 when less than 3 GB is free.
