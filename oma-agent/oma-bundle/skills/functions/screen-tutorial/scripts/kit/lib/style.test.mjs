// node --test lib/style.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { OPTIONS, DEFAULT_STYLE, styleKey, pickStyle, styleFor, recentStyles } from './style.mjs';
const dims = Object.keys(OPTIONS);

test('a film and its Short share one style key', () => {
  assert.equal(styleKey({ id: 'presenton-pptx-template-fast' }), 'presenton-pptx-template');
  assert.equal(styleKey({ id: 'presenton-pptx-template-short-fast' }), 'presenton-pptx-template');
  assert.equal(styleKey({ id: 'notely-tag-notes-narrow' }), 'notely-tag-notes');
  assert.equal(styleKey({ id: 'x', style: { key: 'series-1' } }), 'series-1');
});

test('the same tutorial gets the same style; every option is a known one', () => {
  const a = pickStyle('notely-tag-notes'), b = pickStyle('notely-tag-notes');
  assert.deepEqual(a, b);
  for (const d of dims) assert.ok(OPTIONS[d].includes(a[d]), d);
});

test('a new style differs from the last video in every option, and from the recent ones in most', () => {
  const recent = [];
  for (let i = 0; i < 12; i++) {
    const s = pickStyle(`tutorial-${i}`, recent.slice(0, 5));
    if (recent[0]) for (const d of dims) assert.notEqual(s[d], recent[0][d], `${d} repeats the last video (${i})`);
    for (const p of recent.slice(0, 5)) assert.ok(dims.filter(d => p[d] === s[d]).length <= 3, `too close to a recent style (${i})`);
    recent.unshift(s);
  }
});

test('ten tutorials use every option of every dimension at least once', () => {
  const recent = []; for (let i = 0; i < 10; i++) recent.unshift(pickStyle(`t${i}-howto`, recent.slice(0, 5)));
  for (const d of dims) for (const o of OPTIONS[d]) assert.ok(recent.some(s => s[d] === o), `${d} ${o} never used`);
});

test('styleFor writes the pick once, keeps it, and takes options the plan fixes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'style-'));
  const first = styleFor({ id: 'notely-tag-notes' }, dir);
  assert.equal(first.fresh, true); assert.ok(fs.existsSync(path.join(dir, 'notely-tag-notes.style.json')));
  const short = styleFor({ id: 'notely-tag-notes-short-fast' }, dir);
  assert.equal(short.fresh, false); assert.deepEqual(short.style, first.style);
  assert.equal(styleFor({ id: 'notely-tag-notes', style: { caption: 'box' } }, dir).style.caption, 'box');
  assert.throws(() => styleFor({ id: 'notely-tag-notes', style: { caption: 'neon' } }, dir), /caption/);
  const next = styleFor({ id: 'notely-share-notes' }, dir);
  for (const d of dims) assert.notEqual(next.style[d], first.style[d], d);
  assert.equal(recentStyles(dir, 5).length, 2);
});

test('the default style is the look the kit had before styles', () => {
  for (const d of dims) assert.equal(DEFAULT_STYLE[d], OPTIONS[d][0], d);
});
