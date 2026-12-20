'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Products = require('../lib/products.cjs');
const signer = require('../lib/signer.cjs');

test('resolveProduct supports all 4 official listening languages and ting_* aliases', () => {
  const en = Products.resolveProduct('en');
  const es = Products.resolveProduct('ting_es');
  const fr = Products.resolveProduct('FR');
  const de = Products.resolveProduct('ting-de');

  assert.equal(en.id, 'en');
  assert.equal(en.product, 'ting_en');
  assert.equal(en.portalIndex, 0);
  assert.equal(en.experimental, false);
  assert.equal(en.label, '英語聽力');
  assert.equal(en.capabilities.channelgroup, true);

  assert.equal(es.id, 'es');
  assert.equal(es.product, 'ting_es');
  assert.equal(es.portalIndex, 1);
  assert.equal(es.experimental, false);
  assert.equal(es.label, '西語聽力');

  assert.equal(fr.id, 'fr');
  assert.equal(fr.product, 'ting_fr');
  assert.equal(fr.portalIndex, 0);
  assert.equal(fr.experimental, false);
  assert.equal(fr.label, '法語聽力');
  assert.ok(fr.tag.includes('_ting_fr_desktop'));

  assert.equal(de.id, 'de');
  assert.equal(de.product, 'ting_de');
  assert.equal(de.portalIndex, 0);
  assert.equal(de.experimental, false);
  assert.equal(de.label, '德語聽力');
  assert.ok(de.tag.includes('_ting_de_desktop'));

  assert.deepEqual(Products.OFFICIAL_LANGS, ['en', 'es', 'fr', 'de']);
  assert.equal(Products.isOfficialLang('fr'), true);
  assert.equal(Products.isOfficialLang('de'), true);
  assert.equal(Products.isOfficialLang('ja'), false);
});

test('resolveProduct synthesizes experimental listening descriptors and rejects invalid codes', () => {
  const ja = Products.resolveProduct('ja');
  assert.ok(ja);
  assert.equal(ja.id, 'ja');
  assert.equal(ja.product, 'ting_ja');
  assert.equal(ja.experimental, true);
  assert.equal(ja.portalIndex, 0);
  assert.ok(ja.tag.endsWith('_ting_ja_desktop'));

  const tingKo = Products.resolveProduct('ting_ko');
  assert.equal(tingKo.id, 'ko');
  assert.equal(tingKo.experimental, true);

  assert.equal(Products.resolveProduct('ja', { allowExperimental: false }), null);
  assert.equal(Products.resolveProduct(''), null);
  assert.equal(Products.resolveProduct('a'), null);
  assert.equal(Products.resolveProduct('123'), null);
  assert.equal(Products.resolveProduct('en_us'), null);
  assert.equal(Products.resolveProduct('waytoolong'), null);
  assert.equal(Products.resolveProduct('nu'), null);
});

test('verifyListeningProbe enforces col.language === expectedLang && !== nu without demanding eicocategories', () => {
  // Valid fr response WITHOUT eicocategories (empirical upstream behavior!)
  const okFr = Products.verifyListeningProbe([
    { uuid: 'd0', collection_type: 0, language: 'fr', title: '默认收藏夹' },
  ], 'fr');
  assert.equal(okFr.ok, true);
  assert.equal(okFr.matched, true);
  assert.equal(okFr.reason, 'language_verified');

  // Valid de response with empty eicocategories
  const okDe = Products.verifyListeningProbe([
    { uuid: 'd0', collection_type: 0, language: 'de' },
  ], 'de', []);
  assert.equal(okDe.ok, true);
  assert.equal(okDe.eico_categories_count, 0);

  // Unsupported UA falls back to language: 'nu'
  const nuRes = Products.verifyListeningProbe([
    { uuid: 'd0', collection_type: 0, language: 'nu' },
  ], 'ja');
  assert.equal(nuRes.ok, false);
  assert.equal(nuRes.reason, 'fallback_nu');

  // Wrong language returned
  const mismatch = Products.verifyListeningProbe([
    { uuid: 'd0', collection_type: 0, language: 'en' },
  ], 'ko');
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.reason, 'language_mismatch');

  // Missing language field or empty array
  const missing = Products.verifyListeningProbe([{ uuid: 'd0', collection_type: 0 }], 'fr');
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'language_field_missing');

  const empty = Products.verifyListeningProbe([], 'fr');
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'empty_collections');
});

test('signer supports optional vipKey parameter while defaulting to v_ting', () => {
  const hDefault = signer.head('/api/v5/ting/subscribecollections', 'tok', 'u1', true);
  const pDefault = JSON.parse(Buffer.from(hDefault.slice(4), 'base64').toString('utf8'));
  assert.equal(pDefault['v_' + 'ting'], true);

  const hCustom = signer.head('/api/v5/ting/subscribecollections', 'tok', 'u1', false, { vipKey: 'v_custom' });
  const pCustom = JSON.parse(Buffer.from(hCustom.slice(4), 'base64').toString('utf8'));
  assert.equal(pCustom.v_custom, false);
  assert.equal(pCustom['v_' + 'ting'], undefined);
});
