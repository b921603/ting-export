#!/usr/bin/env node
'use strict';
/* 一鍵匯出「每日英语听力 / 每日西语听力」訂閱頻道與分類樹。
 * 用法：
 *   node ting-export.cjs -u <帳號> -p <密碼> [-l en|es] [-o 輸出.md]
 *   node ting-export.cjs --setup          # 僅準備執行元件
 * 或用環境變數 TING_ACCOUNT / TING_PASSWORD。
 * token（cookie）會快取在 ~/.ting-export/，失效自動重新登入刷新。 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { ensureRuntime, runtimePath } = require('./lib/setup-runtime.cjs');

function arg(name, short) {
  const i = process.argv.indexOf('--' + name);
  const j = process.argv.indexOf('-' + short);
  const k = Math.max(i, j);
  return k >= 0 && process.argv[k + 1] && !process.argv[k + 1].startsWith('-')
    ? process.argv[k + 1] : undefined;
}
function hasFlag(name, short) {
  return process.argv.includes('--' + name) || process.argv.includes('-' + short);
}

(async () => {
  if (hasFlag('help', 'h')) {
    console.log(fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8').split('## 快速開始')[0]);
    return;
  }
  if (hasFlag('setup', 's')) {
    await ensureRuntime((m) => console.log(m));
    console.log('執行元件就緒：' + runtimePath());
    return;
  }
  const user = arg('user', 'u') || process.env.TING_ACCOUNT;
  const pass = arg('pass', 'p') || process.env.TING_PASSWORD;
  const lang = (arg('lang', 'l') || 'en').toLowerCase();
  const out = arg('out', 'o') || path.join(process.cwd(), `ting-订阅与分类树-${lang}-${new Date().toISOString().slice(0, 10)}.md`);
  if (!user || !pass) {
    console.error('用法：node ting-export.cjs -u <帳號> -p <密碼> [-l en|es] [-o 輸出.md]');
    process.exit(2);
  }
  if (lang !== 'en' && lang !== 'es') { console.error('-l 只接受 en 或 es'); process.exit(2); }

  console.log(`[1/4] 準備執行元件…`);
  process.env.TING_RUNTIME = await ensureRuntime((m) => console.log('  ' + m));
  const X = require('./lib/client.cjs');

  console.log(`[2/4] 登入 ${X.UNITS[lang].label}…`);
  const cacheFile = path.join(os.homedir(), '.ting-export', `token-${lang}.json`);
  const sess = await X.openSession(lang, user, pass, cacheFile, (m) => console.log('  ' + m));
  if (sess.error) { console.error('✗ ' + sess.error); process.exit(1); }
  console.log(`  登入 OK（userid=${sess.cred.user}）${sess.fromCache ? '，token 來自快取' : '，新 token 已快取'}`);

  console.log('[3/4] 抓取收藏夾與各夾頻道…');
  const { tree, error } = await X.exportTree(sess, (m) => console.log(m));
  if (error) { console.error('✗ ' + error); process.exit(1); }
  const total = tree.reduce((a, t) => a + t.channels.length, 0);

  console.log('[4/4] 產生 Markdown…');
  const md = X.toMarkdown(lang, tree, X.maskAccount(user));
  fs.writeFileSync(out, md);
  console.log(`✓ 完成：${tree.length} 個收藏夾 / ${total} 個頻道 → ${out}`);
})().catch((e) => { console.error('✗', e.message); process.exit(1); });
