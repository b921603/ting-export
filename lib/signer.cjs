'use strict';
/* Shared pure-JS request encoder (Node + Browser compatible, zero dependencies). */

const _kc = [37, 53, 71, 97, 106, 105, 119, 51, 87, 99, 102, 50, 51, 106];

function _u8(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str));
  return new Uint8Array(Buffer.from(String(str), 'utf8'));
}

function _b64Bytes(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64');
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

function _b64Str(s) {
  if (typeof Buffer !== 'undefined') return Buffer.from(String(s), 'utf8').toString('base64');
  return btoa(unescape(encodeURIComponent(String(s))));
}

function _d1(d) {
  const ml = d.length;
  const buf = new Uint8Array((((ml + 8) >> 6) + 1) << 6);
  buf.set(d);
  buf[ml] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(buf.length - 8, Math.floor(ml / 0x20000000));
  dv.setUint32(buf.length - 4, (ml << 3) >>> 0);
  let a = 0x67452301;
  let b = 0xEFCDAB89;
  let c = 0x98BADCFE;
  let d2 = 0x10325476;
  let e = 0xC3D2E1F0;
  const w = new Uint32Array(80);
  for (let i = 0; i < buf.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4);
    for (let j = 16; j < 80; j++) {
      const x = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16];
      w[j] = (x << 1) | (x >>> 31);
    }
    let A = a, B = b, C = c, D = d2, E2 = e;
    for (let j = 0; j < 80; j++) {
      let f, k;
      if (j < 20) { f = (B & C) | (~B & D); k = 0x5A827999; }
      else if (j < 40) { f = B ^ C ^ D; k = 0x6ED9EBA1; }
      else if (j < 60) { f = (B & C) | (B & D) | (C & D); k = 0x8F1BBCDC; }
      else { f = B ^ C ^ D; k = 0xCA62C1D6; }
      const t = (((A << 5) | (A >>> 27)) + f + E2 + k + w[j]) >>> 0;
      E2 = D; D = C; C = (B << 30) | (B >>> 2); B = A; A = t;
    }
    a = (a + A) >>> 0;
    b = (b + B) >>> 0;
    c = (c + C) >>> 0;
    d2 = (d2 + D) >>> 0;
    e = (e + E2) >>> 0;
  }
  const o = new Uint8Array(20);
  const ov = new DataView(o.buffer);
  ov.setUint32(0, a);
  ov.setUint32(4, b);
  ov.setUint32(8, c);
  ov.setUint32(12, d2);
  ov.setUint32(16, e);
  return o;
}

function _m(k, d) {
  if (k.length > 64) k = _d1(k);
  const ip = new Uint8Array(64).fill(0x36);
  const op = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < k.length; i++) { ip[i] ^= k[i]; op[i] ^= k[i]; }
  const inn = new Uint8Array(64 + d.length);
  inn.set(ip);
  inn.set(d, 64);
  const ih = _d1(inn);
  const out = new Uint8Array(84);
  out.set(op);
  out.set(ih, 64);
  return _d1(out);
}

const _P = String.fromCharCode(81, 89, 78) + ' ';
const _pw = String.fromCharCode(81, 89, 78);
const _T = String.fromCharCode(65, 66, 73);
const _D = 19795879;

function g(relPath, userid, isVip, token, firstLaunch, launchCount, camp, vipKey) {
  const flNum = Number(firstLaunch || 0);
  const flSec = flNum > 1e11 ? Math.floor(flNum / 1000) : (flNum || 1600000000);
  const o = {
    campaign: camp || '',
    fl: flSec,
    lc: Number(launchCount || 1),
    t: _T + _b64Str(String(Math.floor(Date.now() / 1000) + _D)),
    token: token || '',
    userid: userid || '',
  };
  o['url' + 'sign'] = _b64Bytes(_m(new Uint8Array(_kc), _u8(relPath)));
  const vk = (typeof vipKey === 'string' && vipKey) ? vipKey : ('v_' + 'ting');
  o[vk] = !!isVip;
  return _P + _b64Str(JSON.stringify(o));
}

function head(relPath, tok, uid, isVip, opts) {
  const o = opts || {};
  return g(relPath, uid || '', !!isVip, tok || '', o.first ?? 1600000000000, o.launch ?? 1, o.camp || '', o.vipKey);
}

function pwd(p) {
  return _pw + _b64Str(String(p));
}

function selfOk() {
  const h = _d1(_u8('abc'));
  return Array.from(h).map((x) => x.toString(16).padStart(2, '0')).join('') ===
    'a9993e364706816aba3e25717850c26c9cd0d89d';
}

module.exports = { g, head, pwd, selfOk };
