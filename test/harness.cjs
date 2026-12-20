'use strict';
/* Headless end-to-end test for docs/index.html (UI + pure-JS signer + Protocol v2 + Reconcile + transport).
 * Usage: node test/harness.cjs */
const fs = require('fs');
const path = require('path');

const B = (s) => Buffer.from(s, 'base64').toString('utf8');
const HOST_EN = B('YXBpLmZyZGljLmNvbQ==');
const HOST_ES = B('YXBpLmVzZGljdC5jbg==');
const PASS_PREFIX = String.fromCharCode(81, 89, 78);

const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function el(id) {
  const node = {
    id,
    value: '',
    checked: false,
    style: {},
    disabled: false,
    className: '',
    _text: '',
    children: [],
    firstElementChild: { style: {} },
    _handlers: {},
    _attrs: {},
    get textContent() { return this._text; },
    set textContent(v) {
      this._text = String(v);
      if (this._text === '') this.children = [];
    },
    addEventListener(ev, fn) { this._handlers[ev] = fn; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    appendChild(child) {
      this.children.push(child);
      this._text += (this._text ? '\n' : '') + (child.textContent || '');
      return child;
    },
    remove() {},
    click() {},
  };
  return node;
}

const els = {};
const ids = [
  'tabExportBtn', 'tabStudioBtn', 'tabImportBtn', 'authSection', 'paneExport', 'paneStudio', 'paneImport',
  'uiLangSearch', 'uiLangSelect', 'uiLangNotice', 'appHeading', 'appSubtitle',
  'subPlannerBtn', 'subTranslateBtn', 'subPanePlanner', 'subPaneTranslate',
  'starterGrid', 'starterStatus', 'plannerMode', 'plannerLiveHint', 'planProduct', 'planFolderCount',
  'planLangSearch', 'planOutputLang', 'planLevel', 'planNaming', 'planGoals', 'planInterests', 'planNotes',
  'plannerChips', 'plannerIdeaList', 'copyPlannerPrompt', 'dlPlannerPrompt', 'plannerStatus',
  'triageMergeBox', 'triageJsonInput', 'applyTriageBtn',
  'trFillExportBtn', 'trCheckUploadsBtn', 'trUploadsStatus', 'trSourceJson', 'trMode', 'trTargetProductWrap',
  'trTargetProduct', 'trLangSearch', 'trTargetLang', 'trPreservePrefix', 'trIncludeMeta',
  'trCopyL1Btn', 'trDlL1Btn', 'trBrowserRow', 'trBrowserBtn', 'trByokBaseUrl', 'trByokModel', 'trByokKey',
  'trByokRunBtn', 'trTranslatedAst', 'trApplyBtn', 'trStatus', 'trOutputWrap', 'trOutputJson',
  'trLoadImportBtn', 'trDlJsonBtn', 'trDlMdBtn', 'stripExamplesBtn', 'smartShortcutRow',
  'lang', 'customLangWrap', 'customLang', 'account', 'password', 'go', 'bar', 'msg', 'result',
  'chips', 'prev', 'dlmd', 'dljson', 'toImport',
  'aiCard', 'copyAiPrompt', 'dlAiPrompt', 'aiCopyStatus', 'aiAdvDetails', 'aiTemplate', 'resetAiTemplate', 'copyAiPromptAdv',
  'importFile', 'importJson', 'importMode', 'mergeStrategyWrap', 'mergeStrategy',
  'noNewSubscribes', 'verifyNewChannels', 'renameDefault',
  'unsubGate', 'unsubGateText', 'allowUnsub',
  'previewDiff', 'dlBackup', 'applyDiff', 'importResult', 'importChips', 'diffSummary',
  'stage', 'detailbox', 'detail',
];
for (const id of ids) els[id] = el(id);
els.paneExport.className = 'pane active';
els.lang.value = 'en';
els.importMode.value = 'replace';
els.mergeStrategy.value = 'merge';
els.verifyNewChannels.checked = true;
els.trPreservePrefix.checked = true;
els.trMode.value = 'share';
els.plannerMode.value = 'blueprint';
els.planProduct.value = 'en';
els.planFolderCount.value = '14';
els.account.value = 'tester@example.com';
els.password.value = 'hunter2';

// Stateful mock server backing both Export and Reconcile E2E
const state = {
  collections: [
    {
      uuid: 'def-0', title: '默认收藏夹', collection_type: 0, excerpt: '', child_count: 1,
      channels: [
        { uuid: 'ch-0', item_type: 1, title: '預設頻道', excerpt: 'line1\nline2', tags: ['News'], user_id: 'SECRET_UID' },
      ],
    },
    {
      uuid: 'c1', title: '<img src=x onerror=alert(1)>夾一', collection_type: 1, excerpt: '夾一說明', child_count: 2,
      channels: [
        { uuid: 'ch-1', item_type: 1, title: '頻道甲', excerpt: '甲的簡介文字（含 cloudflare api key 關鍵字）', tags: ['Podcast'], author_info: { nick_name: 'LEAK' } },
        { uuid: 'ch-2', item_type: 7, title: '頻道乙', excerpt: '乙簡介' },
      ],
    },
    {
      uuid: 'c2', title: '夾二', collection_type: 1, excerpt: '', child_count: 1,
      channels: [
        { uuid: 'ch-3', item_type: 7, title: '頻道丙', excerpt: '丙的簡介文字' },
      ],
    },
  ],
  nextId: 100,
};

function allSubs() {
  const m = new Map();
  for (const c of state.collections) {
    for (const ch of c.channels) m.set(ch.uuid, ch);
  }
  return Array.from(m.values());
}

const fetchLog = [];
const downloads = [];

async function fetchStub(url, opts) {
  const method = (opts && opts.method) || 'GET';
  const body = opts && opts.body;
  fetchLog.push({ url, method, body, headers: opts && opts.headers });

  // Simulate optional local relay /health capability handshake testing
  if (url === 'http://127.0.0.1:8788/health') {
    if (sandbox._localHealthPayload) {
      return { status: 200, text: async () => JSON.stringify(sandbox._localHealthPayload) };
    }
    throw new Error('ECONNREFUSED');
  }
  if (url.startsWith('http://127.0.0.1:8788/relay?')) {
    if (sandbox._localRejectWriteMethods && (method === 'PUT' || method === 'DELETE')) {
      return { status: 405, text: async () => 'method not allowed' };
    }
  }

  // Extract target path from relay URL
  const qIdx = url.indexOf('/relay?');
  const target = qIdx >= 0 ? url.slice(qIdx + '/relay?'.length) : url;
  const u = new URL(target);
  const p = u.pathname;

  if (p === '/api/v2/auth/authorize' && method === 'POST') {
    return { status: 200, text: async () => JSON.stringify({ token: 'TK1', userid: 'U1' }) };
  }
  if (p === '/api/v2/auth/UserInfo' && method === 'GET') {
    return { status: 200, text: async () => JSON.stringify({ profile: { nickname: '測試者' }, ting: { istingvip: false } }) };
  }
  if (p === '/api/v3/user/checkin' && method === 'GET') {
    return { status: 200, text: async () => JSON.stringify({ continuous: 9, goldcount: 4242 }) };
  }
  if (p === '/api/v5/ting/subscribecollections' && method === 'GET') {
    const cols = state.collections.map((c) => ({
      uuid: c.uuid,
      title: c.title,
      collection_type: c.collection_type,
      excerpt: c.excerpt,
      child_count: c.channels.length,
      user_id: 'SHOULD_STRIP',
      channels: c.collection_type === 0 ? c.channels : [],
    }));
    return { status: 200, text: async () => JSON.stringify({ collections: cols }) };
  }
  if (p === '/api/v5/ting/subscribes' && method === 'GET') {
    return { status: 200, text: async () => JSON.stringify(allSubs()) };
  }
  if (p === '/api/v4/ting/channel/uploads/0' && method === 'GET') {
    return {
      status: 200,
      text: async () => JSON.stringify({ data: [{ uuid: 'ch-2', item_type: 7, HasAudited: false, title: '頻道乙' }] }),
    };
  }
  if (p.startsWith('/api/v5/ting/channelgroup/') && method === 'GET') {
    const cid = decodeURIComponent(p.slice('/api/v5/ting/channelgroup/'.length));
    if (cid === 'ch-merge-valid') {
      return { status: 200, text: async () => JSON.stringify({ uuid: cid, item_type: 7, language: 'en', title: 'Valid Shared Show' }) };
    }
    if (cid === 'bogus-500-empty') {
      // Real upstream behavior for non-existent UUID: HTTP 500 with empty body ""!
      return { status: 500, text: async () => '' };
    }
    return { status: 404, text: async () => JSON.stringify({ code: 404, msg: 'not found' }) };
  }
  if (p === '/api/v5/ting/subscribecollection' && method === 'PUT') {
    const j = JSON.parse(body);
    const id = 'new-' + (++state.nextId);
    state.collections.push({ uuid: id, title: j.name, collection_type: 1, excerpt: j.description || '', channels: [] });
    return { status: 200, text: async () => JSON.stringify({ code: 200, msg: '创建成功', data: { uuid: id } }) };
  }
  if (p.startsWith('/api/v5/ting/subscribecollection/')) {
    const cid = decodeURIComponent(p.slice('/api/v5/ting/subscribecollection/'.length));
    const idx = state.collections.findIndex((c) => c.uuid === cid);
    if (idx < 0) return { status: 404, text: async () => '{}' };
    if (method === 'GET') {
      const c = state.collections[idx];
      return { status: 200, text: async () => JSON.stringify({ uuid: c.uuid, title: c.title, excerpt: c.excerpt, child_count: c.channels.length, channels: c.channels }) };
    }
    if (method === 'PUT') {
      const j = JSON.parse(body);
      state.collections[idx].title = j.name;
      state.collections[idx].excerpt = j.description || '';
      return { status: 200, text: async () => JSON.stringify({ code: 200, msg: '更新成功' }) };
    }
    if (method === 'DELETE') {
      state.collections.splice(idx, 1);
      return { status: 200, text: async () => JSON.stringify({ code: 200, msg: '删除成功' }) };
    }
  }
  if (p.startsWith('/api/v5/ting/subscribeChannel/') && method === 'POST') {
    const cid = decodeURIComponent(p.slice('/api/v5/ting/subscribeChannel/'.length));
    const c = state.collections.find((x) => x.uuid === cid);
    if (!c) return { status: 404, text: async () => '{}' };
    const j = JSON.parse(body);
    if (j.opt_type === 2 || j.opt_type === 0) {
      for (const item of j.channels) {
        if (!c.channels.some((x) => x.uuid === item.uuid)) {
          const existing = allSubs().find((x) => x.uuid === item.uuid);
          c.channels.push(existing ? Object.assign({}, existing) : { uuid: item.uuid, item_type: item.item_type, title: item.uuid });
        }
      }
    } else if (j.opt_type === 3) {
      const rm = new Set(j.channels.map((x) => x.uuid));
      c.channels = c.channels.filter((x) => !rm.has(x.uuid));
    }
    return { status: 200, text: async () => JSON.stringify({ code: 200, msg: '操作成功' }) };
  }
  if (p === '/api/v5/ting/subscribecollectionorder' && method === 'POST') {
    const j = JSON.parse(body);
    const def = state.collections.filter((c) => c.collection_type === 0);
    const byId = new Map(state.collections.filter((c) => c.collection_type !== 0).map((c) => [c.uuid, c]));
    state.collections = def.concat(j.uuids.map((id) => byId.get(id)).filter(Boolean));
    return { status: 200, text: async () => JSON.stringify({ code: 200, msg: '排序成功' }) };
  }
  if (p === '/api/v4/ting/subscribesorder' && method === 'POST') {
    const j = JSON.parse(body);
    const c = state.collections.find((x) => x.uuid === j.collection_id);
    if (!c) return { status: 404, text: async () => '' };
    const byId = new Map(c.channels.map((x) => [x.uuid, x]));
    c.channels = j.uuids.map((id) => byId.get(id)).filter(Boolean);
    // Intentionally return HTTP 200 empty body "" (real server behavior!)
    return { status: 200, text: async () => '' };
  }
  return { status: 404, text: async () => '{}' };
}

const sessionStore = {};
let clipboardText = '';
let execCopiedText = '';
let lastCreatedTextarea = null;
const sandbox = {
  String, Object, Array, Error, Boolean, Number, RegExp, JSON, Promise, Symbol, Map, Set, URL,
  Blob: class Blob { constructor(parts, opts) { this.text = parts.join(''); this.type = opts && opts.type; } },
  btoa: (s) => Buffer.from(s, 'latin1').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('latin1'),
  unescape: global.unescape,
  encodeURIComponent, decodeURIComponent, TextEncoder, Uint8Array, Uint32Array, DataView, Date, Math,
  AbortSignal: { timeout: () => undefined },
  setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 5)),
  fetch: fetchStub,
  navigator: { clipboard: { writeText: async (t) => { clipboardText = String(t); } } },
  sessionStorage: {
    setItem(k, v) { sessionStore[k] = v; },
    getItem(k) { return sessionStore[k] || null; },
    removeItem(k) { delete sessionStore[k]; },
  },
  localStorage: { setItem() { throw new Error('localStorage must not be used for flight recorder'); } },
  location: { protocol: 'https:', hostname: 'b921603.github.io', origin: 'https://b921603.github.io' },
  document: {
    documentElement: { lang: 'zh-Hant', dir: 'ltr' },
    title: '',
    getElementById: (id) => els[id] || (els[id] = el(id)),
    createElement: (tag) => {
      const node = el('_' + tag);
      if (tag === 'a') {
        node.click = () => downloads.push({ name: node.download, href: node.href });
      }
      if (tag === 'textarea') {
        node.select = () => {};
        node.setSelectionRange = () => {};
        lastCreatedTextarea = node;
      }
      return node;
    },
    execCommand: (cmd) => {
      if (cmd === 'copy' && lastCreatedTextarea) {
        execCopiedText = lastCreatedTextarea.value;
        return true;
      }
      return false;
    },
    body: { appendChild() {} },
  },
  console,
};
sandbox.URL.createObjectURL = (blob) => {
  sandbox._lastBlob = blob;
  return 'blob:' + (blob ? blob.text.length : 0);
};
sandbox.URL.revokeObjectURL = () => {};
sandbox.globalThis = sandbox;

let loadErr = null;
try {
  new Function('G', `with (G) { ${script} }`)(new Proxy(sandbox, { has: () => true, get: (t, k) => t[k] }));
} catch (e) { loadErr = e; }

(async () => {
  const fail = (m) => { console.error('✗ ' + m); process.exit(1); };
  if (loadErr) return fail('站點程式載入即炸: ' + loadErr.message);
  if (!els.go._handlers.click) return fail('go 按鈕未綁定事件');

  // 1. Test Export flow
  els.go._handlers.click();
  await new Promise((r) => setTimeout(r, 350));

  if (!fetchLog.length) return fail(`完全沒有發出請求｜畫面訊息: [${els.msg.className}] ${els.msg.textContent}`);
  for (const f of fetchLog) {
    if (/test\.cors\.workers\.dev|cors\.eu\.org/i.test(f.url)) fail('偵測到已禁用的第三方代理: ' + f.url);
    if (!f.url.includes('/health')) {
      const u = new URL(f.url);
      if (u.protocol !== 'https:' || (!f.url.includes(HOST_EN) && !f.url.includes(HOST_ES))) {
        fail(`請求 URL 形狀錯誤: ${f.url.slice(0, 120)}`);
      }
    }
  }
  const login = fetchLog.find((f) => f.url.includes('/api/v2/auth/authorize'));
  if (!login) return fail('沒有登入請求');
  const loginBody = JSON.parse(login.body || '{}');
  if (!loginBody.passhash || !String(loginBody.passhash).startsWith(PASS_PREFIX)) {
    return fail('登入 payload 缺少合法 passhash: ' + login.body);
  }
  if (login.method !== 'POST') return fail('登入不是 POST');

  if (!els.msg.className.includes('ok')) fail('匯出結束訊息非成功: ' + els.msg.className + ' ' + els.msg.textContent);
  if (els.result.style.display !== 'block') fail('結果區未顯示');
  if (!els.prev.textContent.includes('頻道甲') || !els.prev.textContent.includes('甲的簡介文字')) {
    fail('預覽缺少頻道或含關鍵字的簡介（可能遭 _isNoise 誤判）');
  }
  if (!els.prev.textContent.includes('〔Podcast〕')) fail('頻道標籤未出現在預覽');
  if (!els.chips.textContent.includes('跨夾頻道 0')) fail('匯出頁未顯示跨夾頻道數 chip: ' + els.chips.textContent);
  if (!els.stage.children.length) fail('stage 未以安全 DOM 節點更新');
  if (!sessionStore.ting_rec) fail('飛行紀錄器沒有寫入 sessionStorage');

  // Verify JSON export is Protocol v2 and stripped of checkin/PII
  els.toImport._handlers.click();
  const exportedJson = JSON.parse(els.importJson.value);
  if (exportedJson.schema !== 'ting-tree/v2') fail('匯出 JSON 非 ting-tree/v2');
  if (exportedJson.checkin !== undefined) fail('匯出 JSON 仍含 checkin');
  if (els.importJson.value.includes('SECRET_UID') || els.importJson.value.includes('SHOULD_STRIP') || els.importJson.value.includes('LEAK')) {
    fail('匯出 JSON 殘留 PII 欄位');
  }
  console.log('✓ Export E2E 通過（Protocol v2 / 零第三方代理 / 零 PII / 安全 DOM / sessionStorage）');

  // 1.5 Test AI Prompt Generator, Custom Prompt Editor, sessionStorage persistence & Reset
  if (!els.aiTemplate.value.includes('{{CHANNELS}}') || !els.aiTemplate.value.includes('一頻多夾')) {
    fail('預設 AI 提示詞模板未正確初始化');
  }
  await els.copyAiPrompt._handlers.click();
  if (!clipboardText.includes('一頻多夾') || !clipboardText.includes('"ch-1"') || clipboardText.includes('{{CHANNELS}}')) {
    fail('複製 AI 整理提示詞內容不正確');
  }
  if (!els.aiCopyStatus.textContent.includes('已複製')) fail('未顯示複製成功狀態');

  // Customize template -> persists in sessionStorage -> renders custom template -> reset restores default
  els.aiTemplate.value = 'MY_CUSTOM_AI_PROMPT\n{{CHANNELS}}';
  els.aiTemplate._handlers.input();
  if (sessionStore.ting_ai_prompt_tpl !== 'MY_CUSTOM_AI_PROMPT\n{{CHANNELS}}') fail('自訂模板未寫入 sessionStorage');
  await els.copyAiPromptAdv._handlers.click();
  if (!clipboardText.startsWith('MY_CUSTOM_AI_PROMPT\n{')) fail('自訂提示詞未正確渲染');
  els.resetAiTemplate._handlers.click();
  if (sessionStore.ting_ai_prompt_tpl !== undefined || !els.aiTemplate.value.includes('一頻多夾')) {
    fail('還原預設模板未生效');
  }
  // Test execCommand('copy') fallback when navigator.clipboard is unavailable (e.g. file:// or LAN http://)
  const savedClip = sandbox.navigator.clipboard;
  sandbox.navigator.clipboard = undefined;
  await els.copyAiPrompt._handlers.click();
  sandbox.navigator.clipboard = savedClip;
  if (!execCopiedText.includes('一頻多夾') || !execCopiedText.includes('"ch-1"')) {
    fail('navigator.clipboard 不可用時未觸發 execCommand fallback');
  }
  console.log('✓ AI 提示詞產生器 + 自訂模板 + sessionStorage + 還原預設 + execCommand 備援 測試通過');

  // 1.8 Test Tolerant JSON Hydrator: Markdown fence + AI prose + string UUIDs + unknown UUID rejection
  const aiBadUnknown = '這是結果：\n```json\n{"collections":[{"name":"全部","channels":["ch-0","ch-1","ch-2","ch-3","phantom-999"]}]}\n```';
  els.importJson.value = aiBadUnknown;
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (!els.applyDiff.disabled || !els.diffSummary.textContent.includes('phantom-999')) {
    fail('未知未訂閱 UUID 缺少 item_type 時未正確攔截: ' + els.diffSummary.textContent);
  }

  const aiFencedSimplified = [
    '幫你整理好了（已啟用一頻多夾，ch-1 跨兩夾）：',
    '```json',
    JSON.stringify({
      collections: [
        { name: '全新整理夾', description: '新建描述', channels: ['ch-3', 'ch-2', 'ch-1'] },
        { rename_from: '<img src=x onerror=alert(1)>夾一', name: '改名後的夾一', description: '更新描述', channels: ['ch-1', 'ch-0'] },
      ],
    }, null, 2),
    '```',
  ].join('\n');
  els.importJson.value = aiFencedSimplified;
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (els.applyDiff.disabled) fail('AI Markdown 區塊 + 字串 UUID 容錯補全預覽失敗: ' + els.msg.textContent + ' | ' + els.diffSummary.textContent);
  if (!els.importChips.textContent.includes('AI 容錯補全 ✓')) fail('未顯示 AI 容錯補全 chip: ' + els.importChips.textContent);
  if (!els.importChips.textContent.includes('跨夾頻道 1')) fail('AI 容錯補全後未正確計算跨夾頻道 1');
  console.log('✓ AI 回覆容錯解析（Markdown 剝離 + 字串 UUID item_type 補全 + 未知頻道攔截）測試通過');

  // 2. Test Import/Reconcile anti-unsubscribe gate (drop ch-3)
  const blockedTarget = JSON.parse(JSON.stringify(exportedJson));
  blockedTarget.collections = blockedTarget.collections.filter((c) => c.id !== 'c2');
  els.importJson.value = JSON.stringify(blockedTarget);
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (els.unsubGate.style.display !== 'block') fail('退訂安全閘門未顯示');
  if (!els.applyDiff.disabled) fail('退訂風險被攔截時 applyDiff 未停用');
  console.log('✓ Import 退訂安全閘門攔截測試通過');

  // 3. Test full Web Import/Reconcile apply (rename c1, create NewFolder, move ch-3, delete c2, reorder)
  const goodTarget = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      {
        id: 'def-0', name: '默认收藏夹', is_default: true, description: '',
        channels: [{ uuid: 'ch-0', item_type: 1, title: '預設頻道' }],
      },
      {
        name: '全新整理夾', description: '新建描述',
        channels: [
          { uuid: 'ch-3', item_type: 7, title: '頻道丙' },
          { uuid: 'ch-2', item_type: 7, title: '頻道乙' },
          { uuid: 'ch-1', item_type: 1, title: '頻道甲' },
        ],
      },
      {
        rename_from: '<img src=x onerror=alert(1)>夾一',
        name: '改名後的夾一', description: '更新描述',
        channels: [
          { uuid: 'ch-1', item_type: 1, title: '頻道甲' },
        ],
      },
    ],
  };
  els.importJson.value = JSON.stringify(goodTarget);
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (els.applyDiff.disabled) fail('合法變更 Dry-Run 後 applyDiff 未啟用: ' + els.msg.textContent);
  if (!els.importChips.textContent.includes('跨夾頻道 1')) fail('Dry-Run 未顯示跨夾頻道 1 chip: ' + els.importChips.textContent);
  if (!els.diffSummary.textContent.includes('跨夾頻道數（一頻多夾）：1')) fail('Dry-Run 摘要未含跨夾頻道數: ' + els.diffSummary.textContent);

  // Editing importJson OR clicking toImport after preview MUST disable applyDiff to prevent applying stale plan
  if (!els.importJson._handlers.input) fail('importJson 未綁定 input 事件');
  els.importJson._handlers.input();
  if (!els.applyDiff.disabled) fail('編輯 importJson 後未停用 applyDiff');

  // Re-preview goodTarget, then test toImport state invalidation (must disable applyDiff!)
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (els.applyDiff.disabled) fail('重新預覽後 applyDiff 未啟用');
  els.toImport._handlers.click();
  if (!els.applyDiff.disabled) fail('點選「→ 載入整理」覆寫 JSON 後未停用 applyDiff（可能誤套用舊目標）');

  // Restore goodTarget and re-preview before apply
  els.importJson.value = JSON.stringify(goodTarget);
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (els.applyDiff.disabled) fail('還原目標重新預覽後 applyDiff 未啟用');

  const dlBefore = downloads.length;
  els.applyDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 500));

  if (downloads.length <= dlBefore || !downloads[downloads.length - 1].name.includes('ting-backup-')) {
    fail('套用前未自動觸發備份下載');
  }
  if (!els.msg.className.includes('ok') || !els.msg.textContent.includes('0')) {
    fail('Web 套用未達成最終零差異驗證: ' + els.msg.className + ' ' + els.msg.textContent);
  }
  if (!els.importChips.textContent.includes('差異歸零 ✓') || !els.importChips.textContent.includes('跨夾頻道 1')) {
    fail('套用完成後 importChips 未更新為最新狀態: ' + els.importChips.textContent);
  }
  if (!els.applyDiff.disabled) fail('套用完成後 applyDiff 應保持停用');
  // Verify empty-body 200 "" subscribesorder succeeded and exact order + multi-collection membership match
  const newCol = state.collections.find((c) => c.title === '全新整理夾');
  if (!newCol || newCol.channels.map((x) => x.uuid).join(',') !== 'ch-3,ch-2,ch-1') {
    fail('新建夾頻道排序不符預期: ' + JSON.stringify(newCol));
  }
  const renamedCol = state.collections.find((c) => c.uuid === 'c1' && c.title === '改名後的夾一');
  if (!renamedCol || !renamedCol.channels.some((x) => x.uuid === 'ch-1')) fail('一頻多夾歸屬未在原夾保留');
  if (state.collections.some((c) => c.uuid === 'c2')) fail('舊夾 c2 未刪除');

  console.log('✓ Import/Reconcile Web E2E 通過（自動備份 + 6 階段套用 + 200 空回應排序 + 最終零差異驗證）');

  // 4. Test Web allowNewSubscribes=false anti-hallucination guard (blocks fabricated { uuid, item_type: 7 })
  els.noNewSubscribes.checked = true;
  els.noNewSubscribes._handlers.change();
  const fabricatedPayload = {
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { id: 'def-0', name: '默认收藏夹', is_default: true, channels: [{ uuid: 'ch-0', item_type: 1 }] },
      { name: '全新整理夾', channels: ['ch-3', 'ch-2', 'ch-1', { uuid: 'fake-hallucinated-999', item_type: 7 }] },
      { id: 'c1', name: '改名後的夾一', channels: ['ch-1'] },
    ],
  };
  els.importJson.value = JSON.stringify(fabricatedPayload);
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 250));
  if (!els.applyDiff.disabled || !els.diffSummary.textContent.includes('fake-hallucinated-999') || !els.importChips.textContent.includes('防幻覺守衛攔截')) {
    fail('Web 防幻覺守衛未攔截偽造新頻道或未顯示防幻覺 chip: ' + els.importChips.textContent + ' | ' + els.diffSummary.textContent);
  }
  if (!els.msg.className.includes('warn')) fail('Web 防幻覺守衛訊息樣式應為 warn: ' + els.msg.className);
  els.noNewSubscribes.checked = false;
  els.noNewSubscribes._handlers.change();
  console.log('✓ Web 防幻覺守衛（allowNewSubscribes=false）攔截偽造 UUID 測試通過');

  // 5. Test Web Merge Import mode + pre-write remote verification (real HTTP 500 empty body rejected cleanly, valid merged with 0 removals/deletes)
  els.importMode.value = 'merge';
  els.importMode._handlers.change();
  els.mergeStrategy.value = 'merge';
  els.verifyNewChannels.checked = true;

  // 5a. Bogus new UUID returning real upstream HTTP 500 empty body "" must report HTTP 500 (NOT BUSY!) and NOT retry across portals
  const beforeBogusLen = fetchLog.length;
  els.importJson.value = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [{ name: '朋友推薦', channels: [{ uuid: 'bogus-500-empty', item_type: 7 }] }],
  });
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 300));
  const bogusCalls = fetchLog.slice(beforeBogusLen).filter((f) => f.url.includes('/api/v5/ting/channelgroup/bogus-500-empty'));
  if (!els.applyDiff.disabled || !els.diffSummary.textContent.includes('HTTP 500') || els.diffSummary.textContent.includes('BUSY')) {
    fail('Web 寫入前遠端驗證未正確回報 HTTP 500 空回應: ' + els.diffSummary.textContent);
  }
  if (bogusCalls.length !== 1) {
    fail('HTTP 500 空回應不應在多通道/多入口反覆重試: calls=' + bogusCalls.length);
  }

  // 5b. Valid new UUID merges cleanly EVEN WHEN local relay advertises legacy GET/POST-only capabilities (must fail over PUT to S1!)
  sandbox._localHealthPayload = { ok: true, mode: 'local', version: '1.9.0', methods: ['GET', 'POST'], hosts_count: 2 };
  sandbox._localRejectWriteMethods = true;
  const beforeMergeLen = fetchLog.length;
  els.importJson.value = JSON.stringify({
    schema: 'ting-tree/v2',
    lang: 'en',
    collections: [
      { name: '改名後的夾一', channels: [{ uuid: 'ch-merge-valid', item_type: 7, title: 'Valid Shared Show' }] },
      { name: '朋友分享夾', channels: [{ uuid: 'ch-merge-valid', item_type: 7, title: 'Valid Shared Show' }] },
    ],
  });
  els.previewDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 300));
  if (els.applyDiff.disabled) fail('Web 合併匯入合法預覽後 applyDiff 未啟用: ' + els.msg.textContent + ' | ' + els.diffSummary.textContent);
  els.applyDiff._handlers.click();
  await new Promise((r) => setTimeout(r, 500));
  sandbox._localHealthPayload = null;
  sandbox._localRejectWriteMethods = false;
  const mergePutCalls = fetchLog.slice(beforeMergeLen).filter((f) => f.method === 'PUT');
  if (mergePutCalls.some((f) => f.url.startsWith('http://127.0.0.1:8788/'))) {
    fail('Web 能力握手未跳過不支援 PUT 的本地通道: ' + JSON.stringify(mergePutCalls.map((x) => x.url)));
  }
  if (!els.msg.className.includes('ok') || !els.msg.textContent.includes('0')) {
    fail('Web 合併匯入套用未達零差異: ' + els.msg.textContent);
  }
  const mergedExisting = state.collections.find((c) => c.uuid === 'c1');
  if (!mergedExisting || mergedExisting.channels.map((x) => x.uuid).join(',') !== 'ch-1,ch-merge-valid') {
    fail('Web 合併匯入未保留既有頻道並附加新頻道: ' + JSON.stringify(mergedExisting));
  }
  if (!state.collections.some((c) => c.title === '朋友分享夾')) {
    fail('Web 合併匯入未建立新收藏夾');
  }
  console.log('✓ Web 合併匯入（Merge Mode + HTTP 500 遠端驗證 + /health 能力握手故障轉移 + 零差異）測試通過');

  // 6. Test 4-language listening (fr & de) exports use proper ting_fr / ting_de UA headers
  const UA_HDR = B('RXVkaWNVc2VyQWdlbnQ=');
  for (const testLang of ['fr', 'de']) {
    const beforeLen = fetchLog.length;
    els.lang.value = testLang;
    els.lang._handlers.change();
    els.go._handlers.click();
    await new Promise((r) => setTimeout(r, 350));
    if (!els.msg.className.includes('ok')) fail(`${testLang} 匯出失敗: ${els.msg.textContent}`);
    const newCalls = fetchLog.slice(beforeLen);
    const hasTag = newCalls.some((f) => f.headers && String(f.headers[UA_HDR] || '').includes(`_ting_${testLang}_desktop`));
    if (!hasTag) fail(`${testLang} 匯出未使用 ting_${testLang} UA 標頭`);
  }
  console.log('✓ Web 四語聽力（fr / de）UA 標頭與匯出流程測試通過');

  // 7. Test 6-core UI locale switching, RTL (ar) BiDi direction, and 249-language searchable combobox
  for (const [loc, expectedTab] of [['en', 'Export Backup'], ['es', 'Exportar copia'], ['fr', 'Exporter'], ['de', 'Backup exportieren'], ['zh-Hans', '导出备份']]) {
    els.uiLangSelect.value = loc;
    els.uiLangSelect._handlers.change();
    await new Promise((r) => setTimeout(r, 20));
    if (sandbox.document.documentElement.lang !== loc) fail(`UI lang 未切換為 ${loc}`);
    if (sandbox.document.documentElement.dir !== 'ltr') fail(`${loc} 排版方向應為 ltr`);
    if (!els.tabExportBtn.textContent.includes(expectedTab)) fail(`${loc} 分頁標題未更新: ${els.tabExportBtn.textContent}`);
  }
  // Test RTL Arabic (ungenerated lazy locale -> falls back to en text while setting dir="rtl")
  // First verify an ambiguous 1-letter query ("s") does NOT thrash UI away from zh-Hans
  els.uiLangSearch.value = 's';
  els.uiLangSearch._handlers.input();
  await new Promise((r) => setTimeout(r, 20));
  if (sandbox.document.documentElement.lang !== 'zh-Hans') {
    fail('模糊單字元搜尋不應誤切換 UI 語系: ' + sandbox.document.documentElement.lang);
  }
  // Exact native search ("العربية") switches immediately to RTL ar
  els.uiLangSearch.value = 'العربية';
  els.uiLangSearch._handlers.input();
  await new Promise((r) => setTimeout(r, 20));
  if (els.uiLangSelect.value !== 'ar') fail('249 語搜尋框未能命中阿拉伯語 ar: ' + els.uiLangSelect.value);
  if (sandbox.document.documentElement.dir !== 'rtl' || sandbox.document.documentElement.lang !== 'ar') {
    fail(`RTL ar 切換異常: lang=${sandbox.document.documentElement.lang}, dir=${sandbox.document.documentElement.dir}`);
  }
  if (els.uiLangNotice.style.display !== 'block') fail('未翻譯語系未顯示 fallback 提示');
  // Zero-match search ("zzz-none") + clearing search must preserve active "ar" instead of resetting to zh-Hant
  els.uiLangSearch.value = 'zzz-none';
  els.uiLangSearch._handlers.input();
  els.uiLangSearch.value = '';
  els.uiLangSearch._handlers.input();
  if (els.uiLangSelect.value !== 'ar') fail('清空無結果搜尋後應保留原選中語系 ar，實際: ' + els.uiLangSelect.value);
  // Switch back to zh-Hant
  els.uiLangSelect.value = 'zh-Hant';
  els.uiLangSelect._handlers.change();
  await new Promise((r) => setTimeout(r, 20));
  if (sandbox.document.documentElement.dir !== 'ltr') fail('切回 zh-Hant 後 dir 未還原 ltr');
  console.log('✓ Web 6 語系切換 + RTL (ar) 排版方向 + 249 語搜尋下拉選單測試通過');

  // 8. Test No-Login Studio Tab: Starter Template + Blueprint Prompt + Strip Example Channels
  els.tabStudioBtn._handlers.click();
  if (els.authSection.style.display !== 'none') fail('免登入 Studio 分頁未隱藏帳密輸入區');
  const firstStarterBtn = els.starterGrid.children.find((b) => b.getAttribute('data-starter-id') === 'starter_minimal_10');
  if (!firstStarterBtn || !firstStarterBtn._handlers.click) fail('新手空夾模板按鈕未渲染');
  firstStarterBtn._handlers.click();
  const starterDoc = JSON.parse(els.importJson.value);
  if (starterDoc.collections.length !== 10 || !els.noNewSubscribes.checked) {
    fail('載入 starter_minimal_10 模板結果不符預期');
  }
  // Inject fabricated example channel and verify one-click stripExampleChannels
  starterDoc.collections[1].channels.push({ uuid: 'ai-fake-show-1', item_type: 7, title: 'Hallucinated' });
  els.importJson.value = JSON.stringify(starterDoc);
  els.stripExamplesBtn._handlers.click();
  const strippedDoc = JSON.parse(els.importJson.value);
  if (strippedDoc.collections[1].channels.length !== 0) fail('stripExamplesBtn 未清除虛構範例頻道');
  console.log('✓ Web 免登入 Studio 分頁（新手模板 + 一鍵清除虛構範例頻道）測試通過');

  // 9. Test AST L1 Cross-Language Translation + Live Upload Scrubbing (strips ch-2 personal upload!)
  els.tabStudioBtn._handlers.click();
  els.subTranslateBtn._handlers.click();
  els.trFillExportBtn._handlers.click();
  await els.trCheckUploadsBtn._handlers.click();
  if (!els.trUploadsStatus.textContent.includes('1')) fail('線上個人上傳檢查未偵測到 1 筆上傳 UUID: ' + els.trUploadsStatus.textContent);
  els.trTargetLang.value = 'en';
  els.trMode.value = 'share';
  const srcForTr = JSON.parse(els.trSourceJson.value);
  const trItems = srcForTr.collections.map((c, idx) => ({ idx, kind: 'col', name: 'EN Folder ' + idx, description: 'EN Desc ' + idx }));
  els.trTranslatedAst.value = JSON.stringify(trItems);
  els.trApplyBtn._handlers.click();
  const converted = JSON.parse(els.trOutputJson.value);
  if (converted.account !== undefined || converted.integrity !== undefined) fail('share 模式未清除 account / integrity');
  if (converted.collections.some((c) => c.channels.some((ch) => ch.uuid === 'ch-2'))) {
    fail('share 模式未剝離個人上傳頻道 ch-2');
  }
  console.log('✓ Web AST 跨語轉換 + 線上個人上傳去敏剝離測試通過');

  // 10. Test Inbox Triage incremental merge
  els.subPlannerBtn._handlers.click();
  els.plannerMode.value = 'inbox_triage';
  els.plannerMode._handlers.change();
  const currentExport = JSON.parse(els.trSourceJson.value);
  const targetFolderName = currentExport.collections.find((c) => !c.is_default).name;
  els.triageJsonInput.value = JSON.stringify({
    assignments: [{ uuid: 'ch-0', folders: [targetFolderName] }],
    keep_in_inbox: [],
  });
  els.applyTriageBtn._handlers.click();
  const triagedDoc = JSON.parse(els.importJson.value);
  const triagedDef = triagedDoc.collections.find((c) => c.is_default);
  const triagedTarget = triagedDoc.collections.find((c) => c.name === targetFolderName);
  if (triagedDef.channels.some((ch) => ch.uuid === 'ch-0')) fail('inbox_triage 未將已分類頻道移出收件匣');
  if (!triagedTarget.channels.some((ch) => ch.uuid === 'ch-0')) fail('inbox_triage 未將頻道放入目標夾');
  console.log('✓ Web 收件匣增量分類（inbox_triage）合併測試通過');
  console.log('✓✓✓ 全站端到端測試全綠');
})().catch((e) => { console.error('✗ 例外:', e); process.exit(1); });
