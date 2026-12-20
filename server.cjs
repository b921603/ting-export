'use strict';
/* Self-hosted Web UI + same-origin /relay + /api/export server (zero external dependencies).
 * Serves docs/index.html & static icons directly (single source of truth). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const Products = require('./lib/products.cjs');
const X = require('./lib/client.cjs');
const {
  ALLOWED_HOSTS,
  ALLOWED_METHODS,
  corsHeaders,
  validateRelayTarget,
  pickForwardHeaders,
} = require('./lib/relay-guard.cjs');

const RELAY_VERSION = '2.3.0';
const HEALTH_BODY = JSON.stringify({
  ok: true,
  mode: 'server',
  version: RELAY_VERSION,
  methods: Array.from(ALLOWED_METHODS),
  hosts_count: ALLOWED_HOSTS.size,
});

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_API_BODY = 8192;
const MAX_RELAY_BODY = 2 * 1024 * 1024;
const RATE = { windowMs: 3600 * 1000, max: 10 };
const hits = new Map();

const DOCS_DIR = path.join(__dirname, 'docs');
const LOCALES_DIR = path.join(DOCS_DIR, 'locales');
const LOCALE_BCP47_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const STATIC_ASSETS = {
  '/favicon.ico': { file: 'favicon.ico', type: 'image/x-icon' },
  '/icon-180.png': { file: 'icon-180.png', type: 'image/png' },
  '/icon-192.png': { file: 'icon-192.png', type: 'image/png' },
  '/icon-512.png': { file: 'icon-512.png', type: 'image/png' },
};

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < RATE.windowMs);
  if (arr.length >= RATE.max) { hits.set(ip, arr); return true; }
  arr.push(now);
  hits.set(ip, arr);
  return false;
}

function send(res, code, type, body, extra) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const h = Object.assign({
    'Content-Type': type,
    'Content-Length': buf.length,
    'Access-Control-Allow-Origin': '*',
  }, extra || {});
  res.writeHead(code, h);
  res.end(buf);
}

function createServer() {
  return http.createServer((req, res) => {
    const cors = corsHeaders();
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.socket.remoteAddress || '?';
    let pathname = '/';
    let rawSearch = '';
    try {
      const parsedReq = new URL(req.url || '/', 'http://127.0.0.1');
      pathname = parsedReq.pathname;
      rawSearch = parsedReq.search ? parsedReq.search.slice(1) : '';
    } catch (_) {
      return send(res, 400, 'text/plain', 'bad request', cors);
    }

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      try {
        return send(res, 200, 'text/html; charset=utf-8',
          fs.readFileSync(path.join(DOCS_DIR, 'index.html')));
      } catch (_) {
        return send(res, 500, 'text/plain', 'index.html missing');
      }
    }

    if (req.method === 'GET' && STATIC_ASSETS[pathname]) {
      try {
        const asset = STATIC_ASSETS[pathname];
        return send(res, 200, asset.type, fs.readFileSync(path.join(DOCS_DIR, asset.file)), {
          'Cache-Control': 'public, max-age=86400',
        });
      } catch (_) {
        return send(res, 404, 'text/plain', 'not found');
      }
    }

    if (req.method === 'GET' && pathname.startsWith('/locales/')) {
      const rawTail = (req.url || '').split('?')[0].slice('/locales/'.length);
      if (rawTail.includes('..') || /%2e|%2f|%5c|\\/i.test(rawTail)) {
        return send(res, 403, 'text/plain', 'forbidden', cors);
      }
      if (!rawTail.endsWith('.json')) {
        return send(res, 404, 'text/plain', 'not found', cors);
      }
      const code = rawTail.slice(0, -5);
      if (!LOCALE_BCP47_RE.test(code)) {
        return send(res, 403, 'text/plain', 'forbidden', cors);
      }
      const targetPath = path.resolve(LOCALES_DIR, code + '.json');
      if (!targetPath.startsWith(path.resolve(LOCALES_DIR) + path.sep)) {
        return send(res, 403, 'text/plain', 'forbidden', cors);
      }
      try {
        return send(res, 200, 'application/json; charset=utf-8', fs.readFileSync(targetPath), Object.assign({
          'Cache-Control': 'public, max-age=3600',
        }, cors));
      } catch (_) {
        return send(res, 404, 'text/plain', 'not found', cors);
      }
    }

    if (req.method === 'GET' && pathname === '/health') {
      return send(res, 200, 'application/json', HEALTH_BODY, cors);
    }

    if (pathname === '/relay' && rawSearch) {
      if (!ALLOWED_METHODS.has(req.method)) {
        return send(res, 405, 'text/plain', 'method not allowed', cors);
      }
      const target = validateRelayTarget(rawSearch);
      if (!target) {
        return send(res, 403, 'text/plain', 'forbidden', cors);
      }
      const chunks = [];
      let totalLen = 0;
      let aborted = false;
      req.on('data', (c) => {
        totalLen += c.length;
        if (totalLen > MAX_RELAY_BODY) {
          aborted = true;
          send(res, 413, 'text/plain', 'payload too large', cors);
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
          return send(res, r.status, r.headers.get('content-type') || 'application/json', buf, cors);
        } catch (_) {
          return send(res, 502, 'text/plain', 'relay error', cors);
        }
      });
      return;
    }

    if (req.method === 'POST' && req.url === '/api/export') {
      if (rateLimited(ip)) {
        return send(res, 429, 'application/json', JSON.stringify({
          ok: false,
          error: '請求過於頻繁（每小時上限 ' + RATE.max + ' 次），請稍後再試',
        }));
      }
      const chunks = [];
      let totalLen = 0;
      let over = false;
      req.on('data', (c) => {
        const b = Buffer.isBuffer(c) ? c : Buffer.from(c);
        totalLen += b.length;
        if (totalLen > MAX_API_BODY) {
          over = true;
          send(res, 413, 'application/json', JSON.stringify({ ok: false, error: '請求主體過大' }));
          req.destroy();
          return;
        }
        chunks.push(b);
      });
      req.on('end', async () => {
        if (over) return;
        const body = Buffer.concat(chunks).toString('utf8');
        let j = null;
        try { j = JSON.parse(body); } catch (_) {}
        const account = String((j && j.account) || '').trim();
        const password = String((j && j.password) || '');
        const prod = Products.resolveProduct((j && j.lang) || 'en');
        if (!prod) {
          return send(res, 400, 'application/json', JSON.stringify({
            ok: false,
            error: '不支援的語言版本（支援 en / es / fr / de 或 2–8 碼小寫實驗代碼）',
          }));
        }
        const lang = prod.id;
        if (!account || !password || account.length > 64 || password.length > 128) {
          return send(res, 400, 'application/json', JSON.stringify({
            ok: false,
            error: '請填寫帳號與密碼（長度上限 64/128）',
          }));
        }
        try {
          const sess = await X.openSession(lang, account, password, null, () => {});
          if (sess.error) {
            return send(res, 401, 'application/json', JSON.stringify({ ok: false, error: sess.error }));
          }
          const masked = X.maskAccount(account);
          const { doc, error } = await X.exportTree(sess, () => {}, { accountMasked: masked });
          if (error || !doc) {
            return send(res, 502, 'application/json', JSON.stringify({ ok: false, error: error || '匯出失敗' }));
          }
          const md = X.toMarkdown(doc);
          const fname = `ting-tree-${lang}-${new Date().toISOString().slice(0, 10)}.md`;
          console.log(`[${new Date().toISOString()}] ip=${ip.slice(0, 12)} lang=${lang} 匯出成功 ${doc.integrity.collections_total} 夾 / ${doc.integrity.unique_channels} 頻道`);
          return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({
            ok: true,
            counts: {
              collections: doc.integrity.collections_total,
              channels: doc.integrity.unique_channels,
              memberships: doc.integrity.total_memberships,
            },
            document: doc,
            markdown: md,
            filename: fname,
          }));
        } catch (e) {
          console.error('export error:', String(e && e.message).slice(0, 200));
          return send(res, 500, 'application/json', JSON.stringify({
            ok: false,
            error: '伺服器內部錯誤：' + String(e && e.message).slice(0, 120),
          }));
        }
      });
      return;
    }

    send(res, 404, 'text/plain', 'not found');
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`✓ Ting 訂閱匯出／整理服務：http://${HOST}:${PORT}`);
    console.log('提醒：帳密僅存在於單次請求記憶體，不落盤、不寫 log。');
  });
}

module.exports = { createServer };
