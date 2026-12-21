#!/usr/bin/env node
// Build the npm packages for the oma command from prebuilt oma-cli binaries.
//
//   node packages/npm/build.mjs --version X.Y.Z --bin-dir DIR --out DIR [--platform linux-amd64 ...]
//
// DIR/<platform>/oma must hold the compiled CLI for every selected platform.
// The output has one directory per package, ready for `npm pack` or `npm publish`.
// Publish the platform packages before the main openmarketing.agency package.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const packages = resolve(here, '..');
const cli = resolve(packages, '..', 'oma-cli');
const { values } = parseArgs({
  options: {
    version: { type: 'string' },
    'bin-dir': { type: 'string' },
    out: { type: 'string' },
    platform: { type: 'string', multiple: true },
    readme: { type: 'string' },
  },
});
const fail = (message) => { console.error(`build.mjs: ${message}`); process.exit(2); };
const { version, 'bin-dir': binDir, out } = values;
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) fail('--version must be a stable X.Y.Z version.');
if (!binDir || !out) fail('Use --version X.Y.Z --bin-dir DIR --out DIR [--platform PLATFORM ...] [--readme FILE].');
const all = JSON.parse(readFileSync(join(packages, 'platforms.json'), 'utf8'));
const selected = values.platform?.length ? values.platform : all.map((p) => p.platform);
const targets = selected.map((id) => all.find((p) => p.platform === id) ?? fail(`unknown platform ${id}.`));

const template = JSON.parse(readFileSync(join(here, 'oma', 'package.json'), 'utf8'));
// packages/readme.py renders the source README with its images on R2; without --readme the source ships as is.
const readme = values.readme ?? join(packages, 'package-readme.md');
if (!existsSync(readme)) fail(`missing ${readme}.`);
const write = (dir, manifest) => writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
rmSync(out, { recursive: true, force: true });

const optionalDependencies = {};
for (const target of targets) {
  const binary = join(binDir, target.platform, 'oma');
  if (!existsSync(binary)) fail(`missing ${binary}.`);
  const name = `${template.name}-${target.os}-${target.cpu}`;
  const dir = join(out, name);
  mkdirSync(join(dir, 'bin'), { recursive: true });
  copyFileSync(binary, join(dir, 'bin', 'oma'));
  chmodSync(join(dir, 'bin', 'oma'), 0o755);
  for (const license of ['LICENSE', 'LICENSE.omactl']) copyFileSync(join(cli, license), join(dir, license));
  writeFileSync(join(dir, 'README.md'),
    `# ${name}\n\nThe prebuilt \`oma\` binary for ${target.os}/${target.cpu}. Install [${template.name}](https://www.npmjs.com/package/${template.name}) instead of this package.\n\n` +
    `[Docs](https://docs.openmarketing.agency) · [GitHub](https://github.com/openmarketing-agency/openmarketing.agency) · [License](https://github.com/openmarketing-agency/openmarketing.agency/blob/main/LICENSE)\n`);
  write(dir, {
    name,
    version,
    description: `The oma binary for ${target.os}/${target.cpu}. Install ${template.name} instead.`,
    license: template.license,
    homepage: template.homepage,
    repository: template.repository,
    files: ['bin/oma', 'LICENSE.omactl'],
    os: [target.os],
    cpu: [target.cpu],
    preferUnplugged: true,
  });
  optionalDependencies[name] = version;
  console.log(dir);
}

const dir = join(out, template.name);
mkdirSync(join(dir, 'bin'), { recursive: true });
copyFileSync(join(here, 'oma', 'bin', 'oma.js'), join(dir, 'bin', 'oma.js'));
chmodSync(join(dir, 'bin', 'oma.js'), 0o755);
copyFileSync(join(cli, 'LICENSE'), join(dir, 'LICENSE'));
copyFileSync(readme, join(dir, 'README.md'));
write(dir, { ...template, version, optionalDependencies });
console.log(dir);
