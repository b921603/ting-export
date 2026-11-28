'use strict';
/* runtime 元件載入橋。元件不在 repo 裡——由 setup-runtime.cjs 於首次執行時自動備妥，
 * 或用環境變數 TING_RUNTIME 指定既有檔案路徑。 */
const path = require('path');
const fs = require('fs');

function load(file) {
  const full = path.isAbsolute(file) ? file : path.join(__dirname, '..', 'vendor', file);
  if (!fs.existsSync(full)) {
    throw new Error(`找不到執行元件 ${full}\n` +
      `請先執行：node lib/setup-runtime.cjs\n` +
      `或自備檔案後設 TING_RUNTIME=/path/to/runtime.node`);
  }
  const m = { exports: {} };
  process.dlopen(m, full);
  if (typeof m.exports.g !== 'function' || typeof m.exports.pwd !== 'function') {
    throw new Error('元件載入成功但缺少必要的導出介面');
  }
  return m.exports;
}

module.exports = { load };
