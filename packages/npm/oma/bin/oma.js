#!/usr/bin/env node
'use strict';

// Run the native oma binary from the platform package npm installed next to this one.
const { spawn } = require('node:child_process');
const { accessSync, chmodSync, constants } = require('node:fs');

const name = `openmarketing.agency-${process.platform}-${process.arch}`;
let binary;
try {
  binary = require.resolve(`${name}/bin/oma`);
} catch {
  console.error(`oma: no prebuilt binary for ${process.platform}/${process.arch}. ` +
    `Supported platforms are Linux and macOS on x64 and arm64. If you are on one of them, ` +
    `reinstall without --omit=optional or --no-optional so npm installs ${name}.`);
  process.exit(1);
}
try {
  accessSync(binary, constants.X_OK);
} catch {
  try { chmodSync(binary, 0o755); } catch { /* Report the spawn error below. */ }
}

const child = spawn(binary, process.argv.slice(2), { stdio: 'inherit' });
// The terminal already delivers Ctrl-C and Ctrl-\ to the whole process group,
// so ignore them here and let the CLI handle its own graceful shutdown.
for (const signal of ['SIGINT', 'SIGQUIT']) process.on(signal, () => {});
for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => {
  console.error(`oma: cannot run ${binary}: ${error.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) {
    for (const name of ['SIGINT', 'SIGQUIT', 'SIGTERM', 'SIGHUP']) process.removeAllListeners(name);
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
