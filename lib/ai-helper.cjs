'use strict';
/* AI-assisted taxonomy prompt generator & tolerant JSON hydrator (shared by CLI + Web). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./protocol.cjs'), require('./products.cjs'));
  } else {
    root.TingAiHelper = factory(root.TingProtocol, root.TingProducts);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (P, Products) {
  const DEFAULT_MAX_EXCERPT = 100;

  const DEFAULT_PROMPT_TEMPLATE = [
    '你是一位資深的個人播客／聽力內容策展人與資訊架構師。以下是我目前帳號的全部訂閱頻道精簡清單（Compact JSON），請幫我重新整理成一套結構清晰、好找且長期可維護的收藏夾分類樹。',
    '',
    '### 整理規則（請務必遵守）',
    '1. **設計清楚的大類與子類架構**：請依題材邏輯建立均衡的收藏夾體系（可沿用或優化我既有的編號與命名風格；若將現有收藏夾原地改名，請加上 `"rename_from": "舊名稱"`）。',
    '2. **善用「一頻多夾（跨收藏夾歸屬）」福利**：本工具原生支援同一頻道穩定歸屬於多個收藏夾（突破 App 只能單向移動的限制）。凡是橫跨兩個領域的優質節目，請放心將同一個 `uuid` 同時放入 **2 個（最多 3 個）** 相關收藏夾的 `channels` 陣列中，讓主題探索更順手；單一領域節目則放 1 個最精準的主夾即可。',
    '3. **零遺漏、零誤退訂**：輸入清單中的每一個既有頻道 `uuid` 都必須出現在至少 1 個輸出收藏夾中，嚴禁漏掉任何頻道（除非我下方額外指定要退訂）。',
    '4. **夾內依優先順序排列**：每個收藏夾內請把最核心、常聽或高價值的節目排在最前面；預設收件匣（`"is_default": true`）請保持空陣列 `[]` 以利日後收納新訂閱。',
    '5. **輸出精簡 JSON**：請只回傳一個合法的 `json` 程式碼區塊。`lang` 請沿用輸入清單中的語言代碼（若省略工具也會自動帶入）；每個收藏夾的 `channels` 可以直接填頻道 `uuid` 字串陣列（工具會自動從線上快照補全 `item_type` 與名稱，完全不需重複抄寫簡介），格式如下：',
    '',
    '```json',
    '{',
    '  "schema": "ting-tree/v2",',
    '  "lang": "{{LANG}}",',
    '  "collections": [',
    '    { "name": "默认收藏夹", "is_default": true, "channels": [] },',
    '    { "name": "1-1 範例分類", "rename_from": "選填舊名稱", "description": "選填簡介", "channels": ["uuid-1", "uuid-2"] }',
    '  ]',
    '}',
    '```',
    '',
    '### 我的訂閱清單（Compact JSON）',
    '{{CHANNELS}}',
  ].join('\n');

  function truncateText(text, maxLen) {
    const clean = P.normalizeTitle(text || '');
    if (!clean) return '';
    if (!maxLen || clean.length <= maxLen) return clean;
    return clean.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…';
  }

  function buildCompactPayload(doc, options) {
    const opts = Object.assign({ maxExcerptLen: DEFAULT_MAX_EXCERPT }, options || {});
    const cols = Array.isArray(doc && doc.collections) ? doc.collections : [];
    const existingCollections = cols.map((c) => {
      const entry = {
        name: P.normalizeTitle(c.name || c.title || ''),
        count: Array.isArray(c.channels) ? c.channels.length : 0,
      };
      if (c.is_default || Number(c.collection_type) === 0) entry.is_default = true;
      return entry;
    });

    const byUuid = new Map();
    for (const c of cols) {
      const colName = P.normalizeTitle(c.name || c.title || '');
      for (const rawCh of (c.channels || [])) {
        const ch = P.sanitizeChannel(rawCh);
        if (!ch || !ch.uuid) continue;
        let rec = byUuid.get(ch.uuid);
        if (!rec) {
          rec = {
            uuid: ch.uuid,
            title: ch.title || ch.uuid,
            in: [],
          };
          const shortEx = truncateText(ch.excerpt || '', opts.maxExcerptLen);
          if (shortEx) rec.excerpt = shortEx;
          if (ch.tags && ch.tags.length) rec.tags = ch.tags.slice(0, 5);
          byUuid.set(ch.uuid, rec);
        }
        if (colName && !rec.in.includes(colName)) {
          rec.in.push(colName);
        }
      }
    }

    const orphans = doc && doc.integrity && Array.isArray(doc.integrity.orphans) ? doc.integrity.orphans : [];
    for (const rawOrphan of orphans) {
      const ch = P.sanitizeChannel(rawOrphan);
      if (!ch || !ch.uuid || byUuid.has(ch.uuid)) continue;
      byUuid.set(ch.uuid, {
        uuid: ch.uuid,
        title: ch.title || ch.uuid,
        in: [],
      });
    }

    const resolvedProd = (Products && Products.resolveProduct(doc && doc.lang)) || (Products && Products.PRODUCTS.en) || { id: 'en', label: '英語聽力' };

    return P.stripPii({
      schema: P.SCHEMA_V2,
      lang: resolvedProd.id,
      unique_channels: byUuid.size,
      existing_collections: existingCollections,
      channels: Array.from(byUuid.values()),
    });
  }

  function formatCompactJson(compact) {
    const lines = [
      '{',
      `  "schema": ${JSON.stringify(compact.schema)},`,
      `  "lang": ${JSON.stringify(compact.lang)},`,
      `  "unique_channels": ${compact.unique_channels},`,
      `  "existing_collections": [`,
      ...compact.existing_collections.map((c, idx) =>
        `    ${JSON.stringify(c)}${idx < compact.existing_collections.length - 1 ? ',' : ''}`
      ),
      '  ],',
      '  "channels": [',
      ...compact.channels.map((ch, idx) =>
        `    ${JSON.stringify(ch)}${idx < compact.channels.length - 1 ? ',' : ''}`
      ),
      '  ]',
      '}',
    ];
    return lines.join('\n');
  }

  function buildOrganizerPrompt(doc, customTemplate, options) {
    const compact = buildCompactPayload(doc, options);
    const compactText = formatCompactJson(compact);
    const tplRaw = typeof customTemplate === 'string' && customTemplate.trim()
      ? customTemplate
      : DEFAULT_PROMPT_TEMPLATE;

    const resolvedProd = (Products && Products.resolveProduct(compact.lang)) || (Products && Products.PRODUCTS.en) || { id: 'en', label: '英語聽力' };
    const tplLang = tplRaw
      .replace(/\{\{LANG\}\}/g, () => compact.lang)
      .replace(/\{\{LABEL\}\}/g, () => resolvedProd.label);
    const hasPlaceholder = tplLang.includes('{{CHANNELS}}');
    let prompt;
    if (hasPlaceholder) {
      prompt = tplLang.replace(/\{\{CHANNELS\}\}/g, () => compactText);
    } else {
      prompt = tplLang.trimEnd() + '\n\n### 訂閱頻道精簡清單（Compact JSON）\n' + compactText;
    }
    return {
      prompt,
      compact,
      compactText,
      appendedChannels: !hasPlaceholder,
      channelCount: compact.unique_channels,
      charCount: prompt.length,
    };
  }

  /* Strip JS-style // and /* *\/ comments + trailing commas outside JSON strings (handles LLM JSONC output safely). */
  function stripJsonCommentsAndTrailingCommas(src) {
    let noComments = '';
    let inStr = false;
    let esc = false;
    const n = src.length;
    for (let i = 0; i < n; i++) {
      const ch = src[i];
      if (inStr) {
        noComments += ch;
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        noComments += ch;
        continue;
      }
      if (ch === '/' && i + 1 < n && src[i + 1] === '/') {
        i += 2;
        while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
        if (i < n) noComments += src[i];
        continue;
      }
      if (ch === '/' && i + 1 < n && src[i + 1] === '*') {
        i += 2;
        while (i + 1 < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
        i++; // skip '/'
        continue;
      }
      noComments += ch;
    }

    // Remove trailing commas immediately before '}' or ']' outside strings
    let out = '';
    inStr = false;
    esc = false;
    const m = noComments.length;
    for (let i = 0; i < m; i++) {
      const ch = noComments[i];
      if (inStr) {
        out += ch;
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        out += ch;
        continue;
      }
      if (ch === ',') {
        let k = i + 1;
        while (k < m && /\s/.test(noComments[k])) k++;
        if (k < m && (noComments[k] === '}' || noComments[k] === ']')) {
          continue; // skip trailing comma
        }
      }
      out += ch;
    }
    return out;
  }

  function tryParseJsonObject(candidate) {
    if (typeof candidate !== 'string') return null;
    const trimmed = candidate.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { data: parsed, repaired: false };
      }
    } catch (_) {
      // Retry with JSONC comment / trailing-comma cleanup
      try {
        const cleaned = stripJsonCommentsAndTrailingCommas(trimmed);
        if (cleaned !== trimmed) {
          const parsed = JSON.parse(cleaned);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return { data: parsed, repaired: true };
          }
        }
      } catch (_2) {
        return null;
      }
    }
    return null;
  }

  function scanBalancedObjects(text) {
    const results = [];
    const n = text.length;
    let i = 0;
    while (i < n) {
      if (text[i] !== '{') { i++; continue; }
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
        if (ch === '/' && j + 1 < n && text[j + 1] === '/') {
          j += 2;
          while (j < n && text[j] !== '\n' && text[j] !== '\r') j++;
          continue;
        }
        if (ch === '/' && j + 1 < n && text[j + 1] === '*') {
          j += 2;
          while (j + 1 < n && !(text[j] === '*' && text[j + 1] === '/')) j++;
          j++;
          continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) { end = j; break; }
        }
      }
      if (end > i) {
        const slice = text.slice(i, end + 1);
        const parsed = tryParseJsonObject(slice);
        if (parsed) results.push({ text: slice, data: parsed.data, repaired: parsed.repaired });
        i = end + 1;
      } else {
        i++;
      }
    }
    return results;
  }

  function pickBestJsonCandidate(candidates) {
    if (!candidates.length) return null;
    // Prefer object with `collections` array (and largest if multiple, e.g. prompt echo + real output)
    const withCols = candidates.filter((c) => Array.isArray(c.data.collections));
    if (withCols.length) {
      withCols.sort((a, b) => b.text.length - a.text.length);
      return withCols[0];
    }
    candidates.sort((a, b) => b.text.length - a.text.length);
    return candidates[0];
  }

  function extractJsonText(rawInput) {
    if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
      return { ok: true, text: JSON.stringify(rawInput), data: rawInput, strippedProse: false, repairedJson: false, error: null };
    }
    if (typeof rawInput !== 'string') {
      return { ok: false, text: '', data: null, strippedProse: false, repairedJson: false, error: '輸入必須是 JSON 文字或物件' };
    }
    const clean = rawInput.replace(/^\uFEFF/, '').trim();
    if (!clean) {
      return { ok: false, text: '', data: null, strippedProse: false, repairedJson: false, error: '目標 JSON 內容不可為空' };
    }

    // 1. Direct JSON (or JSONC) parse fast path
    const direct = tryParseJsonObject(clean);
    if (direct) {
      return { ok: true, text: clean, data: direct.data, strippedProse: false, repairedJson: direct.repaired, error: null };
    }

    // 2. Collect candidates from Markdown code fences (``` or ~~~, single-line or multiline)
    //    AND balanced top-level object scan so small example fences or triple-backticks inside JSON strings
    //    cannot hijack the real `collections` payload.
    const candidates = [];
    const fenceRe = /(?:```|~~~)(?:jsonc?|javascript|js)?[ \t]*(?:\r?\n)?([\s\S]*?)(?:```|~~~)/gi;
    let m;
    while ((m = fenceRe.exec(clean)) !== null) {
      const inner = (m[1] || '').trim();
      const parsed = tryParseJsonObject(inner);
      if (parsed) {
        candidates.push({ text: inner, data: parsed.data, repaired: parsed.repaired });
      } else {
        for (const scanned of scanBalancedObjects(inner)) {
          candidates.push(scanned);
        }
      }
    }

    // 3. Also scan full text for balanced objects (handles unfenced JSON, single-line fences, or ``` inside strings)
    for (const scanned of scanBalancedObjects(clean)) {
      candidates.push(scanned);
    }

    const best = pickBestJsonCandidate(candidates);
    if (best) {
      return { ok: true, text: best.text, data: best.data, strippedProse: true, repairedJson: Boolean(best.repaired), error: null };
    }

    // Return native JSON parse error detail for clear user feedback
    let parseErr = '找不到合法的 JSON 物件';
    try { JSON.parse(clean); } catch (e) { parseErr = e.message; }
    return { ok: false, text: '', data: null, strippedProse: false, repairedJson: false, error: parseErr };
  }

  function indexLiveChannels(liveDoc) {
    const byUuid = new Map();
    let liveDefault = null;
    if (liveDoc && Array.isArray(liveDoc.collections)) {
      for (const c of liveDoc.collections) {
        const isDef = Boolean(c && (c.is_default || Number(c.collection_type) === 0));
        if (isDef && !liveDefault) {
          liveDefault = {
            id: String(c.id || c.uuid || '').trim(),
            name: P.normalizeTitle(c.name || c.title || ''),
            description: P.normalizeExcerpt(c.description || c.excerpt || ''),
          };
        }
        for (const rawCh of ((c && c.channels) || [])) {
          const ch = P.sanitizeChannel(rawCh);
          if (ch && ch.uuid && !byUuid.has(ch.uuid)) {
            byUuid.set(ch.uuid, ch);
          }
        }
      }
    }
    if (liveDoc && liveDoc.integrity && Array.isArray(liveDoc.integrity.orphans)) {
      for (const rawO of liveDoc.integrity.orphans) {
        const ch = P.sanitizeChannel(rawO);
        if (ch && ch.uuid && !byUuid.has(ch.uuid)) {
          byUuid.set(ch.uuid, ch);
        }
      }
    }
    return { byUuid, liveDefault };
  }

  const DEFAULT_INBOX_ALIASES = new Set(['默认收藏夹', '預設收藏夾']);

  /* Tolerant parser + live-metadata hydrator (accepts Markdown fences, AI prose,
   * JSONC comments/trailing commas, string UUID arrays, or minimal { uuid } channel objects,
   * while strictly refusing unknown unsubscribed UUIDs that lack an explicit valid item_type 1|7). */
  function hydrateDesiredDocument(rawInput, liveDoc, options) {
    const opts = Object.assign({}, options || {});
    const extracted = extractJsonText(rawInput);
    if (!extracted.ok) {
      return {
        ok: false,
        doc: null,
        errors: ['目標 JSON 解析失敗：' + extracted.error],
        warnings: [],
        stats: { strippedProse: false, repairedJson: false, hydratedChannels: 0, defaultedInbox: false, deduplicatedInCol: 0 },
      };
    }

    const rawObj = extracted.data;
    if (!Array.isArray(rawObj.collections)) {
      return {
        ok: false,
        doc: null,
        errors: ['缺少 collections 陣列'],
        warnings: [],
        stats: { strippedProse: extracted.strippedProse, repairedJson: Boolean(extracted.repairedJson), hydratedChannels: 0, defaultedInbox: false, deduplicatedInCol: 0 },
      };
    }

    const { byUuid, liveDefault } = indexLiveChannels(liveDoc);
    const warnings = [];
    const errors = [];
    const blockedNewChannels = [];
    let hydratedChannels = 0;
    let deduplicatedInCol = 0;

    if (extracted.strippedProse) {
      warnings.push('已自動剝離 JSON 外圍的 Markdown 程式碼區塊或說明文字');
    }
    if (extracted.repairedJson) {
      warnings.push('已自動清理 JSON 內的註解（// 或 /* */）或尾隨逗號');
    }

    const hasExplicitDefault = rawObj.collections.some(
      (c) => c && typeof c === 'object' && (Boolean(c.is_default) || Number(c.collection_type) === 0)
    );

    const hydratedCols = [];
    let defaultMatched = false;

    for (let i = 0; i < rawObj.collections.length; i++) {
      const c = rawObj.collections[i];
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        errors.push(`collections[${i}] 必須是物件`);
        continue;
      }
      const name = P.normalizeTitle(c.name != null ? c.name : c.title);
      let isDefault = Boolean(c.is_default || Number(c.collection_type) === 0);
      if (!isDefault && !hasExplicitDefault && !defaultMatched && liveDefault && name) {
        if (name === liveDefault.name || (DEFAULT_INBOX_ALIASES.has(liveDefault.name) && DEFAULT_INBOX_ALIASES.has(name))) {
          isDefault = true;
        }
      }
      if (isDefault) defaultMatched = true;

      if (!Array.isArray(c.channels)) {
        errors.push(`collections[${i}]（「${name || i}」）缺少 channels 陣列`);
        continue;
      }

      const hydratedChs = [];
      const seenInCol = new Map(); // uuid -> finalType (dedup identical repeats, preserve conflicts)
      for (let j = 0; j < c.channels.length; j++) {
        const item = c.channels[j];
        let uuid = '';
        let explicitType = undefined;
        let title = '';
        let excerpt = '';
        let tags = undefined;
        let missingType = false;

        if (typeof item === 'string') {
          uuid = item.trim();
          missingType = true;
        } else if (item && typeof item === 'object' && !Array.isArray(item)) {
          uuid = String(item.uuid || item.id || '').trim();
          if (item.item_type !== undefined && item.item_type !== null && item.item_type !== '') {
            explicitType = item.item_type;
          } else {
            missingType = true;
          }
          title = P.normalizeTitle(item.title || item.name || '');
          excerpt = P.normalizeExcerpt(item.excerpt || item.desc || item.description || '');
          if (Array.isArray(item.tags)) tags = item.tags;
        } else {
          errors.push(`collections[${i}].channels[${j}] 必須是頻道物件或 UUID 字串`);
          continue;
        }

        if (!uuid) {
          errors.push(`collections[${i}].channels[${j}] 缺少 uuid`);
          continue;
        }

        const liveMeta = byUuid.get(uuid) || null;
        if (!liveMeta && opts.allowNewSubscribes === false) {
          blockedNewChannels.push({ uuid, item_type: explicitType !== undefined ? P.parseItemType(explicitType) : null, title });
          errors.push(
            `collections[${i}].channels[${j}]（${uuid}）不在目前線上訂閱中（已啟用防幻覺守衛，禁止新增未訂閱頻道）`
          );
          continue;
        }
        let finalType = explicitType;
        let didHydrate = false;
        if (finalType === undefined) {
          if (liveMeta && liveMeta.item_type !== null) {
            finalType = liveMeta.item_type;
            didHydrate = true;
          } else {
            errors.push(
              `collections[${i}].channels[${j}]（${uuid}）不在目前線上訂閱中且缺少合法 item_type（必須明確指定 1 或 7，禁止推測以防寫入幽靈列）`
            );
            continue;
          }
        }

        const finalTitle = title || (liveMeta && liveMeta.title) || '';
        const finalExcerpt = excerpt || (liveMeta && liveMeta.excerpt) || '';
        const finalTags = (tags && tags.length) ? tags : ((liveMeta && liveMeta.tags) || []);
        if (!didHydrate && (missingType || !title) && liveMeta) didHydrate = true;

        // Deduplicate accidental exact repeat UUID inside the SAME collection (while keeping item_type conflicts visible!)
        const parsedFinalType = P.parseItemType(finalType);
        if (seenInCol.has(uuid) && parsedFinalType !== null && seenInCol.get(uuid) === parsedFinalType) {
          deduplicatedInCol++;
          continue;
        }
        if (parsedFinalType !== null && !seenInCol.has(uuid)) {
          seenInCol.set(uuid, parsedFinalType);
        }
        if (didHydrate) hydratedChannels++;

        const chObj = { uuid, item_type: finalType, title: finalTitle };
        if (finalExcerpt) chObj.excerpt = finalExcerpt;
        if (finalTags.length) chObj.tags = finalTags;
        hydratedChs.push(chObj);
      }

      const finalName = isDefault && liveDefault
        ? (!opts.preserveDefaultName && DEFAULT_INBOX_ALIASES.has(name) ? liveDefault.name : (name || liveDefault.name))
        : name;
      const colOut = {
        id: String(c.id || c.uuid || (isDefault && liveDefault ? liveDefault.id : '')).trim(),
        name: finalName,
        is_default: isDefault,
        collection_type: isDefault ? 0 : 1,
        description: P.normalizeExcerpt(c.description != null ? c.description : (c.desc != null ? c.desc : (c.excerpt || ''))),
        channels: hydratedChs,
      };
      if (c.rename_from != null && !isDefault) {
        const cleanRenameFrom = P.normalizeTitle(c.rename_from);
        if (cleanRenameFrom && cleanRenameFrom !== finalName) {
          colOut.rename_from = cleanRenameFrom;
        }
      } else if (c.rename_from != null && isDefault) {
        const cleanRenameFrom = P.normalizeTitle(c.rename_from);
        if (cleanRenameFrom) colOut.rename_from = cleanRenameFrom;
      }
      hydratedCols.push(colOut);
    }

    if (deduplicatedInCol > 0) {
      warnings.push(`已自動去除同一收藏夾內重複出現的 ${deduplicatedInCol} 筆頻道 UUID（跨收藏夾「一頻多夾」完整保留）`);
    }

    // If live account has default inbox (默认收藏夹) and AI omitted it, treat it as empty Inbox cleanly
    let defaultedInbox = false;
    if (liveDefault && !defaultMatched && !opts.omitDefaultInbox) {
      hydratedCols.unshift({
        id: liveDefault.id,
        name: liveDefault.name,
        is_default: true,
        collection_type: 0,
        description: liveDefault.description || '',
        channels: [],
      });
      defaultedInbox = true;
      warnings.push(`目標檔未列出預設收件匣「${liveDefault.name}」，已自動視為清空收件匣（channels: []）`);
    }

    const stats = {
      strippedProse: extracted.strippedProse,
      repairedJson: Boolean(extracted.repairedJson),
      hydratedChannels,
      defaultedInbox,
      deduplicatedInCol,
    };

    if (errors.length > 0) {
      const resErr = {
        ok: false,
        doc: null,
        errors,
        warnings,
        stats,
      };
      if (blockedNewChannels.length > 0) {
        resErr.blocked = true;
        resErr.blocked_code = 'NEW_SUBSCRIBES_BLOCKED';
        resErr.blocked_channels = blockedNewChannels;
      }
      return resErr;
    }

    const rawLangNorm = rawObj.lang !== undefined && rawObj.lang !== null
      ? String(rawObj.lang).trim().toLowerCase()
      : '';
    const candidateDoc = {
      schema: rawObj.schema || P.SCHEMA_V2,
      lang: rawLangNorm || ((liveDoc && liveDoc.lang) || (opts.lang ? String(opts.lang).trim().toLowerCase() : undefined)),
      collections: hydratedCols,
    };

    const norm = P.normalizeDesiredDocument(candidateDoc);
    if (!norm.ok) {
      return {
        ok: false,
        doc: null,
        errors: norm.errors,
        warnings: warnings.concat(norm.warnings || []),
        stats,
      };
    }

    return {
      ok: true,
      doc: norm.doc,
      errors: [],
      warnings: warnings.concat(norm.warnings || []),
      stats,
    };
  }

  return {
    DEFAULT_MAX_EXCERPT,
    DEFAULT_PROMPT_TEMPLATE,
    buildCompactPayload,
    formatCompactJson,
    buildOrganizerPrompt,
    stripJsonCommentsAndTrailingCommas,
    extractJsonText,
    hydrateDesiredDocument,
  };
});
