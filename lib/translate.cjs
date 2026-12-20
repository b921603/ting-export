'use strict';
/* Lossless AST cross-language converter, share scrubber (upload PII strip),
 * and L1/L2A/L2B free translation engines (UMD: Node + Browser: TingTranslate). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./protocol.cjs'),
      require('./products.cjs'),
      require('./languages.cjs'),
      require('./ai-helper.cjs'),
      require('./i18n.cjs')
    );
  } else {
    root.TingTranslate = factory(
      root.TingProtocol,
      root.TingProducts,
      root.TingLanguages,
      root.TingAiHelper,
      root.TingI18n
    );
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (P, Products, Langs, AI, I18n) {
  const VALID_MODES = new Set(['share', 'in_place', 'skeleton']);

  // Matches leading emoji/flag/keycap/ZWJ sequences + delimited numbering prefixes like "1-1 ", "0-2 ", "01. ", "1、", "🎧 ", "🇺🇸 "
  // Requires a real delimiter after digits/codes so words like "2024 Election", "3D Printing", "B2B Sales", "100% English", "A1-A2 Beginner" are NEVER split mid-token.
  const EMOJI_ATOM = '(?:[#*0-9]\\uFE0F?\\u20E3|[\\u{1F1E6}-\\u{1F1FF}]{2}|\\p{Extended_Pictographic}[\\u{1F3FB}-\\u{1F3FF}]?(?:\\uFE0F|\\u200D\\p{Extended_Pictographic}[\\u{1F3FB}-\\u{1F3FF}]?)*)';
  const NUM_ATOM = '(?:(?:\\d{1,3}(?:[-._/]\\d{1,3}){1,2}|[A-Za-z]\\d{1,2})(?:\\s*[.)、:：]\\s*|\\s+)|\\d{1,3}(?:\\s*[.)、:：]\\s*|\\s+))';
  const PREFIX_RE = new RegExp(`^((?:${EMOJI_ATOM}\\s*)*(?:${NUM_ATOM})?)`, 'u');

  function splitLeadingPrefix(rawName) {
    const clean = P.normalizeTitle(rawName || '');
    if (!clean) return { prefix: '', body: '' };
    const m = clean.match(PREFIX_RE);
    const prefix = (m && m[1]) ? m[1] : '';
    const body = clean.slice(prefix.length).trim();
    if (!body) {
      // Whole name was emoji/numbers; keep it translatable/intact as body
      return { prefix: '', body: clean };
    }
    return { prefix, body };
  }

  function parseUploadsResponse(raw) {
    const list = Array.isArray(raw)
      ? raw
      : (raw && Array.isArray(raw.data) ? raw.data
        : (raw && Array.isArray(raw.channels) ? raw.channels
          : (raw && Array.isArray(raw.list) ? raw.list
            : (raw && Array.isArray(raw.items) ? raw.items : []))));
    const set = new Set();
    for (const item of list) {
      if (typeof item === 'string') {
        const id = item.trim();
        if (id) set.add(id);
      } else if (item && typeof item === 'object') {
        // Strip ALL personal uploads regardless of item_type (1 or 7) or HasAudited status
        const id = String(item.uuid || item.id || item.channel_id || '').trim();
        if (id) set.add(id);
      }
    }
    return set;
  }

  function toUuidSet(uploadedUuids) {
    if (!uploadedUuids) return null;
    if (uploadedUuids instanceof Set) {
      const s = new Set();
      for (const v of uploadedUuids) {
        const id = String(v || '').trim();
        if (id) s.add(id);
      }
      return s;
    }
    if (Array.isArray(uploadedUuids)) return parseUploadsResponse(uploadedUuids);
    if (typeof uploadedUuids === 'object') return parseUploadsResponse(uploadedUuids);
    return null;
  }

  function localizedProductLabel(prodId, targetLocale) {
    const prod = (Products && Products.resolveProduct(prodId)) || (Products && Products.PRODUCTS.en) || { id: 'en', label: 'English Listening' };
    const keyMap = { en: 'auth.productEn', es: 'auth.productEs', fr: 'auth.productFr', de: 'auth.productDe' };
    if (targetLocale && I18n && typeof I18n.t === 'function' && keyMap[prod.id]) {
      return I18n.t(targetLocale, keyMap[prod.id]);
    }
    return prod.label;
  }

  function cloneCollections(doc) {
    const cols = Array.isArray(doc && doc.collections) ? doc.collections : [];
    return cols.map((c) => {
      const isDefault = Boolean(c && (c.is_default || Number(c.collection_type) === 0));
      return {
        id: String((c && (c.id || c.uuid)) || '').trim(),
        name: P.normalizeTitle((c && (c.name != null ? c.name : c.title)) || ''),
        is_default: isDefault,
        collection_type: isDefault ? 0 : 1,
        description: P.normalizeExcerpt(c && (c.description != null ? c.description : (c.desc != null ? c.desc : (c.excerpt || '')))),
        rename_from: c && c.rename_from ? P.normalizeTitle(c.rename_from) : undefined,
        channels: Array.isArray(c && c.channels)
          ? c.channels.map((ch) => P.sanitizeChannel(ch)).filter(Boolean)
          : [],
      };
    });
  }

  /* Prepare a share-safe, in-place, or cross-product skeleton document cleanly (with or without translation). */
  function prepareDocumentMode(doc, options) {
    const opts = Object.assign({ mode: 'share' }, options || {});
    const mode = VALID_MODES.has(opts.mode) ? opts.mode : 'share';
    const warnings = [];
    const strippedUploadTitles = [];
    let strippedUploadsCount = 0;

    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.collections)) {
      return {
        ok: false,
        mode,
        doc: null,
        errors: ['Source document must be a Protocol v2 object with collections array'],
        warnings,
        uploadsChecked: false,
        strippedUploadsCount: 0,
        strippedUploadTitles: [],
      };
    }

    const baseProd = (Products && Products.resolveProduct(doc.lang)) || (Products && Products.PRODUCTS.en) || { id: 'en', product: 'ting_en', label: '英語聽力' };
    let outProd = baseProd;
    if (mode === 'skeleton' && opts.targetProduct) {
      const resolved = Products && Products.resolveProduct(opts.targetProduct);
      if (!resolved) {
        return {
          ok: false,
          mode,
          doc: null,
          errors: ['Unsupported targetProduct: ' + opts.targetProduct],
          warnings,
          uploadsChecked: false,
          strippedUploadsCount: 0,
          strippedUploadTitles: [],
        };
      }
      outProd = resolved;
    }

    const targetLangObj = opts.targetLang && Langs ? Langs.resolveLanguage(opts.targetLang) : null;
    const labelLocale = targetLangObj ? targetLangObj.code : (opts.targetLang || null);

    const uploadSet = toUuidSet(opts.uploadedUuids);
    const uploadsChecked = opts.uploadsChecked !== undefined ? Boolean(opts.uploadsChecked) : (uploadSet !== null);
    if (mode === 'share' && !uploadsChecked) {
      warnings.push('Personal uploads were not checked (offline mode); please manually verify no private uploaded channels remain before sharing publicly.');
    }

    const origNames = Array.isArray(opts._originalNames) ? opts._originalNames : null;
    const cols = cloneCollections(doc);
    const outCols = [];

    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      let channels = c.channels;

      if (mode === 'skeleton') {
        channels = [];
      } else if (mode === 'share' && uploadSet && uploadSet.size > 0) {
        const kept = [];
        for (const ch of channels) {
          if (uploadSet.has(ch.uuid)) {
            strippedUploadsCount++;
            if (ch.title && !strippedUploadTitles.includes(ch.title)) {
              strippedUploadTitles.push(ch.title);
            }
          } else {
            kept.push(ch);
          }
        }
        channels = kept;
      }

      const outCol = {
        name: c.name,
        is_default: c.is_default,
        collection_type: c.is_default ? 0 : 1,
        description: c.description,
        channels,
      };

      if (mode === 'in_place') {
        if (c.id) outCol.id = c.id;
        const origName = origNames ? origNames[i] : c.name;
        if (!c.is_default && origName && origName !== c.name) {
          outCol.rename_from = origName;
        } else if (!c.is_default && c.rename_from && c.rename_from !== c.name) {
          outCol.rename_from = c.rename_from;
        }
      }
      // share & skeleton intentionally strip id and rename_from

      outCols.push(outCol);
    }

    const outDoc = {
      schema: P.SCHEMA_V2,
      lang: outProd.id,
      label: opts.label || localizedProductLabel(outProd.id, labelLocale),
      collections: outCols,
    };
    if (mode === 'skeleton') {
      outDoc.product = outProd.product;
    }
    if (mode === 'in_place') {
      if (doc.exported_at) outDoc.exported_at = doc.exported_at;
      if (doc.account) outDoc.account = doc.account;
    }
    // share & skeleton intentionally strip account and integrity

    return {
      ok: true,
      mode,
      doc: P.stripPii(outDoc),
      errors: [],
      warnings,
      uploadsChecked,
      strippedUploadsCount,
      strippedUploadTitles,
    };
  }

  function prepareShareDocument(doc, opts) {
    return prepareDocumentMode(doc, Object.assign({}, opts || {}, { mode: 'share' }));
  }

  function extractTranslationAst(doc, options) {
    const opts = Object.assign({ preservePrefix: true, includeChannelMeta: false }, options || {});
    const warnings = [];
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.collections)) {
      return {
        ok: false,
        items: [],
        count: 0,
        preservePrefix: Boolean(opts.preservePrefix),
        includeChannelMeta: Boolean(opts.includeChannelMeta),
        localReadingOnly: false,
        errors: ['Source document must be a Protocol v2 object with collections array'],
        warnings,
      };
    }

    const items = [];
    let idx = 0;
    const cols = doc.collections;

    for (let ci = 0; ci < cols.length; ci++) {
      const c = cols[ci] || {};
      const rawName = P.normalizeTitle(c.name != null ? c.name : c.title);
      const rawDesc = P.normalizeExcerpt(c.description != null ? c.description : (c.desc != null ? c.desc : (c.excerpt || '')));
      const split = opts.preservePrefix ? splitLeadingPrefix(rawName) : { prefix: '', body: rawName };
      items.push({
        idx: idx++,
        kind: 'col',
        colIdx: ci,
        prefix: split.prefix,
        name: split.body,
        description: rawDesc,
      });

      if (opts.includeChannelMeta && Array.isArray(c.channels)) {
        for (let chi = 0; chi < c.channels.length; chi++) {
          const ch = c.channels[chi] || {};
          items.push({
            idx: idx++,
            kind: 'ch',
            colIdx: ci,
            chIdx: chi,
            title: P.normalizeTitle(ch.title || ch.name || ''),
            excerpt: P.normalizeExcerpt(ch.excerpt || ch.desc || ''),
          });
        }
      }
    }

    const localReadingOnly = Boolean(opts.includeChannelMeta);
    if (localReadingOnly) {
      warnings.push('Channel metadata translation (includeChannelMeta) is LOCAL READING ONLY — upstream sync never modifies channel titles or excerpts.');
    }

    return {
      ok: true,
      items,
      count: items.length,
      preservePrefix: Boolean(opts.preservePrefix),
      includeChannelMeta: Boolean(opts.includeChannelMeta),
      localReadingOnly,
      errors: [],
      warnings,
    };
  }

  function compactAstForPrompt(astOrItems) {
    const items = Array.isArray(astOrItems) ? astOrItems : ((astOrItems && astOrItems.items) || []);
    return items.map((it) => {
      if (it.kind === 'col') {
        const o = { idx: it.idx, kind: 'col', name: it.name };
        if (it.prefix) o.prefix = it.prefix;
        if (it.description) o.description = it.description;
        return o;
      }
      const o = { idx: it.idx, kind: 'ch', title: it.title };
      if (it.excerpt) o.excerpt = it.excerpt;
      return o;
    });
  }

  function buildTranslationPrompt(astOrItems, targetLangInput, options) {
    const opts = options || {};
    const targetObj = (targetLangInput && typeof targetLangInput === 'object' && targetLangInput.code)
      ? targetLangInput
      : (Langs && Langs.resolveLanguage(targetLangInput)) || { code: String(targetLangInput || 'en'), en: String(targetLangInput || 'English'), native: String(targetLangInput || 'English'), dir: 'ltr' };
    const compact = compactAstForPrompt(astOrItems);
    const hasPrefix = compact.some((x) => x.prefix);
    const prompt = [
      `You are a professional localization specialist. Translate the podcast/listening collection taxonomy below into **${targetObj.en} (${targetObj.native}, BCP-47: ${targetObj.code})**.`,
      '',
      '### Strict Rules',
      '1. Return ONLY a valid JSON array matching every item by exact `idx` and `kind` (exact 1:1 count; do not add, drop, or reorder `idx`).',
      '2. Translate ONLY human-readable text fields (`name`, `description`, and if present `title`, `excerpt`). Never invent or alter UUIDs or IDs.',
      hasPrefix
        ? '3. Do NOT translate or alter `prefix` (and do NOT repeat `prefix` inside `name`; the tool will re-attach prefixes automatically).'
        : '3. Keep every folder `name` distinct (no duplicate translated folder names).',
      '4. Length limits (UTF-16 characters): `name` MUST be <= 180 chars (hard limit 200); `description` MUST be <= 450 chars (hard limit 512).',
      '5. Keep terminology natural, idiomatic, and consistent across all folders.',
      opts.extraNotes ? ('6. Extra user instructions: ' + String(opts.extraNotes).trim()) : '',
      '',
      '### Input AST JSON',
      '```json',
      JSON.stringify(compact, null, 2),
      '```',
    ].filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n');

    return {
      prompt,
      targetLang: targetObj,
      itemCount: compact.length,
      charCount: prompt.length,
    };
  }

  function tryParseJsonAny(candidate) {
    if (typeof candidate !== 'string') return null;
    const trimmed = candidate.trim();
    if (!trimmed) return null;
    try {
      return { data: JSON.parse(trimmed), repaired: false };
    } catch (_) {
      if (AI && typeof AI.stripJsonCommentsAndTrailingCommas === 'function') {
        try {
          const cleaned = AI.stripJsonCommentsAndTrailingCommas(trimmed);
          if (cleaned !== trimmed) {
            return { data: JSON.parse(cleaned), repaired: true };
          }
        } catch (_2) {
          return null;
        }
      }
      return null;
    }
  }

  function scanBalancedArrays(text) {
    const results = [];
    const n = text.length;
    let i = 0;
    while (i < n) {
      if (text[i] !== '[') { i++; continue; }
      let depth = 0;
      let inStr = false;
      let esc = false;
      let end = -1;
      for (let j = i; j < n; j++) {
        const ch = text[j];
        if (inStr) {
          if (esc) { esc = false; continue; }
          if (ch === '\\') { esc = true; continue; }
          if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '[') depth++;
        else if (ch === ']') {
          depth--;
          if (depth === 0) { end = j; break; }
        }
      }
      if (end > i) {
        const slice = text.slice(i, end + 1);
        const parsed = tryParseJsonAny(slice);
        if (parsed && Array.isArray(parsed.data)) {
          results.push({ text: slice, data: parsed.data, repaired: parsed.repaired });
        }
        i = end + 1;
      } else {
        i++;
      }
    }
    return results;
  }

  function unwrapTranslatedArray(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
      if (Array.isArray(data.items)) return data.items;
      if (Array.isArray(data.translations)) return data.translations;
      if (Array.isArray(data.data)) return data.data;
    }
    return null;
  }

  function parseTranslationResponse(rawInput) {
    if (Array.isArray(rawInput)) {
      return { ok: true, items: rawInput, strippedProse: false, repairedJson: false, error: null };
    }
    if (rawInput && typeof rawInput === 'object') {
      const unwrapped = unwrapTranslatedArray(rawInput);
      if (unwrapped) return { ok: true, items: unwrapped, strippedProse: false, repairedJson: false, error: null };
      return { ok: false, items: null, strippedProse: false, repairedJson: false, error: 'Translated object must contain an items or translations array' };
    }
    if (typeof rawInput !== 'string') {
      return { ok: false, items: null, strippedProse: false, repairedJson: false, error: 'Translated input must be a JSON string or array' };
    }
    const clean = rawInput.replace(/^\uFEFF/, '').trim();
    if (!clean) {
      return { ok: false, items: null, strippedProse: false, repairedJson: false, error: 'Translated response is empty' };
    }

    const direct = tryParseJsonAny(clean);
    if (direct) {
      const arr = unwrapTranslatedArray(direct.data);
      if (arr) return { ok: true, items: arr, strippedProse: false, repairedJson: direct.repaired, error: null };
    }

    const candidates = [];
    const fenceRe = /(?:```|~~~)(?:jsonc?|javascript|js)?[ \t]*(?:\r?\n)?([\s\S]*?)(?:```|~~~)/gi;
    let m;
    while ((m = fenceRe.exec(clean)) !== null) {
      const inner = (m[1] || '').trim();
      const p = tryParseJsonAny(inner);
      if (p) {
        const arr = unwrapTranslatedArray(p.data);
        if (arr) candidates.push({ len: inner.length, items: arr, repaired: p.repaired });
      }
    }

    for (const arrMatch of scanBalancedArrays(clean)) {
      if (arrMatch.data.length > 0 && arrMatch.data.every((x) => x && typeof x === 'object' && x.idx !== undefined)) {
        candidates.push({ len: arrMatch.text.length, items: arrMatch.data, repaired: arrMatch.repaired });
      }
    }

    if (AI && typeof AI.extractJsonText === 'function') {
      const objRes = AI.extractJsonText(clean);
      if (objRes.ok) {
        const arr = unwrapTranslatedArray(objRes.data);
        if (arr) candidates.push({ len: objRes.text.length, items: arr, repaired: objRes.repairedJson });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.len - a.len);
      return { ok: true, items: candidates[0].items, strippedProse: true, repairedJson: Boolean(candidates[0].repaired), error: null };
    }

    return { ok: false, items: null, strippedProse: false, repairedJson: false, error: 'Could not find a valid translated AST JSON array in response' };
  }

  function applyTranslationAst(doc, translatedInput, options) {
    const opts = Object.assign({
      mode: 'share',
      preservePrefix: true,
      includeChannelMeta: false,
    }, options || {});

    const ast = extractTranslationAst(doc, {
      preservePrefix: opts.preservePrefix,
      includeChannelMeta: opts.includeChannelMeta,
    });
    if (!ast.ok) {
      return {
        ok: false,
        doc: null,
        mode: opts.mode,
        errors: ast.errors,
        warnings: ast.warnings,
        strippedUploadsCount: 0,
        strippedUploadTitles: [],
        uploadsChecked: false,
        localReadingOnly: false,
      };
    }

    const parsed = parseTranslationResponse(translatedInput);
    if (!parsed.ok) {
      return {
        ok: false,
        doc: null,
        mode: opts.mode,
        errors: [parsed.error],
        warnings: ast.warnings,
        strippedUploadsCount: 0,
        strippedUploadTitles: [],
        uploadsChecked: false,
        localReadingOnly: ast.localReadingOnly,
      };
    }

    const errors = [];
    const warnings = ast.warnings.slice();
    if (parsed.strippedProse) warnings.push('Automatically stripped Markdown fences/prose around translated AST JSON.');
    if (parsed.repairedJson) warnings.push('Automatically repaired comments/trailing commas in translated AST JSON.');

    const expectedByIdx = new Map();
    for (const item of ast.items) expectedByIdx.set(item.idx, item);

    const translatedByIdx = new Map();
    for (let i = 0; i < parsed.items.length; i++) {
      const it = parsed.items[i];
      if (!it || typeof it !== 'object') {
        errors.push(`translated[${i}] must be an object`);
        continue;
      }
      const validIdxType = typeof it.idx === 'number' || (typeof it.idx === 'string' && /^\d+$/.test(it.idx.trim()));
      const idx = validIdxType ? Number(it.idx) : NaN;
      if (!Number.isInteger(idx) || !expectedByIdx.has(idx)) {
        errors.push(`translated[${i}] has unknown or invalid idx: ${it.idx}`);
        continue;
      }
      if (translatedByIdx.has(idx)) {
        errors.push(`Duplicate translated idx: ${idx}`);
        continue;
      }
      const expected = expectedByIdx.get(idx);
      if (it.kind && it.kind !== expected.kind) {
        errors.push(`idx ${idx} kind mismatch: expected "${expected.kind}", got "${it.kind}"`);
        continue;
      }
      translatedByIdx.set(idx, it);
    }

    for (const item of ast.items) {
      if (!translatedByIdx.has(item.idx)) {
        errors.push(`Missing translation for idx ${item.idx} (${item.kind})`);
      }
    }

    if (errors.length > 0) {
      return {
        ok: false,
        doc: null,
        mode: opts.mode,
        errors,
        warnings,
        strippedUploadsCount: 0,
        strippedUploadTitles: [],
        uploadsChecked: false,
        localReadingOnly: ast.localReadingOnly,
      };
    }

    const clonedCols = cloneCollections(doc);
    const originalNames = clonedCols.map((c) => c.name);
    const seenFolderNames = new Set();

    for (const item of ast.items) {
      const tr = translatedByIdx.get(item.idx);
      if (item.kind === 'col') {
        const col = clonedCols[item.colIdx];
        const rawTrName = P.normalizeTitle(tr.name != null ? tr.name : item.name);
        let finalName = rawTrName;
        if (opts.preservePrefix && item.prefix) {
          const prefTrim = item.prefix.trim();
          const hasPrefAlready = rawTrName.startsWith(item.prefix) ||
            (prefTrim && rawTrName.startsWith(prefTrim) && (
              rawTrName.length === prefTrim.length ||
              !/[A-Za-z0-9]/.test(rawTrName[prefTrim.length])
            ));
          if (hasPrefAlready) {
            finalName = rawTrName;
          } else {
            finalName = P.normalizeTitle(item.prefix + rawTrName);
          }
        }
        const finalDesc = tr.description !== undefined
          ? P.normalizeExcerpt(tr.description)
          : col.description;

        if (!finalName) {
          errors.push(`collections[${item.colIdx}] translated name cannot be empty`);
        } else {
          if (finalName.length > P.NAME_MAX_LEN) {
            errors.push(`collections[${item.colIdx}] ("${finalName.slice(0, 30)}…") length ${finalName.length} exceeds hard limit ${P.NAME_MAX_LEN} UTF-16 chars`);
          } else if (finalName.length > P.NAME_WARN_LEN) {
            warnings.push(`collections[${item.colIdx}] ("${finalName.slice(0, 30)}…") length ${finalName.length} approaches limit ${P.NAME_MAX_LEN}`);
          }
          if (seenFolderNames.has(finalName)) {
            errors.push(`Post-translation duplicate folder name: "${finalName}"`);
          } else {
            seenFolderNames.add(finalName);
          }
        }

        if (finalDesc.length > P.DESC_MAX_LEN) {
          errors.push(`collections[${item.colIdx}] ("${finalName || item.colIdx}") description length ${finalDesc.length} exceeds hard limit ${P.DESC_MAX_LEN} UTF-16 chars`);
        } else if (finalDesc.length > P.DESC_WARN_LEN) {
          warnings.push(`collections[${item.colIdx}] ("${finalName || item.colIdx}") description length ${finalDesc.length} approaches limit ${P.DESC_MAX_LEN}`);
        }

        col.name = finalName;
        col.description = finalDesc;
      } else if (item.kind === 'ch' && opts.includeChannelMeta) {
        const ch = clonedCols[item.colIdx] && clonedCols[item.colIdx].channels[item.chIdx];
        if (ch) {
          // NEVER alter uuid or item_type! Only update local-reading title/excerpt.
          const newTitle = P.normalizeTitle(tr.title != null ? tr.title : ch.title);
          if (newTitle) ch.title = newTitle;
          if (tr.excerpt !== undefined) {
            const newEx = P.normalizeExcerpt(tr.excerpt);
            if (newEx) ch.excerpt = newEx;
            else delete ch.excerpt;
          }
        }
      }
    }

    if (errors.length > 0) {
      return {
        ok: false,
        doc: null,
        mode: opts.mode,
        errors,
        warnings,
        strippedUploadsCount: 0,
        strippedUploadTitles: [],
        uploadsChecked: false,
        localReadingOnly: ast.localReadingOnly,
      };
    }

    const intermediateDoc = Object.assign({}, doc, { collections: clonedCols });
    const modeRes = prepareDocumentMode(intermediateDoc, {
      mode: opts.mode,
      targetLang: opts.targetLang,
      targetProduct: opts.targetProduct,
      label: opts.label,
      uploadedUuids: opts.uploadedUuids,
      uploadsChecked: opts.uploadsChecked,
      _originalNames: originalNames,
    });

    if (!modeRes.ok) {
      return Object.assign(modeRes, {
        warnings: warnings.concat(modeRes.warnings || []),
        localReadingOnly: ast.localReadingOnly,
      });
    }

    return {
      ok: true,
      doc: modeRes.doc,
      mode: modeRes.mode,
      errors: [],
      warnings: warnings.concat(modeRes.warnings || []),
      uploadsChecked: modeRes.uploadsChecked,
      strippedUploadsCount: modeRes.strippedUploadsCount,
      strippedUploadTitles: modeRes.strippedUploadTitles,
      localReadingOnly: ast.localReadingOnly,
    };
  }

  /* L2A: Direct Browser/Node BYOK LLM translation (never routed through our relay). */
  async function translateViaByok(astOrItems, targetLangInput, config) {
    const cfg = config || {};
    const baseUrl = String(cfg.baseUrl || '').trim().replace(/\/+$/, '');
    const model = String(cfg.model || '').trim();
    const apiKey = String(cfg.apiKey || '').trim();
    const fetcher = typeof cfg.fetchImpl === 'function' ? cfg.fetchImpl : (typeof fetch === 'function' ? fetch : null);
    if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
      return { ok: false, items: null, error: 'Valid http(s) Base URL is required for BYOK translation' };
    }
    if (!model) return { ok: false, items: null, error: 'Model name is required for BYOK translation' };
    if (!apiKey) return { ok: false, items: null, error: 'API key is required for BYOK translation' };
    if (!fetcher) return { ok: false, items: null, error: 'fetch API is unavailable in this environment' };

    const built = buildTranslationPrompt(astOrItems, targetLangInput, cfg);
    const endpoint = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : (baseUrl + '/chat/completions');
    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + apiKey,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [
            { role: 'system', content: 'You are a precise localization translator. Output ONLY valid JSON array matching the input idx values.' },
            { role: 'user', content: built.prompt },
          ],
        }),
      });
      if (!res || res.status < 200 || res.status >= 300) {
        return { ok: false, items: null, error: 'BYOK endpoint returned HTTP ' + (res ? res.status : 'ERR') };
      }
      const text = typeof res.text === 'function' ? await res.text() : JSON.stringify(await res.json());
      const data = JSON.parse(text);
      const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      const parsed = parseTranslationResponse(String(content || ''));
      if (!parsed.ok) return { ok: false, items: null, error: parsed.error };
      return { ok: true, items: parsed.items, raw: content, error: null };
    } catch (e) {
      return { ok: false, items: null, error: String(e && e.message ? e.message : e) };
    }
  }

  function detectAstSourceLanguage(astOrItems, fallbackLang) {
    const items = Array.isArray(astOrItems) ? astOrItems : ((astOrItems && astOrItems.items) || []);
    const sample = items.map((it) => [it.name, it.description, it.title, it.excerpt].filter(Boolean).join(' ')).join(' ');
    if (/[\u3040-\u30FF]/.test(sample)) return 'ja';
    if (/[\uAC00-\uD7AF]/.test(sample)) return 'ko';
    if (/[\u0600-\u06FF]/.test(sample)) return 'ar';
    if (/[\u0590-\u05FF]/.test(sample)) return 'he';
    if (/[\u0400-\u04FF]/.test(sample)) return 'ru';
    const cjkCount = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
    const latinCount = (sample.match(/[A-Za-z]/g) || []).length;
    if (cjkCount >= 2 && cjkCount * 2 >= latinCount) {
      return /[繁體訂閱夾頻說匯]/.test(sample) ? 'zh-Hant' : 'zh-Hans';
    }
    const fb = fallbackLang && Langs ? Langs.canonicalizeLocale(fallbackLang) : String(fallbackLang || 'en');
    return fb || 'en';
  }

  /* L2B: Chrome Built-in Translator API progressive enhancement (39 languages, zero API key). */
  function isBrowserTranslatorSupported(globalObj) {
    const g = globalObj || (typeof globalThis !== 'undefined' ? globalThis : null);
    return Boolean(g && 'Translator' in g && g.Translator && typeof g.Translator.create === 'function');
  }

  async function checkBrowserTranslatorAvailability(sourceLang, targetLang, globalObj) {
    const g = globalObj || (typeof globalThis !== 'undefined' ? globalThis : null);
    if (!isBrowserTranslatorSupported(g)) return 'unavailable';
    if (typeof g.Translator.availability !== 'function') return 'available';
    try {
      const src = Langs ? Langs.canonicalizeLocale(sourceLang || 'en') : String(sourceLang || 'en');
      const tgt = Langs ? Langs.canonicalizeLocale(targetLang || 'en') : String(targetLang || 'en');
      if (src === tgt) return 'unavailable';
      return await g.Translator.availability({ sourceLanguage: src, targetLanguage: tgt });
    } catch (_) {
      return 'unavailable';
    }
  }

  async function translateViaBrowserApi(astOrItems, sourceLang, targetLang, globalObj) {
    const g = globalObj || (typeof globalThis !== 'undefined' ? globalThis : null);
    if (!isBrowserTranslatorSupported(g)) {
      return { ok: false, items: null, error: 'Chrome Built-in Translator API is not supported in this browser' };
    }
    const tgt = Langs ? Langs.canonicalizeLocale(targetLang || 'en') : String(targetLang || 'en');
    const rawSrc = sourceLang ? (Langs ? Langs.canonicalizeLocale(sourceLang) : String(sourceLang)) : detectAstSourceLanguage(astOrItems, 'en');
    const src = rawSrc === tgt ? detectAstSourceLanguage(astOrItems, tgt === 'en' ? 'zh-Hant' : 'en') : rawSrc;
    if (src === tgt) {
      return { ok: false, items: null, error: `Source and target language are both "${tgt}"` };
    }
    const avail = await checkBrowserTranslatorAvailability(src, tgt, g);
    if (avail === 'unavailable') {
      return { ok: false, items: null, error: `Browser Translator pair ${src} -> ${tgt} is unavailable` };
    }
    try {
      const translator = await g.Translator.create({ sourceLanguage: src, targetLanguage: tgt });
      const items = Array.isArray(astOrItems) ? astOrItems : ((astOrItems && astOrItems.items) || []);
      const out = [];
      for (const it of items) {
        if (it.kind === 'col') {
          const name = it.name ? await translator.translate(it.name) : '';
          const description = it.description ? await translator.translate(it.description) : '';
          out.push({ idx: it.idx, kind: 'col', name, description });
        } else {
          const title = it.title ? await translator.translate(it.title) : '';
          const excerpt = it.excerpt ? await translator.translate(it.excerpt) : '';
          out.push({ idx: it.idx, kind: 'ch', title, excerpt });
        }
      }
      if (typeof translator.destroy === 'function') translator.destroy();
      return { ok: true, items: out, availability: avail, error: null };
    } catch (e) {
      return { ok: false, items: null, error: String(e && e.message ? e.message : e) };
    }
  }

  return {
    VALID_MODES,
    splitLeadingPrefix,
    parseUploadsResponse,
    prepareDocumentMode,
    prepareShareDocument,
    extractTranslationAst,
    buildTranslationPrompt,
    parseTranslationResponse,
    applyTranslationAst,
    detectAstSourceLanguage,
    translateViaByok,
    isBrowserTranslatorSupported,
    checkBrowserTranslatorAvailability,
    translateViaBrowserApi,
  };
});
