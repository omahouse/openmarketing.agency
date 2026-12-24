// cutout.mjs <model.onnx> <in.rgb> <out.gray> [<in.rgb> <out.gray> ...]: what in each photo is the product (0..255).
// Pictures come in and go out as raw 1024 x 1024 bytes, so no image library is needed here. About 1 GB of memory: the
// 'basic' optimisation level is what keeps it there (the default level takes three times as much for the same mask).
import fs from 'node:fs';
import ort from 'onnxruntime-node';

const SIDE = 1024;
const N = SIDE * SIDE;
const [model, ...files] = process.argv.slice(2);
const session = await ort.InferenceSession.create(model, {
  intraOpNumThreads: 2, graphOptimizationLevel: 'basic', enableCpuMemArena: false, enableMemPattern: false,
});
const [input] = session.inputNames;
const [first] = session.outputNames;
for (let i = 0; i < files.length; i += 2) {
  const px = fs.readFileSync(files[i]);
  const x = new Float32Array(3 * N);
  for (let c = 0; c < 3; c++) for (let k = 0; k < N; k++) x[c * N + k] = px[k * 3 + c] / 255 - 0.5;
  const out = await session.run({ [input]: new ort.Tensor('float32', x, [1, 3, SIDE, SIDE]) }, [first]);
  const v = out[first].data;
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < N; k++) { if (v[k] < lo) lo = v[k]; if (v[k] > hi) hi = v[k]; }
  const g = Buffer.alloc(N);
  for (let k = 0; k < N; k++) g[k] = Math.round((255 * (v[k] - lo)) / Math.max(hi - lo, 1e-6));
  fs.writeFileSync(files[i + 1], g);
}
