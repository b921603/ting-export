'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/protocol.cjs');
const AI = require('../lib/ai-helper.cjs');
const R = require('../lib/reconcile.cjs');

const LIVE_DOC = P.buildDocument({
  lang: 'en',
  collections: [
    {
      id: 'def-0', name: '默认收藏夹', is_default: true, collection_type: 0, description: '',
      channels: [
        { uuid: 'u-inbox', item_type: 1, title: 'Inbox Show', excerpt: 'Short inbox description', tags: ['News'] },
      ],
    },
    {
      id: 'c-1', name: 'Old Tech', is_default: false, collection_type: 1, description: 'Tech podcasts',
      channels: [
        {
          uuid: 'u-lex',
          item_type: 7,
          title: 'Lex Fridman Podcast',
          excerpt: 'A'.repeat(200) + ' $& $1 tail',
          tags: ['AI', 'Philosophy', 'Science'],
          user_id: 'SECRET_PII',
        },
        {
          uuid: 'u-hub',
          item_type: 7,
          title: 'Huberman Lab',
          excerpt: 'Neuroscience and performance protocols.',
        },
      ],
    },
  ],
  flatSubscribes: [
    { uuid: 'u-inbox', item_type: 1, title: 'Inbox Show' },
    { uuid: 'u-lex', item_type: 7, title: 'Lex Fridman Podcast' },
    { uuid: 'u-hub', item_type: 7, title: 'Huberman Lab' },
  ],
});

test('buildCompactPayload deduplicates channels, truncates excerpts, strips PII, tracks collections', () => {
  const multiDoc = P.buildDocument({
    lang: 'en',
    collections: [
      { id: 'c1', name: 'Col A', channels: [{ uuid: 'u1', item_type: 7, title: 'Show 1', excerpt: 'X'.repeat(160), tags: ['T1'], nick_name: 'LEAK' }] },
      { id: 'c2', name: 'Col B', channels: [{ uuid: 'u1', item_type: 7, title: 'Show 1', excerpt: 'X'.repeat(160) }] },
    ],
    flatSubscribes: [{ uuid: 'u1', item_type: 7, title: 'Show 1' }],
  });
  const compact = AI.buildCompactPayload(multiDoc, { maxExcerptLen: 40 });
  assert.equal(compact.unique_channels, 1);
  assert.equal(compact.channels.length, 1);
  assert.deepEqual(compact.channels[0].in, ['Col A', 'Col B']);
  assert.ok(compact.channels[0].excerpt.length <= 40);
  assert.ok(compact.channels[0].excerpt.endsWith('…'));
  assert.equal(JSON.stringify(compact).includes('LEAK'), false);
});

test('buildOrganizerPrompt default template highlights multi-collection & safely substitutes {{CHANNELS}} even with $& in excerpts', () => {
  const res = AI.buildOrganizerPrompt(LIVE_DOC);
  assert.equal(res.appendedChannels, false);
  assert.equal(res.channelCount, 3);
  assert.ok(res.prompt.includes('一頻多夾'));
  assert.ok(res.prompt.includes('u-lex'));
  assert.ok(res.prompt.includes('u-inbox'));
  assert.equal(res.prompt.includes('{{CHANNELS}}'), false);
  // Ensure $& did not duplicate placeholder text
  assert.equal(res.prompt.includes('{{CHANNELS}}'), false);
});

test('buildOrganizerPrompt custom template with and without {{CHANNELS}} placeholder', () => {
  const withPh = AI.buildOrganizerPrompt(LIVE_DOC, 'CUSTOM_HEAD\n{{CHANNELS}}\nCUSTOM_TAIL');
  assert.equal(withPh.appendedChannels, false);
  assert.ok(withPh.prompt.startsWith('CUSTOM_HEAD\n{'));
  assert.ok(withPh.prompt.endsWith('\nCUSTOM_TAIL'));

  const withoutPh = AI.buildOrganizerPrompt(LIVE_DOC, 'My custom rules without placeholder.');
  assert.equal(withoutPh.appendedChannels, true);
  assert.ok(withoutPh.prompt.startsWith('My custom rules without placeholder.'));
  assert.ok(withoutPh.prompt.includes('"u-lex"'));
});

test('extractJsonText strips Markdown fences, surrounding AI prose, multiple code blocks, and UTF-8 BOM', () => {
  const aiReply = [
    '好的！我幫你整理了一份支援一頻多夾的新架構：',
    '',
    '範例片段：',
    '```json',
    '{"tip": "just a small snippet"}',
    '```',
    '',
    '完整結果如下：',
    '```json',
    JSON.stringify({
      schema: 'ting-tree/v2',
      lang: 'en',
      collections: [
        { name: 'AI & Tech', channels: ['u-lex'] },
      ],
    }, null, 2),
    '```',
    '',
    '希望這份分類對你有幫助！',
  ].join('\n');

  const ex = AI.extractJsonText('\uFEFF' + aiReply);
  assert.equal(ex.ok, true);
  assert.equal(ex.strippedProse, true);
  assert.equal(Array.isArray(ex.data.collections), true);
  assert.equal(ex.data.collections[0].name, 'AI & Tech');

  // Unfenced prose with nested braces inside JSON string values
  const unfenced = 'Here is your JSON:\n{"schema":"ting-tree/v2","collections":[{"name":"A {x}","channels":["u-lex"]}]}\nDone!';
  const ex2 = AI.extractJsonText(unfenced);
  assert.equal(ex2.ok, true);
  assert.equal(ex2.strippedProse, true);
  assert.equal(ex2.data.collections[0].name, 'A {x}');
});

test('hydrateDesiredDocument hydrates string UUIDs & minimal objects from liveDoc, preserves multi-collection & defaults omitted Inbox', () => {
  const aiMarkdown = [
    '整理完畢！以下把 Lex 同時放進 2 個收藏夾（一頻多夾）：',
    '```json',
    JSON.stringify({
      collections: [
        { name: '1-1 AI & Philosophy', rename_from: 'Old Tech', channels: ['u-lex', { uuid: 'u-inbox' }] },
        { name: '1-2 Deep Interviews', channels: ['u-lex', 'u-hub'] },
      ],
    }, null, 2),
    '```',
  ].join('\n');

  const hyd = AI.hydrateDesiredDocument(aiMarkdown, LIVE_DOC);
  assert.equal(hyd.ok, true, hyd.errors.join('; '));
  assert.equal(hyd.stats.strippedProse, true);
  assert.equal(hyd.stats.hydratedChannels, 4);
  assert.equal(hyd.stats.defaultedInbox, true);
  assert.equal(hyd.doc.lang, 'en');
  // Prepended default inbox as empty []
  assert.equal(hyd.doc.collections[0].is_default, true);
  assert.equal(hyd.doc.collections[0].channels.length, 0);
  // Hydrated item_type & title accurately
  assert.equal(hyd.doc.collections[1].channels[0].item_type, 7);
  assert.equal(hyd.doc.collections[1].channels[0].title, 'Lex Fridman Podcast');
  assert.equal(hyd.doc.collections[1].channels[1].item_type, 1);
  assert.equal(hyd.doc.collections[1].channels[1].title, 'Inbox Show');

  // Verify reconcile planner accepts hydrated doc cleanly with 0 unsubscribes & 1 multi-collection channel!
  const plan = R.planReconcile(LIVE_DOC, hyd.doc);
  assert.equal(plan.ok, true);
  assert.equal(plan.blocked, false);
  assert.equal(plan.unsubscribes.length, 0);
  assert.equal(plan.multi_collection_count, 1);
});

test('hydrateDesiredDocument strictly rejects unknown unsubscribed UUIDs without explicit item_type (zero phantom-row risk)', () => {
  const withUnknownString = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: '默认收藏夹', is_default: true, channels: [] },
      { name: 'Folder', channels: ['u-inbox', 'u-lex', 'u-hub', 'brand-new-unknown-uuid'] },
    ],
  });
  const res = AI.hydrateDesiredDocument(withUnknownString, LIVE_DOC);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('brand-new-unknown-uuid') && e.includes('item_type')));

  // But if explicit valid item_type (1 or 7) IS provided for a new channel, it IS allowed!
  const withExplicitNew = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: '默认收藏夹', is_default: true, channels: [] },
      { name: 'Folder', channels: ['u-inbox', 'u-lex', 'u-hub', { uuid: 'brand-new-uuid', item_type: 7, title: 'New Group' }] },
    ],
  });
  const res2 = AI.hydrateDesiredDocument(withExplicitNew, LIVE_DOC);
  assert.equal(res2.ok, true, res2.errors.join('; '));
  assert.equal(res2.doc.collections[1].channels[3].item_type, 7);
});

test('hydrateDesiredDocument preserves anti-unsubscribe safety gate when AI forgets an existing channel', () => {
  // AI forgot u-hub!
  const missingOne = '```json\n{"collections":[{"name":"All","channels":["u-inbox","u-lex"]}]}\n```';
  const hyd = AI.hydrateDesiredDocument(missingOne, LIVE_DOC);
  assert.equal(hyd.ok, true);
  const plan = R.planReconcile(LIVE_DOC, hyd.doc);
  assert.equal(plan.ok, true);
  assert.equal(plan.blocked, true);
  assert.equal(plan.unsubscribes.length, 1);
  assert.equal(plan.unsubscribes[0].uuid, 'u-hub');
});

test('hydrateDesiredDocument does NOT silently override a wrong explicit item_type (reconcile catches mismatch)', () => {
  // u-inbox is live item_type=1, AI explicitly wrote item_type=7
  const wrongType = JSON.stringify({
    collections: [
      { name: 'All', channels: [{ uuid: 'u-inbox', item_type: 7 }, 'u-lex', 'u-hub'] },
    ],
  });
  const hyd = AI.hydrateDesiredDocument(wrongType, LIVE_DOC);
  assert.equal(hyd.ok, true);
  const plan = R.planReconcile(LIVE_DOC, hyd.doc);
  assert.equal(plan.ok, false);
  assert.ok(plan.errors.some((e) => e.includes('item_type')));
});

test('buildOrganizerPrompt substitutes {{LANG}} dynamically for es accounts (no hardcoded en)', () => {
  const liveEs = P.buildDocument({
    lang: 'es',
    collections: [
      { id: 'd0', name: '默认收藏夹', is_default: true, collection_type: 0, channels: [] },
      { id: 'c1', name: 'Noticias', channels: [{ uuid: 'es-1', item_type: 7, title: 'Radio ES' }] },
    ],
    flatSubscribes: [{ uuid: 'es-1', item_type: 7, title: 'Radio ES' }],
  });
  const res = AI.buildOrganizerPrompt(liveEs);
  assert.equal(res.prompt.includes('{{LANG}}'), false);
  assert.ok(res.prompt.includes('"lang": "es"'));
  assert.equal(res.prompt.includes('"lang": "en"'), false);
});

test('extractJsonText handles LLM JSONC comments, trailing commas, single-line fences, and inner triple-backticks', () => {
  // 1. // comments, /* */ comments, trailing commas, while preserving URLs inside strings
  const llmJsonc = [
    '好的！整理結果如下：',
    '```json',
    '{',
    '  "schema": "ting-tree/v2", // protocol v2',
    '  "lang": "en",',
    '  "collections": [',
    '    {',
    '      "name": "1-1 AI & Tech", /* primary */',
    '      "description": "See https://example.com/a//b for notes",',
    '      "channels": [',
    '        "u-lex", // 跨夾',
    '        "u-hub",',
    '      ],',
    '    },',
    '  ],',
    '}',
    '```',
  ].join('\n');
  const ex1 = AI.extractJsonText(llmJsonc);
  assert.equal(ex1.ok, true, ex1.error || '');
  assert.equal(ex1.repairedJson, true);
  assert.equal(ex1.data.collections[0].description, 'See https://example.com/a//b for notes');
  assert.deepEqual(ex1.data.collections[0].channels, ['u-lex', 'u-hub']);

  // 2. Single-line fence after an earlier small multiline fence must NOT be hijacked
  const singleAfterSmall = '說明：\n```json\n{"note":"tiny"}\n```\n結果：\n```json {"schema":"ting-tree/v2","collections":[{"name":"All","channels":["u-lex"]}]} ```';
  const ex2 = AI.extractJsonText(singleAfterSmall);
  assert.equal(ex2.ok, true);
  assert.equal(Array.isArray(ex2.data.collections), true);
  assert.equal(ex2.data.collections[0].name, 'All');

  // 3. Triple-backticks inside JSON string after earlier small fence must NOT be hijacked
  const innerTicks = '範例：\n```json\n{"note":"tiny"}\n```\n完整：\n```json\n{"schema":"ting-tree/v2","collections":[{"name":"Code ``` Tips","channels":["u-lex"]}]}\n```';
  const ex3 = AI.extractJsonText(innerTicks);
  assert.equal(ex3.ok, true);
  assert.equal(Array.isArray(ex3.data.collections), true);
  assert.equal(ex3.data.collections[0].name, 'Code ``` Tips');
});

test('hydrateDesiredDocument normalizes lang casing, trims whitespace rename_from, maps Traditional Chinese inbox, and deduplicates same-folder repeats without hiding type conflicts', () => {
  const noisy = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: ' EN ',
    collections: [
      { name: '預設收藏夾', channels: [] },
      { name: 'Old Tech', rename_from: '   ', channels: ['u-lex', 'u-lex', 'u-hub', 'u-inbox'] },
      { name: 'Cross Domain', rename_from: 'Cross Domain', channels: ['u-lex'] },
    ],
  });
  const hyd = AI.hydrateDesiredDocument(noisy, LIVE_DOC);
  assert.equal(hyd.ok, true, hyd.errors.join('; '));
  assert.equal(hyd.doc.lang, 'en');
  assert.equal(hyd.doc.collections.length, 3);
  assert.equal(hyd.doc.collections[0].is_default, true);
  assert.equal(hyd.doc.collections[0].name, '默认收藏夹');
  assert.equal(hyd.doc.collections[1].rename_from, undefined);
  assert.equal(hyd.doc.collections[2].rename_from, undefined);
  assert.equal(hyd.stats.deduplicatedInCol, 1);
  assert.deepEqual(hyd.doc.collections[1].channels.map((c) => c.uuid), ['u-lex', 'u-hub', 'u-inbox']);
  // Cross-collection multi-collection is preserved!
  const plan = R.planReconcile(LIVE_DOC, hyd.doc);
  assert.equal(plan.ok, true);
  assert.equal(plan.multi_collection_count, 1);

  // Conflicting explicit item_type for same UUID inside same folder must STILL fail validation!
  const conflict = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: 'All', channels: [{ uuid: 'u-inbox', item_type: 1 }, { uuid: 'u-inbox', item_type: 7 }, 'u-lex', 'u-hub'] },
    ],
  });
  const hydConflict = AI.hydrateDesiredDocument(conflict, LIVE_DOC);
  assert.equal(hydConflict.ok, false);
});

test('hydrateDesiredDocument enforces allowNewSubscribes=false even when AI fabricates explicit item_type', () => {
  const fabricated = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: '默认收藏夹', is_default: true, channels: [] },
      { name: 'All', channels: ['u-inbox', 'u-lex', 'u-hub', { uuid: 'fake-hallucinated-uuid', item_type: 7, title: 'Fake' }] },
    ],
  });
  const blocked = AI.hydrateDesiredDocument(fabricated, LIVE_DOC, { allowNewSubscribes: false });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.blocked_code, 'NEW_SUBSCRIBES_BLOCKED');
  assert.equal(blocked.blocked_channels.length, 1);
  assert.equal(blocked.blocked_channels[0].uuid, 'fake-hallucinated-uuid');
  assert.ok(blocked.errors.some((e) => e.includes('fake-hallucinated-uuid') && e.includes('防幻覺')));
});

test('hydrateDesiredDocument respects preserveDefaultName and preserves explicit custom default inbox names', () => {
  const renameAlias = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: '預設收藏夾', is_default: true, channels: ['u-inbox'] },
      { name: 'Old Tech', channels: ['u-lex', 'u-hub'] },
    ],
  });
  const preserved = AI.hydrateDesiredDocument(renameAlias, LIVE_DOC, { preserveDefaultName: true });
  assert.equal(preserved.ok, true, preserved.errors.join('; '));
  assert.equal(preserved.doc.collections[0].name, '預設收藏夾');

  const customName = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: 'My Custom Inbox', is_default: true, channels: ['u-inbox'] },
      { name: 'Old Tech', channels: ['u-lex', 'u-hub'] },
    ],
  });
  const customHyd = AI.hydrateDesiredDocument(customName, LIVE_DOC);
  assert.equal(customHyd.ok, true, customHyd.errors.join('; '));
  assert.equal(customHyd.doc.collections[0].name, 'My Custom Inbox');
});

test('buildCompactPayload and buildOrganizerPrompt preserve fr and de listening language codes', () => {
  for (const lang of ['fr', 'de']) {
    const doc = P.buildDocument({
      lang,
      collections: [
        { id: 'd0', name: '默认收藏夹', is_default: true, collection_type: 0, channels: [] },
        { id: 'c1', name: 'Radio', channels: [{ uuid: lang + '-1', item_type: 7, title: 'Show ' + lang }] },
      ],
      flatSubscribes: [{ uuid: lang + '-1', item_type: 7, title: 'Show ' + lang }],
    });
    const built = AI.buildOrganizerPrompt(doc);
    assert.equal(built.compact.lang, lang);
    assert.ok(built.prompt.includes(`"lang": "${lang}"`));
  }
});
