'use strict';
/* Global i18n runtime: 6 embedded core locales + 243 lazy-loaded locales (memory cache only, zero localStorage).
 * UMD: Node + Browser (TingI18n). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const fs = require('fs');
    const path = require('path');
    const Langs = require('./languages.cjs');
    const core = {};
    const codes = ['en', 'zh-Hant', 'zh-Hans', 'es', 'fr', 'de'];
    for (const code of codes) {
      const p = path.join(__dirname, '..', 'locales', code + '.json');
      if (fs.existsSync(p)) {
        core[code] = JSON.parse(fs.readFileSync(p, 'utf8'));
      }
    }
    module.exports = factory(Langs, core);
  } else {
    root.TingI18n = factory(root.TingLanguages, root.__TING_CORE_LOCALES__ || {});
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Langs, initialCore) {
  const CORE_LOCALE_CODES = Object.freeze(['en', 'zh-Hant', 'zh-Hans', 'es', 'fr', 'de']);
  const BCP47_FILE_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

  const CORE_LOCALES = Object.create(null);
  const _cache = Object.create(null);
  const _misses = new Set();

  for (const code of CORE_LOCALE_CODES) {
    if (initialCore && initialCore[code] && typeof initialCore[code] === 'object') {
      CORE_LOCALES[code] = Object.freeze(Object.assign({}, initialCore[code]));
      _cache[code] = CORE_LOCALES[code];
    }
  }
  Object.freeze(CORE_LOCALES);

  function canon(locale) {
    if (!locale) return 'en';
    if (Langs && typeof Langs.canonicalizeLocale === 'function') {
      return Langs.canonicalizeLocale(locale) || 'en';
    }
    return String(locale).trim().replace(/_/g, '-') || 'en';
  }

  function baseOf(code) {
    const idx = code.indexOf('-');
    return idx > 0 ? code.slice(0, idx) : code;
  }

  function getDir(locale) {
    if (Langs && typeof Langs.getLanguageDir === 'function') {
      return Langs.getLanguageDir(locale);
    }
    return 'ltr';
  }

  function registerLocale(locale, dict) {
    const c = canon(locale);
    if (!dict || typeof dict !== 'object' || Array.isArray(dict)) return false;
    const clean = Object.create(null);
    for (const k of Object.keys(dict)) {
      if (typeof dict[k] === 'string') clean[k] = dict[k];
    }
    _cache[c] = Object.freeze(clean);
    for (const mk of Array.from(_misses)) {
      if (mk.endsWith('|' + c)) _misses.delete(mk);
    }
    return true;
  }

  function isLocaleLoaded(locale) {
    const c = canon(locale);
    if (_cache[c]) return true;
    const b = baseOf(c);
    if (b !== c && _cache[b]) return true;
    return false;
  }

  function interpolate(template, params) {
    if (!params || typeof params !== 'object') return template;
    return String(template).replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, function (match, name) {
      if (Object.prototype.hasOwnProperty.call(params, name) && params[name] !== undefined && params[name] !== null) {
        return String(params[name]);
      }
      return match;
    });
  }

  function t(locale, key, params) {
    const k = String(key || '');
    if (!k) return '';
    const c = canon(locale);
    const b = baseOf(c);
    let raw;
    if (_cache[c] && Object.prototype.hasOwnProperty.call(_cache[c], k)) {
      raw = _cache[c][k];
    } else if (b !== c && _cache[b] && Object.prototype.hasOwnProperty.call(_cache[b], k)) {
      raw = _cache[b][k];
    } else if (_cache.en && Object.prototype.hasOwnProperty.call(_cache.en, k)) {
      raw = _cache.en[k];
    } else {
      raw = k;
    }
    return interpolate(raw, params);
  }

  async function loadLocale(locale, baseUrl, fetchImpl) {
    const c = canon(locale);
    const dir = getDir(c);
    if (_cache[c]) {
      return { locale: c, loaded: true, fallback: false, dir, messages: _cache[c] };
    }
    const b = baseOf(c);
    if (b !== c && _cache[b] && !BCP47_FILE_RE.test(c)) {
      return { locale: c, loaded: true, fallback: false, dir, messages: _cache[b] };
    }

    const fetcher = typeof fetchImpl === 'function' ? fetchImpl : (typeof fetch === 'function' ? fetch : null);
    const base = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
    const isFile = typeof location !== 'undefined' && location && location.protocol === 'file:' && !/^https?:\/\//i.test(base);

    if (!fetcher || !base || isFile || !BCP47_FILE_RE.test(c)) {
      return {
        locale: c,
        loaded: Boolean(_cache[b]),
        fallback: !_cache[b],
        dir,
        messages: _cache[b] || _cache.en || null,
      };
    }

    const candidates = b !== c ? [c, b] : [c];
    for (const cand of candidates) {
      if (_cache[cand]) {
        return { locale: c, loaded: true, fallback: false, dir, messages: _cache[cand] };
      }
      const missKey = base + '|' + cand;
      if (_misses.has(missKey) || !BCP47_FILE_RE.test(cand)) continue;
      try {
        const res = await fetcher(base + '/' + encodeURIComponent(cand) + '.json', { method: 'GET' });
        if (res && res.status === 200) {
          const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json());
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            registerLocale(cand, parsed);
            return { locale: c, loaded: true, fallback: false, dir, messages: _cache[cand] };
          }
        }
        if (res && (res.status === 404 || res.status === 410)) {
          _misses.add(missKey);
        }
      } catch (_) {
        // Transient network/parse error: fall back cleanly without permanently poisoning the session cache
      }
    }

    return {
      locale: c,
      loaded: false,
      fallback: true,
      dir,
      messages: _cache[b] || _cache.en || null,
    };
  }

  function formatNumber(n, locale) {
    const num = Number(n);
    if (!Number.isFinite(num)) return String(n == null ? '' : n);
    try {
      return new Intl.NumberFormat(canon(locale)).format(num);
    } catch (_) {
      return String(num);
    }
  }

  function formatDate(iso, locale, opts) {
    const d = iso instanceof Date ? iso : new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso == null ? '' : iso);
    try {
      const fmtOpts = opts || { dateStyle: 'medium', timeStyle: 'short' };
      return new Intl.DateTimeFormat(canon(locale), fmtOpts).format(d);
    } catch (_) {
      return d.toISOString();
    }
  }

  function formatTime(ts, locale) {
    const d = ts instanceof Date ? ts : new Date(ts || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat(canon(locale), {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(d);
    } catch (_) {
      return d.toISOString().slice(11, 19);
    }
  }

  function clearLazyCache() {
    for (const k of Object.keys(_cache)) {
      if (!Object.prototype.hasOwnProperty.call(CORE_LOCALES, k)) delete _cache[k];
    }
    _misses.clear();
  }

  return {
    CORE_LOCALE_CODES,
    CORE_LOCALES,
    BCP47_FILE_RE,
    t,
    loadLocale,
    registerLocale,
    isLocaleLoaded,
    formatNumber,
    formatDate,
    formatTime,
    clearLazyCache,
  };
});
