'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/protocol.cjs');
const signer = require('../lib/signer.cjs');
const cli = require('../ting-export.cjs');

test('signer pure-JS self-check & UTF-8 encoding', () => {
  assert.equal(signer.selfOk(), true);
  const pw = signer.pwd('p@ss-中文!');
  assert.ok(pw.length > 5);
  assert.ok(pw.startsWith(String.fromCharCode(81, 89, 78)));
  const h = signer.g('/api/v5/ting/subscribecollections', 'u1', true, 'tok', 1600000000000, 1, '');
  assert.ok(h.startsWith(String.fromCharCode(81, 89, 78) + ' '));
  const payload = JSON.parse(Buffer.from(h.slice(4), 'base64').toString('utf8'));
  assert.equal(payload.fl, 1600000000);
  assert.equal(payload.lc, 1);
  assert.equal(payload['v_' + 'ting'], true);
  assert.ok(typeof payload['url' + 'sign'] === 'string' && payload['url' + 'sign'].length > 10);
});

test('CLI parseArgs supports leading-dash password & --flag=value', () => {
  const r = cli.parseArgs(['export', '-u', 'alice@example.com', '-p', '-secret-dash', '--lang=es', '--no-cache']);
  assert.equal(r.positional[0], 'export');
  assert.equal(r.opts['-u'], 'alice@example.com');
  assert.equal(r.opts['-p'], '-secret-dash');
  assert.equal(r.opts['--lang'], 'es');
  assert.equal(r.opts['--no-cache'], true);
});

test('stripPii recursively removes PII fields at collection & channel levels', () => {
  const input = {
    user_id: 'U123',
    author_info: { nick_name: 'Alice', avatar_url: 'https://x/y' },
    collections: [
      {
        id: 'c1',
        name: 'Folder',
        userid: 'U123',
        channels: [
          {
            uuid: 'ch1',
            item_type: 1,
            title: 'Show\n\nTitle  Here',
            excerpt: 'Line 1\r\nLine 2\n  Line 3  ',
            author_info: { user_id: 'U999', nick_name: 'Host' },
            token: 'SECRET',
          },
        ],
      },
    ],
  };
  const doc = P.buildDocument({ lang: 'es', collections: input.collections, flatSubscribes: [{ uuid: 'ch1', item_type: 1, title: 'Show' }] });
  const raw = JSON.stringify(doc);
  assert.equal(raw.includes('U123'), false);
  assert.equal(raw.includes('U999'), false);
  assert.equal(raw.includes('author_info'), false);
  assert.equal(raw.includes('SECRET'), false);
  assert.equal(doc.collections[0].channels[0].title, 'Show Title Here');
  assert.equal(doc.collections[0].channels[0].excerpt, 'Line 1\nLine 2\n  Line 3');
});

test('toMarkdown normalizes multi-line excerpts & descriptions cleanly', () => {
  const doc = P.buildDocument({
    lang: 'en',
    account: 'al***om',
    collections: [
      {
        id: 'c1',
        name: 'Tech\nNews',
        description: 'Desc line 1\nDesc line 2',
        channels: [
          { uuid: 'u1', item_type: 1, title: 'Pod\n\nOne', excerpt: 'First\nSecond\nThird', tags: ['Tech', 'News'] },
        ],
      },
    ],
    flatSubscribes: [{ uuid: 'u1', item_type: 1, title: 'Pod One' }],
  });
  const md = P.toMarkdown(doc);
  assert.ok(md.includes('## 【Tech News】（1 頻道）'));
  assert.ok(md.includes('> Desc line 1\n> Desc line 2'));
  assert.ok(md.includes('- **Pod One**　〔Tech、News〕'));
  assert.ok(md.includes('  > First\n  > Second\n  > Third'));
});

test('buildDocument integrity: 0 collections, non-fatal child_count_drifts, fatal orphans/mismatches', () => {
  const empty = P.buildDocument({ lang: 'en', collections: [], flatSubscribes: [] });
  assert.equal(empty.integrity.complete, true);
  assert.equal(empty.integrity.collections_total, 0);

  const drifted = P.buildDocument({
    lang: 'en',
    collections: [{ id: 'c1', name: 'A', channels: [{ uuid: 'u1', item_type: 1, title: 'T' }] }],
    flatSubscribes: [{ uuid: 'u1', item_type: 1, title: 'T' }],
    childCountDrifts: [{ id: 'c1', name: 'A', list_child_count: 2, detail_child_count: 1, fetched_count: 1 }],
  });
  assert.equal(drifted.integrity.complete, true);
  assert.equal(drifted.integrity.child_count_drifts.length, 1);

  const withOrphan = P.buildDocument({
    lang: 'en',
    collections: [],
    flatSubscribes: [{ uuid: 'u-orphan', item_type: 7, title: 'Orphan' }],
  });
  assert.equal(withOrphan.integrity.complete, false);
  assert.equal(withOrphan.integrity.orphans.length, 1);
});

test('normalizeDesiredDocument rejects invalid names, duplicate names, and missing/invalid item_type', () => {
  const bad1 = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    collections: [{ name: '   ', channels: [] }],
  });
  assert.equal(bad1.ok, false);

  const bad2 = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    collections: [
      { name: 'Same', channels: [] },
      { name: ' Same ', channels: [] },
    ],
  });
  assert.equal(bad2.ok, false);

  const bad3 = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    collections: [{ name: 'A', channels: [{ uuid: 'ch1', title: 'No type' }] }],
  });
  assert.equal(bad3.ok, false);
  assert.ok(bad3.errors.some((e) => e.includes('item_type')));

  const bad4 = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    collections: [
      { name: 'A', channels: [{ uuid: 'ch1', item_type: 1 }] },
      { name: 'B', channels: [{ uuid: 'ch1', item_type: 7 }] },
    ],
  });
  assert.equal(bad4.ok, false);

  const bad5 = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    collections: [{ name: 'A', channels: [{ uuid: 'ch1', item_type: true }] }],
  });
  assert.equal(bad5.ok, false);

  const okFr = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'fr',
    collections: [],
  });
  assert.equal(okFr.ok, true);
  assert.equal(okFr.doc.lang, 'fr');

  const okDe = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'de',
    collections: [],
  });
  assert.equal(okDe.ok, true);
  assert.equal(okDe.doc.lang, 'de');

  const okExp = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'ja',
    collections: [],
  });
  assert.equal(okExp.ok, true);
  assert.equal(okExp.doc.lang, 'ja');
  assert.ok(okExp.warnings.some((w) => w.includes('實驗')));

  const bad6 = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'bad_lang_123',
    collections: [],
  });
  assert.equal(bad6.ok, false);

  const badProductMismatch = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'fr',
    product: 'ting_de',
    collections: [],
  });
  assert.equal(badProductMismatch.ok, false);
});

test('normalizeDesiredDocument enforces UTF-16 length warnings (>180/>450) and hard ceilings (>200/>512)', () => {
  const safeMax = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ name: 'A'.repeat(180), description: 'B'.repeat(450), channels: [] }],
  });
  assert.equal(safeMax.ok, true);
  assert.equal(safeMax.warnings.length, 0);

  const warnBounds = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ name: 'A'.repeat(181), description: 'B'.repeat(451), channels: [] }],
  });
  assert.equal(warnBounds.ok, true);
  assert.equal(warnBounds.warnings.length, 2);

  const atCeil = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ name: 'A'.repeat(200), description: 'B'.repeat(512), channels: [] }],
  });
  assert.equal(atCeil.ok, true);
  assert.equal(atCeil.warnings.length, 2);

  const overName = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ name: 'A'.repeat(201), description: '', channels: [] }],
  });
  assert.equal(overName.ok, false);
  assert.ok(overName.errors.some((e) => e.includes('200')));

  const overDesc = P.normalizeDesiredDocument({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ name: 'Valid', description: 'B'.repeat(513), channels: [] }],
  });
  assert.equal(overDesc.ok, false);
  assert.ok(overDesc.errors.some((e) => e.includes('512')));
});

test('client helpers: accountKey isolation, toIntOrNull, assertWriteOk rejects non-JSON HTML', () => {
  const X = require('../lib/client.cjs');
  assert.equal(X.toIntOrNull(null), null);
  assert.equal(X.toIntOrNull(''), null);
  assert.equal(X.toIntOrNull(true), null);
  assert.equal(X.toIntOrNull(0), 0);
  assert.equal(X.toIntOrNull('5'), 5);

  assert.equal(X.accountKey('Alice@Example.com'), X.accountKey(' alice@example.com '));
  assert.notEqual(X.accountKey('alice@example.com'), X.accountKey('bob@example.com'));

  assert.equal(X.assertWriteOk({ code: 200, text: '' }, 'op', true), null);
  assert.throws(() => X.assertWriteOk({ code: 200, text: '<html>blocked</html>' }, 'op', true), /非有效 JSON/);
  assert.throws(() => X.assertWriteOk({ code: 200, text: '{"code":500,"msg":"err"}' }, 'op', true), /code=500/);
});

test('buildDocument & toMarkdown accurately count multi-collection channels (even across 3 folders)', () => {
  const doc = P.buildDocument({
    lang: 'en',
    collections: [
      { id: 'c1', name: 'A', channels: [{ uuid: 'u1', item_type: 1, title: 'Ch1' }, { uuid: 'u2', item_type: 7, title: 'Ch2' }] },
      { id: 'c2', name: 'B', channels: [{ uuid: 'u1', item_type: 1, title: 'Ch1' }] },
      { id: 'c3', name: 'C', channels: [{ uuid: 'u1', item_type: 1, title: 'Ch1' }] },
    ],
    flatSubscribes: [{ uuid: 'u1', item_type: 1, title: 'Ch1' }, { uuid: 'u2', item_type: 7, title: 'Ch2' }],
  });
  assert.equal(doc.integrity.unique_channels, 2);
  assert.equal(doc.integrity.total_memberships, 4);
  assert.equal(doc.integrity.multi_collection_channels, 1);
  const md = P.toMarkdown(doc);
  assert.ok(md.includes('1 個跨夾頻道'));
});

test('bin.cjs actually invokes CLI (--help prints usage instead of silent exit)', () => {
  const { execFileSync } = require('child_process');
  const path = require('path');
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'bin.cjs'), '--help'], { encoding: 'utf8' });
  assert.ok(out.includes('ting-export') && out.includes('reconcile'));
});

test('client.call preserves multi-byte UTF-8 characters split across TCP chunks', async () => {
  const https = require('https');
  const { EventEmitter } = require('events');
  const X = require('../lib/client.cjs');
  const origRequest = https.request;
  const payload = JSON.stringify({ excerpt: '目的就是教给神经科学家与医学博士：《格雷斯与弗兰基》洞察力' });
  const raw = Buffer.from(payload, 'utf8');
  // Split right inside a 3-byte Chinese UTF-8 sequence
  const cut = raw.indexOf(Buffer.from('是', 'utf8')) + 1;
  assert.ok(cut > 1 && cut < raw.length);

  https.request = (_opts, cb) => {
    const req = new EventEmitter();
    req.write = () => {};
    req.destroy = () => {};
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = 200;
      cb(res);
      res.emit('data', raw.subarray(0, cut));
      res.emit('data', raw.subarray(cut));
      res.emit('end');
    };
    return req;
  };
  try {
    const out = await X.call('GET', '/api/v5/ting/subscribecollections', null, {}, 5000, X.E.portal);
    assert.equal(out.code, 200);
    assert.equal(out.text, payload);
    assert.equal(out.text.includes('\ufffd'), false);
  } finally {
    https.request = origRequest;
  }
});
