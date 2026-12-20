'use strict';
/* Strict SSRF-safe target validator & CORS header builder for all Node relays. */

const B = (s) => Buffer.from(s, 'base64').toString('utf8');

const DEFAULT_HOST = B('YXBpLmZyZGljLmNvbQ==');
const ALT_HOST = B('YXBpLmVzZGljdC5jbg==');
const ALLOWED_HOSTS = new Set([DEFAULT_HOST, ALT_HOST]);
const ALLOWED_METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']);

const HDR_AUTH = B('QXV0aG9yaXphdGlvbg==');
const HDR_TZ = B('RXVkaWNUaW1lem9uZQ==');
const HDR_UA = B('RXVkaWNVc2VyQWdlbnQ=');
const ALLOW_HEADERS_STR = ['Content-Type', HDR_AUTH, HDR_TZ, HDR_UA].join(', ');
const ALLOW_METHODS_STR = 'GET, POST, PUT, DELETE, OPTIONS';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': ALLOW_METHODS_STR,
    'Access-Control-Allow-Headers': ALLOW_HEADERS_STR,
    'Access-Control-Max-Age': '86400',
  };
}

function validateRelayTarget(rawQuery) {
  if (typeof rawQuery !== 'string' || !rawQuery.trim()) return null;
  let candidate = rawQuery.trim();
  // Only decode if the caller percent-encoded the full target URL (e.g. https%3A%2F%2F... or https:%2F%2F...)
  if (/^https%3a%2f%2f/i.test(candidate) || /^https:%2f%2f/i.test(candidate) || /^%2f/i.test(candidate)) {
    try {
      candidate = decodeURIComponent(candidate);
    } catch (_) {
      return null;
    }
  }
  if (/[\r\n\t\\]/.test(candidate)) return null;
  if (candidate.startsWith('/')) {
    if (candidate.startsWith('//')) return null;
    candidate = 'https://' + DEFAULT_HOST + candidate;
  }
  let u;
  try {
    u = new URL(candidate);
  } catch (_) {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  if (u.port) return null;
  const host = u.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return null;
  if (!u.pathname.startsWith('/api/')) return null;
  if (/(^|\/)\.\.(\/|$)|%2e/i.test(u.pathname)) return null;
  // Reconstruct canonical URL so no ambiguity remains
  return `https://${host}${u.pathname}${u.search}`;
}

function pickForwardHeaders(srcHeaders, hasBody) {
  const fwd = {};
  const tzKey = HDR_TZ.toLowerCase();
  const uaKey = HDR_UA.toLowerCase();
  if (srcHeaders['authorization']) fwd[HDR_AUTH] = String(srcHeaders['authorization']);
  fwd[HDR_TZ] = srcHeaders[tzKey] ? String(srcHeaders[tzKey]) : '8';
  if (srcHeaders[uaKey]) fwd[HDR_UA] = String(srcHeaders[uaKey]);
  if (hasBody) fwd['Content-Type'] = String(srcHeaders['content-type'] || 'application/json');
  return fwd;
}

module.exports = {
  DEFAULT_HOST,
  ALT_HOST,
  ALLOWED_HOSTS,
  ALLOWED_METHODS,
  HDR_AUTH,
  HDR_TZ,
  HDR_UA,
  ALLOW_HEADERS_STR,
  ALLOW_METHODS_STR,
  corsHeaders,
  validateRelayTarget,
  pickForwardHeaders,
};
