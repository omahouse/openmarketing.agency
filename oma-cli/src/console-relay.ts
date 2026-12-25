import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, chownSync, linkSync, lstatSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { createConnection, createServer, type Socket } from 'node:net';
import { join, relative } from 'node:path';

export const relayDirectory = 'console-relay';
const socketName = 'backend.sock';
export const relayMount = '/run/oma-console-relay';

// The container has no credentials, host networking, or filesystem writes.
// This byte relay preserves HTTP upgrades without interpreting request headers.
export const relayEntrypoint = [
  'node', '-e', `const net = require('node:net'); net.createServer({allowHalfOpen:true}, client => {
    const backend = net.createConnection({path:'${relayMount}/${socketName}',allowHalfOpen:true});
    client.on('error', () => backend.destroy()); backend.on('error', () => client.destroy());
    client.on('close', () => backend.destroy()); backend.on('close', () => client.destroy());
    client.pipe(backend).pipe(client);
  }).listen(Number(process.env.PORT),'0.0.0.0');`,
];

export function prepareRelayDirectory(oma: string, gid: number) {
  const directory = join(oma, relayDirectory);
  const uid = process.geteuid!();
  if (!lstatSync(directory, { throwIfNoEntry: false })) {
    mkdirSync(directory, { mode: 0o700 });
    if (gid !== process.getegid!()) chownSync(directory, uid, gid);
    chmodSync(directory, 0o710);
  }
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || stat.uid !== uid || stat.gid !== gid || (stat.mode & 0o7777) !== 0o710) {
    throw new Error('Unsafe private OMA Console relay directory.');
  }
  return directory;
}

/** Called by the single stack supervisor; its installation socket/lock is already held. */
export function startConsoleRelay(oma: string, port: number, uid: number, gid: number) {
  const path = join(prepareRelayDirectory(oma, gid), socketName);
  const previous = lstatSync(path, { throwIfNoEntry: false });
  if (previous && (!previous.isSocket() || (previous.uid !== uid && previous.uid !== process.geteuid!()) || (previous.mode & 0o077))) {
    throw new Error('Unsafe OMA Console relay socket.');
  }
  // The rename replaces a stale socket, or the one an upgrade holds, without a moment in which there is none.
  return listenForRelay(path, port, uid, gid, stage => renameSync(stage, path));
}

/** Listen on a private name first, then `publish` it: the relay container never sees a socket that isn't ready. */
async function listenForRelay(path: string, port: number, uid: number, gid: number, publish: (stage: string) => void) {
  const stage = `${path}.${randomBytes(3).toString('hex')}`;
  const sockets = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, client => {
    const backend = createConnection({ host: '127.0.0.1', port, allowHalfOpen: true });
    sockets.add(client);
    sockets.add(backend);
    client.on('error', () => backend.destroy());
    backend.on('error', () => client.destroy());
    client.on('close', () => { sockets.delete(client); backend.destroy(); });
    backend.on('close', () => { sockets.delete(backend); client.destroy(); });
    client.pipe(backend).pipe(client);
  });
  let own: number | undefined;
  const close = async () => {
    // Another process may have taken over the name since.
    if (own !== undefined && lstatSync(path, { throwIfNoEntry: false })?.ino === own) rmSync(path, { force: true });
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    rmSync(stage, { force: true });
  };
  const mask = process.umask(0o177);
  try {
    // Unix sockaddr lengths are limited even when .oma itself sits deep in a checkout.
    const address = relative(process.cwd(), stage);
    if (Buffer.byteLength(address) >= 104) throw new Error('OMA Console relay socket path is too long.');
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(address, () => { server.off('error', reject); resolve(); });
    });
    try {
      chmodSync(stage, 0o600);
      if (uid !== process.geteuid!() || gid !== process.getegid!()) chownSync(stage, uid, gid);
      own = lstatSync(stage).ino;
      publish(stage);
    } catch (error) { await close(); throw error; }
  } finally { process.umask(mask); }
  return close;
}

/**
 * Keep the Console reachable while an upgrade replaces the supervisor that normally relays to it: whenever no relay
 * socket is there, serve one. The next supervisor's own socket replaces it.
 */
export async function holdConsoleRelay(oma: string, port: number, uid: number, gid: number, signal: AbortSignal) {
  const path = join(prepareRelayDirectory(oma, gid), socketName);
  const held: (() => Promise<void>)[] = [];
  while (!signal.aborted) {
    if (!lstatSync(path, { throwIfNoEntry: false })) {
      // A link never replaces a socket that a supervisor published in the meantime.
      try { held.push(await listenForRelay(path, port, uid, gid, stage => { linkSync(stage, path); rmSync(stage); })); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    }
    await Bun.sleep(20);
  }
  for (const close of held) await close();
}

/** The upgrade blocks its own event loop on Docker and copies, so the held relay runs in a process of its own. */
export function startRelayHolder(dir: string, port: number, uid: number, gid: number, env: NodeJS.ProcessEnv) {
  const entry = process.argv[1];
  const args = [...(entry.startsWith('/$bunfs/') ? [] : [entry]), '_console-relay', String(port), String(uid), String(gid)];
  // The holder ends when this pipe closes, also when the upgrade is killed.
  const child = spawn(process.execPath, args, { cwd: dir, detached: true, stdio: ['pipe', 'ignore', 'ignore'], env });
  child.on('error', () => {});
  child.stdin!.on('error', () => {});
  return () => { child.stdin!.end(); child.unref(); };
}
