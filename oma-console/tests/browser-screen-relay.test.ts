import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request, type IncomingMessage, type Server } from 'node:http';
import { connect, type AddressInfo, type Socket } from 'node:net';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const publication = 'a'.repeat(32);
const screenPath = `/browser-screen/demo/${publication}`;

async function listening(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return (server.address() as AddressInfo).port;
}

function get(port: number, path: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
    }).on('error', reject).end();
  });
}

/** Opens a raw WebSocket handshake and resolves with the status line and the socket. */
function upgrade(port: number, path: string, headers: Record<string, string>) {
  return new Promise<{ status: string; socket: Socket }>((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => {
      const lines = [`GET ${path} HTTP/1.1`, `Host: 127.0.0.1:${port}`, 'Connection: Upgrade', 'Upgrade: websocket',
        'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`)];
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    });
    let seen = '';
    const first = (chunk: Buffer) => {
      seen += chunk.toString('latin1');
      if (!seen.includes('\r\n')) return;
      socket.off('data', first);
      resolve({ status: seen.split('\r\n')[0], socket });
    };
    socket.on('data', first);
    socket.on('error', reject);
  });
}

test('the publisher\'s browser screen reaches only a signed-in person, while their step waits', async (t) => {
  // Preloaded before the Console's server starts, as compose-startup.cjs does.
  createRequire(import.meta.url)('../scripts/browser-screen-relay.cjs');
  // Camofox's noVNC stand-in: viewer files over HTTP, and a WebSocket that echoes.
  const upstream: { path?: string; headers: IncomingMessage['headers'] }[] = [];
  const novnc = createServer((req, res) => {
    upstream.push({ path: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>noVNC</title>');
  });
  novnc.on('upgrade', (req, socket: Socket) => {
    upstream.push({ path: req.url, headers: req.headers });
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    socket.on('data', (data) => socket.write(data));
  });
  const novncPort = await listening(novnc);
  t.after(() => novnc.close());

  // The Console's screen route stand-in: the step waits while `waiting`, for the session cookie only.
  let waiting = true;
  let checking: PromiseWithResolvers<void> | undefined;  // Holds the next access check open.
  const consoleServer = createServer(async (req, res) => {
    if (checking) {
      consoleServer.emit('checking');
      await checking.promise;
    }
    const allowed = waiting && req.url === `/api/campaigns/demo/publications/${publication}/browser/screen`
      && req.headers.cookie === 'oma_session=signed-in';
    res.writeHead(allowed ? 200 : 409, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(allowed ? { port: novncPort, password: '0123abcd', url: 'https://x.test', reason: 'Tick it' } : { error: 'no' }));
  });
  const consolePort = await listening(consoleServer);
  t.after(() => consoleServer.close());
  process.env.PORT = String(consolePort);
  delete process.env.OMA_WORKSPACE_DOCKER_BRIDGE;
  delete process.env.OMA_APP_URL;

  // Viewer files: refused without the session, served with it; the viewer's settings never go upstream.
  assert.equal((await get(consolePort, `${screenPath}/vnc.html`)).status, 403);
  const page = await get(consolePort, `${screenPath}/vnc.html?password=0123abcd`, { cookie: 'oma_session=signed-in' });
  assert.deepEqual([page.status, page.body], [200, '<title>noVNC</title>']);
  assert.equal(upstream.at(-1)?.path, '/vnc.html');
  assert.equal(upstream.at(-1)?.headers.cookie, undefined);
  // Other paths stay with the Console.
  assert.equal((await get(consolePort, '/browser-screen/../etc/passwd')).status, 409);

  // The WebSocket: another site can't open it, a signed-in person can, and nothing of theirs goes upstream.
  const foreign = await upgrade(consolePort, `${screenPath}/websockify`,
    { Origin: 'https://evil.example', Cookie: 'oma_session=signed-in' });
  assert.match(foreign.status, / 403 /);
  foreign.socket.destroy();
  const own = await upgrade(consolePort, `${screenPath}/websockify`,
    { Origin: `http://127.0.0.1:${consolePort}`, Cookie: 'oma_session=signed-in' });
  assert.match(own.status, / 101 /);
  assert.equal(upstream.at(-1)?.path, '/websockify');
  assert.equal(upstream.at(-1)?.headers.cookie, undefined);
  assert.equal(upstream.at(-1)?.headers.origin, undefined);
  own.socket.write('rfb');
  const [echo] = await once(own.socket, 'data') as [Buffer];
  assert.equal(echo.toString(), 'rfb');
  own.socket.destroy();

  // A viewer that drops out while its access is still being checked must not raise an error in the server.
  const uncaught: Error[] = [];
  const note = (error: Error) => { uncaught.push(error); };
  process.on('uncaughtException', note);
  for (let viewer = 0; viewer < 5; viewer++) {
    checking = Promise.withResolvers<void>();
    const checked = once(consoleServer, 'checking');
    const early = connect(consolePort, '127.0.0.1', () => early.write([`GET ${screenPath}/websockify HTTP/1.1`,
      `Host: 127.0.0.1:${consolePort}`, `Origin: http://127.0.0.1:${consolePort}`, 'Cookie: oma_session=signed-in',
      'Connection: Upgrade', 'Upgrade: websocket', '', ''].join('\r\n')));
    early.on('error', () => {});
    await checked;
    early.resetAndDestroy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    checking.resolve();
    checking = undefined;
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  process.off('uncaughtException', note);
  assert.deepEqual(uncaught, []);

  // Once the step is over, the screen is gone.
  waiting = false;
  const late = await upgrade(consolePort, `${screenPath}/websockify`,
    { Origin: `http://127.0.0.1:${consolePort}`, Cookie: 'oma_session=signed-in' });
  assert.match(late.status, / 403 /);
  late.socket.destroy();
});
