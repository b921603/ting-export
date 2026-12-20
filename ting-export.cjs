#!/usr/bin/env node
'use strict';
/* 訂閱與收藏夾分類樹 匯出備份 & 宣告式對帳整理工具（CLI）。
 * 用法：
 *   node ting-export.cjs [export] -u <帳號> -p <密碼> [-l en|es|fr|de] [-o 輸出.md] [--json 輸出.json]
 *   node ting-export.cjs reconcile -i <目標.v2.json> [-l en|es|fr|de] [--mode replace|merge] [--merge-strategy merge|suffix]
 *        [--no-new-subscribes] [--verify-new-channels] [--rename-default] [--apply] [--allow-unsubscribe] [--backup 備份.json]
 * 環境變數：TING_ACCOUNT / TING_PASSWORD / TING_RUNTIME（選用）。 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const Products = require('./lib/products.cjs');
const Langs = require('./lib/languages.cjs');
const X = require('./lib/client.cjs');
const P = require('./lib/protocol.cjs');
const AI = require('./lib/ai-helper.cjs');
const R = require('./lib/reconcile.cjs');
const Tr = require('./lib/translate.cjs');

const VALUE_FLAGS = new Set([
  '-u', '--user',
  '-p', '--pass',
  '-l', '--lang',
  '-o', '--out',
  '--json',
  '-i', '--input',
  '--backup',
  '--batch-size',
  '--mode',
  '--merge-strategy',
  '--suffix-label',
  '--ui-lang',
  '--to',
  '--target-product',
  '--ast-out',
  '--prompt-out',
  '--apply-ast',
]);

function parseArgs(argv) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    const eq = tok.startsWith('--') ? tok.indexOf('=') : -1;
    if (eq > 0) {
      const key = tok.slice(0, eq);
      const val = tok.slice(eq + 1);
      opts[key] = val;
      continue;
    }
    if (VALUE_FLAGS.has(tok)) {
      if (i + 1 >= argv.length) {
        throw new Error(`參數 ${tok} 缺少值`);
      }
      // Accept values starting with '-' (e.g. passwords like "-secret")
      opts[tok] = argv[++i];
      continue;
    }
    if (tok.startsWith('-')) {
      opts[tok] = true;
      continue;
    }
    positional.push(tok);
  }
  return { opts, positional };
}

function getOpt(opts, longName, shortName) {
  if (opts['--' + longName] !== undefined) return opts['--' + longName];
  if (shortName && opts['-' + shortName] !== undefined) return opts['-' + shortName];
  return undefined;
}

function printHelp() {
  console.log([
    'ting-export v2.3 — 四語聽力（英／西／法／德）訂閱與收藏夾分類樹 匯出備份、AI 規劃、跨語轉換與整理工具',
    '',
    '用法：',
    '  匯出（唯讀）：',
    '    node ting-export.cjs [export] -u <帳號> -p <密碼> [-l en|es|fr|de|<實驗代碼>] [--ui-lang <bcp47>] [-o <檔.md>] [--json <檔.json>] [--no-cache]',
    '',
    '  跨語轉換與去敏分享：',
    '    node ting-export.cjs convert -i <來源.v2.json> [--to <bcp47>] [--mode share|in_place|skeleton]',
    '        [--target-product en|es|fr|de] [--ast-out <ast.json>] [--prompt-out <prompt.txt>]',
    '        [--apply-ast <translated.json>] [--strip-uploads -u <帳號> -p <密碼>] [-o <輸出.v2.json>]',
    '',
    '  匯入／對帳整理（預設 Dry-Run 預覽，需加 --apply 才正式寫入）：',
    '    node ting-export.cjs reconcile -i <目標.v2.json> [-u <帳號> -p <密碼>] [-l en|es|fr|de]',
    '        [--mode replace|merge] [--merge-strategy merge|suffix] [--no-new-subscribes]',
    '        [--verify-new-channels] [--rename-default] [--apply] [--allow-unsubscribe]',
    '        [--backup <快照.json>] [--batch-size 25] [--no-cache]',
    '',
    '  本地網頁通道：',
    '    node relay-cli.cjs   （或 npx github:b921603/ting-export relay）',
    '',
    '環境變數：TING_ACCOUNT、TING_PASSWORD、TING_RUNTIME（選用）',
  ].join('\n'));
}

function ensureDir(filePath) {
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}

function timeStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

async function runExport(opts) {
  const user = getOpt(opts, 'user', 'u') || process.env.TING_ACCOUNT;
  const pass = getOpt(opts, 'pass', 'p') || process.env.TING_PASSWORD;
  const rawLang = String(getOpt(opts, 'lang', 'l') || 'en').trim().toLowerCase();
  const prod = Products.resolveProduct(rawLang);
  const outArg = getOpt(opts, 'out', 'o');
  const jsonArg = getOpt(opts, 'json');
  const uiLangRaw = getOpt(opts, 'ui-lang');
  const uiLang = uiLangRaw ? (Langs.canonicalizeLocale(uiLangRaw) || 'zh-Hant') : 'zh-Hant';
  const noCache = Boolean(opts['--no-cache']);

  if (!user || !pass) {
    console.error('用法：node ting-export.cjs -u <帳號> -p <密碼> [-l en|es|fr|de] [-o 輸出.md] [--json 輸出.json]');
    process.exit(2);
  }
  if (!prod) {
    console.error('-l 不支援的語言代碼：' + rawLang + '（支援 en / es / fr / de 或 2–8 碼小寫實驗代碼）');
    process.exit(2);
  }
  const lang = prod.id;

  let mdOut = null;
  let jsonOut = jsonArg || null;
  if (outArg) {
    if (outArg.toLowerCase().endsWith('.json')) jsonOut = outArg;
    else mdOut = outArg;
  } else if (!jsonOut) {
    const base = path.join(process.cwd(), `ting-tree-${lang}-${dateStamp()}`);
    mdOut = base + '.md';
    jsonOut = base + '.v2.json';
  }

  console.log(`[1/3] 登入 ${prod.label}${prod.experimental ? '（實驗模式）' : ''}…`);
  const cacheFile = noCache ? null : path.join(os.homedir(), '.ting-export', `token-${lang}-${X.accountKey(user)}.json`);
  const sess = await X.openSession(lang, user, pass, cacheFile, (m) => console.log('  ' + m));
  if (sess.error) { console.error('✗ ' + sess.error); process.exit(1); }
  console.log(`  登入 OK（${sess.fromCache ? '使用快取憑證' : (noCache ? '未快取憑證' : '新憑證已快取')}）`);

  console.log('[2/3] 讀取收藏夾、頻道與訂閱總表…');
  const masked = X.maskAccount(user);
  const { doc, error } = await X.exportTree(sess, (m) => console.log(m), {
    accountMasked: masked,
    forceExperimental: Boolean(opts['--force-experimental']),
  });
  if (error || !doc) { console.error('✗ ' + (error || '匯出失敗')); process.exit(1); }

  console.log('[3/3] 寫入輸出檔…');
  const written = [];
  if (mdOut) {
    ensureDir(mdOut);
    fs.writeFileSync(mdOut, X.toMarkdown(doc, { locale: uiLang }), 'utf8');
    written.push(mdOut);
  }
  if (jsonOut) {
    ensureDir(jsonOut);
    fs.writeFileSync(jsonOut, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    written.push(jsonOut);
  }

  const integ = doc.integrity;
  const multi = integ.multi_collection_channels != null ? integ.multi_collection_channels : P.countMultiCollectionChannels(doc.collections);
  console.log(`✓ 完成：${integ.collections_total} 個收藏夾 / ${integ.unique_channels} 個不重複頻道（${integ.total_memberships} 筆歸屬、跨夾 ${multi} 頻道，complete=${integ.complete}）`);
  for (const f of written) console.log('  → ' + f);
  if (integ.child_count_drifts && integ.child_count_drifts.length) {
    console.log(`  ⚠ 伺服器列表計數偏差（非致命）：${integ.child_count_drifts.length} 夾`);
  }
  if (!integ.complete) {
    console.error(`  ⚠ 完整性警告：failed=${integ.collections_failed}, orphans=${integ.orphans.length}, mismatches=${integ.detail_mismatches.length}`);
    if (!opts['--allow-incomplete']) process.exit(1);
  }
}

async function runReconcile(opts) {
  const inputFile = getOpt(opts, 'input', 'i');
  const user = getOpt(opts, 'user', 'u') || process.env.TING_ACCOUNT;
  const pass = getOpt(opts, 'pass', 'p') || process.env.TING_PASSWORD;
  const apply = Boolean(opts['--apply']);
  const allowUnsubscribe = Boolean(opts['--allow-unsubscribe']);
  const allowNewSubscribes = !Boolean(opts['--no-new-subscribes']);
  const renameDefault = Boolean(opts['--rename-default']);
  const mode = String(getOpt(opts, 'mode') || 'replace').trim().toLowerCase();
  const mergeStrategy = String(getOpt(opts, 'merge-strategy') || 'merge').trim().toLowerCase();
  const suffixLabel = getOpt(opts, 'suffix-label') || ' (Import)';
  const verifyNewChannels = opts['--no-verify-new-channels']
    ? false
    : (Boolean(opts['--verify-new-channels']) || mode === 'merge');
  const noCache = Boolean(opts['--no-cache']);
  const batchSizeRaw = getOpt(opts, 'batch-size');
  const batchSize = batchSizeRaw !== undefined ? Number(batchSizeRaw) : R.DEFAULT_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 35) {
    console.error('✗ --batch-size 必須為 1 到 35 之間的整數');
    process.exit(2);
  }
  if (mode !== 'replace' && mode !== 'merge') {
    console.error('✗ --mode 僅接受 replace 或 merge');
    process.exit(2);
  }
  if (mergeStrategy !== 'merge' && mergeStrategy !== 'suffix') {
    console.error('✗ --merge-strategy 僅接受 merge 或 suffix');
    process.exit(2);
  }

  if (!inputFile) {
    console.error('用法：node ting-export.cjs reconcile -i <目標.v2.json> [-u <帳號> -p <密碼>] [-l en|es|fr|de] [--mode replace|merge] [--apply]');
    process.exit(2);
  }
  if (!fs.existsSync(inputFile)) {
    console.error('✗ 找不到目標檔案：' + inputFile);
    process.exit(2);
  }

  const rawText = fs.readFileSync(inputFile, 'utf8');
  const extracted = AI.extractJsonText(rawText);
  if (!extracted.ok) {
    console.error('✗ 目標檔 JSON 解析失敗：' + extracted.error);
    process.exit(2);
  }
  const parsedRaw = extracted.data;
  if (!Array.isArray(parsedRaw.collections)) {
    console.error('✗ 目標檔驗證失敗：\n  - 缺少 collections 陣列');
    process.exit(2);
  }

  const rawLang = String(getOpt(opts, 'lang', 'l') || parsedRaw.lang || 'en').trim().toLowerCase();
  const prod = Products.resolveProduct(rawLang);
  if (!prod) {
    console.error('-l 不支援的語言代碼：' + rawLang + '（支援 en / es / fr / de 或 2–8 碼小寫實驗代碼）');
    process.exit(2);
  }
  const lang = prod.id;
  if (!user || !pass) {
    console.error('✗ 請以 -u/-p 或環境變數 TING_ACCOUNT / TING_PASSWORD 提供帳號密碼');
    process.exit(2);
  }

  console.log(`[1/4] 登入 ${prod.label}${prod.experimental ? '（實驗模式）' : ''}…`);
  const cacheFile = noCache ? null : path.join(os.homedir(), '.ting-export', `token-${lang}-${X.accountKey(user)}.json`);
  const sess = await X.openSession(lang, user, pass, cacheFile, (m) => console.log('  ' + m));
  if (sess.error) { console.error('✗ ' + sess.error); process.exit(1); }
  console.log(`  登入 OK（${sess.fromCache ? '使用快取憑證' : (noCache ? '未快取憑證' : '新憑證已快取')}）`);

  console.log('[2/4] 匯出目前線上快照並自動備份…');
  const masked = X.maskAccount(user);
  const { doc: liveDoc, error } = await X.exportTree(sess, (m) => console.log(m), {
    accountMasked: masked,
    forceExperimental: Boolean(opts['--force-experimental']),
  });
  if (error || !liveDoc) { console.error('✗ ' + (error || '線上快照讀取失敗')); process.exit(1); }

  const backupPath = getOpt(opts, 'backup') || path.join(process.cwd(), `ting-backup-${lang}-${timeStamp()}.v2.json`);
  ensureDir(backupPath);
  fs.writeFileSync(backupPath, JSON.stringify(liveDoc, null, 2) + '\n', 'utf8');
  console.log('  ✓ 事前快照已自動備份 → ' + backupPath);

  const hydrated = AI.hydrateDesiredDocument(rawText, liveDoc, {
    lang,
    allowNewSubscribes,
    preserveDefaultName: renameDefault,
    omitDefaultInbox: mode === 'merge',
  });
  if (!hydrated.ok) {
    if (hydrated.blocked_code === 'NEW_SUBSCRIBES_BLOCKED') {
      console.error('🛑 防幻覺守衛攔截（禁止新增未訂閱頻道，未執行任何寫入）：\n  - ' + hydrated.errors.join('\n  - '));
      process.exit(3);
    }
    console.error('✗ 目標檔驗證失敗：\n  - ' + hydrated.errors.join('\n  - '));
    process.exit(2);
  }
  if (hydrated.stats.strippedProse || hydrated.stats.repairedJson || hydrated.stats.hydratedChannels > 0 || hydrated.stats.defaultedInbox || hydrated.stats.deduplicatedInCol > 0) {
    const notes = [];
    if (hydrated.stats.strippedProse) notes.push('已剝離外圍 Markdown／說明文字');
    if (hydrated.stats.repairedJson) notes.push('已清理註解／尾隨逗號');
    if (hydrated.stats.hydratedChannels > 0) notes.push(`自動補全 ${hydrated.stats.hydratedChannels} 筆頻道 item_type 與中繼資料`);
    if (hydrated.stats.deduplicatedInCol > 0) notes.push(`已去除同夾重複 ${hydrated.stats.deduplicatedInCol} 筆`);
    if (hydrated.stats.defaultedInbox) notes.push('未列出的預設收件匣視為清空 []');
    console.log('  ✓ 容錯解析：' + notes.join('；'));
  }
  const desiredDoc = hydrated.doc;

  console.log(`[3/4] 計算差異計畫（Dry-Run Diff，mode=${mode}${mode === 'merge' ? ', strategy=' + mergeStrategy : ''}）…`);
  const planOpts = {
    mode,
    conflictStrategy: mergeStrategy,
    suffixLabel,
    allowUnsubscribe,
    allowNewSubscribes,
    renameDefault,
  };
  const plan = R.planReconcile(liveDoc, desiredDoc, planOpts);
  console.log(R.formatPlanSummary(plan));

  if (!plan.ok) process.exit(2);
  if (plan.blocked) process.exit(3);

  const adapter = X.createAdapter(sess, (m) => console.log('  ' + m), {
    accountMasked: masked,
    forceExperimental: Boolean(opts['--force-experimental']),
  });
  if (verifyNewChannels && plan.new_subscribes.length > 0) {
    console.log(`  [Pre-Write] 遠端驗證 ${plan.new_subscribes.length} 個新頻道 UUID…`);
    const vres = await R.verifyNewChannels(adapter, plan, liveDoc.lang);
    if (!vres.ok) {
      console.error('✗ 寫入前遠端驗證失敗（未執行任何寫入）：');
      for (const r of vres.rejected) {
        console.error(`  - ${r.uuid} [${r.reason}]: ${r.message}`);
      }
      process.exit(3);
    }
    console.log(`  ✓ ${vres.verified.length} 個新頻道遠端驗證通過`);
  }

  if (!apply) {
    console.log('\n[Dry-Run 模式] 未寫入任何變更。確認無誤後請加上 --apply 正式套用。');
    return;
  }

  console.log('\n[4/4] 執行 6 階段安全套用…');
  const result = await R.applyReconcile(
    adapter,
    liveDoc,
    desiredDoc,
    Object.assign({}, planOpts, { verifyNewChannels: false, batchSize }),
    (msg) => console.log('  ' + msg)
  );

  if (result.noop) {
    console.log('✓ 線上狀態已與目標一致，無需變更。');
    return;
  }
  if (result.zero_diff) {
    console.log('✓✓ 套用完成並通過最終零差異驗證！');
    return;
  }
  console.error('✗ 套用完成但最終驗證仍有殘餘差異：');
  console.error(R.formatPlanSummary(result.remaining_diff));
  process.exit(4);
}

async function runConvert(opts) {
  const inputFile = getOpt(opts, 'input', 'i');
  const toLangRaw = getOpt(opts, 'to') || 'en';
  const mode = String(getOpt(opts, 'mode') || 'share').trim().toLowerCase();
  const targetProduct = getOpt(opts, 'target-product') || undefined;
  const astOut = getOpt(opts, 'ast-out');
  const promptOut = getOpt(opts, 'prompt-out');
  const applyAstFile = getOpt(opts, 'apply-ast');
  const stripUploads = Boolean(opts['--strip-uploads']);
  const preservePrefix = !Boolean(opts['--no-preserve-prefix']);
  const includeChannelMeta = Boolean(opts['--include-channel-meta']);
  const outArg = getOpt(opts, 'out', 'o');

  if (!inputFile) {
    console.error('用法：node ting-export.cjs convert -i <來源.v2.json> [--to <bcp47>] [--mode share|in_place|skeleton] [--target-product en|es|fr|de] [--ast-out <ast.json>] [--apply-ast <translated.json>] [--strip-uploads] [-o <輸出.v2.json>]');
    process.exit(2);
  }
  if (!fs.existsSync(inputFile)) {
    console.error('✗ 找不到來源檔案：' + inputFile);
    process.exit(2);
  }
  if (!Tr.VALID_MODES.has(mode)) {
    console.error('✗ --mode 僅接受 share / in_place / skeleton');
    process.exit(2);
  }
  const targetLangObj = Langs.resolveLanguage(toLangRaw);
  if (!targetLangObj) {
    console.error('✗ 不支援的目標語言代碼：' + toLangRaw);
    process.exit(2);
  }

  const rawText = fs.readFileSync(inputFile, 'utf8');
  const extracted = AI.extractJsonText(rawText);
  if (!extracted.ok || !Array.isArray(extracted.data.collections)) {
    console.error('✗ 來源檔不是合法的 Protocol v2 JSON：' + (extracted.error || '缺少 collections'));
    process.exit(2);
  }
  const srcDoc = extracted.data;

  // Step A: AST extraction and/or L1 translation prompt export
  if (astOut || promptOut) {
    const ast = Tr.extractTranslationAst(srcDoc, { preservePrefix, includeChannelMeta });
    if (!ast.ok) {
      console.error('✗ AST 提取失敗：' + ast.errors.join('; '));
      process.exit(2);
    }
    if (astOut) {
      ensureDir(astOut);
      fs.writeFileSync(astOut, JSON.stringify(ast.items, null, 2) + '\n', 'utf8');
      console.log(`✓ AST 已輸出（${ast.count} 筆）→ ${astOut}`);
    }
    if (promptOut) {
      const built = Tr.buildTranslationPrompt(ast, targetLangObj);
      ensureDir(promptOut);
      fs.writeFileSync(promptOut, built.prompt + '\n', 'utf8');
      console.log(`✓ L1 翻譯提示詞已輸出（${built.itemCount} 筆 → ${targetLangObj.code}）→ ${promptOut}`);
    }
    if (!applyAstFile && !outArg) return;
  }

  // Step B: Optional live upload list fetch for --strip-uploads
  let uploadedUuids = null;
  let uploadsChecked = false;
  if (stripUploads) {
    const user = getOpt(opts, 'user', 'u') || process.env.TING_ACCOUNT;
    const pass = getOpt(opts, 'pass', 'p') || process.env.TING_PASSWORD;
    const rawLang = String(getOpt(opts, 'lang', 'l') || srcDoc.lang || 'en').trim().toLowerCase();
    const prod = Products.resolveProduct(rawLang);
    if (!user || !pass) {
      console.error('✗ 使用 --strip-uploads 需提供 -u/-p 或 TING_ACCOUNT / TING_PASSWORD');
      process.exit(2);
    }
    if (!prod) {
      console.error('✗ 不支援的語言代碼：' + rawLang);
      process.exit(2);
    }
    const noCache = Boolean(opts['--no-cache']);
    const cacheFile = noCache ? null : path.join(os.homedir(), '.ting-export', `token-${prod.id}-${X.accountKey(user)}.json`);
    const sess = await X.openSession(prod.id, user, pass, cacheFile, (m) => console.log('  ' + m));
    if (sess.error) { console.error('✗ ' + sess.error); process.exit(1); }
    const up = await X.getUploadedChannels(sess);
    if (!up.ok) { console.error('✗ 讀取個人上傳清單失敗：' + up.error); process.exit(1); }
    uploadedUuids = new Set(up.uuids);
    uploadsChecked = true;
    console.log(`✓ 已取得個人上傳清單：${uploadedUuids.size} 筆私有上傳 UUID`);
  }

  let res;
  if (applyAstFile) {
    if (!fs.existsSync(applyAstFile)) {
      console.error('✗ 找不到翻譯 AST 檔案：' + applyAstFile);
      process.exit(2);
    }
    const translatedRaw = fs.readFileSync(applyAstFile, 'utf8');
    res = Tr.applyTranslationAst(srcDoc, translatedRaw, {
      mode,
      targetLang: targetLangObj.code,
      targetProduct,
      preservePrefix,
      includeChannelMeta,
      uploadedUuids,
      uploadsChecked,
    });
  } else {
    res = Tr.prepareDocumentMode(srcDoc, {
      mode,
      targetLang: targetLangObj.code,
      targetProduct,
      uploadedUuids,
      uploadsChecked,
    });
  }

  if (!res.ok) {
    console.error('✗ 轉換失敗：\n  - ' + res.errors.join('\n  - '));
    process.exit(2);
  }
  for (const w of res.warnings) console.warn('⚠ ' + w);

  const dest = outArg || path.join(
    process.cwd(),
    `ting-converted-${res.doc.lang || 'en'}-${mode}-${targetLangObj.code}.v2.json`
  );
  ensureDir(dest);
  if (dest.toLowerCase().endsWith('.md')) {
    fs.writeFileSync(dest, X.toMarkdown(res.doc, { locale: targetLangObj.code }), 'utf8');
  } else {
    fs.writeFileSync(dest, JSON.stringify(res.doc, null, 2) + '\n', 'utf8');
  }
  console.log(`✓ 轉換完成（mode=${res.mode}, lang=${res.doc.lang}, cols=${res.doc.collections.length}, stripped_uploads=${res.strippedUploadsCount}）→ ${dest}`);
}

async function main(argv) {
  const { opts, positional } = parseArgs(argv);
  if (opts['--help'] || opts['-h']) {
    printHelp();
    return;
  }
  const cmd = positional[0] || 'export';
  if (cmd === 'export') return runExport(opts);
  if (cmd === 'reconcile' || cmd === 'import') return runReconcile(opts);
  if (cmd === 'convert' || cmd === 'translate') return runConvert(opts);
  if (cmd === 'relay' || cmd === 'channel') {
    require('./relay-cli.cjs').startServer();
    return;
  }
  console.error('未知子命令：' + cmd);
  printHelp();
  process.exit(2);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error('✗', e && e.message ? e.message : String(e));
    process.exit(1);
  });
}

module.exports = { parseArgs, main };
