import { chmodSync, closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { validateStackProjectDirectory } from './installation-directory';
import { nativeCallerIdentity } from './native-agent';

export const localDevMarker = 'local-dev';
export const checkoutArtifactFile = 'checkout-runtime.json';
export const checkoutVersion = 'dev';
export const composeFileName = (checkout: boolean) => checkout ? 'compose.local-dev.yaml' : 'compose.native.yaml';
export const composeProject = (project: string, checkout: boolean) => project.replace('oma-', checkout ? 'oma-dev-' : 'oma-native-');
export const checkoutConsoleImage = ({ uid, gid }: { uid: number; gid: number }) => `oma-console:dev-${uid}-${gid}`;
export const checkoutAgentDirectory = (oma: string, release = checkoutVersion) => join(oma, 'agent-runtime', 'releases', release);
export type CheckoutArtifacts = { generation: string; camofox: string; release?: string };

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
export const isCheckout = (dir: string) => stat(join(dir, '.oma'))?.isDirectory() && Boolean(stat(join(dir, '.oma', localDevMarker)));
export const pinnedCamofox = (value: unknown): value is string => typeof value === 'string' && /^ghcr\.io\/jo-inc\/camofox-browser@sha256:[a-f0-9]{64}$/.test(value);

export function validateCheckout(dir: string, create = false) {
  const account = nativeCallerIdentity(), oma = join(dir, '.oma'), marker = join(oma, localDevMarker);
  validateStackProjectDirectory(dir, account.uid);
  if (create && !stat(oma)) mkdirSync(oma, { mode: 0o700 });
  if (['oma-native-stack.json', 'oma-native-stack.uninstalled.json', 'oma-stack.json'].some(name => stat(join(oma, name))) ||
      (!stat(marker) && stat(join(oma, 'native-install.json')))) {
    throw new Error('This directory has released OMA installation state; use a separate checkout for development.');
  }
  const installed = Boolean(stat(marker));
  if (installed && readCheckoutFile(marker, 2) !== '1\n') throw new Error('Unsafe local OMA dev marker.');
  if (!installed && !create) throw new Error('Run make dev-install first.');
  // An old foreground/background owner does not share the native control socket.
  // Do not modify its state, remove its locks, or activate a second owner.
  if (stat(join(oma, '.dev-session')) || stat(join(oma, 'supervisor.sock'))) {
    throw new Error('A legacy OMA dev supervisor already owns this checkout. Stop it with the previous CLI before switching runtimes.');
  }
  return { dir, oma, marker, account, installed };
}

function readCheckoutFile(path: string, maxBytes: number) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.geteuid?.() || info.nlink !== 1 || (info.mode & 0o7777) !== 0o600 || info.size > maxBytes) {
      throw new Error(`Unsafe OMA dev file: ${path}`);
    }
    return readFileSync(fd, 'utf8');
  } finally { closeSync(fd); }
}

export function checkoutArtifacts(oma: string): CheckoutArtifacts {
  const file = join(oma, checkoutArtifactFile);
  if (!stat(file)) throw new Error('Run make dev-install to prepare this checkout for the shared OMA runtime.');
  const { generation, camofox, release } = JSON.parse(readCheckoutFile(file, 4096));
  if (typeof generation !== 'string' || !/^[a-f0-9-]{36}$/.test(generation) || !pinnedCamofox(camofox) ||
      (release !== undefined && release !== `${checkoutVersion}-${generation}`)) {
    throw new Error('Invalid OMA checkout artifact descriptor. Run make dev-install.');
  }
  return { generation, camofox, release };
}

const consoleStartup = (dir: string) => join(dir, 'oma-console', 'scripts', 'compose-startup.cjs');

// The console container preloads this script, so it must be a real file only its owner can change.
export function checkoutConsoleSource(dir: string, source = join(dir, 'oma-console')) {
  const path = join(dir, 'oma-console'), startup = consoleStartup(dir);
  const entry = stat(startup);
  if (!entry?.isFile() || realpathSync(startup) !== startup) {
    throw new Error(`${startup} must be a regular file in this checkout, not a link.`);
  }
  if (realpathSync(source) !== path) throw new Error(`Select the oma-console source directory in this checkout: ${path}`);
  if (entry.uid !== process.geteuid?.()) {
    throw new Error(`${startup} must belong to the user who runs OMA. Check out the source as that user.`);
  }
  if (entry.mode & 0o022) {
    throw new Error(`${startup} can be changed by other users (mode ${(entry.mode & 0o777).toString(8)}). ` +
      `Run: chmod go-w '${startup}', or run make dev-install again.`);
  }
  return path;
}

// A checkout made with umask 002 leaves the startup script group-writable; dev-install removes that write access
// for the caller's own regular file, and returns the path it changed.
export function secureConsoleStartup(dir: string) {
  const startup = consoleStartup(dir), entry = stat(startup);
  if (!entry?.isFile() || entry.uid !== process.geteuid?.() || !(entry.mode & 0o022)) return undefined;
  chmodSync(startup, entry.mode & 0o755);
  return startup;
}

/**
 * The oma-captcha Camofox plugin in this checkout, when it is safe to load: the browser server runs it with every
 * role's sessions in reach, so the folder and its files must be real (no links), owned by the checkout's owner and
 * writable by no one else. Anything else leaves the plugin out (agents then clear checks without it).
 */
export function checkoutCaptchaPlugin(dir: string): string | undefined {
  const path = join(dir, 'oma-captcha', 'camofox-plugin', 'oma-captcha');
  const owner = process.geteuid?.();
  for (const file of [path, join(path, 'index.js'), join(path, 'plugin.json'), join(path, 'enable.cjs')]) {
    const entry = stat(file);
    if (!entry || entry.uid !== owner || (entry.mode & 0o022) || realpathSync(file) !== file) return undefined;
    if (file === path ? !entry.isDirectory() : !entry.isFile()) return undefined;
  }
  return path;
}

// The same umask leaves the CAPTCHA plugin group-writable, and checkoutCaptchaPlugin then leaves it out. dev-install
// removes that write access from the plugin folder and the files in it that the caller owns (links stay as they are),
// and returns the folder when it changed something.
export function secureCaptchaPlugin(dir: string) {
  const path = join(dir, 'oma-captcha', 'camofox-plugin', 'oma-captcha'), owner = process.geteuid?.();
  if (!stat(path)?.isDirectory()) return undefined;
  let changed = false;
  for (const file of [path, ...readdirSync(path).map(name => join(path, name))]) {
    const entry = stat(file);
    if (!entry || entry.uid !== owner || !(entry.mode & 0o022) || !(entry.isFile() || entry.isDirectory())) continue;
    chmodSync(file, entry.mode & 0o755);
    changed = true;
  }
  return changed ? path : undefined;
}
