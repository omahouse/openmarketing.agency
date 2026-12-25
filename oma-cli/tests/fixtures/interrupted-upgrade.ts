// Runs the real `oma upgrade` command against a fixture release, Agent and Docker, so a test can interrupt the
// process. Running services outlive it, as the detached supervisor and containers do. HOLD_UPGRADE names the step
// that reports `held` and waits for `resume`.
import { spyOn } from 'bun:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as catalog from '../../src/catalog-runtime';
import { main } from '../../src/cli';
import * as dockerRunner from '../../src/docker';
import * as agent from '../../src/native-agent';
import { planConsoleIngress } from '../../src/native-compose';
import * as docker from '../../src/native-docker';
import { nativeHostPlatform } from '../../src/native-stack';
import * as control from '../../src/native-supervisor';
import * as release from '../../src/release';

const digest = 'ab'.repeat(32), candidate = '1.2.4';
const platform = release.nativePlatform(nativeHostPlatform());
const manifest: release.NativeManifest = { schema: 2, version: candidate, platform,
  images: { console: { ref: release.bundledConsoleRef(candidate), id: `sha256:${digest}` },
    camofox: `ghcr.io/jo-inc/camofox-browser@sha256:${digest}` },
  agent: { [platform]: { asset: release.nativeAgentAsset(candidate, platform), sha256: digest } } };
const supervisor = 'supervisor-version', consoleRunning = 'console-running';
const hold = async (step: string) => {
  if (process.env.HOLD_UPGRADE !== step) return;
  writeFileSync('held', '');
  while (!existsSync('resume')) await Bun.sleep(10);
};

spyOn(globalThis, 'fetch').mockImplementation((async (_url: string, options: RequestInit) => {
  writeFileSync('held', '');
  return new Promise((_, reject) => options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true }));
}) as unknown as typeof fetch);
spyOn(agent, 'freeLoopbackPort').mockResolvedValue(true);
spyOn(agent, 'nativeAgent').mockImplementation(({ releaseDir }) => ({
  async readiness() { return { ready: true, services: { gateway: true, kanban: true, workspace: true } }; },
  async setup() {
    if (releaseDir.endsWith(`/${candidate}`)) writeFileSync(join('.oma', 'agent', 'fixture'), 'candidate');
    await hold('configure');
    return { credentialsChanged: false };
  },
  async prepareDependencies() {},
  async configureCamofox() {},
}) as unknown as ReturnType<typeof agent.nativeAgent>);
spyOn(catalog, 'validateCatalogIngress').mockImplementation(async (_oma, settings) => planConsoleIngress(settings));
spyOn(catalog, 'prepareConsoleBackend').mockResolvedValue({ network: 'fixture' });
spyOn(catalog, 'probeConsoleIngress').mockResolvedValue(undefined);
spyOn(release, 'withNativeBundle').mockImplementation(async (_archive, _platform, _runtime, use) =>
  use(manifest, { agent: 'agent.tar.gz', images: 'images.tar' }));
spyOn(release, 'stageNativeAgent').mockResolvedValue('/fixture/staged-agent');
spyOn(release, 'verifyNativeConsoleImage').mockResolvedValue(`sha256:${digest}`);
const runLong = dockerRunner.runLong;
spyOn(dockerRunner, 'runLong').mockImplementation(async (_command, _args, env, signal) => {
  // A stalled image load: only the interrupt ends it.
  if (process.env.HOLD_UPGRADE === 'load') await runLong('/bin/sh', ['-c', 'touch held; exec sleep 60'], env, signal);
});
spyOn(docker, 'installedDocker').mockReturnValue({ binary: '/fixture/docker', env: { ...docker.installedBaseEnv, DOCKER_HOST: 'unix:///fixture.sock' },
  pin: { binary: '/fixture/docker', host: 'unix:///fixture.sock' }, verify() {}, command(args) {
    if (args.includes('ps')) return JSON.stringify([{ Service: 'console', State: existsSync(consoleRunning) ? 'running' : 'exited' }]);
    if (args.includes('stop')) rmSync(consoleRunning, { force: true });
    if (args.includes('up')) writeFileSync(consoleRunning, '');
    return '';
  } });
spyOn(control, 'queryAgentSupervisor').mockImplementation(async () => existsSync(supervisor) ? { version: readFileSync(supervisor, 'utf8'), phase: 'ready',
  services: { gateway: 'active', kanban: 'active', workspace: 'active' }, credentialsChanged: false } : null);
spyOn(control, 'stopAgentSupervisor').mockImplementation(async () => { rmSync(supervisor, { force: true }); });
spyOn(control, 'startAgentSupervisor').mockImplementation(async version => {
  writeFileSync(supervisor, version);
  if (version === candidate) await hold('start');
  return false;
});

try { await main(process.argv.slice(2)); }
catch (error) { console.error(`oma: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; }
