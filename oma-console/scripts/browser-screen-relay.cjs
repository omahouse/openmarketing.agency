/**
 * Relays the real screen of the publisher's browser (Camofox's noVNC) to a signed-in person during a CAPTCHA step.
 *
 * Next.js route handlers can't take a WebSocket, so this hooks the Console's HTTP server before Next sees a request:
 * `/browser-screen/<campaign>/<publication>/<file>` serves the noVNC viewer and its WebSocket from Camofox's loopback
 * screen port. Every request first asks the Console's own screen route with the person's cookie, so only a signed-in
 * person reaches it, and only while that publication waits on their step; an open connection asks again every few
 * seconds and closes once the step has ended. Loaded with `--require` by compose-startup.cjs, and through NODE_OPTIONS
 * by the server processes `next dev` starts.
 */

"use strict";

/* eslint-disable @typescript-eslint/no-require-imports -- Node preloads this CommonJS file before the server. */
const http = require("node:http");
const net = require("node:net");

const SCREEN_PATH = /^\/browser-screen\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-f0-9]{32}|t_[0-9a-f]{8})(\/[A-Za-z0-9._/-]*)?(?:\?[^#]*)?$/;
const RECHECK_MS = 10_000;
const FILE_GRANT_MS = 15_000;
const installed = Symbol.for("oma.browserScreenRelay");
// Headers that stay with the Console: the person's session and the public address never reach the browser screen.
const private_headers = new Set(["host", "cookie", "authorization", "origin", "forwarded", "x-forwarded-for",
  "x-forwarded-host", "x-forwarded-proto", "x-real-ip"]);

const screenHost = () => process.env.OMA_WORKSPACE_DOCKER_BRIDGE ? "host.docker.internal" : "127.0.0.1";

/** The screen's loopback port when the person may see it now, else null. A key is a listing's id or a card's task id. */
function allowedPort(campaign, publication, cookie) {
  const kind = publication.startsWith("t_") ? "tasks" : "publications";
  return new Promise((resolve) => {
    const request = http.get({
      host: "127.0.0.1", port: Number(process.env.PORT || 3000), timeout: 15_000,
      path: `/api/campaigns/${campaign}/${kind}/${publication}/browser/screen`,
      headers: { cookie: cookie || "", accept: "application/json" },
    }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { if (body.length < 8192) body += chunk; });
      response.on("end", () => {
        if (response.statusCode !== 200) return resolve(null);
        try {
          const { port } = JSON.parse(body);
          resolve(Number.isInteger(port) && port > 0 && port < 65_536 ? port : null);
        } catch {
          resolve(null);
        }
      });
      response.on("error", () => resolve(null));
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(null));
  });
}

// The viewer loads a few dozen files; one check covers them for a few seconds.
const grants = new Map();
async function fileGrant(campaign, publication, cookie) {
  const key = `${campaign}\0${publication}\0${cookie || ""}`;
  const grant = grants.get(key);
  if (grant && grant.until > Date.now()) return grant.port;
  const port = await allowedPort(campaign, publication, cookie);
  for (const [old, value] of grants) if (value.until <= Date.now()) grants.delete(old);
  if (port) grants.set(key, { port, until: Date.now() + FILE_GRANT_MS });
  return port;
}

function sameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return false;
  const host = request.headers["x-forwarded-host"] || request.headers.host;
  const allowed = host ? [`https://${host}`, `http://${host}`] : [];
  try {
    allowed.push(new URL(process.env.OMA_APP_URL || "").origin);
  } catch {
    // No public address configured: the request's own host decides.
  }
  return allowed.includes(origin);
}

function serveFile(request, response, [, campaign, publication, file]) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  void fileGrant(campaign, publication, request.headers.cookie).then((port) => {
    if (!port) {
      response.writeHead(403, { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" })
        .end("This browser screen isn't open for you.");
      return;
    }
    // The viewer reads its settings (password included) from its own address in the page; none go upstream.
    const upstream = http.request({ host: screenHost(), port, method: request.method, path: file || "/",
      headers: { accept: request.headers.accept || "*/*" }, timeout: 15_000 }, (answer) => {
      response.writeHead(answer.statusCode || 502, { ...answer.headers, "cache-control": "private, no-store",
        "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "SAMEORIGIN" });
      answer.pipe(response);
    });
    upstream.on("timeout", () => upstream.destroy());
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain; charset=utf-8" }).end("The browser screen did not answer.");
      else response.destroy();
    });
    upstream.end();
  });
}

function refuse(socket, status, reason) {
  if (!socket.destroyed) socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function relaySocket(request, socket, head, [, campaign, publication, file]) {
  // A viewer can drop out while the check below still runs. An error nobody listens for would reach the whole server.
  socket.on("error", () => socket.destroy());
  if (!sameOrigin(request)) return refuse(socket, 403, "Forbidden");
  const cookie = request.headers.cookie;
  void allowedPort(campaign, publication, cookie).then((port) => {
    if (!port) return refuse(socket, 403, "Forbidden");
    if (socket.destroyed) return;
    const upstream = net.connect(port, screenHost());
    let recheck;
    const close = () => {
      clearInterval(recheck);
      upstream.destroy();
      socket.destroy();
    };
    upstream.on("connect", () => {
      const lines = [`GET ${file || "/"} HTTP/1.1`, `Host: ${screenHost()}:${port}`];
      for (const [name, value] of Object.entries(request.headers)) {
        if (private_headers.has(name)) continue;
        for (const each of Array.isArray(value) ? value : [value]) lines.push(`${name}: ${each}`);
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head && head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on("error", close);
    upstream.on("close", close);
    socket.on("error", close);
    socket.on("close", close);
    // The step ends (Done, or the publisher stopped waiting) or the person signs out: the screen closes.
    recheck = setInterval(() => {
      void allowedPort(campaign, publication, cookie).then((still) => { if (still !== port) close(); });
    }, RECHECK_MS);
    recheck.unref();
  });
}

if (!http.Server.prototype[installed]) {
  http.Server.prototype[installed] = true;
  const emit = http.Server.prototype.emit;
  http.Server.prototype.emit = function emitWithScreen(event, ...args) {
    if (event === "request" || event === "upgrade") {
      const match = SCREEN_PATH.exec(args[0]?.url || "");
      if (match) {
        if (event === "request") serveFile(args[0], args[1], match);
        else relaySocket(args[0], args[1], args[2], match);
        return true;
      }
    }
    return emit.call(this, event, ...args);
  };
  // Node hands a WebSocket request to "upgrade" only when someone listens for it; keep one listener that closes any
  // other path when nothing else (Next's own) takes it.
  const listen = http.Server.prototype.listen;
  http.Server.prototype.listen = function listenWithScreen(...args) {
    if (this.listenerCount("upgrade") === 0) {
      this.on("upgrade", function closeUnclaimed(_request, socket) {
        if (this.listenerCount("upgrade") === 1) socket.destroy();
      });
    }
    return listen.apply(this, args);
  };
  // `next dev` serves from a child process: hand it this relay too.
  const preload = `--require ${JSON.stringify(__filename)}`;
  if (!(process.env.NODE_OPTIONS || "").includes(preload)) {
    process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, preload].filter(Boolean).join(" ");
  }
}

module.exports = { SCREEN_PATH, sameOrigin };
