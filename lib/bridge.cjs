'use strict';
/* Request encoder loader: pure-JS signer by default; optional TING_RUNTIME native fallback. */
const path = require('path');
const fs = require('fs');
const signer = require('./signer.cjs');

function load(file) {
  const target = file || process.env.TING_RUNTIME || '';
  if (!target) {
    if (!signer.selfOk()) throw new Error('內建編碼模組自我檢查失敗');
    return signer;
  }
  const full = path.isAbsolute(target) ? target : path.resolve(target);
  if (!fs.existsSync(full)) {
    throw new Error(`找不到指定的外部模組：${full}`);
  }
  const m = { exports: {} };
  process.dlopen(m, full);
  if (typeof m.exports.g !== 'function' || typeof m.exports.pwd !== 'function') {
    throw new Error('外部模組載入成功但缺少必要介面');
  }
  return m.exports;
}

module.exports = { load };
