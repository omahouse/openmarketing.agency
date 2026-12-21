import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { hostingTarget, requireHostingInstallation } from './hosting-command';
import { composeFileName, composeProject } from './checkout-runtime';

type Docker = { binary: string; env: NodeJS.ProcessEnv };
const script = '/app/.owner-bootstrap/scripts/owner-bootstrap.js';
const prefix = 'oma-owner-bootstrap-v1:';
const noMcpServer = 'The installed OMA stack has no MCP server. Upgrade the stack to 0.2.27 or later: oma updates shows the latest release, oma upgrade installs it.';
const noMcpKeys = 'The installed OMA stack cannot manage MCP keys from the CLI. Upgrade the stack (oma updates shows the latest release, oma upgrade installs it), or create the key in Console under Settings → AI clients.';
const passwordRule = 'a password of at least 10 characters and no more than 72 bytes, with an uppercase letter, a lowercase letter, a number and a symbol.';

// Docker exec uses a pipe, never a TTY. Retain only the private protocol reply,
// and discard Docker/Node diagnostics rather than risking a credential in an error.
function dockerCommand(docker: Docker, args: string[], input?: string, timeout = 20_000, maxBuffer = 4096): Promise<string> {
  return new Promise((resolve, reject) => {
    const failure = () => reject(new Error('Could not run private Console owner bootstrap. Start the installed Console and verify its image supports owner bootstrap.'));
    try {
      const child = execFile(docker.binary, args, {
        cwd: '/', env: docker.env, timeout, killSignal: 'SIGKILL', maxBuffer, encoding: 'utf8',
      }, (error, stdout) => error ? failure() : resolve(stdout));
      child.stdin?.on('error', failure);
      child.stdin?.end(input);
    } catch { failure(); }
  });
}

type Action = 'status' | 'register' | 'reset-password' | 'configure-agents' | 'mcp-status' | 'mcp-enable' | 'mcp-disable'
  | 'mcp-key-create' | 'mcp-key-list' | 'mcp-key-revoke';
/** Actions that read JSON on exec stdin. */
const withInput = new Set<Action>(['register', 'reset-password', 'configure-agents', 'mcp-key-create', 'mcp-key-revoke']);

export type McpKeyRecord = { id: string; name: string; scopes: string[]; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };
export type McpKeyRequest = { name: string; readOnly?: boolean; expiresInDays: number | null };

export function consoleOwnerBootstrap(dir: string, docker: Docker, kind: 'installed' | 'dev' = 'installed') {
  const id = createHash('sha256').update(dir).digest('hex').slice(0, 16);
  const project = composeProject(`oma-${id}`, kind === 'dev');
  const compose = composeFileName(kind === 'dev');
  async function execute(action: Action, input?: string) {
    // Filter on Compose ownership, not a mutable container name or an HTTP port.
    // Use the full immutable container ID for exec, so replacement fails closed.
    const id = (await dockerCommand(docker, ['ps', '--quiet', '--no-trunc',
      '--filter', `label=com.docker.compose.project=${project}`,
      '--filter', 'label=com.docker.compose.service=console', '--filter', 'label=com.docker.compose.oneoff=False',
      '--filter', `label=com.docker.compose.project.config_files=${join(dir, '.oma', compose)}`,
    ])).trim();
    if (!/^[0-9a-f]{64}$/.test(id)) throw new Error('Private owner bootstrap requires exactly one running Console for this installation.');
    // Configuring agents saves both profiles through the agent, which can take a few restarts' worth of time.
    return dockerCommand(docker, ['exec', ...(withInput.has(action) ? ['-i'] : []), id, 'node', script, action], input,
      action === 'configure-agents' ? 300_000 : undefined, action === 'mcp-key-list' ? 64 * 1024 : undefined);
  }
  /** Run an MCP key action; a Console image without it fails, so say to upgrade when the same script still answers status. */
  async function keyAction(action: Action, input?: string) {
    try { return await execute(action, input); }
    catch (error) {
      if (await execute('status').then(answer => answer.startsWith(prefix), () => false)) throw new Error(noMcpKeys);
      throw error;
    }
  }
  function keyReply<T>(reply: string, word: string): T {
    if (reply === `${prefix}no-owner\n`) throw new Error('This Console installation has no owner yet. Use oma register.');
    const head = `${prefix}${word} `;
    if (!reply.startsWith(head) || !reply.endsWith('\n')) throw new Error(noMcpKeys);
    try { return JSON.parse(reply.slice(head.length, -1)) as T; }
    catch { throw new Error('Private Console owner bootstrap returned an unexpected reply.'); }
  }
  return {
    async registerOwner(email: string, password: string): Promise<void> {
      const input = JSON.stringify({ email, password });
      if (Buffer.byteLength(input) > 4096) throw new Error('Owner registration input is too large.');
      switch (await execute('register', input)) {
        case `${prefix}registered\n`: return;
        case `${prefix}already-registered\n`: throw new Error('This Console installation already has an owner.');
        case `${prefix}invalid-input\n`: throw new Error(`Enter a valid email and ${passwordRule}`);
        default: throw new Error('Private Console owner bootstrap returned an unexpected reply.');
      }
    },
    async resetOwnerPassword(password: string): Promise<void> {
      const input = JSON.stringify({ password });
      if (Buffer.byteLength(input) > 4096) throw new Error('Owner password input is too large.');
      switch (await execute('reset-password', input)) {
        case `${prefix}password-reset\n`: return;
        case `${prefix}no-owner\n`: throw new Error('This Console installation has no owner yet. Use oma register.');
        case `${prefix}invalid-input\n`: throw new Error(`Enter ${passwordRule}`);
        default: throw new Error('Private Console owner bootstrap returned an unexpected reply. The Console image may predate password reset; upgrade OMA first.');
      }
    },
    /** Hosted installs: set both agents' model (and Composio) once; an owner who finished setup keeps theirs. */
    async configureAgents(settings: string): Promise<'configured' | 'kept'> {
      if (Buffer.byteLength(settings) > 4096) throw new Error('Agent settings input is too large.');
      switch (await execute('configure-agents', settings)) {
        case `${prefix}agents-configured\n`: return 'configured';
        case `${prefix}agents-kept\n`: return 'kept';
        case `${prefix}no-owner\n`: throw new Error('This Console installation has no owner yet. Use oma register.');
        case `${prefix}invalid-input\n`: throw new Error('Check the agent settings: provider, model ID, HTTPS base URL, API key and Composio MCP URL.');
        case `${prefix}agents-failed\n`: throw new Error('Could not save the agent settings. Check that the agents are running, then retry.');
        default: throw new Error('Private Console owner bootstrap returned an unexpected reply. The Console image may predate agent configuration; upgrade OMA first.');
      }
    },
    async hasInstallationOwner(): Promise<boolean> {
      switch (await execute('status')) {
        case `${prefix}ready\n`: return true;
        case `${prefix}empty\n`: return false;
        default: throw new Error('Private Console owner bootstrap returned an unexpected reply.');
      }
    },
    /** Read, or turn on or off, the Console's MCP server. Returns whether it is on afterwards. */
    async mcpServer(change?: 'enable' | 'disable'): Promise<boolean> {
      let reply: string;
      try { reply = await execute(change ? `mcp-${change}` : 'mcp-status'); }
      catch (error) {
        // A Console image older than the MCP server rejects the unknown action and exits 1 without a reply.
        // If the same script still answers status, the failure is the missing action, not a stopped Console.
        if (await execute('status').then(answer => answer.startsWith(prefix), () => false)) throw new Error(noMcpServer);
        throw error;
      }
      switch (reply) {
        case `${prefix}mcp-on\n`: return true;
        case `${prefix}mcp-off\n`: return false;
        default: throw new Error(noMcpServer);
      }
    },
    /** Create an MCP key for the owner. The key exists only in this reply. */
    async createMcpKey(request: McpKeyRequest): Promise<{ key: string; record: McpKeyRecord }> {
      const reply = await keyAction('mcp-key-create', JSON.stringify(request));
      if (reply === `${prefix}invalid-input\n`) throw new Error('Check the key: a name of 1 to 80 characters and an expiry of 7, 30, 90 or 365 days, or never.');
      return keyReply(reply, 'mcp-key');
    },
    async listMcpKeys(): Promise<McpKeyRecord[]> {
      return keyReply(await keyAction('mcp-key-list'), 'mcp-keys');
    },
    /** Revoke a key by id; false when no active key has that id. */
    async revokeMcpKey(id: string): Promise<boolean> {
      const reply = await keyAction('mcp-key-revoke', JSON.stringify({ id }));
      switch (reply) {
        case `${prefix}mcp-key-revoked\n`: return true;
        case `${prefix}mcp-key-missing\n`: case `${prefix}invalid-input\n`: return false;
        case `${prefix}no-owner\n`: throw new Error('This Console installation has no owner yet. Use oma register.');
        default: throw new Error(noMcpKeys);
      }
    },
  };
}

function requirePrivateMacDockerPin(oma: string) {
  // Never send a password to a Docker backend chosen from the ambient environment.
  const fd = openSync(join(oma, 'native-install.json'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.geteuid?.() || info.nlink !== 1 || (info.mode & 0o077) || info.size > 128 * 1024) {
      throw new Error('Expected a private OMA install pin owned by the stack operator.');
    }
    const { schema, docker } = JSON.parse(readFileSync(fd, 'utf8'));
    if (schema !== 1 || typeof docker?.binary !== 'string' || typeof docker.host !== 'string') {
      throw new Error('Owner bootstrap requires a pinned local Docker engine.');
    }
  } finally { closeSync(fd); }
}

async function installation(directory: string) {
  const { dir, oma, kind } = requireHostingInstallation(realpathSync(directory));
  if (process.platform === 'darwin') requirePrivateMacDockerPin(oma);
  const { docker } = await hostingTarget(dir);
  if (!docker.dockerBinary || !docker.dockerEnv) throw new Error('Owner bootstrap requires a pinned local Docker engine.');
  return consoleOwnerBootstrap(dir, { binary: docker.dockerBinary, env: docker.dockerEnv }, kind);
}

export async function registerOwner(email: string, password: string, directory = process.cwd()): Promise<void> {
  await (await installation(directory)).registerOwner(email, password);
}

export async function resetOwnerPassword(password: string, directory = process.cwd()): Promise<void> {
  await (await installation(directory)).resetOwnerPassword(password);
}

export async function configureAgents(settings: string, directory = process.cwd()): Promise<'configured' | 'kept'> {
  return (await installation(directory)).configureAgents(settings);
}

export async function hasInstallationOwner(directory = process.cwd()): Promise<boolean> {
  return (await installation(directory)).hasInstallationOwner();
}

export async function mcpServer(change?: 'enable' | 'disable', directory = process.cwd()): Promise<boolean> {
  return (await installation(directory)).mcpServer(change);
}

export async function mcpKeys(directory = process.cwd()) {
  return installation(directory);
}
