// node --test lib/address.test.mjs
import test from 'node:test'; import assert from 'node:assert/strict';
import { isLocalHost, addressText, ctaAddress } from './address.mjs';

test('local and private hosts', () => {
  for (const h of ['localhost', 'localhost:5173', '127.0.0.1', 'http://127.0.0.1:5000/app', '127.8.9.1', '[::1]:3000', '::1',
    '10.0.0.4', '172.16.0.1', '172.31.255.1', '192.168.1.20:8080', 'presenton.local', 'app.localhost', 'shop.test', 'presenton', ''])
    assert.equal(isLocalHost(h), true, h);
  for (const h of ['presenton.ai', 'https://app.presenton.ai/editor', '172.32.0.1', '8.8.8.8', 'example.com:8443'])
    assert.equal(isLocalHost(h), false, h);
});

test('a local recording shows the public host', () => {
  assert.equal(addressText({ url: 'http://127.0.0.1:5000/' }, { site: 'presenton.ai' }), 'presenton.ai');
  assert.equal(addressText({ url: 'http://localhost:3000', site: 'https://presenton.ai/' }, { site: '127.0.0.1' }), 'presenton.ai');
  assert.equal(addressText({ url: 'http://192.168.1.5' }, { site: 'localhost', cta: { url: 'presenton.ai/download' } }), 'presenton.ai');
  assert.equal(ctaAddress({ url: 'http://127.0.0.1:5000' }, { site: '127.0.0.1', cta: { url: 'http://127.0.0.1:5000' } }), '');
  assert.equal(ctaAddress({ site: 'presenton.ai' }, { site: '127.0.0.1' }), 'presenton.ai');
});

test('a public address stays as it is', () => {
  assert.equal(addressText({ url: 'https://app.notely.example/notes?id=4' }, { site: 'notely.example' }), 'app.notely.example');
  assert.equal(addressText({}, { site: 'notely.example' }), 'notely.example');
  assert.equal(ctaAddress({}, { site: 'notely.example', cta: { url: 'notely.example/start' } }), 'notely.example/start');
});

test('no public host: no address text', () => {
  assert.equal(addressText({ url: 'http://127.0.0.1:5000' }, { site: '127.0.0.1' }), '');
  assert.equal(addressText({ url: 'http://localhost:8080' }, {}), '');
  assert.equal(ctaAddress({ url: 'http://localhost:8080' }, { site: 'localhost' }), '');
});
