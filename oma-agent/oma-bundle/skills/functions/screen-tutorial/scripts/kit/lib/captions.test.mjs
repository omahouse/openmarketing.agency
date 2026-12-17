// node --test lib/captions.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { phraseGroups, captionGroups } from './captions.mjs';
const phrases = t => phraseGroups(t.split(' ').map(w => ({ w, scene: 's' }))).map(g => g.map(x => x.w).join(' '));
const SMALL = /^(the|a|an|to|in|on|of|and|or|for|with|your|you|it|its|is|then|from|at|by)$/i;

test('big captions never end a sentence on a lone fragment', () => {
  for (const t of ['Presenton reads the deck and keeps the fonts and colours it offers.', 'Pick the layout you chose.',
    'Click Build report. It takes a few seconds.', 'Type a name for the report and press Enter to save it to your list.']) {
    const p = phrases(t);
    for (const g of p) assert.ok(g.length >= 9 || p.length === 1 || !/[.!?]$/.test(g), `fragment "${g}" in ${JSON.stringify(p)}`);
  }
  assert.deepEqual(phrases('Pick the layout you chose.'), ['Pick the layout you chose.']);
});

test('a phrase never ends on a small word, and fits two lines', () => {
  const p = phrases('Open Templates, then start a new template from the deck that you uploaded to the library before.');
  for (const g of p.slice(0, -1)) assert.ok(!SMALL.test(g.split(' ').pop()), `"${g}" ends on a small word`);
  for (const g of p) assert.ok(g.length <= 28, `"${g}" is too long for two lines`);
});

test('a one-word sentence stays whole; sentences never merge', () => {
  assert.deepEqual(phrases('Done.'), ['Done.']);
  assert.deepEqual(phrases('Save it. Done.'), ['Save it.', 'Done.']);
});

test('captionGroups keeps every word in order (big and subtitle captions)', () => {
  const say = 'Click New, and type a name for the list. Then press Enter.';
  const plan = { scenes: [{ scene: 'a', say }] };
  const words = say.split(' ').map((w, i) => ({ w: w.replace(/[^\w]/g, ''), s: i * 0.3, e: i * 0.3 + 0.25 }));
  for (const big of [true, false]) {
    const g = captionGroups({ plan, look: {}, words, narrEnd: 10, big });
    assert.equal(g.flat().map(x => x.w).join(' '), say);
  }
});
