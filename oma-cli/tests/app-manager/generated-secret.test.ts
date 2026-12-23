import { expect, test } from 'bun:test';
import { generatedSecret } from '../../src/app-manager/apps/render';

test('a generated secret has its full length and never starts like a command option', () => {
  // About one random value in 64 starts with "-", so 3,000 values show it.
  for (let i = 0; i < 3000; i++) expect(generatedSecret(64)).toMatch(/^[A-Za-z0-9_][A-Za-z0-9_-]{63}$/);
  expect(generatedSecret(32)).toHaveLength(32);
});
