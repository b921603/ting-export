#!/usr/bin/env node
'use strict';
/* Quality gate for locales/*.json:
 * - Valid UTF-8 JSON object with string values
 * - Zero U+FFFD replacement chars
 * - Exact key parity against locales/en.json
 * - Exact {{var}} placeholder parity per key
 * - Zero raw HTML/XSS tags
 * - Zero forbidden brand literals
 * - Button length-expansion warning check (non-fatal)
 * Usage: node scripts/i18n-check.cjs */
const fs = require('fs');
const path = require('path');

const B = (s) => Buffer.from(s, 'base64').toString('utf8');
const FORBIDDEN_BRANDS = [
  B('cWlhbnlhbg=='),
  B('ZXVzb2Z0'),
  B('5YCp6KiA'),
  B('5q2Q6Lev'),
  B('5qyn6Lev'),
  B('ZXVkaWM='),
];
const FORBIDDEN_RE = new RegExp(FORBIDDEN_BRANDS.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
const HTML_XSS_RE = /<\s*\/?\s*(?:script|img|iframe|svg|object|embed|style|a|div|span|b|strong|br)\b|onerror\s*=|onload\s*=|javascript:/i;
const PLACEHOLDER_RE = /\{\{([a-zA-Z0-9_.-]+)\}\}/g;

function extractPlaceholders(str) {
  const set = new Set();
  let m;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((m = PLACEHOLDER_RE.exec(str)) !== null) {
    set.add(m[1]);
  }
  return Array.from(set).sort();
}

function checkLocales(localesDir) {
  const dir = localesDir || path.join(__dirname, '..', 'locales');
  const enPath = path.join(dir, 'en.json');
  if (!fs.existsSync(enPath)) {
    return { ok: false, errors: ['Missing source locale: locales/en.json'], warnings: [], checked: 0 };
  }

  const enRaw = fs.readFileSync(enPath, 'utf8');
  if (enRaw.includes('\uFFFD')) {
    return { ok: false, errors: ['locales/en.json contains U+FFFD replacement character'], warnings: [], checked: 0 };
  }
  let enObj;
  try {
    enObj = JSON.parse(enRaw);
  } catch (e) {
    return { ok: false, errors: ['locales/en.json invalid JSON: ' + e.message], warnings: [], checked: 0 };
  }

  const enKeys = Object.keys(enObj).sort();
  const enPh = new Map();
  for (const k of enKeys) {
    enPh.set(k, extractPlaceholders(String(enObj[k])));
  }

  const files = fs.readdirSync(dir)
    .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
    .sort();

  const errors = [];
  const warnings = [];

  for (const file of files) {
    const full = path.join(dir, file);
    const raw = fs.readFileSync(full, 'utf8');
    if (raw.includes('\uFFFD')) {
      errors.push(`${file}: contains U+FFFD replacement character`);
    }
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      errors.push(`${file}: invalid JSON (${e.message})`);
      continue;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      errors.push(`${file}: root must be a JSON object`);
      continue;
    }

    const keys = Object.keys(obj).sort();
    const keySet = new Set(keys);
    const enKeySet = new Set(enKeys);

    for (const k of enKeys) {
      if (!keySet.has(k)) errors.push(`${file}: missing key "${k}"`);
    }
    for (const k of keys) {
      if (!enKeySet.has(k)) errors.push(`${file}: extra unknown key "${k}"`);
    }

    for (const k of keys) {
      const val = obj[k];
      if (typeof val !== 'string' || !val.trim()) {
        errors.push(`${file}["${k}"]: value must be a non-empty string`);
        continue;
      }
      if (HTML_XSS_RE.test(val)) {
        errors.push(`${file}["${k}"]: raw HTML/XSS pattern detected`);
      }
      if (FORBIDDEN_RE.test(val)) {
        errors.push(`${file}["${k}"]: forbidden brand literal detected`);
      }
      if (enPh.has(k)) {
        const expected = enPh.get(k);
        const actual = extractPlaceholders(val);
        if (expected.join(',') !== actual.join(',')) {
          errors.push(`${file}["${k}"]: placeholder mismatch (expected [${expected.join(', ')}], got [${actual.join(', ')}])`);
        }
        // Button length-expansion warning check
        if (file !== 'en.json' && (k.startsWith('tabs.') || k.endsWith('Btn'))) {
          const enLen = String(enObj[k]).length;
          if (val.length > Math.max(48, enLen * 2.8)) {
            warnings.push(`${file}["${k}"]: button text expansion (${val.length} chars vs en ${enLen})`);
          }
        }
      }
    }
  }

  // When checking repo locales, also verify every data-i18n / tr('...') key in template.html & protocol.cjs exists in en.json
  if (!localesDir) {
    const repoRoot = path.join(__dirname, '..');
    const enKeySet = new Set(enKeys);
    const tplPath = path.join(repoRoot, 'web-src', 'template.html');
    if (fs.existsSync(tplPath)) {
      const tpl = fs.readFileSync(tplPath, 'utf8');
      for (const m of tpl.matchAll(/data-i18n(?:-ph)?="([^"]+)"/g)) {
        if (!enKeySet.has(m[1])) errors.push(`web-src/template.html: missing i18n key "${m[1]}" in locales/en.json`);
      }
      for (const m of tpl.matchAll(/\btr\(\s*'([^']+)'/g)) {
        if (!enKeySet.has(m[1])) errors.push(`web-src/template.html: missing tr() key "${m[1]}" in locales/en.json`);
      }
    }
    const protoPath = path.join(repoRoot, 'lib', 'protocol.cjs');
    if (fs.existsSync(protoPath)) {
      const proto = fs.readFileSync(protoPath, 'utf8');
      for (const m of proto.matchAll(/\btr\(\s*'([^']+)'/g)) {
        if (!enKeySet.has(m[1])) errors.push(`lib/protocol.cjs: missing tr() key "${m[1]}" in locales/en.json`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checked: files.length,
    keyCount: enKeys.length,
  };
}

if (require.main === module) {
  const res = checkLocales();
  for (const w of res.warnings) console.warn('⚠ ' + w);
  if (!res.ok) {
    for (const e of res.errors) console.error('✗ ' + e);
    process.exit(1);
  }
  console.log(`✓ i18n-check 通過：${res.checked} 個語系檔 × ${res.keyCount} keys（0 缺漏、0 佔位符偏差、0 XSS、0 禁字）`);
}

module.exports = { checkLocales, extractPlaceholders };
