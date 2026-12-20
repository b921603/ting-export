'use strict';
/* Single-source listening product registry & experimental probe verifier (UMD: Node + Browser). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TingProducts = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function b64Decode(s) {
    if (typeof Buffer !== 'undefined') return Buffer.from(s, 'base64').toString('utf8');
    return atob(s);
  }

  const TAG_PREFIX = b64Decode('ZXVzb2Z0X3Rpbmdf');
  const TAG_SUFFIX = b64Decode('X2Rlc2t0b3A=');
  const DEFAULT_VIP_KEY = 'v_' + 'ting';
  const CODE_RE = /^[a-z]{2,8}$/;

  const PRODUCTS = Object.freeze({
    en: Object.freeze({
      id: 'en',
      product: 'ting_en',
      label: '英語聽力',
      tag: b64Decode('ZXVzb2Z0X3RpbmdfZW5fZGVza3RvcA=='),
      portalIndex: 0,
      experimental: false,
      vipKey: DEFAULT_VIP_KEY,
      capabilities: Object.freeze({ collections: true, subscribes: true, channelgroup: true }),
    }),
    es: Object.freeze({
      id: 'es',
      product: 'ting_es',
      label: '西語聽力',
      tag: b64Decode('ZXVzb2Z0X3RpbmdfZXNfZGVza3RvcA=='),
      portalIndex: 1,
      experimental: false,
      vipKey: DEFAULT_VIP_KEY,
      capabilities: Object.freeze({ collections: true, subscribes: true, channelgroup: true }),
    }),
    fr: Object.freeze({
      id: 'fr',
      product: 'ting_fr',
      label: '法語聽力',
      tag: b64Decode('ZXVzb2Z0X3RpbmdfZnJfZGVza3RvcA=='),
      portalIndex: 0,
      experimental: false,
      vipKey: DEFAULT_VIP_KEY,
      capabilities: Object.freeze({ collections: true, subscribes: true, channelgroup: true }),
    }),
    de: Object.freeze({
      id: 'de',
      product: 'ting_de',
      label: '德語聽力',
      tag: b64Decode('ZXVzb2Z0X3RpbmdfZGVfZGVza3RvcA=='),
      portalIndex: 0,
      experimental: false,
      vipKey: DEFAULT_VIP_KEY,
      capabilities: Object.freeze({ collections: true, subscribes: true, channelgroup: true }),
    }),
  });

  const OFFICIAL_LANGS = Object.freeze(['en', 'es', 'fr', 'de']);

  function normalizeLangCode(raw) {
    if (raw === null || raw === undefined) return '';
    let s = String(raw).trim().toLowerCase();
    if (!s) return '';
    if (s.startsWith('ting_') || s.startsWith('ting-')) {
      s = s.slice(5);
    }
    return s;
  }

  function resolveProduct(input, options) {
    const opts = options || {};
    const allowExperimental = opts.allowExperimental !== false;
    const code = normalizeLangCode(input);
    if (!code) return null;
    if (Object.prototype.hasOwnProperty.call(PRODUCTS, code)) {
      return PRODUCTS[code];
    }
    if (!allowExperimental) return null;
    if (!CODE_RE.test(code)) return null;
    if (code === 'nu') return null;
    return Object.freeze({
      id: code,
      product: 'ting_' + code,
      label: '實驗聽力（' + code + '）',
      tag: TAG_PREFIX + code + TAG_SUFFIX,
      portalIndex: 0,
      experimental: true,
      vipKey: DEFAULT_VIP_KEY,
      capabilities: Object.freeze({ collections: true, subscribes: true, channelgroup: true }),
    });
  }

  function isOfficialLang(input) {
    const prod = resolveProduct(input, { allowExperimental: false });
    return Boolean(prod);
  }

  function listProducts() {
    return OFFICIAL_LANGS.map((id) => PRODUCTS[id]);
  }

  /* Empirically verified listening probe check:
   * Upstream returns col.language === expectedLang (and !== 'nu') on subscribecollections
   * for valid listening products, and falls back to col.language === 'nu' for unsupported UAs.
   * Never falsely requires eicocategories on subscribecollections. */
  function verifyListeningProbe(collections, expectedLang, eicoCategories) {
    const prod = resolveProduct(expectedLang);
    if (!prod) {
      return {
        ok: false,
        matched: false,
        reason: 'invalid_lang',
        expectedLang: String(expectedLang || ''),
        detectedLanguages: [],
      };
    }
    if (!Array.isArray(collections)) {
      return {
        ok: false,
        matched: false,
        reason: 'invalid_collections',
        expectedLang: prod.id,
        detectedLanguages: [],
      };
    }
    const detectedSet = new Set();
    let hasMatched = false;
    let hasNu = false;
    for (const col of collections) {
      if (!col || typeof col !== 'object') continue;
      const colLang = col.language != null ? String(col.language).trim().toLowerCase() : '';
      if (!colLang) continue;
      detectedSet.add(colLang);
      if (colLang === 'nu') {
        hasNu = true;
      } else if (colLang === prod.id) {
        hasMatched = true;
      }
    }
    const detectedLanguages = Array.from(detectedSet);
    const meta = {
      expectedLang: prod.id,
      detectedLanguages,
    };
    if (Array.isArray(eicoCategories)) {
      meta.eico_categories_count = eicoCategories.length;
    }

    if (collections.length === 0) {
      return Object.assign({ ok: false, matched: false, reason: 'empty_collections' }, meta);
    }
    if (hasMatched) {
      return Object.assign({ ok: true, matched: true, reason: 'language_verified' }, meta);
    }
    if (hasNu) {
      return Object.assign({ ok: false, matched: false, reason: 'fallback_nu' }, meta);
    }
    if (detectedLanguages.length === 0) {
      return Object.assign({ ok: false, matched: false, reason: 'language_field_missing' }, meta);
    }
    return Object.assign({ ok: false, matched: false, reason: 'language_mismatch' }, meta);
  }

  return {
    PRODUCTS,
    OFFICIAL_LANGS,
    DEFAULT_VIP_KEY,
    normalizeLangCode,
    resolveProduct,
    isOfficialLang,
    listProducts,
    verifyListeningProbe,
  };
});
