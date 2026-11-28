#!/usr/bin/env node
'use strict';
/* 本地通道：在你自己的機器上跑一個極小的轉發層，讓瀏覽器網頁版可以直接使用。
 * 只監聽 127.0.0.1（不出本機）、不儲存任何資料、只轉發三個必要標頭。
 * 啟動：npx github:b921603/ting-export relay   （或 node relay-cli.cjs） */
const http = require('http');

const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';
const ALLOW = /^https:\/\/api\.frdic\.com\//;

function normalize(raw) {
  return raw.startsWith('/') ? 'https://api.frdic.com' + raw : raw;
}

const server = http.createServer(async (req, res) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }

  if (!req.url.startsWith('/relay?')) {
    if (req.url === '/health') {
      res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors));
      return res.end('{"ok":true,"mode":"local"}');
    }
    res.writeHead(404, cors); return res.end('not found');
  }
  const target = normalize(decodeURIComponent(req.url.slice('/relay?'.length)));
  if (!ALLOW.test(target)) { res.writeHead(403, cors); return res.end('forbidden'); }

  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const fwd = {
      'Authorization': req.headers['authorization'] || '',
      'EudicTimezone': req.headers['eudictimezone'] || '8',
      'EudicUserAgent': req.headers['eudicuseragent'] || '',
    };
    const body = Buffer.concat(chunks);
    if (body.length) fwd['Content-Type'] = 'application/json';
    try {
      const r = await fetch(target, {
        method: req.method === 'POST' ? 'POST' : 'GET',
        headers: fwd,
        body: body.length ? body : undefined,
        signal: AbortSignal.timeout(60000),
      });
      const buf = Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status, Object.assign({
        'Content-Type': r.headers.get('content-type') || 'application/json',
        'Content-Length': buf.length,
      }, cors));
      res.end(buf);
    } catch (_) {
      res.writeHead(502, cors); res.end('relay error');
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log('✓ 本地通道已啟動：http://127.0.0.1:' + PORT);
  console.log('  保持這個視窗開著，回到網頁按「登入並匯出」即可（會自動偵測本通道）。');
  console.log('  停止：Ctrl+C');
});
