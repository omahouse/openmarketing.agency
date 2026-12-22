import { expect, test } from 'bun:test';
import { nativeTransition } from '../src/native-transition';

function fixture(failures: string[] = []) {
  const events: string[] = [];
  const event = (name: string) => {
    events.push(name);
    if (failures.includes(name)) throw new Error(name);
  };
  return { events, steps: {
    prepare: async () => event('verify assets'),
    running: () => { event('read prior services'); return ['agent'] as const; },
    stopPrevious: (targets: readonly string[]) => event(`stop ${targets.join(',')}`),
    backup: (hasPrevious: boolean) => { event(hasPrevious ? 'snapshot' : 'snapshot fresh'); return '/snapshot'; },
    configure: () => event('configure candidate'),
    startCandidate: (targets: readonly string[]) => event(`start candidate ${targets.join(',')}`),
    commit: () => event('commit pointer'),
    stopCandidate: () => event('stop candidate'),
    restore: () => event('restore state'),
    resumePrevious: (targets: readonly string[]) => event(`resume ${targets.join(',')}`),
  } };
}

test('verify before stopping writers and commit only after readiness', async () => {
  const { steps, events } = fixture();
  await nativeTransition(true, steps);
  expect(events).toEqual(['verify assets', 'read prior services', 'stop agent', 'snapshot', 'configure candidate', 'start candidate agent', 'commit pointer']);
});

test('invalid artifacts leave the previous stack untouched', async () => {
  const { steps, events } = fixture(['verify assets']);
  await expect(nativeTransition(true, steps)).rejects.toThrow('verify assets');
  expect(events).toEqual(['verify assets']);
});

test('failure rolls back state before resuming only services that were running', async () => {
  const { steps, events } = fixture(['start candidate agent']);
  await expect(nativeTransition(true, steps)).rejects.toThrow('start candidate agent');
  expect(events.slice(-3)).toEqual(['stop candidate', 'restore state', 'resume agent']);
  expect(events).not.toContain('commit pointer');
});

test('failed stop forbids restoring or restarting while candidate writers may still run', async () => {
  const { steps, events } = fixture(['start candidate agent', 'stop candidate']);
  await expect(nativeTransition(true, steps)).rejects.toThrow(/rollback failed: stop candidate.*\/snapshot/);
  expect(events).not.toContain('resume agent');
  expect(events).not.toContain('restore state');
});

test('snapshot failure restarts prior services without invoking candidate or restoring partial files', async () => {
  const { steps, events } = fixture(['snapshot']);
  await expect(nativeTransition(true, steps)).rejects.toThrow('snapshot');
  expect(events.slice(-2)).toEqual(['snapshot', 'resume agent']);
});

test('a fresh install never starts services', async () => {
  const { steps, events } = fixture();
  await nativeTransition(false, steps);
  expect(events).toEqual(['verify assets', 'snapshot fresh', 'configure candidate', 'commit pointer']);
});

for (const [interrupted, undone] of [
  ['read prior services', []],
  ['stop agent', ['resume agent']],
  ['snapshot', ['restore state', 'resume agent']],
  ['configure candidate', ['restore state', 'resume agent']],
  ['start candidate agent', ['stop candidate', 'restore state', 'resume agent']],
] as const) {
  test(`an interrupt during "${interrupted}" undoes the upgrade before it reports`, async () => {
    const abort = new AbortController(), { steps, events } = fixture();
    const push = events.push.bind(events);
    // The signal arrives while the step blocks, so its handler runs only after the step.
    events.push = name => { if (name === interrupted) setImmediate(() => abort.abort()); return push(name); };
    await expect(nativeTransition(true, steps, abort.signal)).rejects.toHaveProperty('name', 'AbortError');
    expect(events.slice(events.indexOf(interrupted) + 1)).toEqual([...undone]);
  });
}

test('an interrupt after the commit keeps the new release', async () => {
  const abort = new AbortController(), { steps, events } = fixture();
  await nativeTransition(true, { ...steps, commit: () => { steps.commit(); abort.abort(); } }, abort.signal);
  expect(events.at(-1)).toBe('commit pointer');
});
