import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const python = Bun.which('python3');
const script = new URL('../runtime/warm_bytecode.py', import.meta.url).pathname;

test.skipIf(!python)('an upgrade compiles what the previous release used, and nothing else', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'oma-bytecode-')));
  const cache = join(root, 'cache'), old = join(root, 'releases/1.0.0'), next = join(root, 'releases/1.1.0');
  const put = (path: string, data: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data); };
  const tag = Bun.spawnSync([python!, '-c', 'import sys; print(sys.implementation.cache_tag)']).stdout.toString().trim();
  const cached = (release: string, path: string) => join(cache, release, `${path}.${tag}.pyc`);
  const size = (path: string) => statSync(path, { throwIfNoEntry: false })?.size;
  try {
    for (const path of ['app/used', 'app/removed', 'app/broken', 'tools/python-3.1.0/lib/http/__init__']) put(cached(old, path), 'old bytecode');
    put(join(next, 'app/used.py'), 'value = 1\n');
    put(join(next, 'app/unused.py'), 'value = 2\n');
    put(join(next, 'app/broken.py'), 'def (\n');
    put(join(next, 'tools/python-3.1.1/lib/http/__init__.py'), 'value = 3\n');
    const run = Bun.spawnSync([python!, '-I', script, cache, old, next]);
    expect([run.exitCode, run.stdout.toString().trim()]).toEqual([0, '2']);
    expect(size(cached(next, 'app/used'))).toBeGreaterThan(0);
    expect(size(cached(next, 'tools/python-3.1.1/lib/http/__init__'))).toBeGreaterThan(0);
    for (const path of ['app/unused', 'app/removed', 'app/broken']) expect(size(cached(next, path))).toBeUndefined();
    // Python itself accepts it: an import that may not write bytecode finds the compiled file.
    const used = Bun.spawnSync([python!, '-B', '-v', '-c', 'import used'], { env: { PYTHONPYCACHEPREFIX: cache, PYTHONPATH: join(next, 'app') } });
    expect(used.stderr.toString()).toContain(`matches ${join(next, 'app/used.py')}`);
    // A release that ran no code yet leaves nothing to do.
    expect(Bun.spawnSync([python!, '-I', script, cache, join(root, 'releases/0.9.0'), next]).exitCode).toBe(0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
