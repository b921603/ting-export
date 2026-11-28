'use strict';
/* 無頭端到端測試：載入 docs/index.html 的完整站點程式（UI＋引擎＋傳輸），
 * 以 stub 執行「按下匯出」全流程，逐步斷言。用法：node test/harness.cjs */
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

/* ── DOM stub ── */
function el(id) {
  return {
    id, value: '', style: {}, disabled: false, className: '', textContent: '',
    innerHTML: '', children: [], firstElementChild: { style: {} },
    _handlers: {},
    addEventListener(ev, fn) { this._handlers[ev] = fn; },
    setAttribute() {}, appendChild() {}, remove() {}, click() {},
  };
}
const els = {};
const ids = ['lang', 'account', 'password', 'go', 'bar', 'msg', 'result', 'chips', 'prev', 'dlmd', 'dljson', 'stage', 'detailbox', 'detail'];
for (const id of ids) els[id] = el(id);
els.lang.value = 'en'; els.account.value = 'tester@example.com'; els.password.value = 'hunter2';

const fetchLog = [];
const RESP = {
  '/api/v2/auth/authorize': { code: 200, body: JSON.stringify({ token: 'TK1', userid: 'U1' }) },
  '/api/v2/auth/UserInfo': { code: 200, body: JSON.stringify({ profile: { nickname: '測試俠' } }) },
  '/api/v3/user/checkin': { code: 200, body: JSON.stringify({ continuous: 9, goldcount: 4242 }) },
  '/api/v5/ting/subscribecollections': { code: 200, body: JSON.stringify({ collections: [{ id: 'c1', name: '夾一' }, { id: 'c2', name: '夾二' }] }) },
  '/api/v5/ting/subscribecollection/c1': { code: 200, body: JSON.stringify({ channels: [{ title: '頻道甲', excerpt: '甲的簡介文字', tags: ['Podcast'] }, { specialtitle: '頻道乙' }] }) },
  '/api/v5/ting/subscribecollection/c2': { code: 200, body: JSON.stringify({ channels: [{ title: '頻道丙', excerpt: '丙的簡介文字' }] }) },
};
async function fetchStub(url, opts) {
  fetchLog.push({ url, method: opts && opts.method, body: opts && opts.body });
  for (const [k, r] of Object.entries(RESP)) {
    if (url.includes(k)) return { status: r.code, text: async () => r.body };
  }
  return { status: 500, text: async () => '{}' };
}

const sandbox = {
  String, Object, Array, Error, Boolean, Number, RegExp, JSON, Promise, Symbol, Map, Set,
  btoa: (s) => Buffer.from(s, 'latin1').toString('base64'),
  unescape: global.unescape,
  encodeURIComponent, TextEncoder, Uint8Array, Uint32Array, DataView, Date, Math, JSON, Promise,
  AbortSignal: { timeout: () => undefined },
  setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 5)),
  fetch: fetchStub,
  localStorage: { _s: {}, setItem(k, v) { this._s[k] = v; }, getItem(k) { return this._s[k] || null; } },
  document: {
    getElementById: (id) => els[id] || el(id),
    createElement: () => el('_tmp'),
    body: { appendChild() {} },
  },
  console,
};
let loadErr = null;
const scriptDbg = script.replace("else say('匯出沒有成功，請稍後再試。', 'err');",
  "else say('DEBUG:' + (e && e.message) + ' | ' + String(e && e.stack).slice(0, 300), 'err');");
try {
  new Function('G', `
    with (G) { ${scriptDbg} }
  `)(new Proxy(sandbox, { has: () => true, get: (t, k) => t[k] }));
} catch (e) { loadErr = e; }

(async () => {
  const fail = (m) => { console.error('✗ ' + m); process.exit(1); };
  if (loadErr) return fail('站點程式載入即炸: ' + loadErr.message);
  if (!els.go._handlers.click) return fail('go 按鈕未綁定事件');
  await new Promise((r) => setTimeout(r, 100));
  els.go._handlers.click();
  await new Promise((r) => setTimeout(r, 500));
  /* ── 斷言 ── */
  if (!fetchLog.length) return fail(`完全沒有發出請求｜畫面訊息: [${els.msg.className}] ${els.msg.textContent}`);
  for (const f of fetchLog) {
    // 語意斷言：合法 https URL 且確實指向官方 API
    let u;
    try { u = new URL(f.url); } catch (_) { fail(`URL 解析失敗: ${f.url.slice(0, 120)}`); }
    if (u.protocol !== 'https:' || !f.url.includes('api.frdic.com')) fail(`請求 URL 形狀錯誤: ${f.url.slice(0, 120)}`);
  }
  const station = fetchLog.filter((f) => f.url.includes('ting-export-relay-1.b921603.workers.dev'));
  if (!station.length) fail('站長通道未被使用');
  for (const f of station) {
    if (!/^https:\/\/ting-export-relay-1\.b921603\.workers\.dev\/relay\?https:\/\/api\.frdic\.com\//.test(f.url))
      fail(`站長通道 URL 形狀錯誤: ${f.url.slice(0, 120)}`);
  }
  if (!fetchLog[0].url.includes('ting-export-relay-1.b921603.workers.dev')) fail('首請求未優先走站長通道: ' + fetchLog[0].url.slice(0, 100));
  const login = fetchLog.find((f) => f.url.includes('/api/v2/auth/authorize'));
  if (!login) return fail('沒有登入請求');
  if (!login.body || !login.body.includes('passhash') && !login.body.includes('passwordhash')) return fail('登入 payload 沒用 passhash（生產線形狀）: ' + login.body);
  if (login.method !== 'POST') return fail('登入不是 POST');
  const uniqHosts = [...new Set(fetchLog.map((f) => new URL(f.url).host))];
  console.log('✓ 請求數:', fetchLog.length, '｜通道主機:', uniqHosts.join(', '));
  console.log('✓ 登入 payload 含 passhash ✓ POST ✓');
  if (!els.msg.className.includes('ok')) fail('結束訊息非成功: ' + els.msg.className + ' ' + els.msg.textContent);
  console.log('✓ 完成訊息:', els.msg.textContent);
  if (els.result.style.display !== 'block') fail('結果區未顯示');
  const chipText = els.chips.innerHTML ? els.chips.children.map((c) => c.textContent).join(' / ') : els.chips.textContent;
  console.log('✓ 統計 chips:', chipText);
  if (!els.prev.textContent.includes('夾一') || !els.prev.textContent.includes('頻道甲')) fail('預覽沒有收藏夾內容');
  if (!els.prev.textContent.includes('甲的簡介文字')) fail('頻道簡介沒有進輸出');
  if (!els.prev.textContent.includes('〔Podcast〕')) fail('頻道標籤沒有進輸出');
  console.log('✓ 預覽含收藏夾、頻道、簡介與標籤');
  if (!els.stage.textContent && !els.stage.innerHTML) fail('文字進度（stage）沒有更新');
  console.log('✓ 文字進度有更新（' + (els.stage.children.length || 1) + ' 條）');
  if (!sandbox.localStorage._s.ting_rec) fail('飛行紀錄器沒有寫入 localStorage');
  const recs = JSON.parse(sandbox.localStorage._s.ting_rec);
  if (!recs.length) fail('紀錄器空');
  console.log('✓ 飛行紀錄器寫入', recs.length, '筆（含時間戳/通道/狀態）');
  console.log('✓✓✓ 全站端到端（UI→引擎→傳輸→解析→產出）測試全綠');
})().catch((e) => { console.error('✗ 例外:', e); process.exit(1); });
