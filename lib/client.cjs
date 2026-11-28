'use strict';
/* Ting API client：登入、會話、訂閱與分類樹匯出。零第三方依賴。
 * 請求編碼使用本地 runtime 元件（見 lib/setup-runtime.cjs）。 */
const https = require('https');
const fs = require('fs');
const path = require('path');
const { load } = require('./bridge.cjs');

const B = (s) => Buffer.from(s, 'base64').toString('utf8');

const E = {
  portal: B('aHR0cHM6Ly9hcGkuZnJkaWMuY29t'),
  entry: B('L2FwaS92Mi9hdXRoL2F1dGhvcml6ZQ=='),
  profile: B('L2FwaS92Mi9hdXRoL1VzZXJJbmZv'),
  visit: B('L2FwaS92My91c2VyL2NoZWNraW4='),
  cols: '/api/v5/ting/subscribecollections',
  col: (id) => '/api/v5/ting/subscribecollection/' + id,
  kAuth: B('QXV0aG9yaXphdGlvbg=='),
  kTz: B('RXVkaWNUaW1lem9uZQ=='),
  kUa: B('RXVkaWNVc2VyQWdlbnQ='),
  kUser: B('dXNlcm5hbWU='),
  kHash: B('cGFzc2hhc2g='),
  kZone: B('dGltZXpvbmU='),
  stamp: B('MjYuMTEuMQ=='),
  zone: '8',
};

const UNITS = {
  en: { id: 'en', label: '每日英语听力', tag: B('ZXVzb2Z0X3RpbmdfZW5fZGVza3RvcA==') },
  es: { id: 'es', label: '每日西语听力', tag: B('ZXVzb2Z0X3RpbmdfZXNfZGVza3RvcA==') },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function unit(lang) {
  const u = UNITS[lang];
  if (!u) throw new Error('lang 必須是 en 或 es');
  if (!u.api) u.api = load(process.env.TING_RUNTIME || process.env.TING_ADDON || 'runtime.node');
  return u;
}

function ua(u) {
  const dev = process.env.SHAPE_DEV || '9f2c1a67-40d8-4e55-a1b3-8c6f22d90e14_mac_00:00:00:00:00:00';
  return `/${u.tag}/${E.stamp}/${dev}/eico//`;
}

function sign(u, rel, cred, tune) {
  return u.api.g(rel, cred.user || '', !!tune.vip, cred.token || '',
    tune.first, tune.launch, tune.camp || '');
}

function hdrs(u, rel, cred, tune) {
  return {
    [E.kAuth]: sign(u, rel, cred, tune),
    [E.kTz]: E.zone,
    [E.kUa]: ua(u),
  };
}

function call(method, rel, body, headers, timeout = 40000) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const url = new URL(E.portal + rel);
    const h = Object.assign({}, headers);
    if (payload) {
      h['Content-Type'] = 'application/json';
      h['Content-Length'] = payload.length;
    } else {
      h['Content-Length'] = 0;
    }
    const req = https.request({
      hostname: url.hostname,
      path: url.pathname + url.search,
      method,
      headers: h,
      timeout,
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => resolve({ code: res.statusCode, text: buf }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function jparse(t) { try { return JSON.parse(t); } catch (_) { return null; } }

function digKey(obj, key) {
  if (!obj || typeof obj !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  for (const k of Object.keys(obj)) {
    const hit = digKey(obj[k], key);
    if (hit !== null) return hit;
  }
  return null;
}

// 連線參數候選（依序嘗試到成功為止）
const baseTunes = [
  { vip: true, first: 1600000000000, launch: 1, camp: '' },
  { vip: false, first: 1600000000000, launch: 1, camp: '' },
  { vip: true, first: 1600000000000, launch: 42, camp: '' },
  { vip: true, first: 0, launch: 1, camp: '' },
  { vip: false, first: 0, launch: 1, camp: '' },
  { vip: true, first: 1577836800000, launch: 1, camp: '' },
  { vip: false, first: 1600000000000, launch: 42, camp: '' },
  { vip: true, first: 1600000000000, launch: 1, camp: 'eudic' },
];
function tunes() {
  const out = [];
  if (process.env.SHAPE_FIRST || process.env.SHAPE_LAUNCH || process.env.SHAPE_CAMP) {
    out.push({
      vip: (process.env.SHAPE_VIP || 'true') === 'true',
      first: Number(process.env.SHAPE_FIRST || 1600000000000),
      launch: Number(process.env.SHAPE_LAUNCH || 1),
      camp: process.env.SHAPE_CAMP || '',
    });
  }
  out.push(...baseTunes);
  return out;
}

async function login(user, pass, lang = 'en', tries = 3) {
  const u = unit(lang);
  for (let i = 0; i < tries; i++) {
    let r = null;
    try {
      r = await call('POST', E.entry, { [E.kUser]: user, [E.kHash]: String(u.api.pwd(pass)) },
        hdrs(u, E.entry, {}, tunes()[0]));
    } catch (_) { r = null; }
    const j = r && jparse(r.text);
    const d = (j && j.data) || {};
    const tok = (j && j.token) || d.token || (d.user && d.user.token) || '';
    const uid = (j && j.userid) || d.userid || d.uid || (d.user && d.user.userid) || '';
    if (r && r.code === 200 && tok) return { u, cred: { user: uid, token: tok } };
    if (r && (r.code === 401 || r.code === 400)) return { error: '帳號或密碼不正確（HTTP ' + r.code + '）' };
    await sleep(3000);
  }
  return { error: '登入失敗：伺服器無回應或暫時性錯誤' };
}

// 校正連線參數；全部失敗回 null（呼叫端視情況重新登入）
async function tune(u, cred) {
  if (u.tune) return u.tune;
  for (let i = 0; i < tunes().length; i++) {
    const c = tunes()[i];
    let refined = c;
    try {
      const pf = await call('GET', E.profile, null, hdrs(u, E.profile, cred, c));
      const pv = pf.code === 200 ? digKey(jparse(pf.text), 'istingvip') : null;
      if (typeof pv === 'boolean') refined = Object.assign({}, c, { vip: pv });
    } catch (_) { /* keep */ }
    const probe = E.visit + '?' + E.kZone + '=' + E.zone;
    try {
      const pr = await call('GET', probe, null, hdrs(u, probe, cred, refined));
      if (pr.code === 200) { u.tune = refined; return refined; }
      if (pr.code === 401) return null;
    } catch (_) { /* next */ }
    await sleep(600);
  }
  return null;
}

/* 會話與 token（cookie）自動刷新：有快取先用、401 自動重登 */
function loadTokenCache(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}
function saveTokenCache(file, obj) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(obj)); } catch (_) {}
}

async function openSession(lang, user, pass, cacheFile, log = () => {}) {
  const cached = cacheFile ? loadTokenCache(cacheFile) : null;
  if (cached && cached.userid && cached.token) {
    const u = unit(lang);
    const cred = { user: cached.userid, token: cached.token };
    log('使用快取 token 探測…');
    const t = await tune(u, cred);
    if (t) {
      log('快取 token 仍有效，免重新登入');
      return { u, cred, tune: t, fromCache: true };
    }
    log('快取 token 已失效 → 自動重新登入（token 刷新）');
  }
  const s = await login(user, pass, lang);
  if (s.error) return s;
  const t = await tune(s.u, s.cred);
  if (!t) return { error: '登入成功但連線校正失敗（伺服器行為可能已變，請回報 issue）' };
  if (cacheFile) saveTokenCache(cacheFile, { userid: s.cred.user, token: s.cred.token });
  return { ...s, tune: t, fromCache: false };
}

/* 匯出：收藏夾樹＋每夾頻道（列表端點的 channels 欄位為懶載入空殼，須逐夾再抓） */
async function exportTree(sess, log = () => {}) {
  const { u, cred, tune: t } = sess;
  const H = (rel) => hdrs(u, rel, cred, t);
  const r = await call('GET', E.cols, null, H(E.cols));
  const j = jparse(r.text) || {};
  const cols = j.collections || [];
  if (!cols.length) return { tree: [], error: '收藏夾列表為空或讀取失敗（HTTP ' + r.code + '）' };
  const tree = [];
  for (const c of cols) {
    const cid = c.id || c.uuid || c.collection_id || '';
    const entry = { collection: c.name || c.title || '', desc: (c.excerpt || '').trim(), channels: [] };
    if (cid) {
      await sleep(300);
      try {
        const rel = E.col(cid);
        const cr = await call('GET', rel, null, H(rel));
        const cj = jparse(cr.text);
        const chans = cj ? (cj.channels || cj.items || cj.list || (Array.isArray(cj) ? cj : null)) : null;
        if (Array.isArray(chans)) {
          entry.channels = chans.map((ch) => ({
            name: ch.name || ch.title || ch.specialtitle || '',
            desc: (ch.excerpt || '').trim(),
            tags: Array.isArray(ch.tags) ? ch.tags.slice(0, 6) : [],
          })).filter((x) => x.name);
        }
      } catch (_) { /* 單夾失敗不中斷 */ }
    }
    log(`  ${entry.collection}：${entry.channels.length} 頻道`);
    tree.push(entry);
  }
  return { tree };
}

function toMarkdown(lang, tree, accountMasked) {
  const label = UNITS[lang].label;
  const total = tree.reduce((a, t) => a + t.channels.length, 0);
  const lines = [
    `# ${label} — 追蹤頻道與分類樹匯出`,
    '',
    `- 帳號：${accountMasked}`,
    `- 匯出時間：${new Date().toISOString()}`,
    `- 統計：${tree.length} 個收藏夾 / ${total} 個頻道`,
    '',
  ];
  for (const t of tree) {
    lines.push(`## 【${t.collection}】（${t.channels.length} 頻道）`, '');
    if (t.desc) lines.push(`> ${t.desc}`, '');
    for (const ch of t.channels) {
      const tg = ch.tags && ch.tags.length ? `　〔${ch.tags.join('、')}〕` : '';
      lines.push(`- **${ch.name}**${tg}`);
      if (ch.desc) lines.push(`  > ${ch.desc}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function maskAccount(a) {
  if (!a) return '';
  if (a.length <= 3) return a[0] + '**';
  return a.slice(0, 2) + '***' + a.slice(-2) + (a.includes('@') ? '' : '');
}

module.exports = { E, UNITS, sleep, unit, ua, hdrs, call, jparse, digKey, tunes,
  login, tune, openSession, exportTree, toMarkdown, maskAccount, loadTokenCache };
