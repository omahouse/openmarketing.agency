import { spawnSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Selects the host interpreter for the bundled release extractor
// (runtime/extract_agent.py). Linux needs Python 3.12+ (tar extraction
// filters); distributions such as Debian 12 ship python3 3.11 next to an
// installed python3.12, so try versioned names before plain python3.

export const extractorPythonMinimum = [3, 12] as const;
export const linuxPythonNames = ['python3.14', 'python3.13', 'python3.12', 'python3'] as const;
/** As root, only these fixed system directories are searched, by absolute path. */
export const trustedPythonDirs = ['/usr/bin', '/usr/local/bin', '/bin'] as const;
const adminPath = '/usr/bin:/bin';

export type PythonVersion = readonly [number, number];
/** A version; an error string if the interpreter exists but could not run; undefined if absent. */
export type PythonProbe = (command: string, env: NodeJS.ProcessEnv) => PythonVersion | string | undefined;
type FileStat = { uid: number; mode: number; isFile(): boolean; isDirectory(): boolean };
export type PythonFileSystem = { lstat(path: string): FileStat | undefined; realpath(path: string): string };
export type ExtractorPython = { command: string; env: NodeJS.ProcessEnv };
export type PythonSelectionOptions = {
  platform?: NodeJS.Platform;
  admin?: boolean;
  path?: string;
  probe?: PythonProbe;
  fs?: PythonFileSystem;
};

const versionProbe = 'import sys;print(sys.version_info[0],sys.version_info[1])';

export const probePython: PythonProbe = (command, env) => {
  const result = spawnSync(command, ['-I', '-S', '-B', '-c', versionProbe],
    { cwd: '/', env, encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return undefined;
  const match = /^(\d+) (\d+)$/.exec(result.stdout?.trim() ?? '');
  if (result.error || result.status !== 0 || !match) {
    return result.error?.message || result.stderr?.trim().split('\n').at(-1) || `exited with ${result.status ?? result.signal}`;
  }
  return [Number(match[1]), Number(match[2])];
};

const hostFileSystem: PythonFileSystem = {
  lstat: path => lstatSync(path, { throwIfNoEntry: false }),
  realpath: path => realpathSync(path),
};

/** Why a root-run interpreter is unsafe, or undefined if it and every ancestor are root-owned and not group/world-writable. */
export function untrustedPythonReason(path: string, fs: PythonFileSystem = hostFileSystem): string | undefined {
  let real: string;
  try { real = fs.realpath(path); } catch { return 'cannot resolve its real path'; }
  const file = fs.lstat(real);
  if (!file?.isFile()) return `${real} is not a regular file`;
  const owned = (target: string, stat: FileStat | undefined) => !stat ? `${target} is missing`
    : stat.uid !== 0 ? `${target} is not owned by root`
      : stat.mode & 0o022 ? `${target} is group- or world-writable` : undefined;
  const problem = owned(real, file);
  if (problem) return problem;
  // Check every ancestor of the real file and of the fixed directory that named it
  // (resolved, so usrmerge links such as /bin -> usr/bin are checked at their target).
  let named: string;
  try { named = fs.realpath(dirname(path)); } catch { return `cannot resolve ${dirname(path)}`; }
  const directories = new Set<string>();
  for (const start of [dirname(real), named]) {
    for (let dir = start; ; dir = dirname(dir)) {
      directories.add(dir);
      if (dir === dirname(dir)) break;
    }
  }
  for (const dir of directories) {
    const stat = fs.lstat(dir);
    if (!stat?.isDirectory()) return `${dir} is not a directory`;
    const reason = owned(dir, stat);
    if (reason) return reason;
  }
  return undefined;
}

const format = ([major, minor]: PythonVersion) => `${major}.${minor}`;
const meetsMinimum = ([major, minor]: PythonVersion) =>
  major > extractorPythonMinimum[0] || (major === extractorPythonMinimum[0] && minor >= extractorPythonMinimum[1]);

/**
 * Chooses the interpreter that runs the release extractor.
 * macOS keeps Apple's CLT /usr/bin/python3 for root (never Homebrew) and plain python3 otherwise.
 * Linux takes the first candidate >= 3.12: from fixed, root-owned system directories when admin,
 * otherwise from the caller's PATH.
 */
export function selectExtractorPython(options: PythonSelectionOptions = {}): ExtractorPython {
  const platform = options.platform ?? process.platform;
  const admin = options.admin ?? process.geteuid?.() === 0;
  const env: NodeJS.ProcessEnv = { PATH: admin ? adminPath : (options.path ?? process.env.PATH), LC_ALL: 'C' };
  if (platform === 'darwin') return { command: admin ? '/usr/bin/python3' : 'python3', env };

  const probe = options.probe ?? probePython;
  const seen = new Set<string>();
  const found: string[] = [];
  const candidates = admin
    ? linuxPythonNames.flatMap(name => trustedPythonDirs.map(dir => join(dir, name)))
    : [...linuxPythonNames];
  for (const candidate of candidates) {
    let command = candidate;
    if (admin) {
      const fs = options.fs ?? hostFileSystem;
      if (!fs.lstat(candidate)) continue;
      // Usrmerge makes /bin/x and /usr/bin/x the same file; consider each file once.
      let real: string;
      try { real = fs.realpath(candidate); } catch { found.push(`${candidate} (rejected: cannot resolve its real path)`); continue; }
      if (seen.has(real)) continue;
      seen.add(real);
      const reason = untrustedPythonReason(candidate, fs);
      if (reason) { found.push(`${candidate} (rejected: ${reason})`); continue; }
      // Run the verified real path so a later link swap cannot redirect root.
      command = real;
    }
    const result = probe(command, env);
    if (result === undefined) continue;
    const label = command === candidate ? candidate : `${candidate} -> ${command}`;
    if (typeof result === 'string') { found.push(`${label} (failed: ${result})`); continue; }
    if (meetsMinimum(result)) return { command, env };
    found.push(`${label} ${format(result)}`);
  }
  const where = admin ? `in ${trustedPythonDirs.join(', ')}` : 'on PATH';
  throw new Error(`OMA native release extraction requires host Python ${format(extractorPythonMinimum)} or newer. `
    + `Found ${where}: ${found.length ? found.join('; ') : 'no Python 3 interpreter'}. `
    + `Install python3.12 or newer (for example as ${admin ? '/usr/local/bin/python3.12' : 'python3.12 on PATH'}), then retry.`);
}
