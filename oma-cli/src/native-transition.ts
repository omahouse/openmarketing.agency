type Effect<T = void> = T | Promise<T>;

type Transition<Target extends string> = {
  prepare?(): Effect;
  running(): Effect<readonly Target[]>;
  stopPrevious(targets: readonly Target[]): Effect;
  backup(hasPrevious: boolean): Effect<string>;
  configure(): Effect;
  startCandidate(targets: readonly Target[]): Effect;
  commit(): Effect;
  stopCandidate(): Effect;
  restore(snapshot: string): Effect;
  resumePrevious(targets: readonly Target[]): Effect;
};

/** Run under the installation's operation lock. All values stay private until commit. An interrupt before commit rolls back. */
export async function nativeTransition<Target extends string>(hasPrevious: boolean, steps: Transition<Target>, signal?: AbortSignal) {
  const checkInterrupt = async () => {
    if (!signal) return;
    await Bun.sleep(0); // Docker and the snapshot copy block the event loop, which delivers the signal.
    signal.throwIfAborted();
  };
  await steps.prepare?.();
  const previous: readonly Target[] = hasPrevious ? await steps.running() : [];
  await checkInterrupt();
  let snapshot: string | undefined;
  let mayHaveCandidateWriters = false;
  try {
    if (previous.length) await steps.stopPrevious(previous);
    await checkInterrupt();
    snapshot = await steps.backup(hasPrevious);
    await checkInterrupt();
    await steps.configure();
    await checkInterrupt();
    if (previous.length) {
      mayHaveCandidateWriters = true; // startup may fail after it launches a writer
      await steps.startCandidate(previous);
      await checkInterrupt();
    }
    await steps.commit();
  } catch (error) {
    try {
      // If this fails, deliberately do not restore or restart any previous writer.
      if (mayHaveCandidateWriters) await steps.stopCandidate();
      if (snapshot !== undefined) await steps.restore(snapshot);
      if (previous.length) await steps.resumePrevious(previous);
    } catch (restoration) {
      const message = error instanceof Error ? error.message : String(error);
      const failed = restoration instanceof Error ? restoration.message : String(restoration);
      throw new Error(`${message}; rollback failed: ${failed}${snapshot ? ` (backup: ${snapshot})` : ''}`, { cause: error });
    }
    throw error;
  }
}
