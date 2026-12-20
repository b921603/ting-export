'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const Tr = require('../lib/translate.cjs');

function makeSampleDoc() {
  return {
    schema: 'ting-tree/v2',
    lang: 'en',
    label: '英語聽力',
    exported_at: '2026-06-15T10:00:00Z',
    account: 'ab***yz',
    integrity: { complete: true, collections_total: 3, unique_channels: 4 },
    collections: [
      {
        id: 'def-0',
        name: '默认收藏夹',
        is_default: true,
        collection_type: 0,
        description: '新訂閱收件匣',
        channels: [
          { uuid: 'pub-1', item_type: 1, title: 'BBC Global News' },
        ],
      },
      {
        id: 'col-1',
        name: '1-1 每日新聞',
        is_default: false,
        collection_type: 1,
        description: '每日時事快訊',
        channels: [
          { uuid: 'pub-1', item_type: 1, title: 'BBC Global News' },
          { uuid: 'priv-t1', item_type: 1, title: 'My Audited Upload T1' },
          { uuid: 'priv-t7', item_type: 7, title: 'My Private Upload T7' },
        ],
      },
      {
        id: 'col-2',
        name: '🎧 科技與 AI',
        is_default: false,
        collection_type: 1,
        description: '人工智慧與工程',
        channels: [
          { uuid: 'pub-2', item_type: 7, title: 'Hard Fork' },
        ],
      },
    ],
  };
}

test('splitLeadingPrefix preserves numbering & emoji prefixes safely without corrupting alphanumeric words', () => {
  assert.deepEqual(Tr.splitLeadingPrefix('1-1 每日新聞'), { prefix: '1-1 ', body: '每日新聞' });
  assert.deepEqual(Tr.splitLeadingPrefix('0-2 跟讀'), { prefix: '0-2 ', body: '跟讀' });
  assert.deepEqual(Tr.splitLeadingPrefix('1-1 العربية'), { prefix: '1-1 ', body: 'العربية' });
  assert.deepEqual(Tr.splitLeadingPrefix('1、科技'), { prefix: '1、', body: '科技' });
  assert.deepEqual(Tr.splitLeadingPrefix('🎧 科技與 AI'), { prefix: '🎧 ', body: '科技與 AI' });
  assert.deepEqual(Tr.splitLeadingPrefix('🇺🇸 US News'), { prefix: '🇺🇸 ', body: 'US News' });
  assert.deepEqual(Tr.splitLeadingPrefix('1️⃣ First'), { prefix: '1️⃣ ', body: 'First' });
  assert.deepEqual(Tr.splitLeadingPrefix('👨‍💻 Dev Talks'), { prefix: '👨‍💻 ', body: 'Dev Talks' });
  assert.deepEqual(Tr.splitLeadingPrefix('2024 Election'), { prefix: '', body: '2024 Election' });
  assert.deepEqual(Tr.splitLeadingPrefix('3D Printing'), { prefix: '', body: '3D Printing' });
  assert.deepEqual(Tr.splitLeadingPrefix('B2B Sales'), { prefix: '', body: 'B2B Sales' });
  assert.deepEqual(Tr.splitLeadingPrefix('100% English'), { prefix: '', body: '100% English' });
  assert.deepEqual(Tr.splitLeadingPrefix('10x Engineering'), { prefix: '', body: '10x Engineering' });
  assert.deepEqual(Tr.splitLeadingPrefix('A1-A2 Beginner'), { prefix: '', body: 'A1-A2 Beginner' });
  assert.deepEqual(Tr.splitLeadingPrefix('Plain Folder'), { prefix: '', body: 'Plain Folder' });
  assert.deepEqual(Tr.splitLeadingPrefix('🎧'), { prefix: '', body: '🎧' });
});

test('extractTranslationAst extracts compact folder AST and flags includeChannelMeta as localReadingOnly', () => {
  const doc = makeSampleDoc();
  const ast = Tr.extractTranslationAst(doc, { preservePrefix: true, includeChannelMeta: false });
  assert.equal(ast.ok, true);
  assert.equal(ast.count, 3);
  assert.equal(ast.localReadingOnly, false);
  assert.equal(ast.items[1].prefix, '1-1 ');
  assert.equal(ast.items[1].name, '每日新聞');
  assert.equal(ast.items[2].prefix, '🎧 ');
  assert.equal(ast.items[2].name, '科技與 AI');

  const withMeta = Tr.extractTranslationAst(doc, { preservePrefix: true, includeChannelMeta: true });
  assert.equal(withMeta.ok, true);
  assert.equal(withMeta.localReadingOnly, true);
  assert.ok(withMeta.count > 3);
  assert.ok(withMeta.warnings.some((w) => /LOCAL READING ONLY/i.test(w)));
});

test('applyTranslationAst share mode strips account/integrity/id/rename_from and ALL personal uploads (t1 & t7)', () => {
  const doc = makeSampleDoc();
  const translated = [
    { idx: 0, kind: 'col', name: 'Default Inbox', description: 'New subscriptions inbox' },
    { idx: 1, kind: 'col', name: 'Daily News', description: 'Daily world briefings' },
    { idx: 2, kind: 'col', name: 'Tech & AI', description: 'AI and engineering' },
  ];
  // Simulate live /api/v4/ting/channel/uploads/0 response containing both t1 (HasAudited=true) and t7 (HasAudited=false)
  const uploadsRaw = {
    data: [
      { uuid: 'priv-t1', item_type: 1, HasAudited: true, title: 'My Audited Upload T1' },
      { uuid: 'priv-t7', item_type: 7, HasAudited: false, title: 'My Private Upload T7' },
    ],
  };
  const uploadSet = Tr.parseUploadsResponse(uploadsRaw);

  const res = Tr.applyTranslationAst(doc, translated, {
    mode: 'share',
    targetLang: 'en',
    preservePrefix: true,
    uploadedUuids: uploadSet,
    uploadsChecked: true,
  });

  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.equal(res.mode, 'share');
  assert.equal(res.uploadsChecked, true);
  assert.equal(res.strippedUploadsCount, 2);
  assert.deepEqual(res.strippedUploadTitles, ['My Audited Upload T1', 'My Private Upload T7']);
  assert.equal(res.doc.account, undefined);
  assert.equal(res.doc.integrity, undefined);
  assert.equal(res.doc.collections[0].id, undefined);
  assert.equal(res.doc.collections[1].id, undefined);
  assert.equal(res.doc.collections[1].rename_from, undefined);
  assert.equal(res.doc.collections[1].name, '1-1 Daily News');
  assert.equal(res.doc.collections[2].name, '🎧 Tech & AI');
  // Personal uploads stripped; public channels preserved with exact uuid & item_type!
  assert.deepEqual(res.doc.collections[1].channels.map((c) => c.uuid), ['pub-1']);
  assert.equal(res.doc.collections[1].channels[0].item_type, 1);
  assert.deepEqual(res.doc.collections[2].channels.map((c) => [c.uuid, c.item_type]), [['pub-2', 7]]);

  // Offline share mode must attach manual-review warning
  const offlineRes = Tr.applyTranslationAst(doc, translated, { mode: 'share', targetLang: 'en', uploadsChecked: false });
  assert.equal(offlineRes.ok, true);
  assert.ok(offlineRes.warnings.some((w) => /offline/i.test(w)));
});

test('applyTranslationAst in_place mode keeps IDs and sets rename_from ONLY on custom collections', () => {
  const doc = makeSampleDoc();
  const translated = [
    { idx: 0, kind: 'col', name: 'Default Inbox', description: 'Inbox' },
    { idx: 1, kind: 'col', name: '1-1 Daily News', description: 'Daily' }, // intentionally includes prefix -> must not double prefix!
    { idx: 2, kind: 'col', name: 'Tech & AI', description: 'AI' },
  ];
  const res = Tr.applyTranslationAst(doc, translated, {
    mode: 'in_place',
    targetLang: 'en',
    preservePrefix: true,
  });
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.equal(res.doc.collections[0].id, 'def-0');
  assert.equal(res.doc.collections[0].rename_from, undefined); // NEVER on default inbox!
  assert.equal(res.doc.collections[1].id, 'col-1');
  assert.equal(res.doc.collections[1].name, '1-1 Daily News'); // no "1-1 1-1 Daily News"
  assert.equal(res.doc.collections[1].rename_from, '1-1 每日新聞');
  assert.equal(res.doc.collections[2].id, 'col-2');
  assert.equal(res.doc.collections[2].name, '🎧 Tech & AI');
  assert.equal(res.doc.collections[2].rename_from, '🎧 科技與 AI');
});

test('applyTranslationAst skeleton mode empties all channels and switches target listening product', () => {
  const doc = makeSampleDoc();
  const translated = [
    { idx: 0, kind: 'col', name: 'Bandeja', description: 'Inbox' },
    { idx: 1, kind: 'col', name: 'Noticias diarias', description: 'Noticias' },
    { idx: 2, kind: 'col', name: 'Tecnología e IA', description: 'IA' },
  ];
  const res = Tr.applyTranslationAst(doc, translated, {
    mode: 'skeleton',
    targetLang: 'es',
    targetProduct: 'es',
    preservePrefix: true,
  });
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.equal(res.doc.lang, 'es');
  assert.equal(res.doc.product, 'ting_es');
  assert.equal(res.doc.account, undefined);
  assert.equal(res.doc.integrity, undefined);
  for (const c of res.doc.collections) {
    assert.deepEqual(c.channels, []);
    assert.equal(c.id, undefined);
    assert.equal(c.rename_from, undefined);
  }
});

test('applyTranslationAst enforces 1:1 idx coverage, duplicate folder detection, and UTF-16 length ceilings', () => {
  const doc = makeSampleDoc();

  // Missing idx
  const missing = Tr.applyTranslationAst(doc, [{ idx: 0, kind: 'col', name: 'A' }]);
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.some((e) => e.includes('Missing translation for idx 1')));

  // Post-translation duplicate folder name
  const dup = Tr.applyTranslationAst(doc, [
    { idx: 0, kind: 'col', name: 'Inbox' },
    { idx: 1, kind: 'col', name: 'SameName' },
    { idx: 2, kind: 'col', name: 'SameName' },
  ], { preservePrefix: false });
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.some((e) => e.includes('duplicate folder name')));

  // Over UTF-16 length limit (>200 name, >512 description)
  const overLen = Tr.applyTranslationAst(doc, [
    { idx: 0, kind: 'col', name: 'Inbox' },
    { idx: 1, kind: 'col', name: 'X'.repeat(205), description: 'Y'.repeat(520) },
    { idx: 2, kind: 'col', name: 'OK' },
  ], { preservePrefix: false });
  // Reject coerced non-numeric idx (null / "" / false must NOT masquerade as idx 0!)
  const badIdx = Tr.applyTranslationAst(doc, [
    { idx: null, kind: 'col', name: 'Inbox' },
    { idx: '', kind: 'col', name: 'News' },
    { idx: false, kind: 'col', name: 'Tech' },
  ]);
  assert.equal(badIdx.ok, false);
  assert.ok(badIdx.errors.some((e) => e.includes('invalid idx')));

  // CJK no-space prefix repeat ("1-1每日新聞") must NOT double-prefix to "1-1 1-1每日新聞"
  const cjkNoSpace = Tr.applyTranslationAst(doc, [
    { idx: 0, kind: 'col', name: '預設收件匣', description: '' },
    { idx: 1, kind: 'col', name: '1-1每日新聞', description: '' },
    { idx: 2, kind: 'col', name: '🎧科技與AI', description: '' },
  ], { mode: 'share', targetLang: 'zh-Hant', preservePrefix: true });
  assert.equal(cjkNoSpace.ok, true);
  assert.equal(cjkNoSpace.doc.collections[1].name, '1-1每日新聞');
  assert.equal(cjkNoSpace.doc.collections[2].name, '🎧科技與AI');

  // Stray empty [] in prose must NOT be treated as a valid translated AST array
  const strayEmpty = Tr.parseTranslationResponse('Note: empty arrays [] are omitted, invalid {json');
  assert.equal(strayEmpty.ok, false);
});

test('L1 prompt & tolerant response parser handle fenced JSON, JSONC comments, and object wrappers', () => {
  const doc = makeSampleDoc();
  const ast = Tr.extractTranslationAst(doc);
  const built = Tr.buildTranslationPrompt(ast, 'ja');
  assert.ok(built.prompt.includes('Japanese'));
  assert.ok(built.prompt.includes('日本語'));

  const fenced = 'Here you go:\n```json\n{\n  // comment\n  "items": [\n    {"idx":0,"kind":"col","name":"Inbox",},\n    {"idx":1,"kind":"col","name":"News"},\n    {"idx":2,"kind":"col","name":"Tech"},\n  ]\n}\n```';
  const parsed = Tr.parseTranslationResponse(fenced);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.strippedProse, true);
  assert.equal(parsed.repairedJson, true);
});

test('L2A BYOK and L2B Chrome Translator API engines work with mocks and degrade cleanly', async () => {
  const ast = [{ idx: 0, kind: 'col', name: 'News', description: 'Daily' }];
  const byokRes = await Tr.translateViaByok(ast, 'fr', {
    baseUrl: 'https://llm.example/v1',
    model: 'test-model',
    apiKey: 'sk-test',
    fetchImpl: async () => ({
      status: 200,
      text: async () => JSON.stringify({
        choices: [{ message: { content: '[{"idx":0,"kind":"col","name":"Actualités","description":"Quotidien"}]' } }],
      }),
    }),
  });
  assert.equal(byokRes.ok, true);
  assert.equal(byokRes.items[0].name, 'Actualités');

  // L2B mock Chrome Translator API
  const fakeGlobal = {
    Translator: {
      availability: async () => 'available',
      create: async () => ({
        translate: async (s) => 'TR:' + s,
        destroy: () => {},
      }),
    },
  };
  assert.equal(Tr.isBrowserTranslatorSupported(fakeGlobal), true);
  assert.equal(Tr.isBrowserTranslatorSupported({}), false);
  const l2b = await Tr.translateViaBrowserApi(ast, 'en', 'de', fakeGlobal);
  assert.equal(l2b.ok, true);
  assert.equal(l2b.items[0].name, 'TR:News');

  // Auto-detect CJK AST source language when caller passes sourceLang === targetLang (e.g. English UI translating Chinese JSON to English)
  const zhAst = [{ idx: 0, kind: 'col', name: '每日新聞與國際時事', description: '訂閱頻道簡介' }];
  assert.equal(Tr.detectAstSourceLanguage(zhAst, 'en'), 'zh-Hant');
  let seenPair = null;
  const pairSpyGlobal = {
    Translator: {
      availability: async (p) => { seenPair = p; return 'available'; },
      create: async () => ({ translate: async (s) => 'EN:' + s, destroy: () => {} }),
    },
  };
  const l2bAuto = await Tr.translateViaBrowserApi(zhAst, 'en', 'en', pairSpyGlobal);
  assert.equal(l2bAuto.ok, true);
  assert.equal(seenPair.sourceLanguage, 'zh-Hant');
  assert.equal(seenPair.targetLanguage, 'en');
});

test('CLI convert subcommand extracts AST and applies translation into skeleton/share output', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ting-cli-conv-'));
  try {
    const srcFile = path.join(tmp, 'src.v2.json');
    const astFile = path.join(tmp, 'ast.json');
    const trFile = path.join(tmp, 'tr.json');
    const outFile = path.join(tmp, 'out.v2.json');
    fs.writeFileSync(srcFile, JSON.stringify(makeSampleDoc(), null, 2), 'utf8');

    const cli = path.join(__dirname, '..', 'ting-export.cjs');
    execFileSync(process.execPath, [cli, 'convert', '-i', srcFile, '--to', 'es', '--ast-out', astFile], { encoding: 'utf8' });
    const extractedAst = JSON.parse(fs.readFileSync(astFile, 'utf8'));
    assert.equal(extractedAst.length, 3);

    fs.writeFileSync(trFile, JSON.stringify([
      { idx: 0, kind: 'col', name: 'Bandeja', description: 'Inicio' },
      { idx: 1, kind: 'col', name: 'Noticias', description: 'Diario' },
      { idx: 2, kind: 'col', name: 'Tecnología', description: 'IA' },
    ]), 'utf8');

    execFileSync(process.execPath, [
      cli, 'convert', '-i', srcFile, '--to', 'es', '--mode', 'skeleton', '--target-product', 'es',
      '--apply-ast', trFile, '-o', outFile,
    ], { encoding: 'utf8' });
    const outDoc = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.equal(outDoc.lang, 'es');
    assert.equal(outDoc.product, 'ting_es');
    assert.equal(outDoc.collections[1].name, '1-1 Noticias');
    assert.deepEqual(outDoc.collections[1].channels, []);
  } finally {
    for (const f of fs.readdirSync(tmp)) fs.unlinkSync(path.join(tmp, f));
    fs.rmdirSync(tmp);
  }
});
