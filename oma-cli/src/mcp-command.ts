import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { nativeDeploymentSettings, type NativeSettings } from './native-compose';
import { installedTunnelSettings } from './native-stack';

export const mcpHelp = `Usage: oma mcp [url|status|enable|disable] [--output text|json]

Print the OMA MCP server endpoint (<Console URL>/mcp) and copy-ready setup for AI clients:
Claude Code, Cursor, Claude Desktop and Hermes. oma mcp url prints only the endpoint.

The MCP server is off until you turn it on. oma mcp enable turns it on, oma mcp disable turns it
off (every client is refused; keys are kept), and oma mcp status shows which. The Console owner can
do the same in Console under Settings → AI clients. These need the installation's Console running.

The server speaks Streamable HTTP and needs an OMA MCP API key. The Console owner creates and
revokes keys in Console under Settings → AI clients; the CLI cannot create keys.`;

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
    `Create a key in Console: Settings → AI clients (${endpoint.keySettingsUrl}). Console shows it once.`,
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
