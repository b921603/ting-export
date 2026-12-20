'use strict';
/* Ting API client: session management, Protocol v2 export, and safe reconcile adapter.
 * Zero third-party dependencies. Uses built-in pure-JS encoder by default. */
const https = require('https');
const fs = require('fs');
const path = require('path');
const { load } = require('./bridge.cjs');
const Products = require('./products.cjs');
const P = require('./protocol.cjs');

const B = (s) => Buffer.from(s, 'base64').toString('utf8');

const E = {
  portal: B('aHR0cHM6Ly9hcGkuZnJkaWMuY29t'),
  portalAlt: B('aHR0cHM6Ly9hcGkuZXNkaWN0LmNu'),
  entry: B('L2FwaS92Mi9hdXRoL2F1dGhvcml6ZQ=='),
  profile: B('L2FwaS92Mi9hdXRoL1VzZXJJbmZv'),
  visit: B('L2FwaS92My91c2VyL2NoZWNraW4='),
  cols: '/api/v5/ting/subscribecollections',
  colCreate: '/api/v5/ting/subscribecollection',
  col: (id) => '/api/v5/ting/subscribecollection/' + encodeURIComponent(id),
  colChannels: (id) => '/api/v5/ting/subscribeChannel/' + encodeURIComponent(id),
  colOrder: '/api/v5/ting/subscribecollectionorder',
  chOrder: '/api/v4/ting/subscribesorder',
  subs: '/api/v5/ting/subscribes',
  uploads: '/api/v4/ting/channel/uploads/0?page_size=9999',
  channelGroup: (uuid) => '/api/v5/ting/channelgroup/' + encodeURIComponent(uuid),
  subToggle: (id, sub, itemType) =>
    `/api/v4/ting/subscribechannel?id=${encodeURIComponent(id)}&type=${sub ? 'true' : 'false'}&itemtype=${encodeURIComponent(itemType)}`,
  kAuth: B('QXV0aG9yaXphdGlvbg=='),
  kTz: B('RXVkaWNUaW1lem9uZQ=='),
  kUa: B('RXVkaWNVc2VyQWdlbnQ='),
  kUser: B('dXNlcm5hbWU='),
  kHash: B('cGFzc2hhc2g='),
  kZone: B('dGltZXpvbmU='),
  stamp: B('MjYuMTEuMQ=='),
  zone: '8',
};

const PORTALS = [E.portal, E.portalAlt];

const UNITS = {};
for (const prod of Products.listProducts()) {
  UNITS[prod.id] = Object.assign({}, prod);
}
const _runtimeUnits = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function unit(lang) {
  const prod = Products.resolveProduct(lang);
  if (!prod) throw new Error('不支援的語言版本：' + lang + '（支援 en / es / fr / de 或 2–8 碼小寫實驗代碼）');
  let u = UNITS[prod.id] || _runtimeUnits.get(prod.id);
  if (!u) {
    u = Object.assign({}, prod);
    _runtimeUnits.set(prod.id, u);
  }
  if (!u.api) u.api = load(process.env.TING_RUNTIME || '');
  return u;
}

function ua(u) {
  const dev = process.env.SHAPE_DEV || '9f2c1a67-40d8-4e55-a1b3-8c6f22d90e14_mac_00:00:00:00:00:00';
  return `/${u.tag}/${E.stamp}/${dev}/eico//`;
}

function sign(u, rel, cred, tune) {
  return u.api.g(rel, cred.user || '', !!tune.vip, cred.token || '',
    tune.first, tune.launch, tune.camp || '', u.vipKey);
}

function hdrs(u, rel, cred, tune) {
  return {
    [E.kAuth]: sign(u, rel, cred, tune),
    [E.kTz]: E.zone,
    [E.kUa]: ua(u),
  };
}

function call(method, rel, body, headers, timeout = 40000, portal = E.portal) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined && body !== null ? Buffer.from(JSON.stringify(body)) : null;
    const url = new URL((portal || E.portal) + rel);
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
      const chunks = [];
      res.on('data', (c) => { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)); });
      res.on('end', () => resolve({ code: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function jparse(t) {
  if (!t || !String(t).trim()) return null;
  try { return JSON.parse(t); } catch (_) { return null; }
}

function digKey(obj, key) {
  if (!obj || typeof obj !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  for (const k of Object.keys(obj)) {
    const hit = digKey(obj[k], key);
    if (hit !== null) return hit;
  }
  return null;
}

const baseTunes = [
  { vip: true, first: 1600000000000, launch: 1, camp: '' },
  { vip: false, first: 1600000000000, launch: 1, camp: '' },
  { vip: true, first: 1600000000000, launch: 42, camp: '' },
  { vip: true, first: 0, launch: 1, camp: '' },
  { vip: false, first: 0, launch: 1, camp: '' },
  { vip: true, first: 1577836800000, launch: 1, camp: '' },
  { vip: false, first: 1600000000000, launch: 42, camp: '' },
  { vip: true, first: 1600000000000, launch: 1, camp: B('ZXVkaWM=') },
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

function portalsForLang(lang) {
  const prod = Products.resolveProduct(lang);
  return prod && prod.portalIndex === 1 ? [E.portalAlt, E.portal] : [E.portal, E.portalAlt];
}

async function login(user, pass, lang = 'en', tries = 3) {
  const u = unit(lang);
  const portals = portalsForLang(lang);
  for (let i = 0; i < tries; i++) {
    const portal = portals[i % portals.length];
    let r = null;
    try {
      r = await call('POST', E.entry, { [E.kUser]: user, [E.kHash]: String(u.api.pwd(pass)) },
        hdrs(u, E.entry, {}, tunes()[0]), 40000, portal);
    } catch (_) { r = null; }
    const j = r && jparse(r.text);
    const d = (j && j.data) || {};
    const tok = (j && j.token) || d.token || (d.user && d.user.token) || '';
    const uid = (j && j.userid) || d.userid || d.uid || (d.user && d.user.userid) || '';
    if (r && r.code === 200 && tok) return { u, cred: { user: uid, token: tok }, portal };
    if (r && (r.code === 401 || r.code === 400)) return { error: '帳號或密碼不正確（HTTP ' + r.code + '）' };
    await sleep(2000 + i * 1000);
  }
  return { error: '登入失敗：伺服器無回應或暫時性錯誤' };
}

// Per-(userid|portal) cached tune calibration with dynamic isVip detection
async function tune(u, cred, portal = E.portal) {
  const effectivePortal = portal || E.portal;
  const cacheKey = `${(cred && cred.user) || ''}|${effectivePortal}`;
  if (!u._tunes) u._tunes = new Map();
  if (u._tunes.has(cacheKey)) return u._tunes.get(cacheKey);

  const cands = tunes();
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    let refined = c;
    try {
      const pf = await call('GET', E.profile, null, hdrs(u, E.profile, cred, c), 30000, effectivePortal);
      const pv = pf.code === 200 ? digKey(jparse(pf.text), 'istingvip') : null;
      if (typeof pv === 'boolean') refined = Object.assign({}, c, { vip: pv });
    } catch (_) { /* keep */ }
    const probe = E.visit + '?' + E.kZone + '=' + E.zone;
    try {
      const pr = await call('GET', probe, null, hdrs(u, probe, cred, refined), 30000, effectivePortal);
      if (pr.code === 200) {
        u._tunes.set(cacheKey, refined);
        return refined;
      }
      if (pr.code === 401) return null;
    } catch (_) { /* next */ }
    await sleep(500);
  }
  return null;
}

function toIntOrNull(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function accountKey(user) {
  const s = String(user || '').trim().toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i + 1), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function loadTokenCache(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

function saveTokenCache(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, JSON.stringify(obj), { mode: 0o600 });
    try { fs.chmodSync(file, 0o600); } catch (_) {}
  } catch (_) {}
}

async function openSession(lang, user, pass, cacheFile, log = () => {}) {
  const prod = Products.resolveProduct(lang);
  if (!prod) return { error: '不支援的語言版本：' + lang };
  const normLang = prod.id;
  const portals = portalsForLang(normLang);
  const expectedAcctKey = accountKey(user);
  const cached = cacheFile ? loadTokenCache(cacheFile) : null;
  if (cached && cached.userid && cached.token && cached.acct_key === expectedAcctKey) {
    const u = unit(normLang);
    const cred = { user: cached.userid, token: cached.token };
    const preferredPortal = cached.portal && PORTALS.includes(cached.portal) ? cached.portal : portals[0];
    log('使用快取憑證探測中…');
    const t = await tune(u, cred, preferredPortal);
    if (t) {
      log('快取憑證仍有效，免重新登入');
      return { u, lang: normLang, cred, tune: t, portal: preferredPortal, fromCache: true };
    }
    log('快取憑證已失效 → 自動重新登入刷新');
  } else if (cached && cached.userid && cached.token && cached.acct_key !== expectedAcctKey) {
    log('快取憑證不屬於此帳號 → 重新登入');
  }
  const s = await login(user, pass, normLang);
  if (s.error) return s;
  const t = await tune(s.u, s.cred, s.portal);
  if (!t) return { error: '登入成功但連線校正失敗（請稍後再試）' };
  if (cacheFile) saveTokenCache(cacheFile, { acct_key: expectedAcctKey, userid: s.cred.user, token: s.cred.token, portal: s.portal });
  return { u: s.u, lang: normLang, cred: s.cred, tune: t, portal: s.portal, fromCache: false };
}

async function requestWithRetry(sess, method, rel, body, opts = {}) {
  const retries = opts.retries != null ? opts.retries : 3;
  const acceptEmpty = opts.acceptEmpty !== false;
  const primary = sess.portal || portalsForLang(sess.lang || 'en')[0];
  const fallback = PORTALS.find((p) => p !== primary) || primary;
  const portalSeq = [primary, primary, fallback];

  let lastErr = null;
  let lastRes = null;
  for (let i = 0; i < retries; i++) {
    const portal = portalSeq[Math.min(i, portalSeq.length - 1)];
    try {
      const r = await call(method, rel, body, hdrs(sess.u, rel, sess.cred, sess.tune), 40000, portal);
      lastRes = r;
      if (r.code === 200) {
        if (!acceptEmpty && !String(r.text || '').trim()) {
          lastErr = new Error(`空白回應 (${method} ${rel})`);
        } else {
          return r;
        }
      } else if (r.code >= 400 && r.code < 500 && r.code !== 429) {
        return r;
      } else {
        lastErr = new Error(`HTTP ${r.code} (${method} ${rel})`);
      }
    } catch (e) {
      lastErr = e;
    }
    if (i < retries - 1) await sleep(500 + i * 700);
  }
  if (lastRes) return lastRes;
  throw lastErr || new Error(`請求失敗 (${method} ${rel})`);
}

async function getCollectionDetail(sess, cid) {
  const r = await requestWithRetry(sess, 'GET', E.col(cid), null, { retries: 3, acceptEmpty: false });
  if (r.code !== 200) {
    throw new Error(`讀取收藏夾明細失敗（HTTP ${r.code}）`);
  }
  const j = jparse(r.text);
  if (!j || typeof j !== 'object') {
    throw new Error('收藏夾明細回應非有效 JSON');
  }
  const rawChans = j.channels || j.items || j.list || (Array.isArray(j) ? j : []);
  const channels = Array.isArray(rawChans) ? rawChans.map(P.sanitizeChannel).filter(Boolean) : [];
  const parsedCount = toIntOrNull(j.child_count);
  const childCount = parsedCount !== null ? parsedCount : channels.length;
  return {
    id: String(j.uuid || j.id || cid),
    name: P.normalizeTitle(j.title || j.name || ''),
    description: P.normalizeExcerpt(j.excerpt || j.description || ''),
    child_count: childCount,
    channels,
  };
}

async function getChannelGroup(sess, uuid) {
  const cleanUuid = String(uuid || '').trim();
  if (!cleanUuid) {
    return { ok: false, exists: false, status: 400, uuid: '', error: 'empty_uuid' };
  }
  try {
    const r = await requestWithRetry(sess, 'GET', E.channelGroup(cleanUuid), null, { retries: 2, acceptEmpty: false });
    if (r.code !== 200) {
      return { ok: false, exists: false, status: r.code, uuid: cleanUuid, error: 'HTTP ' + r.code };
    }
    const j = jparse(r.text);
    if (!j || typeof j !== 'object') {
      return { ok: false, exists: false, status: r.code, uuid: cleanUuid, error: 'invalid_json' };
    }
    if (typeof j.code === 'number' && j.code !== 200) {
      return { ok: false, exists: false, status: r.code, code: j.code, uuid: cleanUuid, error: j.msg || ('code=' + j.code) };
    }
    const data = (j.data && typeof j.data === 'object' && !Array.isArray(j.data)) ? j.data : j;
    const resUuid = String(data.uuid || data.id || '').trim();
    const title = P.normalizeTitle(data.title || data.name || data.specialtitle || '');
    const itemType = P.parseItemType(data.item_type);
    const language = data.language != null ? String(data.language).trim().toLowerCase() : '';
    if (!resUuid && !title) {
      return { ok: false, exists: false, status: r.code, uuid: cleanUuid, error: 'empty_record' };
    }
    return {
      ok: true,
      exists: true,
      status: r.code,
      uuid: resUuid || cleanUuid,
      item_type: itemType,
      language,
      title,
    };
  } catch (e) {
    return { ok: false, exists: false, status: 0, uuid: cleanUuid, error: String(e && e.message ? e.message : e) };
  }
}

async function getUploadedChannels(sess) {
  try {
    const r = await requestWithRetry(sess, 'GET', E.uploads, null, { retries: 2, acceptEmpty: false });
    if (r.code !== 200) {
      return { ok: false, status: r.code, uuids: [], items: [], error: 'HTTP ' + r.code };
    }
    const j = jparse(r.text);
    const rawList = Array.isArray(j)
      ? j
      : (j && Array.isArray(j.data) ? j.data
        : (j && Array.isArray(j.channels) ? j.channels
          : (j && Array.isArray(j.list) ? j.list
            : (j && Array.isArray(j.items) ? j.items : []))));
    const items = [];
    const uuidSet = new Set();
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const uuid = String(raw.uuid || raw.id || raw.channel_id || '').trim();
      if (!uuid || uuidSet.has(uuid)) continue;
      uuidSet.add(uuid);
      items.push({
        uuid,
        item_type: P.parseItemType(raw.item_type),
        title: P.normalizeTitle(raw.title || raw.name || raw.specialtitle || ''),
      });
    }
    return { ok: true, status: r.code, uuids: Array.from(uuidSet), items, error: null };
  } catch (e) {
    return { ok: false, status: 0, uuids: [], items: [], error: String(e && e.message ? e.message : e) };
  }
}

async function probeProduct(sess, expectedLang) {
  const targetLang = expectedLang || (sess && sess.lang) || 'en';
  try {
    const r = await requestWithRetry(sess, 'GET', E.cols, null, { retries: 2, acceptEmpty: false });
    if (r.code !== 200) {
      return { ok: false, matched: false, reason: 'http_' + r.code, expectedLang: targetLang, detectedLanguages: [] };
    }
    const j = jparse(r.text);
    if (!j || typeof j !== 'object' || !Array.isArray(j.collections)) {
      return { ok: false, matched: false, reason: 'invalid_collections', expectedLang: targetLang, detectedLanguages: [] };
    }
    return Products.verifyListeningProbe(j.collections, targetLang, j.eicocategories);
  } catch (e) {
    return { ok: false, matched: false, reason: 'error:' + String(e && e.message ? e.message : e), expectedLang: targetLang, detectedLanguages: [] };
  }
}

/* Protocol v2 export: full collections + inline default reuse + /subscribes orphan check */
async function exportTree(sess, log = () => {}, opts = {}) {
  const r = await requestWithRetry(sess, 'GET', E.cols, null, { retries: 3, acceptEmpty: false });
  if (r.code !== 200) {
    return { doc: null, tree: [], error: '收藏夾列表讀取失敗（HTTP ' + r.code + '）' };
  }
  const j = jparse(r.text);
  if (!j || typeof j !== 'object' || !Array.isArray(j.collections)) {
    return { doc: null, tree: [], error: '收藏夾列表格式異常（HTTP ' + r.code + '）' };
  }
  const cols = j.collections;
  const lang = sess.lang || (sess.u && sess.u.id) || 'en';
  const prod = Products.resolveProduct(lang) || Products.PRODUCTS.en;
  if ((prod.experimental || opts.verifyProbe) && !opts.forceExperimental) {
    const probe = Products.verifyListeningProbe(cols, prod.id, j.eicocategories);
    if (!probe.ok) {
      return {
        doc: null,
        tree: [],
        probe,
        error: `實驗語言「${prod.id}」探測未通過（reason=${probe.reason}, detected=${probe.detectedLanguages.join(',') || 'none'}），伺服器不支援此聽力代碼`,
      };
    }
  }
  const collections = [];
  const childCountDrifts = [];
  const detailMismatches = [];
  let collectionsFailed = 0;

  for (const c of cols) {
    const cid = String(c.uuid || c.id || c.collection_id || '').trim();
    const isDefault = Number(c.collection_type) === 0;
    const name = P.normalizeTitle(c.title || c.name || '');
    const description = P.normalizeExcerpt(c.excerpt || c.description || '');
    const listChildCount = toIntOrNull(c.child_count);

    let channels = [];
    let detailChildCount = listChildCount;

    if (isDefault && Array.isArray(c.channels) && (listChildCount === null || listChildCount === c.channels.length)) {
      // collection_type === 0 inline channels[] is identical to detail GET (saves 1 request)
      channels = c.channels.map(P.sanitizeChannel).filter(Boolean);
      detailChildCount = listChildCount !== null ? listChildCount : channels.length;
      if (detailChildCount !== channels.length) {
        detailMismatches.push({ id: cid, name, detail_child_count: detailChildCount, fetched_count: channels.length });
      }
    } else if (cid) {
      await sleep(220);
      try {
        const det = await getCollectionDetail(sess, cid);
        channels = det.channels;
        detailChildCount = det.child_count;
        if (listChildCount != null && listChildCount !== detailChildCount) {
          childCountDrifts.push({
            id: cid,
            name,
            list_child_count: listChildCount,
            detail_child_count: detailChildCount,
            fetched_count: channels.length,
          });
        }
        if (detailChildCount !== channels.length) {
          detailMismatches.push({
            id: cid,
            name,
            detail_child_count: detailChildCount,
            fetched_count: channels.length,
          });
        }
      } catch (e) {
        collectionsFailed++;
        log(`  ✗ 讀取失敗：${name}（${e.message}）`);
      }
    }

    log(`  ${name}：${channels.length} 頻道`);
    collections.push({
      id: cid,
      name,
      is_default: isDefault,
      collection_type: isDefault ? 0 : (toIntOrNull(c.collection_type) !== null ? toIntOrNull(c.collection_type) : 1),
      description,
      channels,
    });
  }

  // Cross-check flat /api/v5/ting/subscribes for orphan detection
  let flatSubscribes = null;
  try {
    const sr = await requestWithRetry(sess, 'GET', E.subs, null, { retries: 3, acceptEmpty: false });
    if (sr.code === 200) {
      const sj = jparse(sr.text);
      if (Array.isArray(sj)) flatSubscribes = sj;
      else if (sj && Array.isArray(sj.channels)) flatSubscribes = sj.channels;
      else if (sj && Array.isArray(sj.items)) flatSubscribes = sj.items;
    }
  } catch (_) { /* keep null if unavailable */ }

  const doc = P.buildDocument({
    lang: prod.id,
    label: prod.label,
    account: opts.accountMasked || '',
    collections,
    flatSubscribes,
    collectionsFailed,
    childCountDrifts,
    detailMismatches,
  });

  return { doc, collections: doc.collections, error: null };
}

function assertWriteOk(res, opName, allowEmpty = false) {
  if (!res || res.code !== 200) {
    throw new Error(`${opName} 失敗（HTTP ${res ? res.code : 'ERR'}）`);
  }
  const text = String(res.text || '').trim();
  if (!text) {
    if (allowEmpty) return null;
    throw new Error(`${opName} 回應為空`);
  }
  const j = jparse(text);
  if (j === null) {
    throw new Error(`${opName} 回應非有效 JSON`);
  }
  if (typeof j.code === 'number' && j.code !== 200) {
    throw new Error(`${opName} 被伺服器拒絕（code=${j.code} ${j.msg || ''}）`);
  }
  return j;
}

function createAdapter(sess, log = () => {}, opts = {}) {
  return {
    async exportTree() {
      const res = await exportTree(sess, () => {}, opts);
      if (res.error || !res.doc) throw new Error(res.error || '重新匯出線上狀態失敗');
      return res.doc;
    },
    async getCollectionDetail(cid) {
      await sleep(150);
      return getCollectionDetail(sess, cid);
    },
    async getChannelGroup(uuid) {
      await sleep(120);
      return getChannelGroup(sess, uuid);
    },
    async probeProduct(expectedLang) {
      return probeProduct(sess, expectedLang);
    },
    async createCollection(name, description) {
      await sleep(200);
      const r = await requestWithRetry(sess, 'PUT', E.colCreate, { name, description: description || '' }, { retries: 3 });
      const j = assertWriteOk(r, `建立收藏夾「${name}」`, false);
      const id = (j && j.data && (j.data.uuid || j.data.id)) || (j && (j.uuid || j.id)) || '';
      if (!id) throw new Error(`建立收藏夾「${name}」未取得 uuid`);
      return { id };
    },
    async updateCollection(cid, name, description) {
      await sleep(200);
      const r = await requestWithRetry(sess, 'PUT', E.col(cid), { name, description: description || '' }, { retries: 3 });
      assertWriteOk(r, `更新收藏夾「${name}」`, true);
    },
    async deleteCollection(cid) {
      await sleep(200);
      const r = await requestWithRetry(sess, 'DELETE', E.col(cid), null, { retries: 3 });
      assertWriteOk(r, `刪除收藏夾 ${cid}`, true);
    },
    async modifyCollectionChannels(cid, optType, channels) {
      await sleep(220);
      const payload = {
        opt_type: optType,
        channels: channels.map((ch) => ({ uuid: ch.uuid, item_type: ch.item_type })),
      };
      const r = await requestWithRetry(sess, 'POST', E.colChannels(cid), payload, { retries: 3 });
      assertWriteOk(r, `調整收藏夾頻道（opt=${optType}）`, true);
    },
    async reorderCollections(uuids) {
      await sleep(200);
      const r = await requestWithRetry(sess, 'POST', E.colOrder, { uuids }, { retries: 3 });
      assertWriteOk(r, '收藏夾排序', true);
    },
    async reorderChannels(cid, uuids) {
      await sleep(200);
      const r = await requestWithRetry(sess, 'POST', E.chOrder, { collection_id: cid, uuids }, { retries: 3, acceptEmpty: true });
      assertWriteOk(r, `夾內頻道排序 (${cid})`, true);
    },
    async subscribeChannel(uuid, itemType, subscribe = true) {
      await sleep(200);
      const r = await requestWithRetry(sess, 'POST', E.subToggle(uuid, subscribe, itemType), null, { retries: 3, acceptEmpty: true });
      assertWriteOk(r, `頻道訂閱調整 (${uuid})`, true);
    },
    log,
  };
}

function toMarkdown(docOrLang, maybeTree, accountMasked, opts) {
  if (docOrLang && typeof docOrLang === 'object' && Array.isArray(docOrLang.collections)) {
    const mdOpts = (maybeTree && typeof maybeTree === 'object' && !Array.isArray(maybeTree)) ? maybeTree : opts;
    return P.toMarkdown(docOrLang, mdOpts);
  }
  const prod = Products.resolveProduct(docOrLang) || Products.PRODUCTS.en;
  const doc = P.buildDocument({
    lang: prod.id,
    label: prod.label,
    account: accountMasked || '',
    collections: (maybeTree || []).map((t) => ({
      name: t.collection || t.name || '',
      description: t.desc || t.description || '',
      channels: (t.channels || []).map((c, idx) => ({
        uuid: c.uuid || `legacy-${idx}`,
        item_type: P.parseItemType(c.item_type) || 1,
        title: c.title || c.name || '',
        excerpt: c.excerpt || c.desc || '',
        tags: c.tags || [],
      })),
    })),
  });
  return P.toMarkdown(doc, opts);
}

function maskAccount(a) {
  if (!a) return '';
  if (a.length <= 3) return a[0] + '**';
  return a.slice(0, 2) + '***' + a.slice(-2);
}

module.exports = {
  E,
  PORTALS,
  UNITS,
  sleep,
  unit,
  ua,
  hdrs,
  call,
  jparse,
  digKey,
  tunes,
  login,
  tune,
  openSession,
  requestWithRetry,
  getCollectionDetail,
  getChannelGroup,
  getUploadedChannels,
  probeProduct,
  exportTree,
  createAdapter,
  toMarkdown,
  maskAccount,
  accountKey,
  toIntOrNull,
  assertWriteOk,
  loadTokenCache,
  saveTokenCache,
  Products,
};
