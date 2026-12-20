'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Langs = require('../lib/languages.cjs');

test('249-language registry covers full catalog with unique codes and complete metadata', () => {
  assert.ok(Langs.LANGUAGES.length >= 243 && Langs.LANGUAGES.length <= 252, `unexpected count: ${Langs.LANGUAGES.length}`);
  assert.equal(Langs.LANGUAGES.length, 249);
  assert.equal(Object.keys(Langs.BY_CODE).length, Langs.LANGUAGES.length);

  for (const entry of Langs.LANGUAGES) {
    assert.ok(entry.code && typeof entry.code === 'string');
    assert.ok(entry.gtCode && typeof entry.gtCode === 'string');
    assert.ok(entry.en && typeof entry.en === 'string');
    assert.ok(entry.native && typeof entry.native === 'string');
    assert.ok(entry.dir === 'ltr' || entry.dir === 'rtl');
    assert.ok(Array.isArray(entry.aliases));
  }

  // Must include key script/region variants
  for (const code of ['zh-Hans', 'zh-Hant', 'pt', 'pt-PT', 'crh', 'crh-Latn', 'mni-Mtei', 'ms-Arab', 'pa-Arab', 'ber', 'ber-Latn']) {
    assert.ok(Langs.BY_CODE[code], `missing variant: ${code}`);
  }
});

test('RTL_CODES covers all 15+ RTL languages and getLanguageDir resolves accurately', () => {
  assert.ok(Langs.RTL_CODES.size >= 15, `expected >= 15 RTL languages, got ${Langs.RTL_CODES.size}`);
  const requiredRtl = ['ar', 'he', 'fa', 'ur', 'ps', 'ug', 'sd', 'ckb', 'yi', 'dv', 'ms-Arab', 'pa-Arab', 'bal', 'prs', 'ks', 'nqo'];
  for (const code of requiredRtl) {
    assert.ok(Langs.RTL_CODES.has(code), `missing RTL code: ${code}`);
    assert.equal(Langs.getLanguageDir(code), 'rtl', `expected rtl for ${code}`);
  }
  assert.equal(Langs.getLanguageDir('iw'), 'rtl');
  assert.equal(Langs.getLanguageDir('ar-SA'), 'rtl');
  assert.equal(Langs.getLanguageDir('en'), 'ltr');
  assert.equal(Langs.getLanguageDir('zh-Hant'), 'ltr');
  assert.equal(Langs.getLanguageDir('ja'), 'ltr');
});

test('canonicalizeLocale handles legacy codes, Chinese script variants, casing, and underscores', () => {
  assert.equal(Langs.canonicalizeLocale('iw'), 'he');
  assert.equal(Langs.canonicalizeLocale('IW_IL'), 'he');
  assert.equal(Langs.canonicalizeLocale('jw'), 'jv');
  assert.equal(Langs.canonicalizeLocale('zh-CN'), 'zh-Hans');
  assert.equal(Langs.canonicalizeLocale('zh_sg'), 'zh-Hans');
  assert.equal(Langs.canonicalizeLocale('zh'), 'zh-Hans');
  assert.equal(Langs.canonicalizeLocale('zh-TW'), 'zh-Hant');
  assert.equal(Langs.canonicalizeLocale('zh_HK'), 'zh-Hant');
  assert.equal(Langs.canonicalizeLocale('zh-MO'), 'zh-Hant');
  assert.equal(Langs.canonicalizeLocale('fil'), 'tl');
  assert.equal(Langs.canonicalizeLocale('no'), 'nb');
  assert.equal(Langs.canonicalizeLocale('PT_PT'), 'pt-PT');
  assert.equal(Langs.canonicalizeLocale('pt-BR'), 'pt');
  assert.equal(Langs.canonicalizeLocale('mni'), 'mni-Mtei');
  assert.equal(Langs.canonicalizeLocale('crh_latn'), 'crh-Latn');
  assert.equal(Langs.canonicalizeLocale(''), '');
  assert.equal(Langs.canonicalizeLocale(null), '');
});

test('resolveLanguage handles exact, alias, region fallback, and unknown inputs', () => {
  assert.equal(Langs.resolveLanguage('es-MX').code, 'es');
  assert.equal(Langs.resolveLanguage('fr-CA').code, 'fr');
  assert.equal(Langs.resolveLanguage('de-CH').code, 'de');
  assert.equal(Langs.resolveLanguage('ar-EG').code, 'ar');
  assert.equal(Langs.resolveLanguage('iw').code, 'he');
  assert.equal(Langs.resolveLanguage('fa-AF').code, 'prs');
  assert.equal(Langs.resolveLanguage('zz-nonexistent'), null);
});

test('searchLanguages ranks preferred codes, exact codes, native scripts, and English queries', () => {
  const emptyPref = Langs.searchLanguages('', ['zh-Hant', 'en', 'ar']);
  assert.equal(emptyPref.length, 249);
  assert.equal(emptyPref[0].code, 'zh-Hant');
  assert.equal(emptyPref[1].code, 'en');
  assert.equal(emptyPref[2].code, 'ar');

  const jaHits = Langs.searchLanguages('日本語');
  assert.equal(jaHits[0].code, 'ja');

  const arHits = Langs.searchLanguages('العربية');
  assert.equal(arHits[0].code, 'ar');

  const zhHits = Langs.searchLanguages('繁體');
  assert.equal(zhHits[0].code, 'zh-Hant');

  const codeHit = Langs.searchLanguages('pt-PT');
  assert.equal(codeHit[0].code, 'pt-PT');

  const none = Langs.searchLanguages('xyzzy-no-match-999');
  assert.equal(none.length, 0);
});
