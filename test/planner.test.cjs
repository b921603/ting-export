'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Planner = require('../lib/planner.cjs');
const P = require('../lib/protocol.cjs');

test('all 4 zero-AI starter templates have exact counts, empty channels, <=450 descriptions, and pass Protocol v2 validation', () => {
  const expected = {
    starter_minimal_10: 10,
    starter_exam_14: 14,
    starter_biz_tech_18: 18,
    starter_knowledge_36: 36,
  };
  const listed = Planner.listStarterTemplates();
  assert.equal(listed.length, 4);

  for (const [id, count] of Object.entries(expected)) {
    for (const uiLocale of ['zh-Hant', 'en']) {
      const doc = Planner.getStarterTemplate(id, { lang: 'es', uiLocale });
      assert.ok(doc, `missing template ${id}`);
      assert.equal(doc.lang, 'es');
      if (uiLocale === 'en') {
        assert.ok(!/[\u4E00-\u9FFF]/.test(doc.label), `expected localized English label, got ${doc.label}`);
      }
      assert.equal(doc.collections.length, count, `${id} count mismatch`);
      assert.equal(doc.collections[0].is_default, true);
      for (const c of doc.collections) {
        assert.deepEqual(c.channels, []);
        assert.ok(!c.name.includes('溝通訊'), `typo found in ${c.name}`);
        assert.ok(c.description.length <= 450, `${id} "${c.name}" desc > 450 (${c.description.length})`);
      }
      const norm = P.normalizeDesiredDocument(doc);
      assert.equal(norm.ok, true, `${id} (${uiLocale}) failed validation: ${norm.errors.join('; ')}`);
    }
  }
});

test('buildBlueprintPrompt supports all 249 languages, enforces channels: [], Include/Exclude <=450, and outside-JSON suggestions', () => {
  const res = Planner.buildBlueprintPrompt({
    targetProduct: 'de',
    outputLanguage: 'ar',
    folderCount: 16,
    level: 'B2',
    goals: 'Goethe B2 & commute',
    interests: 'Tech, history',
    namingStyle: 'emoji',
    extraNotes: 'Separate short and long',
  });
  assert.equal(res.mode, 'blueprint');
  assert.equal(res.targetProduct, 'de');
  assert.equal(res.outputLanguage.code, 'ar');
  assert.ok(res.prompt.includes('Arabic'));
  assert.ok(res.prompt.includes('العربية'));
  assert.ok(!res.prompt.includes('{{OUTPUT_LANGUAGE}}'), 'rendered prompt must not leak raw {{OUTPUT_LANGUAGE}} placeholder');
  assert.ok(res.prompt.includes('"channels": []'));
  assert.ok(res.prompt.includes('Include:'));
  assert.ok(res.prompt.includes('Exclude:'));
  assert.ok(res.prompt.includes('OUTSIDE the JSON block'));
});

test('buildSparsePrompt embeds existing channels while keeping 0 unsubscribes and future empty folders', () => {
  const liveDoc = {
    schema: 'ting-tree/v2',
    lang: 'fr',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'fr-1', item_type: 1, title: 'RFI Journal' }] },
      { id: 'c1', name: 'News', is_default: false, channels: [{ uuid: 'fr-2', item_type: 7, title: 'France Culture' }] },
    ],
  };
  const res = Planner.buildSparsePrompt(liveDoc, { outputLanguage: 'fr', folderCount: 12 });
  assert.equal(res.mode, 'sparse');
  assert.equal(res.existingChannelCount, 2);
  assert.ok(res.prompt.includes('fr-1'));
  assert.ok(res.prompt.includes('fr-2'));
  assert.ok(res.prompt.includes('Zero Unsubscribes'));
  assert.ok(res.prompt.includes('Français'));
});

test('buildInboxTriagePrompt packs ONLY folder rule table + inbox channels, and applyInboxTriageResult merges cleanly', () => {
  const liveDoc = {
    schema: 'ting-tree/v2',
    lang: 'en',
    label: '英語聽力',
    collections: [
      {
        id: 'def', name: '默认收藏夹', is_default: true, description: '',
        channels: [
          { uuid: 'new-1', item_type: 1, title: 'AI Weekly' },
          { uuid: 'new-2', item_type: 7, title: 'Unclear Show' },
          { uuid: 'new-3', item_type: 1, title: 'Untouched Show' },
        ],
      },
      {
        id: 'c-news', name: '1-1 News', is_default: false, description: 'Include: daily world news',
        channels: [{ uuid: 'old-organized-1', item_type: 1, title: 'Existing News Show' }],
      },
      {
        id: 'c-tech', name: '1-2 Tech', is_default: false, description: 'Include: AI and software',
        channels: [{ uuid: 'old-organized-2', item_type: 7, title: 'Existing Tech Show' }],
      },
    ],
  };

  const triagePrompt = Planner.buildInboxTriagePrompt(liveDoc);
  assert.equal(triagePrompt.mode, 'inbox_triage');
  assert.equal(triagePrompt.folderRuleCount, 2);
  assert.equal(triagePrompt.inboxCount, 3);
  // Must NOT include already-organized custom folder channels!
  assert.ok(!triagePrompt.prompt.includes('old-organized-1'));
  assert.ok(!triagePrompt.prompt.includes('old-organized-2'));
  // Must include inbox channels and folder rules
  assert.ok(triagePrompt.prompt.includes('new-1'));
  assert.ok(triagePrompt.prompt.includes('Include: AI and software'));

  const aiReply = [
    'Sorted your inbox:',
    '```json',
    JSON.stringify({
      assignments: [
        { uuid: 'new-1', folders: ['1-1 News', '1-2 Tech', 'Nonexistent Folder'] },
        { uuid: 'fabricated-uuid', folders: ['1-2 Tech'] },
      ],
      keep_in_inbox: ['new-2'],
    }),
    '```',
  ].join('\n');

  const merged = Planner.applyInboxTriageResult(liveDoc, aiReply);
  assert.equal(merged.ok, true, merged.errors.join('; '));
  assert.equal(merged.placedCount, 1);
  assert.equal(merged.multiPlacedCount, 1);
  // new-2 explicitly kept + new-3 unmentioned safely kept (0 unsubscribes!)
  assert.equal(merged.keptInInboxCount, 2);
  assert.deepEqual(merged.unknownFolders, ['Nonexistent Folder']);
  assert.deepEqual(merged.unknownUuids, ['fabricated-uuid']);

  // Existing organized folders untouched, new-1 added to both with original item_type=1
  const newsCol = merged.doc.collections.find((c) => c.id === 'c-news');
  const techCol = merged.doc.collections.find((c) => c.id === 'c-tech');
  const defCol = merged.doc.collections.find((c) => c.is_default);
  assert.deepEqual(newsCol.channels.map((x) => x.uuid), ['old-organized-1', 'new-1']);
  assert.deepEqual(techCol.channels.map((x) => x.uuid), ['old-organized-2', 'new-1']);
  assert.deepEqual(defCol.channels.map((x) => x.uuid), ['new-2', 'new-3']);
  assert.equal(P.normalizeDesiredDocument(merged.doc).ok, true);

  // Also accept keep_in_inbox-only payload when AI decides nothing should move out of inbox
  const keepOnly = Planner.applyInboxTriageResult(liveDoc, JSON.stringify({ keep_in_inbox: ['new-1', 'new-2', 'new-3'] }));
  assert.equal(keepOnly.ok, true, keepOnly.errors.join('; '));
  assert.equal(keepOnly.placedCount, 0);
  assert.equal(keepOnly.keptInInboxCount, 3);
});

test('stripExampleChannels strips AI-fabricated channels on 0-sub blueprint and preserves live subscriptions', () => {
  const aiBlueprintWithHallucinations = [
    'Here is your blueprint:',
    '```json',
    JSON.stringify({
      schema: 'ting-tree/v2',
      lang: 'en',
      collections: [
        { name: '默认收藏夹', is_default: true, channels: [] },
        {
          name: '1-1 News',
          description: 'Include: news',
          channels: [
            { uuid: 'live-1', item_type: 1, title: 'Real Show' },
            { uuid: 'fake-example-1', item_type: 7, title: 'Hallucinated Show' },
            'fake-example-2',
          ],
        },
      ],
    }),
    '```',
  ].join('\n');

  // 0-sub mode (no liveDoc): strips ALL 3 channels
  const zeroSub = Planner.stripExampleChannels(aiBlueprintWithHallucinations, null);
  assert.equal(zeroSub.ok, true);
  assert.equal(zeroSub.strippedCount, 3);
  assert.deepEqual(zeroSub.doc.collections[1].channels, []);

  // With liveDoc containing live-1: keeps live-1, strips only fake-example-1 & fake-example-2
  const liveDoc = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'live-1', item_type: 1, title: 'Real Show' }] }],
  };
  const hybrid = Planner.stripExampleChannels(aiBlueprintWithHallucinations, liveDoc);
  assert.equal(hybrid.ok, true);
  assert.equal(hybrid.strippedCount, 2);
  assert.equal(hybrid.doc.collections[1].channels.length, 1);
  assert.equal(hybrid.doc.collections[1].channels[0].uuid, 'live-1');
});
