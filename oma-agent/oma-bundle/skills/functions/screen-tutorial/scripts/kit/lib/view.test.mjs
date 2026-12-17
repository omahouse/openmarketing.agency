// node --test lib/view.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { planView, takeView, viewArg, DEFAULT_VIEW } from './view.mjs';

test('a plan without a view records at 1600x900', () => {
  assert.deepEqual(planView({}), DEFAULT_VIEW);
  assert.deepEqual(takeView({}, {}), DEFAULT_VIEW);
});

test('a narrow view, as an object or as text', () => {
  assert.deepEqual(planView({ view: { w: 600, h: 850 } }), { w: 600, h: 850 });
  assert.deepEqual(planView({ view: '600x850' }), { w: 600, h: 850 });
  assert.deepEqual(viewArg(['--view', '420x900'], { view: '600x850' }), { w: 420, h: 900 });
  assert.deepEqual(viewArg([], { view: '600x850' }), { w: 600, h: 850 });
});

test('the take log wins over the plan (the size it was recorded at)', () => {
  assert.deepEqual(takeView({ view: { w: 600, h: 850 } }, { view: '1280x800' }), { w: 600, h: 850 });
  assert.deepEqual(takeView({ vw: 1600 }, { view: '1280x800' }), { w: 1280, h: 800 });
});

test('a size the kit cannot record well is an error', () => {
  for (const v of ['600', '600x', { w: 200, h: 850 }, { w: 600, h: 3000 }, 'wide']) assert.throws(() => planView({ view: v }), String(JSON.stringify(v)));
});
