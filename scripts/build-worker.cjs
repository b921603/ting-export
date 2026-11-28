'use strict';
/* 建置 worker/relay.js：把 docs/index.html 內嵌進 worker（worker URL 即完整服務）。
 * 執行：node scripts/build-worker.cjs */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
let page = fs.readFileSync(path.join(root, 'docs', 'index.html'), 'utf8');
// 圖示改絕對路徑（worker 端不託管圖檔）
const GH = 'https://b921603.github.io/ting-export';
page = page
  .replace(/href="icon-192\.png"/g, `href="${GH}/icon-192.png"`)
  .replace(/href="icon-180\.png"/g, `href="${GH}/icon-180.png"`)
  .replace(/content="icon-512\.png"/g, `content="${GH}/icon-512.png"`)
  .replace(/src="icon-192\.png"/g, `src="${GH}/icon-192.png"`);

const worker = `/* 自動建置（scripts/build-worker.cjs）——勿手改。
 * 一個 Worker ＝ 完整服務：根路徑是匯出網頁，/relay 是轉發層（只轉發三個必要標頭，不儲存任何資料）。 */
const PAGE = ${JSON.stringify(page)};

const BUCKET = new Map(); // ip -> [timestamps]，輕量防濫用（best-effort）
function throttled(ip, cap) {
  const now = Date.now();
  const arr = (BUCKET.get(ip) || []).filter((t) => now - t < 60000);
  if (arr.length >= cap) { BUCKET.set(ip, arr); return true; }
  arr.push(now);
  BUCKET.set(ip, arr);
  return false;
}

export default {
  async fetch(req) {
    const u = new URL(req.url);
    const ip = req.headers.get('cf-connecting-ip') || 'x';
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (u.pathname === '/' || u.pathname === '/index.html') {
      return new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (u.pathname === '/health') {
      return new Response('{"ok":true,"mode":"worker"}', { headers: { 'Content-Type': 'application/json', ...cors } });
    }
    if (u.pathname === '/relay') {
      if (throttled(ip, 240)) return new Response('rate limited', { status: 429, headers: cors });
      const raw = u.search.slice(1);
      const target = raw.startsWith('/') ? 'https://api.frdic.com' + raw : raw;
      if (!/^https:\\/\\/api\\.frdic\\.com\\//.test(decodeURIComponent(target))) {
        return new Response('forbidden', { status: 403, headers: cors });
      }
      const h = new Headers();
      for (const k of ['authorization', 'eudictimezone', 'eudicuseragent']) {
        if (req.headers.get(k)) h.set(k, req.headers.get(k));
      }
      if (req.method === 'POST') h.set('Content-Type', 'application/json');
      const r = await fetch(target, { method: req.method, headers: h, body: req.method === 'POST' ? req.body : undefined });
      const o = new Headers(r.headers);
      o.set('Access-Control-Allow-Origin', '*');
      return new Response(r.body, { status: r.status, headers: o });
    }
    return new Response('not found', { status: 404, headers: cors });
  },
};
`;
fs.writeFileSync(path.join(root, 'worker', 'relay.js'), worker);
console.log('worker/relay.js 建置完成：', (worker.length / 1024).toFixed(0), 'KB（內嵌 UI）');
