'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const I18n = require('../lib/i18n.cjs');
const P = require('../lib/protocol.cjs');
const { checkLocales } = require('../scripts/i18n-check.cjs');
const { run: runTranslateCli } = require('../scripts/i18n-translate.cjs');

test('6 core locales are loaded and t() follows canonical -> base -> en -> key fallback chain', () => {
  assert.deepEqual(I18n.CORE_LOCALE_CODES, ['en', 'zh-Hant', 'zh-Hans', 'es', 'fr', 'de']);
  for (const code of I18n.CORE_LOCALE_CODES) {
    assert.ok(I18n.CORE_LOCALES[code], `missing embedded core locale ${code}`);
    assert.ok(I18n.t(code, 'tabs.export') !== 'tabs.export');
  }
  // Regional fallback to base
  assert.equal(I18n.t('es-MX', 'tabs.export'), I18n.t('es', 'tabs.export'));
  assert.equal(I18n.t('fr-CA', 'tabs.export'), I18n.t('fr', 'tabs.export'));
  assert.equal(I18n.t('zh-TW', 'tabs.export'), I18n.t('zh-Hant', 'tabs.export'));
  assert.equal(I18n.t('zh-CN', 'tabs.export'), I18n.t('zh-Hans', 'tabs.export'));
  // Ungenerated locale falls back to en
  assert.equal(I18n.t('ja', 'tabs.export'), I18n.t('en', 'tabs.export'));
  assert.equal(I18n.t('ar', 'tabs.export'), I18n.t('en', 'tabs.export'));
  // Missing key falls back to key string
  assert.equal(I18n.t('en', 'nonexistent.key.xyz'), 'nonexistent.key.xyz');
});

test('t() parameter substitution is $&-safe and preserves special replacement sequences', () => {
  const tricky = '$& $$ $1 $` $\' {{other}}';
  const out = I18n.t('en', 'status.previewFailed', { err: tricky });
  assert.equal(out, 'Preview failed: ' + tricky);
});

test('loadLocale lazy-loads via fetch, caches in memory, and falls back gracefully on 404 / error', async () => {
  I18n.clearLazyCache();
  let calls = 0;
  const mockFetch = async (url) => {
    calls++;
    if (url.endsWith('/ja.json')) {
      return { status: 200, text: async () => JSON.stringify({ 'tabs.export': 'エクスポート' }) };
    }
    return { status: 404, text: async () => 'not found' };
  };

  const ja1 = await I18n.loadLocale('ja', 'https://example.test/locales', mockFetch);
  assert.equal(ja1.loaded, true);
  assert.equal(ja1.fallback, false);
  assert.equal(ja1.dir, 'ltr');
  assert.equal(I18n.t('ja', 'tabs.export'), 'エクスポート');
  // Second call hits memory cache without re-fetching
  const ja2 = await I18n.loadLocale('ja', 'https://example.test/locales', mockFetch);
  assert.equal(ja2.loaded, true);
  assert.equal(calls, 1);

  // 404 RTL locale falls back cleanly while preserving RTL dir!
  const arRes = await I18n.loadLocale('ar', 'https://example.test/locales', mockFetch);
  assert.equal(arRes.loaded, false);
  assert.equal(arRes.fallback, true);
  assert.equal(arRes.dir, 'rtl');
  assert.equal(I18n.t('ar', 'tabs.export'), I18n.t('en', 'tabs.export'));

  // Missing fetch / offline gracefully falls back without throwing
  const koRes = await I18n.loadLocale('ko', '', null);
  assert.equal(koRes.fallback, true);
  assert.equal(koRes.dir, 'ltr');

  // Transient 503 error must NOT permanently poison the cache (next retry succeeds)
  let transientAttempts = 0;
  const transientFetch = async () => {
    transientAttempts++;
    if (transientAttempts === 1) return { status: 503, text: async () => 'unavailable' };
    return { status: 200, text: async () => JSON.stringify({ 'tabs.export': '내보내기' }) };
  };
  const koFail = await I18n.loadLocale('ko', 'https://host-a.test/locales', transientFetch);
  assert.equal(koFail.fallback, true);
  const koOk = await I18n.loadLocale('ko', 'https://host-a.test/locales', transientFetch);
  assert.equal(koOk.loaded, true);
  assert.equal(I18n.t('ko', 'tabs.export'), '내보내기');

  // 404 on host A must NOT poison host B
  const vi404 = await I18n.loadLocale('vi', 'https://host-a.test/locales', async () => ({ status: 404, text: async () => 'nope' }));
  assert.equal(vi404.fallback, true);
  const viHostB = await I18n.loadLocale('vi', 'https://host-b.test/locales', async () => ({
    status: 200, text: async () => JSON.stringify({ 'tabs.export': 'Xuất bản sao lưu' }),
  }));
  assert.equal(viHostB.loaded, true);
  assert.equal(I18n.t('vi', 'tabs.export'), 'Xuất bản sao lưu');

  I18n.clearLazyCache();
});

test('formatNumber, formatDate, and formatTime handle valid and invalid inputs safely', () => {
  assert.ok(I18n.formatNumber(12345, 'en').includes('12'));
  assert.equal(I18n.formatNumber('not-a-num', 'en'), 'not-a-num');
  assert.ok(I18n.formatDate('2026-06-15T10:30:00Z', 'en').length > 4);
  assert.equal(I18n.formatDate('invalid-date', 'en'), 'invalid-date');
  assert.match(I18n.formatTime(Date.now(), 'en'), /\d{2}:\d{2}:\d{2}/);
});

test('toMarkdown(doc, opts) defaults to zh-Hant for backwards compat and localizes when opts.locale is passed', () => {
  const doc = P.buildDocument({
    lang: 'en',
    account: 'ab***yz',
    collections: [
      { id: 'c1', name: '1-1 News', is_default: false, description: 'Daily world news', channels: [{ uuid: 'u1', item_type: 1, title: 'BBC News', tags: ['World', 'Daily'] }] },
    ],
  });
  const mdDefault = P.toMarkdown(doc);
  assert.ok(mdDefault.includes('# 英語聽力 — 訂閱頻道與收藏夾分類樹'));
  assert.ok(mdDefault.includes('## 【1-1 News】（1 頻道）'));
  assert.ok(mdDefault.includes('〔World、Daily〕'));

  const mdEn = P.toMarkdown(doc, { locale: 'en' });
  assert.ok(mdEn.includes('English Listening') && !mdEn.includes('英語聽力'));
  assert.ok(mdEn.includes('Subscription Channels & Collection Tree'));
  assert.ok(mdEn.includes('## [1-1 News] (1 channels)'));
  assert.ok(mdEn.includes('[World, Daily]'));

  const mdEs = P.toMarkdown(doc, { locale: 'es' });
  assert.ok(mdEs.includes('Canales suscritos y árbol de carpetas') && !mdEs.includes('英語聽力'));
  assert.ok(mdEs.includes('## [1-1 News] (1 canales)'));

  const mdFr = P.toMarkdown(doc, { locale: 'fr' });
  assert.ok(mdFr.includes('Chaînes abonnées et arborescence') && !mdFr.includes('英語聽力'));

  const mdDe = P.toMarkdown(doc, { locale: 'de' });
  assert.ok(mdDe.includes('Abonnierte Kanäle & Ordnerstruktur') && !mdDe.includes('英語聽力'));
});

test('i18n-check validates repo locales cleanly and rejects missing keys, placeholder mismatches, XSS, and forbidden strings', () => {
  const repoGate = checkLocales();
  assert.equal(repoGate.ok, true, repoGate.errors.join('\n'));
  assert.equal(repoGate.checked, 6);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ting-i18n-test-'));
  try {
    fs.writeFileSync(path.join(tmp, 'en.json'), JSON.stringify({
      'a.hello': 'Hello {{name}}',
      'a.plain': 'Safe text',
    }), 'utf8');
    fs.writeFileSync(path.join(tmp, 'bad.json'), JSON.stringify({
      'a.hello': 'Hola {{wrong}}',
      'a.plain': '<script>alert(1)</script>',
      'a.extra': 'extra',
    }), 'utf8');
    const badGate = checkLocales(tmp);
    assert.equal(badGate.ok, false);
    assert.ok(badGate.errors.some((e) => e.includes('placeholder mismatch')));
    assert.ok(badGate.errors.some((e) => e.includes('HTML/XSS')));
    assert.ok(badGate.errors.some((e) => e.includes('extra unknown key')));
  } finally {
    for (const f of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, f));
    fs.rmdirSync(tmp);
  }
});

test('i18n-translate --dry-run plans remaining 243 locales without requiring any API key', async () => {
  const res = await runTranslateCli(['--target', 'missing', '--dry-run']);
  assert.equal(res.dryRun, true);
  assert.equal(res.targets, 243);
  assert.ok(res.totalPending > 0);

  const two = await runTranslateCli(['--target', 'ja,ar', '--dry-run']);
  assert.equal(two.dryRun, true);
  assert.equal(two.targets, 2);
});
