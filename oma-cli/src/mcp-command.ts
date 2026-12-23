import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { nativeDeploymentSettings, type NativeSettings } from './native-compose';
import { installedTunnelSettings } from './native-stack';

export const mcpKeyHelp = `Usage: oma mcp key create [--name NAME] [--read-only] [--expires 7|30|90|365|never] [--print]
       oma mcp key list
       oma mcp key revoke ID
       (each also takes --output text|json)

create makes an OMA MCP API key for the Console owner. It has full access unless you pass --read-only,
and expires after 90 days unless you pass --expires. The key is shown only once: it is copied to the
clipboard when this machine has one (not over SSH), and printed otherwise or with --print. --output
json always includes the key. list shows the active and expired keys; revoke stops one at once.
To rotate a key, create a new one, switch the client to it, then revoke the old one.`;

export const mcpHelp = `Usage: oma mcp [url|status|enable|disable] [--output text|json]
       oma mcp key create|list|revoke ...

Print the OMA MCP server endpoint (<Console URL>/mcp) and copy-ready setup for AI clients:
Claude Code, Cursor, Claude Desktop and Hermes. oma mcp url prints only the endpoint.

The MCP server is off until you turn it on. oma mcp enable turns it on, oma mcp disable turns it
off (every client is refused; keys are kept), and oma mcp status shows which. The Console owner can
do the same in Console under Settings → AI clients. These need the installation's Console running.

The server speaks Streamable HTTP and needs an OMA MCP API key. Create, list and revoke keys with
oma mcp key (see oma mcp key --help) or in Console under Settings → AI clients.`;

/** What oma mcp status, enable and disable print. */
export function mcpStateText(enabled: boolean, endpoint: McpEndpoint): string {
  return enabled
    ? `The MCP server is on at ${endpoint.url}. AI clients connect with a key from Settings → AI clients (${endpoint.keySettingsUrl}).`
    : 'The MCP server is off: every AI client is refused. Turn it on with oma mcp enable or in Console under Settings → AI clients.';
}

export const mcpKeyPlaceholder = '<YOUR_KEY>';
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

export type McpEndpoint = {
  url: string;
  consoleUrl: string;
  keySettingsUrl: string;
  /** False when a different Console URL is saved but not yet applied with oma reconfigure. */
  applied: boolean;
  stagedConsoleUrl?: string;
};

type Sources = { applied?: (directory: string) => NativeSettings; configured?: (directory: string) => NativeSettings };

/** The running stack's Console origin when installed, else the configured (or default local) Console URL. */
export function mcpEndpoint(directory: string, { applied = installedTunnelSettings, configured = nativeDeploymentSettings }: Sources = {}): McpEndpoint {
  const saved = configured(directory).console.OMA_APP_URL;
  let running: string | undefined;
  if (lstatSync(join(directory, '.oma', 'native-install.json'), { throwIfNoEntry: false })) {
    try { running = applied(directory).console.OMA_APP_URL; }
    catch { running = undefined; } // An unreadable pin should not hide the configured URL.
  }
  const consoleUrl = running ?? saved;
  return { url: `${consoleUrl}/mcp`, consoleUrl, keySettingsUrl: `${consoleUrl}/settings/mcp`, applied: !running || running === saved,
    ...(running && running !== saved ? { stagedConsoleUrl: saved } : {}) };
}

export function mcpClientSetup(url: string, key = mcpKeyPlaceholder) {
  const authorization = `Bearer ${key}`;
  return {
    claudeCode: `claude mcp add --transport http oma ${url} --header "Authorization: ${authorization}"`,
    cursor: { mcpServers: { oma: { url, headers: { Authorization: authorization } } } },
    claudeDesktop: { mcpServers: { oma: { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${OMA_MCP_AUTH}'],
      env: { OMA_MCP_AUTH: authorization } } } },
    hermes: ['mcp_servers:', '  oma:', `    url: "${url}"`, '    headers:', `      Authorization: "${authorization}"`].join('\n'),
  };
}

/** Apps can sign in only over HTTPS, or on this machine. */
function oauthWorks(endpoint: McpEndpoint): boolean {
  const { hostname, protocol } = new URL(endpoint.consoleUrl);
  return protocol === 'https:' || loopbackHosts.has(hostname);
}

export function mcpNotes(endpoint: McpEndpoint): string[] {
  const { hostname, protocol } = new URL(endpoint.consoleUrl);
  return [
    ...(loopbackHosts.has(hostname) || hostname.endsWith('.localhost')
      ? ['This URL works only on this machine. Remote and web clients need the public HTTPS Console URL (see oma hosting setup --help).']
      : protocol === 'http:' ? ['This URL is plain HTTP, so keys travel unencrypted. Use an HTTPS Console URL for clients on other networks.'] : []),
    ...(endpoint.stagedConsoleUrl ? [`A new Console URL (${endpoint.stagedConsoleUrl}) is saved but not applied yet; run oma reconfigure to use it.`] : []),
  ];
}

export function mcpReport(endpoint: McpEndpoint) {
  return { ...endpoint, transport: 'streamable-http', authorization: `Bearer ${mcpKeyPlaceholder}`, scopes: ['oma:read', 'oma:write'],
    clients: mcpClientSetup(endpoint.url), notes: mcpNotes(endpoint) };
}

const indent = (text: string) => text.split('\n').map(line => `  ${line}`).join('\n');

export function mcpText(endpoint: McpEndpoint): string {
  const clients = mcpClientSetup(endpoint.url);
  return [
    `OMA MCP endpoint: ${endpoint.url}`,
    'Transport: Streamable HTTP. Send the key as: Authorization: Bearer <YOUR_KEY>',
    'The server is off by default. Turn it on with oma mcp enable; oma mcp status shows whether it is on.',
    '',
    ...(oauthWorks(endpoint) ? ['Claude, ChatGPT, Claude Code and Cursor need only this URL: they open the Console, where you sign in and allow them.', ''] : []),
    `For other clients, create a key with oma mcp key create, or in Console: Settings → AI clients (${endpoint.keySettingsUrl}). A key is shown once.`,
    'Scopes: oma:read (read tools only) or oma:read + oma:write (every tool). Revoke a leaked key there.',
    ...mcpNotes(endpoint).map(note => `Note: ${note}`),
    '',
    'Claude Code:',
    indent(clients.claudeCode),
    '',
    'Cursor (~/.cursor/mcp.json) and other clients that take mcpServers JSON with a url:',
    indent(JSON.stringify(clients.cursor, null, 2)),
    '',
    'Claude Desktop (claude_desktop_config.json, through the mcp-remote bridge; needs Node.js):',
    indent(JSON.stringify(clients.claudeDesktop, null, 2)),
    '',
    'Hermes (~/.hermes/config.yaml):',
    indent(clients.hermes),
    '',
    'Replace <YOUR_KEY> with your key. Keep keys out of shared files and version control.',
  ].join('\n');
}
export const mcpKeyExpiryDays = [7, 30, 90, 365] as const;
export type McpKeyCreateOptions = { name: string; readOnly: boolean; expiresInDays: number | null; print: boolean };

/** Parse oma mcp key create's flags. The default name and a 90-day expiry match Console's defaults. */
export function parseMcpKeyCreate(args: string[], defaultName = 'Created with the oma CLI'): McpKeyCreateOptions {
  const options: McpKeyCreateOptions = { name: defaultName, readOnly: false, expiresInDays: 90, print: false };
  const seen = new Set<string>();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (seen.has(flag)) throw new Error(mcpKeyHelp);
    seen.add(flag);
    if (flag === '--read-only') options.readOnly = true;
    else if (flag === '--print') options.print = true;
    else if (flag === '--name' || flag === '--expires') {
      const value = args[++index];
      if (value === undefined || value.startsWith('--')) throw new Error(mcpKeyHelp);
      if (flag === '--name') options.name = value;
      else if (value === 'never') options.expiresInDays = null;
      else if (mcpKeyExpiryDays.includes(Number(value) as (typeof mcpKeyExpiryDays)[number]) && /^[0-9]+$/.test(value)) options.expiresInDays = Number(value);
      else throw new Error('Use --expires 7, 30, 90, 365 or never.');
    } else throw new Error(mcpKeyHelp);
  }
  return options;
}

type Copy = (command: string, args: string[], input: string) => boolean;
const runCopy: Copy = (command, args, input) => {
  try { return spawnSync(command, args, { input, stdio: ['pipe', 'ignore', 'ignore'], timeout: 5_000 }).status === 0; }
  catch { return false; }
};

/**
 * Put a key on this machine's clipboard. Over SSH the clipboard belongs to the remote host, where nobody can paste
 * it, so this returns false there and the caller prints the key instead.
 */
export function copyToClipboard(text: string, env: NodeJS.ProcessEnv = process.env, platform = process.platform, copy: Copy = runCopy): boolean {
  if (env.SSH_CONNECTION || env.SSH_TTY) return false;
  const tools: Array<[string, string[]]> = platform === 'darwin' ? [['pbcopy', []]]
    : platform === 'win32' ? [['clip', []]]
    : [...(env.WAYLAND_DISPLAY ? [['wl-copy', []] as [string, string[]]] : []),
      ...(env.DISPLAY ? [['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]] as Array<[string, string[]]> : [])];
  return tools.some(([command, args]) => copy(command, args, text));
}

type KeyRecord = { id: string; name: string; scopes: string[]; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };
const day = (value: string) => value.slice(0, 10);
const access = (record: KeyRecord) => record.scopes.includes('oma:write') ? 'full access' : 'read only';
const expiry = (record: KeyRecord, now: number) => !record.expiresAt ? 'never expires'
  : `${Date.parse(record.expiresAt) <= now ? 'expired' : 'expires'} ${day(record.expiresAt)}`;

/** What oma mcp key create (and oma register's MCP offer) print. The key appears only when it was not copied. */
export function mcpKeyCreatedText(result: { key: string; record: KeyRecord }, copied: boolean, endpoint: McpEndpoint, enabled: boolean): string {
  const { record } = result;
  return [
    `Created MCP key “${record.name}” (${record.id}): ${access(record)}, ${expiry(record, Date.now())}.`,
    copied ? 'The key is on your clipboard. It is not shown again; paste it where the setup below says <YOUR_KEY>.'
      : `Key (shown once; keep it out of shared files): ${result.key}`,
    ...(enabled ? [] : ['The MCP server is off, so the key does not work yet. Turn it on with oma mcp enable.']),
    '',
    'Claude Code:',
    indent(mcpClientSetup(endpoint.url, copied ? mcpKeyPlaceholder : result.key).claudeCode),
    '',
    'Setup for Cursor, Claude Desktop and Hermes: oma mcp',
  ].join('\n');
}

export function mcpKeyListText(keys: KeyRecord[], now = Date.now()): string {
  if (!keys.length) return 'No MCP keys. Create one with oma mcp key create.';
  return keys.map(record => `${record.id}  ${record.name} · ${access(record)} · created ${day(record.createdAt)} · `
    + `last used ${record.lastUsedAt ? day(record.lastUsedAt) : 'never'} · ${expiry(record, now)}`).join('\n');
}
