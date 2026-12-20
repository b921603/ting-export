#!/usr/bin/env node
'use strict';
/* Local loopback relay (127.0.0.1:8788): forwards signed API requests for browser UI.
 * Never binds externally, never stores credentials or responses. */
const http = require('http');
const {
  ALLOWED_HOSTS,
  ALLOWED_METHODS,
  corsHeaders,
  validateRelayTarget,
  pickForwardHeaders,
} = require('./lib/relay-guard.cjs');

const RELAY_VERSION = '2.2.0';
const HEALTH_BODY = JSON.stringify({
  ok: true,
  mode: 'local',
  version: RELAY_VERSION,
  methods: Array.from(ALLOWED_METHODS),
  hosts_count: ALLOWED_HOSTS.size,
});

const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 8788;
const HOST = process.env.HOST || '127.0.0.1';
const MAX_BODY = 2 * 1024 * 1024;

function createServer() {
  return http.createServer((req, res) => {
    const cors = corsHeaders();
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    if (!ALLOWED_METHODS.has(req.method)) {
      res.writeHead(405, cors);
      return res.end('method not allowed');
    }
    let pathname = '/';
    let rawSearch = '';
    try {
      const parsedReq = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = parsedReq.pathname;
      rawSearch = parsedReq.search ? parsedReq.search.slice(1) : '';
    } catch (_) {
      res.writeHead(400, cors);
      return res.end('bad request');
    }
    if (req.method === 'GET' && pathname === '/health') {
      res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors));
      return res.end(HEALTH_BODY);
    }
    if (pathname !== '/relay' || !rawSearch) {
      res.writeHead(404, cors);
      return res.end('not found');
    }
    const target = validateRelayTarget(rawSearch);
    if (!target) {
      res.writeHead(403, cors);
      return res.end('forbidden');
    }

    const chunks = [];
    let totalLen = 0;
    let aborted = false;
    req.on('data', (c) => {
      totalLen += c.length;
      if (totalLen > MAX_BODY) {
        aborted = true;
        res.writeHead(413, cors);
        res.end('payload too large');
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', async () => {
      if (aborted) return;
      const body = Buffer.concat(chunks);
      const sendBody = (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') && body.length > 0;
      const fwd = pickForwardHeaders(req.headers, sendBody);
      try {
        const r = await fetch(target, {
          method: req.method,
          headers: fwd,
          body: sendBody ? body : undefined,
          redirect: 'manual',
          signal: AbortSignal.timeout(60000),
        });
        const buf = Buffer.from(await r.arrayBuffer());
        res.writeHead(r.status, Object.assign({
          'Content-Type': r.headers.get('content-type') || 'application/json',
          'Content-Length': buf.length,
        }, cors));
        res.end(buf);
      } catch (_) {
        res.writeHead(502, cors);
        res.end('relay error');
      }
    });
  });
}

function startServer(port = PORT, host = HOST) {
  const server = createServer();
  server.listen(port, host, () => {
    const addr = server.address();
    const boundPort = addr && typeof addr === 'object' ? addr.port : port;
    console.log('✓ 本地通道已啟動：http://' + host + ':' + boundPort);
    console.log('  保持這個視窗開著，回到網頁即可自動偵測本機通道。');
    console.log('  停止：Ctrl+C');
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { createServer, startServer };
