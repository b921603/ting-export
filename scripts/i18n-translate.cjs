#!/usr/bin/env node
'use strict';
/* Incremental hash-based CLI translator for remaining 243 lazy UI locales.
 * Tracks SHA-256 hashes of locales/en.json keys in locales/.hashes.json so only
 * new or modified keys are sent to Gemini / OpenAI-compatible endpoints.
 *
 * Usage:
 *   node scripts/i18n-translate.cjs --target ja,ko --dry-run
 *   node scripts/i18n-translate.cjs --target missing --dry-run
 *   GEMINI_API_KEY=... node scripts/i18n-translate.cjs --target ja --provider gemini
 *   OPENAI_API_KEY=... node scripts/i18n-translate.cjs --target ko --provider openai --model gpt-4o-mini */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Langs = require('../lib/languages.cjs');
const AI = require('../lib/ai-helper.cjs');
const { checkLocales } = require('./i18n-check.cjs');

const LOCALES_DIR = path.join(__dirname, '..', 'locales');
const HASH_FILE = path.join(LOCALES_DIR, '.hashes.json');

function sha256(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex').slice(0, 16);
}

function parseArgs(argv) {
  const opts = {
    target: 'missing',
    provider: 'gemini',
    model: '',
    baseUrl: '',
    batchSize: 50,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--dry-run') { opts.dryRun = true; continue; }
    if (tok === '--target' && i + 1 < argv.length) { opts.target = argv[++i]; continue; }
    if (tok.startsWith('--target=')) { opts.target = tok.slice('--target='.length); continue; }
    if (tok === '--provider' && i + 1 < argv.length) { opts.provider = argv[++i]; continue; }
    if (tok.startsWith('--provider=')) { opts.provider = tok.slice('--provider='.length); continue; }
    if (tok === '--model' && i + 1 < argv.length) { opts.model = argv[++i]; continue; }
    if (tok.startsWith('--model=')) { opts.model = tok.slice('--model='.length); continue; }
    if (tok === '--base-url' && i + 1 < argv.length) { opts.baseUrl = argv[++i]; continue; }
    if (tok.startsWith('--base-url=')) { opts.baseUrl = tok.slice('--base-url='.length); continue; }
    if (tok === '--batch-size' && i + 1 < argv.length) { opts.batchSize = Number(argv[++i]) || 50; continue; }
    if (tok.startsWith('--batch-size=')) { opts.batchSize = Number(tok.slice('--batch-size='.length)) || 50; continue; }
  }
  return opts;
}

function loadJsonIfExists(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function computeSourceHashes(enObj) {
  const out = {};
  for (const k of Object.keys(enObj).sort()) {
    out[k] = sha256(enObj[k]);
  }
  return out;
}

function resolveTargets(targetSpec) {
  const existing = new Set(
    fs.readdirSync(LOCALES_DIR)
      .filter((f) => f.endsWith('.json') && !f.startsWith('.'))
      .map((f) => f.slice(0, -5))
  );
  if (targetSpec === 'all') {
    return Langs.LANGUAGES.filter((l) => l.code !== 'en');
  }
  if (targetSpec === 'missing') {
    return Langs.LANGUAGES.filter((l) => l.code !== 'en' && !existing.has(l.code));
  }
  const codes = String(targetSpec || '').split(',').map((s) => s.trim()).filter(Boolean);
  const resolved = [];
  for (const raw of codes) {
    const lang = Langs.resolveLanguage(raw);
    if (!lang) throw new Error('Unsupported target language code: ' + raw);
    if (lang.code === 'en') continue;
    if (!resolved.some((x) => x.code === lang.code)) resolved.push(lang);
  }
  return resolved;
}

function planTranslation(opts) {
  const enObj = loadJsonIfExists(path.join(LOCALES_DIR, 'en.json'), null);
  if (!enObj) throw new Error('locales/en.json not found');
  const currentHashes = computeSourceHashes(enObj);
  const savedHashes = loadJsonIfExists(HASH_FILE, { en: {}, locales: {} });
  const targets = resolveTargets(opts.target);
  const enKeys = Object.keys(enObj).sort();

  const plan = [];
  for (const lang of targets) {
    const targetPath = path.join(LOCALES_DIR, lang.code + '.json');
    const existingObj = loadJsonIfExists(targetPath, {});
    const prevLocaleHashes = (savedHashes.locales && savedHashes.locales[lang.code]) || {};
    const pendingKeys = [];
    for (const k of enKeys) {
      const missingVal = typeof existingObj[k] !== 'string' || !existingObj[k].trim();
      const changedLocaleHash = prevLocaleHashes[k] && prevLocaleHashes[k] !== currentHashes[k];
      const changedEnHash = savedHashes.en && savedHashes.en[k] && savedHashes.en[k] !== currentHashes[k];
      if (missingVal || changedLocaleHash || changedEnHash) {
        pendingKeys.push(k);
      }
    }
    plan.push({
      code: lang.code,
      en: lang.en,
      native: lang.native,
      dir: lang.dir,
      targetPath,
      existingCount: Object.keys(existingObj).length,
      pendingKeys,
      batches: Math.ceil(pendingKeys.length / Math.max(1, opts.batchSize)),
    });
  }
  return { enObj, currentHashes, savedHashes, plan };
}

async function translateBatch(batchObj, lang, opts) {
  const prompt = [
    `Translate the following UI JSON values from English into ${lang.en} (${lang.native}, BCP-47: ${lang.code}).`,
    'Rules:',
    '1. Return ONLY a valid JSON object with the exact same keys.',
    '2. Preserve all {{variable}} placeholders verbatim without translating variable names.',
    '3. Do NOT include any raw HTML tags.',
    '4. Keep button labels concise and natural for a web UI.',
    '',
    JSON.stringify(batchObj, null, 2),
  ].join('\n');

  if (opts.provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is required when not using --dry-run');
    const model = opts.model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error('Gemini API HTTP ' + res.status);
    const data = await res.json();
    const raw = data && data.candidates && data.candidates[0] && data.candidates[0].content &&
      data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
      data.candidates[0].content.parts[0].text;
    const parsed = AI.extractJsonText(String(raw || '').trim());
    if (!parsed.ok) throw new Error('Gemini API returned invalid JSON: ' + parsed.error);
    return parsed.data;
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY is required when not using --dry-run');
  const baseUrl = (opts.baseUrl || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = opts.model || 'gpt-4o-mini';
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'You are a precise software localization translator. Return JSON only.' },
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error('OpenAI-compatible API HTTP ' + res.status);
  const data = await res.json();
  const raw = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  const parsed = AI.extractJsonText(String(raw || '').trim());
  if (!parsed.ok) throw new Error('OpenAI-compatible API returned invalid JSON: ' + parsed.error);
  return parsed.data;
}

async function run(argv) {
  const opts = parseArgs(argv || process.argv.slice(2));
  const { enObj, currentHashes, savedHashes, plan } = planTranslation(opts);

  const totalPending = plan.reduce((sum, p) => sum + p.pendingKeys.length, 0);
  const totalBatches = plan.reduce((sum, p) => sum + p.batches, 0);

  if (opts.dryRun) {
    console.log(`[dry-run] i18n-translate plan: ${plan.length} target locale(s), ${totalPending} pending key(s), ${totalBatches} batch(es) (batchSize=${opts.batchSize})`);
    for (const item of plan.slice(0, 10)) {
      console.log(`  - ${item.code} (${item.en} / ${item.native}, dir=${item.dir}): ${item.pendingKeys.length} pending keys (${item.batches} batches)`);
    }
    if (plan.length > 10) console.log(`  ... and ${plan.length - 10} more locales`);
    return { dryRun: true, targets: plan.length, totalPending, totalBatches };
  }

  savedHashes.en = currentHashes;
  savedHashes.locales = savedHashes.locales || {};

  for (const item of plan) {
    if (item.pendingKeys.length === 0) continue;
    const merged = loadJsonIfExists(item.targetPath, {});
    const locHashes = savedHashes.locales[item.code] || {};
    for (let i = 0; i < item.pendingKeys.length; i += opts.batchSize) {
      const slice = item.pendingKeys.slice(i, i + opts.batchSize);
      const batchObj = {};
      for (const k of slice) batchObj[k] = enObj[k];
      const translated = await translateBatch(batchObj, item, opts);
      for (const k of slice) {
        if (typeof translated[k] === 'string' && translated[k].trim()) {
          merged[k] = translated[k];
          locHashes[k] = currentHashes[k];
        }
      }
    }
    const ordered = {};
    for (const k of Object.keys(enObj)) {
      if (merged[k] !== undefined) ordered[k] = merged[k];
    }
    fs.writeFileSync(item.targetPath, JSON.stringify(ordered, null, 2) + '\n', 'utf8');
    savedHashes.locales[item.code] = locHashes;
    console.log(`✓ updated ${path.basename(item.targetPath)} (${item.pendingKeys.length} keys)`);
  }

  fs.writeFileSync(HASH_FILE, JSON.stringify(savedHashes, null, 2) + '\n', 'utf8');
  const gate = checkLocales(LOCALES_DIR);
  if (!gate.ok) {
    throw new Error('i18n-check failed after translation:\n' + gate.errors.join('\n'));
  }
  return { dryRun: false, targets: plan.length, totalPending, totalBatches };
}

if (require.main === module) {
  run().catch((e) => {
    console.error('✗', e && e.message ? e.message : String(e));
    process.exit(1);
  });
}

module.exports = { parseArgs, planTranslation, computeSourceHashes, run };
