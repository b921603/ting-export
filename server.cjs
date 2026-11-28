'use strict';
/* 自架網頁版匯出服務：瀏覽器輸入自己的帳密 → 伺服器即時向官方 API 匯出 → 回傳 Markdown。
 * 隱私設計：
 *   - 帳密只在記憶體存在於單次請求期間，不落盤、不寫 log
 *   - token 快取只寫在本機 ~/.ting-export/（伺服端不保存任何使用者憑證）
 *   - 內建每 IP 速率限制；請勿在未理解的情況下直接暴露到公網
 * 啟動：node server.cjs   （預設 0.0.0.0:8787，PORT 可覆蓋） */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ensureRuntime } = require('./lib/setup-runtime.cjs');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY = 4096;
const RATE = { windowMs: 3600 * 1000, max: 6 };
const hits = new Map(); // ip -> [timestamps]

function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < RATE.windowMs);
  if (arr.length >= RATE.max) { hits.set(ip, arr); return true; }
  arr.push(now);
  hits.set(ip, arr);
  return false;
}

function send(res, code, type, body, extra) {
  // 允許 GitHub Pages 等靜態前端跨呼叫本服務（凭证仍只经请求体传入）
  const h = Object.assign({
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
  }, extra || {});
  res.writeHead(code, h);
  res.end(body);
}

async function addonReady() {
  if (!process.env.TING_RUNTIME) process.env.TING_RUNTIME = await ensureRuntime((m) => console.log('  ' + m));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket.remoteAddress || '?';
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    try {
      return send(res, 200, 'text/html; charset=utf-8',
        fs.readFileSync(path.join(__dirname, 'web', 'index.html')));
    } catch (_) { return send(res, 500, 'text/plain', 'index.html missing'); }
  }
  if (req.method === 'POST' && req.url.startsWith('/relay?')) {
    const raw = req.url.slice('/relay?'.length);
    const target = raw.startsWith('/') ? 'https://api.frdic.com' + raw : raw;
    if (!/^https:\/\/api\.frdic\.com\//.test(decodeURIComponent(target))) {
      return send(res, 403, 'text/plain', 'forbidden');
    }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 65536) req.destroy(); });
    req.on('end', async () => {
      try {
        const src = req.headers;
        const fwd = { 'Authorization': src['authorization'] || '', 'EudicTimezone': src['eudictimezone'] || '8', 'EudicUserAgent': src['eudicuseragent'] || '' };
        if (src['content-type']) fwd['Content-Type'] = src['content-type'];
        const r = await fetch(target, {
          method: 'POST', headers: fwd,
          body: body || undefined, signal: AbortSignal.timeout(60000),
        });
        const buf = Buffer.from(await r.arrayBuffer());
        return send(res, r.status, r.headers.get('content-type') || 'application/json', buf,
          { 'Access-Control-Allow-Origin': '*' });
      } catch (_) { return send(res, 502, 'text/plain', 'relay error'); }
    });
    return;
  }
  if (req.method === 'GET' && req.url.startsWith('/relay?')) {
    const raw = req.url.slice('/relay?'.length);
    const target = raw.startsWith('/') ? 'https://api.frdic.com' + raw : raw;
    if (!/^https:\/\/api\.frdic\.com\//.test(decodeURIComponent(target))) {
      return send(res, 403, 'text/plain', 'forbidden');
    }
    try {
      const src = req.headers;
      const r = await fetch(target, {
        method: 'GET',
        headers: { 'Authorization': src['authorization'] || '', 'EudicTimezone': src['eudictimezone'] || '8', 'EudicUserAgent': src['eudicuseragent'] || '' },
        signal: AbortSignal.timeout(60000),
      });
      const buf = Buffer.from(await r.arrayBuffer());
      return send(res, r.status, r.headers.get('content-type') || 'application/json', buf,
        { 'Access-Control-Allow-Origin': '*' });
    } catch (_) { return send(res, 502, 'text/plain', 'relay error'); }
  }
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, 'application/json', '{"ok":true}');
  }
  if (req.method === 'POST' && req.url === '/api/export') {
    if (rateLimited(ip)) {
      return send(res, 429, 'application/json', JSON.stringify({ ok: false, error: '請求過於頻繁（每小時上限 ' + RATE.max + ' 次），請稍後再試' }));
    }
    let body = '';
    let over = false;
    req.on('data', (c) => { body += c; if (body.length > MAX_BODY) { over = true; req.destroy(); } });
    req.on('end', async () => {
      if (over) return;
      let j = null;
      try { j = JSON.parse(body); } catch (_) {}
      const account = String((j && j.account) || '').trim();
      const password = String((j && j.password) || '');
      const lang = (j && j.lang) === 'es' ? 'es' : 'en';
      if (!account || !password || account.length > 64 || password.length > 128) {
        return send(res, 400, 'application/json', JSON.stringify({ ok: false, error: '請填寫帳號與密碼（長度上限 64/128）' }));
      }
      try {
        await addonReady();
        const X = require('./lib/client.cjs');
        // 伺服端「不」使用跨請求 token 快取：每次都是該使用者自己的新會話
        const sess = await X.openSession(lang, account, password, null, () => {});
        if (sess.error) {
          return send(res, 401, 'application/json', JSON.stringify({ ok: false, error: sess.error }));
        }
        const { tree, error } = await X.exportTree(sess, () => {});
        if (error) {
          return send(res, 502, 'application/json', JSON.stringify({ ok: false, error }));
        }
        const md = X.toMarkdown(lang, tree, X.maskAccount(account));
        const total = tree.reduce((a, t) => a + t.channels.length, 0);
        console.log(`[${new Date().toISOString()}] ip=${ip.slice(0, 12)} lang=${lang} 匯出成功 ${tree.length} 夾 / ${total} 頻道`);
        const fname = `ting-订阅与分类树-${lang}-${new Date().toISOString().slice(0, 10)}.md`;
        return send(res, 200, 'application/json; charset=utf-8', JSON.stringify({
          ok: true, counts: { collections: tree.length, channels: total }, markdown: md, filename: fname,
        }));
      } catch (e) {
        console.error('export error:', String(e && e.message).slice(0, 200)); // 不含憑證
        return send(res, 500, 'application/json', JSON.stringify({ ok: false, error: '伺服器內部錯誤：' + String(e && e.message).slice(0, 120) }));
      }
    });
    return;
  }
  send(res, 404, 'text/plain', 'not found');
});

(async () => {
  console.log('準備執行元件…');
  await addonReady();
  server.listen(PORT, HOST, () => {
    console.log(`✓ Ting 訂閱匯出服務：http://${HOST}:${PORT}`);
    console.log('提醒：帳密只存於單次請求記憶體；對外開放前請自行評估反代/HTTPS/限流。');
  });
})().catch((e) => { console.error('啟動失敗：', e.message); process.exit(1); });
