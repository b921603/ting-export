'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/protocol.cjs');
const R = require('../lib/reconcile.cjs');

function makeMockAdapter(initialCols, hooks = {}) {
  const state = {
    collections: JSON.parse(JSON.stringify(initialCols)),
    nextId: 1,
    log: [],
  };

  function allChannels() {
    const m = new Map();
    for (const c of state.collections) {
      for (const ch of c.channels) m.set(ch.uuid, ch);
    }
    return Array.from(m.values());
  }

  const adapter = {
    state,
    async exportTree() {
      return P.buildDocument({
        lang: 'en',
        collections: state.collections,
        flatSubscribes: allChannels(),
      });
    },
    async getCollectionDetail(cid) {
      if (hooks.getCollectionDetail) return hooks.getCollectionDetail(cid, state);
      const c = state.collections.find((x) => x.id === cid);
      if (!c) throw new Error('not found: ' + cid);
      return { id: c.id, name: c.name, child_count: c.channels.length, channels: JSON.parse(JSON.stringify(c.channels)) };
    },
    async createCollection(name, description) {
      const id = 'created-' + (state.nextId++);
      state.log.push({ op: 'create', id, name, description });
      state.collections.push({ id, name, is_default: false, collection_type: 1, description: description || '', channels: [] });
      return { id };
    },
    async updateCollection(id, name, description) {
      state.log.push({ op: 'update', id, name, description });
      const c = state.collections.find((x) => x.id === id);
      c.name = name;
      c.description = description || '';
    },
    async deleteCollection(id) {
      state.log.push({ op: 'delete', id });
      state.collections = state.collections.filter((x) => x.id !== id);
    },
    async modifyCollectionChannels(cid, optType, channels) {
      state.log.push({ op: 'modify', cid, optType, count: channels.length, uuids: channels.map((x) => x.uuid) });
      if (hooks.modifyCollectionChannels && hooks.modifyCollectionChannels(cid, optType, channels, state) === false) {
        return;
      }
      const c = state.collections.find((x) => x.id === cid);
      if (optType === 2 || optType === 0) {
        for (const ch of channels) {
          if (!c.channels.some((x) => x.uuid === ch.uuid)) c.channels.push(Object.assign({}, ch));
        }
      } else if (optType === 3) {
        const rm = new Set(channels.map((x) => x.uuid));
        c.channels = c.channels.filter((x) => !rm.has(x.uuid));
      }
    },
    async reorderCollections(uuids) {
      state.log.push({ op: 'reorderCols', uuids: [...uuids] });
      const def = state.collections.filter((c) => c.is_default);
      const map = new Map(state.collections.filter((c) => !c.is_default).map((c) => [c.id, c]));
      state.collections = def.concat(uuids.map((id) => map.get(id)).filter(Boolean));
    },
    async reorderChannels(cid, uuids) {
      state.log.push({ op: 'reorderChs', cid, uuids: [...uuids] });
      const c = state.collections.find((x) => x.id === cid);
      const map = new Map(c.channels.map((x) => [x.uuid, x]));
      c.channels = uuids.map((id) => map.get(id)).filter(Boolean);
    },
  };
  return adapter;
}

const BASE_COLS = [
  {
    id: 'def', name: '默认收藏夹', is_default: true, collection_type: 0, description: '',
    channels: [
      { uuid: 'u1', item_type: 1, title: 'Ch1' },
      { uuid: 'u2', item_type: 7, title: 'Ch2' },
    ],
  },
  {
    id: 'old-a', name: 'Old A', is_default: false, collection_type: 1, description: 'old desc',
    channels: [{ uuid: 'u3', item_type: 1, title: 'Ch3' }],
  },
  {
    id: 'old-b', name: 'Old B', is_default: false, collection_type: 1, description: '',
    channels: [{ uuid: 'u4', item_type: 7, title: 'Ch4' }],
  },
];

test('full 6-phase reconcile: create, rename_from, multi-collection, delete empty, full-array reorders -> zero diff', async () => {
  const adapter = makeMockAdapter(BASE_COLS);
  const live = await adapter.exportTree();

  const desired = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      {
        id: 'def', name: '默认收藏夹', is_default: true, description: '',
        // Reversed order inside 默认收藏夹
        channels: [
          { uuid: 'u2', item_type: 7, title: 'Ch2' },
          { uuid: 'u1', item_type: 1, title: 'Ch1' },
        ],
      },
      {
        name: 'Brand New', description: 'new desc',
        // Multi-collection membership: u1 belongs to both 默认收藏夹 and Brand New; u4 moved from Old B
        channels: [
          { uuid: 'u4', item_type: 7, title: 'Ch4' },
          { uuid: 'u1', item_type: 1, title: 'Ch1' },
        ],
      },
      {
        rename_from: 'Old A',
        name: 'Renamed A',
        description: 'updated desc',
        channels: [
          { uuid: 'u3', item_type: 1, title: 'Ch3' },
        ],
      },
    ],
  };

  const res = await R.applyReconcile(adapter, live, desired);
  assert.equal(res.applied, true);
  assert.equal(res.zero_diff, true);
  assert.equal(res.plan.multi_collection_count, 1);
  assert.equal(res.remaining_diff.warnings.length, 0, 'Post-apply verify must emit zero stale rename_from warnings');
  assert.ok(R.formatPlanSummary(res.plan).includes('跨夾頻道數（一頻多夾）：1'));
  assert.ok(R.formatPlanSummary(res.remaining_diff).includes('含 1 個跨夾頻道'));

  // Verify add ran BEFORE remove and delete
  const ops = adapter.state.log.map((x) => x.op === 'modify' ? `modify:${x.optType}` : x.op);
  assert.ok(ops.indexOf('modify:2') < ops.indexOf('modify:3'));
  assert.ok(ops.indexOf('modify:3') < ops.indexOf('delete'));

  // Verify reorderCollections received full custom UUID array (length 2)
  const colOrd = adapter.state.log.find((x) => x.op === 'reorderCols');
  assert.equal(colOrd.uuids.length, 2);
  assert.equal(colOrd.uuids[1], 'old-a');

  // Verify 默认收藏夹 order reversed
  assert.deepEqual(adapter.state.collections[0].channels.map((x) => x.uuid), ['u2', 'u1']);
  // Verify Old B deleted
  assert.equal(adapter.state.collections.some((c) => c.id === 'old-b'), false);
});

test('anti-unsubscribe safety gate blocks by default with zero writes, allows with allowUnsubscribe=true', async () => {
  const adapter = makeMockAdapter(BASE_COLS);
  const live = await adapter.exportTree();
  // Drop u4 completely
  const desired = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'u1', item_type: 1 }, { uuid: 'u2', item_type: 7 }] },
      { id: 'old-a', name: 'Old A', channels: [{ uuid: 'u3', item_type: 1 }] },
    ],
  };

  const plan = R.planReconcile(live, desired);
  assert.equal(plan.blocked, true);
  assert.equal(plan.unsubscribes.length, 1);
  assert.equal(plan.unsubscribes[0].uuid, 'u4');

  await assert.rejects(() => R.applyReconcile(adapter, live, desired), (err) => err.code === 'UNSUBSCRIBE_BLOCKED');
  assert.equal(adapter.state.log.length, 0, 'No write calls allowed when blocked');

  const ok = await R.applyReconcile(adapter, live, desired, { allowUnsubscribe: true });
  assert.equal(ok.zero_diff, true);
  assert.equal(adapter.state.collections.some((c) => c.id === 'old-b'), false);
});

test('Phase 4 verification gate aborts BEFORE any opt_type=3 removal if server drops an add', async () => {
  const adapter = makeMockAdapter(BASE_COLS, {
    modifyCollectionChannels: (_cid, optType) => {
      // Simulate silent server drop on add
      if (optType === 2) return false;
      return true;
    },
  });
  const live = await adapter.exportTree();
  const desired = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'u1', item_type: 1 }, { uuid: 'u2', item_type: 7 }] },
      { id: 'old-a', name: 'Old A', channels: [{ uuid: 'u3', item_type: 1 }, { uuid: 'u4', item_type: 7 }] },
    ],
  };

  await assert.rejects(() => R.applyReconcile(adapter, live, desired), (err) => err.code === 'VERIFY_GATE_FAILED');
  assert.equal(adapter.state.log.some((x) => x.op === 'modify' && x.optType === 3), false, 'Must NOT run opt_type=3 removal');
  assert.equal(adapter.state.log.some((x) => x.op === 'delete'), false, 'Must NOT delete old folder');
});

test('Phase 5 non-empty delete gate refuses to delete folder with stale child_count > 0', async () => {
  const adapter = makeMockAdapter(BASE_COLS, {
    getCollectionDetail: (cid, state) => {
      const c = state.collections.find((x) => x.id === cid);
      if (cid === 'old-b') {
        // Simulate phantom row keeping child_count = 1 even when channels = []
        return { id: c.id, name: c.name, child_count: 1, channels: [] };
      }
      return { id: c.id, name: c.name, child_count: c.channels.length, channels: JSON.parse(JSON.stringify(c.channels)) };
    },
  });
  const live = await adapter.exportTree();
  const desired = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'u1', item_type: 1 }, { uuid: 'u2', item_type: 7 }] },
      { id: 'old-a', name: 'Old A', channels: [{ uuid: 'u3', item_type: 1 }, { uuid: 'u4', item_type: 7 }] },
    ],
  };

  await assert.rejects(() => R.applyReconcile(adapter, live, desired), (err) => err.code === 'NON_EMPTY_DELETE_BLOCKED');
  assert.equal(adapter.state.log.some((x) => x.op === 'delete'), false);
});

test('rejects item_type mismatch against live state and incomplete live snapshots', () => {
  const live = P.buildDocument({ lang: 'en', collections: BASE_COLS, flatSubscribes: BASE_COLS.flatMap((c) => c.channels) });
  const badType = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'u1', item_type: 7 }, { uuid: 'u2', item_type: 7 }] },
      { id: 'old-a', name: 'Old A', channels: [{ uuid: 'u3', item_type: 1 }] },
      { id: 'old-b', name: 'Old B', channels: [{ uuid: 'u4', item_type: 7 }] },
    ],
  };
  const p1 = R.planReconcile(live, badType);
  assert.equal(p1.ok, false);
  assert.ok(p1.errors.some((e) => e.includes('item_type')));

  const incompleteLive = P.buildDocument({ lang: 'en', collections: BASE_COLS, collectionsFailed: 1 });
  const p2 = R.planReconcile(incompleteLive, live);
  assert.equal(p2.ok, false);
});

test('batching splits 60 channel additions into chunks of 25 + 25 + 10', async () => {
  const adapter = makeMockAdapter([{ id: 'def', name: '默认收藏夹', is_default: true, collection_type: 0, description: '', channels: [] }]);
  const live = await adapter.exportTree();
  const many = Array.from({ length: 60 }, (_, i) => ({ uuid: `ch-${i}`, item_type: i % 2 === 0 ? 1 : 7, title: `T${i}` }));
  const desired = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [] },
      { name: 'Big Folder', channels: many },
    ],
  };
  const res = await R.applyReconcile(adapter, live, desired, { batchSize: 25 });
  assert.equal(res.zero_diff, true);
  const addCalls = adapter.state.log.filter((x) => x.op === 'modify' && x.optType === 2);
  assert.deepEqual(addCalls.map((x) => x.count), [25, 25, 10]);
});

test('chain rename_from (Old A -> Old B, Old B -> New C) passes Phase 6 zero_diff with zero warnings', async () => {
  const adapter = makeMockAdapter(BASE_COLS);
  const live = await adapter.exportTree();
  const desired = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'u1', item_type: 1, title: 'Ch1' }, { uuid: 'u2', item_type: 7, title: 'Ch2' }] },
      { rename_from: 'Old A', name: 'Old B', description: 'shifted A->B', channels: [{ uuid: 'u3', item_type: 1, title: 'Ch3' }] },
      { rename_from: 'Old B', name: 'New C', description: 'shifted B->C', channels: [{ uuid: 'u4', item_type: 7, title: 'Ch4' }] },
    ],
  };
  const res = await R.applyReconcile(adapter, live, desired);
  assert.equal(res.applied, true);
  assert.equal(res.zero_diff, true, 'Chain rename_from must verify zero_diff cleanly');
  assert.equal(res.remaining_diff.warnings.length, 0);
  assert.equal(res.plan.creates.length, 0);
  assert.equal(res.plan.deletes.length, 0);
});
