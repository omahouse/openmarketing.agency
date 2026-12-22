import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { resolveNativeSettings } from '../src/native-compose';
import { copyToClipboard, mcpClientSetup, mcpEndpoint, mcpKeyCreatedText, mcpKeyListText, mcpStateText, mcpText, parseMcpKeyCreate } from '../src/mcp-command';

const cli = new URL('./project-cli-fixture.ts', import.meta.url).pathname;
function fixture(run: (cwd: string) => void, config?: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'oma-mcp-'));
  try {
    mkdirSync(join(cwd, '.oma'), { mode: 0o700 });
    if (config !== undefined) writeFileSync(join(cwd, '.oma', 'config.yaml'), config, { mode: 0o600 });
    run(cwd);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}
function command(cwd: string, ...args: string[]) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('OMA_')) delete env[key];
  env.OMA_APP_URL = 'http://not-the-config.example.test'; // Shell settings do not override YAML.
  const result = Bun.spawnSync([process.execPath, cli, 'mcp', ...args], { cwd, env });
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
}

test('oma mcp prints the configured Console MCP endpoint with client setup', () => fixture(cwd => {
  const result = command(cwd);
  expect(result.code).toBe(0);
  expect(result.out).toContain('OMA MCP endpoint: https://console.example.com/mcp');
  expect(result.out).toContain('Settings → AI clients (https://console.example.com/settings/mcp)');
  expect(result.out).toContain('claude mcp add --transport http oma https://console.example.com/mcp --header "Authorization: Bearer <YOUR_KEY>"');
  expect(result.out).toContain('"url": "https://console.example.com/mcp"');
  expect(result.out).toContain('mcp_servers:\n    oma:\n      url: "https://console.example.com/mcp"\n      headers:\n        Authorization: "Bearer <YOUR_KEY>"');
  expect(result.out).not.toContain('only on this machine');

  const url = command(cwd, 'url');
  expect(url).toMatchObject({ code: 0, out: 'https://console.example.com/mcp\n' });
  expect(JSON.parse(command(cwd, 'url', '--output', 'json').out)).toEqual({ url: 'https://console.example.com/mcp' });
}, 'console:\n  url: https://Console.Example.com/\n'));

test('oma mcp --output json returns the endpoint, scopes and every client snippet', () => fixture(cwd => {
  const result = command(cwd, '--output=json');
  expect(result.code).toBe(0);
  const report = JSON.parse(result.out);
  expect(report).toMatchObject({ url: 'http://localhost:3000/mcp', consoleUrl: 'http://localhost:3000', keySettingsUrl: 'http://localhost:3000/settings/mcp',
    applied: true, transport: 'streamable-http', scopes: ['oma:read', 'oma:write'] });
  expect(report.clients).toEqual(mcpClientSetup('http://localhost:3000/mcp'));
  expect(report.notes.join('\n')).toContain('only on this machine');
}));

test('oma mcp follows a custom local Console port and rejects unknown arguments', () => fixture(cwd => {
  expect(command(cwd, 'url').out).toBe('http://localhost:3100/mcp\n');
  const help = command(cwd, '--help');
  expect(help.code).toBe(0);
  expect(help.out).toContain('Usage: oma mcp [url|status|enable|disable]');
  expect(help.out).toContain('off until you turn it on');
  const bad = command(cwd, 'create');
  expect(bad.code).toBe(1);
  expect(bad.err).toContain('Usage: oma mcp');
  expect(command(cwd, '--output', 'yaml').code).toBe(1);
}, 'ports:\n  console: 3100\n'));

test('the running Console URL wins over a saved one that is not applied yet', () => fixture(cwd => {
  writeFileSync(join(cwd, '.oma', 'native-install.json'), '{}');
  const settings = (url: string) => () => resolveNativeSettings({ console: { url } });
  const endpoint = mcpEndpoint(cwd, { applied: settings('https://old.example.com'), configured: settings('https://new.example.com') });
  expect(endpoint).toEqual({ url: 'https://old.example.com/mcp', consoleUrl: 'https://old.example.com', keySettingsUrl: 'https://old.example.com/settings/mcp',
    applied: false, stagedConsoleUrl: 'https://new.example.com' });
  expect(mcpText(endpoint)).toContain('run oma reconfigure');
  const broken = mcpEndpoint(cwd, { applied: () => { throw new Error('bad pin'); }, configured: settings('https://new.example.com') });
  expect(broken).toMatchObject({ url: 'https://new.example.com/mcp', applied: true });
}));

test('plain HTTP on a public address warns that keys travel unencrypted', () => fixture(cwd => {
  const text = mcpText(mcpEndpoint(cwd));
  expect(text).toContain('OMA MCP endpoint: http://203.0.113.10:3000/mcp');
  expect(text).toContain('keys travel unencrypted');
  expect(text).not.toContain('need only this URL');
}, 'console:\n  url: http://203.0.113.10:3000\n'));

test('Claude Desktop setup bridges through mcp-remote with the key in env, not args', () => {
  const desktop = mcpClientSetup('https://console.example.com/mcp', 'oma_mcp_k').claudeDesktop.mcpServers.oma;
  expect(desktop.args).toEqual(['-y', 'mcp-remote', 'https://console.example.com/mcp', '--header', 'Authorization:${OMA_MCP_AUTH}']);
  expect(desktop.env).toEqual({ OMA_MCP_AUTH: 'Bearer oma_mcp_k' });
});

test('key create defaults to full access for 90 days and validates its flags', () => {
  expect(parseMcpKeyCreate([])).toEqual({ name: 'Created with the oma CLI', readOnly: false, expiresInDays: 90, print: false });
  expect(parseMcpKeyCreate(['--name', 'Cursor', '--read-only', '--expires', 'never', '--print'], 'unused'))
    .toEqual({ name: 'Cursor', readOnly: true, expiresInDays: null, print: true });
  expect(parseMcpKeyCreate(['--expires', '365']).expiresInDays).toBe(365);
  for (const args of [['--expires', '45'], ['--expires', '30.0'], ['--expires'], ['--name'], ['--name', '--print'], ['--print', '--print'], ['--bogus']]) {
    expect(() => parseMcpKeyCreate(args)).toThrow();
  }
});

test('the key goes on the local clipboard, never over SSH, and nowhere without a clipboard tool', () => {
  const used: string[] = [];
  const copy = (command: string, _args: string[], input: string) => { used.push(`${command}:${input}`); return command !== 'xclip'; };
  expect(copyToClipboard('k1', {}, 'darwin', copy)).toBe(true);
  expect(copyToClipboard('k2', { SSH_CONNECTION: '1 2 3 4' }, 'darwin', copy)).toBe(false);
  expect(copyToClipboard('k3', { DISPLAY: ':0' }, 'linux', copy)).toBe(true);
  expect(copyToClipboard('k4', {}, 'linux', copy)).toBe(false);
  expect(used).toEqual(['pbcopy:k1', 'xclip:k3', 'xsel:k3']);
});

test('a created key is printed only when it was not copied, with ready Claude Code setup', () => fixture(cwd => {
  const endpoint = mcpEndpoint(cwd);
  const result = { key: 'sk-oma-abcdefghij012345-secret', record: { id: 'abcdefghij012345', name: 'Claude Code', scopes: ['oma:read'],
    createdAt: '2026-12-21T00:00:00.000Z', lastUsedAt: null, expiresAt: '2099-03-21T00:00:00.000Z' } };
  const copied = mcpKeyCreatedText(result, true, endpoint, true);
  expect(copied).not.toContain(result.key);
  expect(copied).toContain('read only, expires 2099-03-21');
  expect(copied).toContain('Authorization: Bearer <YOUR_KEY>');
  const printed = mcpKeyCreatedText(result, false, endpoint, false);
  expect(printed).toContain(`Authorization: Bearer ${result.key}`);
  expect(printed).toContain('oma mcp enable');
  expect(mcpKeyListText([{ ...result.record, expiresAt: '2000-01-01T00:00:00.000Z' }])).toContain('expired 2000-01-01');
  expect(mcpKeyListText([])).toContain('oma mcp key create');
}, 'console:\n  url: https://console.example.com\n'));

test('status, enable and disable say whether clients can connect and how to change it', () => fixture(cwd => {
  const endpoint = mcpEndpoint(cwd);
  expect(mcpStateText(true, endpoint)).toBe('The MCP server is on at https://console.example.com/mcp. AI clients connect with a key from Settings → AI clients (https://console.example.com/settings/mcp).');
  expect(mcpStateText(false, endpoint)).toContain('oma mcp enable');
  expect(mcpText(endpoint)).toContain('The server is off by default. Turn it on with oma mcp enable; oma mcp status shows whether it is on.');
  expect(mcpText(endpoint)).not.toContain('off until you turn it on');
  expect(mcpText(endpoint)).toContain('need only this URL');
}, 'console:\n  url: https://console.example.com\n'));
