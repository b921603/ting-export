'use strict';
/* Declarative Subscription & Collection Tree Protocol v2 (shared by CLI + Web). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TingProtocol = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SCHEMA_V2 = 'ting-tree/v2';
  const PII_KEY_RE = /^(user_?id|author_?info|avatar_?url|nick_?name|nickname|email|phone|mobile|token|passhash|password)$/i;

  function stripPii(value) {
    if (Array.isArray(value)) return value.map(stripPii);
    if (!value || typeof value !== 'object') return value;
    const out = {};
    for (const k of Object.keys(value)) {
      if (PII_KEY_RE.test(k)) continue;
      out[k] = stripPii(value[k]);
    }
    return out;
  }

  function normalizeTitle(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function normalizeExcerpt(raw) {
    return String(raw == null ? '' : raw)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      .trim();
  }

  function normalizeTags(tags) {
    if (!Array.isArray(tags)) return [];
    const seen = new Set();
    const out = [];
    for (const t of tags) {
      const s = normalizeTitle(t);
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
        if (out.length >= 8) break;
      }
    }
    return out;
  }

  function parseItemType(raw) {
    if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
    const n = Number(raw);
    if (n === 1 || n === 7) return n;
    return null;
  }

  function sanitizeChannel(ch) {
    if (!ch || typeof ch !== 'object') return null;
    const clean = stripPii(ch);
    const uuid = String(clean.uuid || clean.id || '').trim();
    if (!uuid) return null;
    const itemType = parseItemType(clean.item_type);
    const title = normalizeTitle(clean.title || clean.name || clean.specialtitle || '');
    const excerpt = normalizeExcerpt(clean.excerpt || clean.desc || clean.description || '');
    const tags = normalizeTags(clean.tags);
    const out = { uuid, item_type: itemType, title };
    if (excerpt) out.excerpt = excerpt;
    if (tags.length) out.tags = tags;
    return out;
  }

  function countMultiCollectionChannels(collections) {
    const counts = new Map();
    for (const c of (collections || [])) {
      const seenInCol = new Set();
      for (const ch of (c && c.channels) || []) {
        const id = ch && String(ch.uuid || ch.id || '').trim();
        if (!id || seenInCol.has(id)) continue;
        seenInCol.add(id);
        counts.set(id, (counts.get(id) || 0) + 1);
      }
    }
    let multi = 0;
    for (const n of counts.values()) if (n > 1) multi++;
    return multi;
  }

  function buildDocument({
    lang,
    label,
    account,
    exportedAt,
    collections,
    flatSubscribes,
    collectionsFailed = 0,
    childCountDrifts = [],
    detailMismatches = [],
  }) {
    const normCols = (collections || []).map((c) => {
      const isDefault = Boolean(c.is_default || Number(c.collection_type) === 0);
      const colObj = {
        id: String(c.id || c.uuid || '').trim(),
        name: normalizeTitle(c.name || c.title || ''),
        is_default: isDefault,
        collection_type: isDefault ? 0 : (Number.isFinite(Number(c.collection_type)) ? Number(c.collection_type) : 1),
        description: normalizeExcerpt(c.description != null ? c.description : (c.desc != null ? c.desc : (c.excerpt || ''))),
        channels: (c.channels || []).map(sanitizeChannel).filter(Boolean),
      };
      return colObj;
    });

    const uniqueIds = new Set();
    let totalMemberships = 0;
    for (const c of normCols) {
      for (const ch of c.channels) {
        uniqueIds.add(ch.uuid);
        totalMemberships++;
      }
    }
    const multiCollectionChannels = countMultiCollectionChannels(normCols);

    const orphans = [];
    let flatCount = null;
    if (Array.isArray(flatSubscribes)) {
      flatCount = flatSubscribes.length;
      for (const raw of flatSubscribes) {
        const ch = sanitizeChannel(raw);
        if (ch && !uniqueIds.has(ch.uuid)) {
          orphans.push({ uuid: ch.uuid, item_type: ch.item_type, title: ch.title });
        }
      }
    }

    const complete = collectionsFailed === 0 && detailMismatches.length === 0 && orphans.length === 0;

    return stripPii({
      schema: SCHEMA_V2,
      lang: lang === 'es' ? 'es' : 'en',
      label: label || (lang === 'es' ? '每日西语听力' : '每日英语听力'),
      exported_at: exportedAt || new Date().toISOString(),
      account: account || '',
      integrity: {
        complete,
        collections_total: normCols.length,
        collections_failed: collectionsFailed,
        unique_channels: uniqueIds.size,
        total_memberships: totalMemberships,
        multi_collection_channels: multiCollectionChannels,
        flat_subscribes_count: flatCount,
        orphans,
        child_count_drifts: childCountDrifts,
        detail_mismatches: detailMismatches,
      },
      collections: normCols,
    });
  }

  function normalizeDesiredDocument(rawDoc) {
    const errors = [];
    const warnings = [];
    if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
      return { ok: false, errors: ['文件必須是 JSON 物件（Protocol v2）'], warnings, doc: null };
    }
    if (rawDoc.schema && rawDoc.schema !== SCHEMA_V2) {
      errors.push(`不支援的 schema 版本：${rawDoc.schema}（需要 ${SCHEMA_V2}）`);
    }
    if (rawDoc.lang != null && rawDoc.lang !== '' && rawDoc.lang !== 'en' && rawDoc.lang !== 'es') {
      errors.push(`不支援的語言版本：${rawDoc.lang}（僅支援 en 或 es）`);
    }
    if (!Array.isArray(rawDoc.collections)) {
      errors.push('缺少 collections 陣列');
      return { ok: false, errors, warnings, doc: null };
    }

    const seenNames = new Set();
    const seenIds = new Set();
    const seenRenameFrom = new Set();
    let defaultCount = 0;
    const collections = [];

    for (let i = 0; i < rawDoc.collections.length; i++) {
      const c = rawDoc.collections[i];
      if (!c || typeof c !== 'object') {
        errors.push(`collections[${i}] 必須是物件`);
        continue;
      }
      const isDefault = Boolean(c.is_default || Number(c.collection_type) === 0);
      if (isDefault) defaultCount++;

      const name = normalizeTitle(c.name != null ? c.name : c.title);
      if (!name) {
        errors.push(`collections[${i}] 收藏夾名稱不可為空`);
      } else if (seenNames.has(name)) {
        errors.push(`收藏夾名稱重複：「${name}」`);
      } else {
        seenNames.add(name);
      }

      const id = String(c.id || c.uuid || '').trim();
      if (id) {
        if (seenIds.has(id)) errors.push(`收藏夾 id 重複：「${id}」`);
        else seenIds.add(id);
      }

      let renameFrom = '';
      if (c.rename_from != null && c.rename_from !== '') {
        if (isDefault) {
          errors.push(`預設收藏夾不可設定 rename_from`);
        } else {
          renameFrom = normalizeTitle(c.rename_from);
          if (!renameFrom) errors.push(`collections[${i}] rename_from 不可為空字串`);
          else if (seenRenameFrom.has(renameFrom)) errors.push(`rename_from 重複：「${renameFrom}」`);
          else seenRenameFrom.add(renameFrom);
        }
      }

      const description = normalizeExcerpt(
        c.description != null ? c.description : (c.desc != null ? c.desc : (c.excerpt || ''))
      );

      if (!Array.isArray(c.channels)) {
        errors.push(`collections[${i}]（「${name || i}」）缺少 channels 陣列`);
        continue;
      }

      const colChannels = [];
      const seenInCol = new Set();
      for (let j = 0; j < c.channels.length; j++) {
        const ch = c.channels[j];
        if (!ch || typeof ch !== 'object') {
          errors.push(`collections[${i}].channels[${j}] 必須是物件`);
          continue;
        }
        const uuid = String(ch.uuid || ch.id || '').trim();
        if (!uuid) {
          errors.push(`collections[${i}].channels[${j}] 缺少 uuid`);
          continue;
        }
        const itemType = parseItemType(ch.item_type);
        if (itemType === null) {
          errors.push(`collections[${i}].channels[${j}]（${uuid}）缺少合法 item_type（必須為 1 或 7，禁止省略以防寫入幽靈列）`);
          continue;
        }
        if (seenInCol.has(uuid)) {
          errors.push(`收藏夾「${name}」內有重複頻道 uuid：${uuid}`);
          continue;
        }
        seenInCol.add(uuid);
        const title = normalizeTitle(ch.title || ch.name || '');
        const entry = { uuid, item_type: itemType, title };
        const excerpt = normalizeExcerpt(ch.excerpt || ch.desc || '');
        if (excerpt) entry.excerpt = excerpt;
        const tags = normalizeTags(ch.tags);
        if (tags.length) entry.tags = tags;
        colChannels.push(entry);
      }

      collections.push({
        id,
        name,
        is_default: isDefault,
        collection_type: isDefault ? 0 : 1,
        description,
        rename_from: renameFrom || undefined,
        channels: colChannels,
      });
    }

    if (defaultCount > 1) {
      errors.push(`最多只能有一個預設收藏夾（is_default=true），目前發現 ${defaultCount} 個`);
    }

    // Check cross-collection item_type consistency within desiredDoc itself
    const typeMap = new Map();
    for (const c of collections) {
      for (const ch of c.channels) {
        if (typeMap.has(ch.uuid) && typeMap.get(ch.uuid) !== ch.item_type) {
          errors.push(`頻道 ${ch.uuid} 在不同收藏夾中的 item_type 不一致（${typeMap.get(ch.uuid)} vs ${ch.item_type}）`);
        } else {
          typeMap.set(ch.uuid, ch.item_type);
        }
      }
    }

    return {
      ok: errors.length === 0,
      errors,
      warnings,
      doc: errors.length === 0 ? {
        schema: SCHEMA_V2,
        lang: rawDoc.lang === 'es' ? 'es' : (rawDoc.lang === 'en' ? 'en' : undefined),
        collections,
      } : null,
    };
  }

  function toMarkdown(doc) {
    const label = doc.label || (doc.lang === 'es' ? '每日西语听力' : '每日英语听力');
    const integ = doc.integrity || {};
    const cols = doc.collections || [];
    const totalMemberships = cols.reduce((a, c) => a + (c.channels ? c.channels.length : 0), 0);
    const uniqueCount = integ.unique_channels != null
      ? integ.unique_channels
      : new Set(cols.flatMap((c) => (c.channels || []).map((x) => x.uuid))).size;
    const multiCount = integ.multi_collection_channels != null
      ? integ.multi_collection_channels
      : countMultiCollectionChannels(cols);

    const lines = [
      `# ${label} — 訂閱頻道與收藏夾分類樹`,
      '',
    ];
    if (doc.account) lines.push(`- 帳號：${doc.account}`);
    lines.push(`- 匯出時間：${doc.exported_at || new Date().toISOString()}`);
    lines.push(`- 格式版本：${doc.schema || SCHEMA_V2}`);
    lines.push(`- 統計：${cols.length} 個收藏夾 / ${uniqueCount} 個不重複頻道（共 ${totalMemberships} 筆歸屬${multiCount > 0 ? `、${multiCount} 個跨夾頻道` : ''}）`);
    if (integ.complete === false) {
      lines.push(`- 完整性警告：failed=${integ.collections_failed || 0}, orphans=${(integ.orphans || []).length}, mismatches=${(integ.detail_mismatches || []).length}`);
    }
    if (integ.child_count_drifts && integ.child_count_drifts.length) {
      lines.push(`- 伺服器計數偏差提示（非致命）：${integ.child_count_drifts.length} 個收藏夾列表計數與實際明細有差`);
    }
    lines.push('');

    for (const col of cols) {
      const title = normalizeTitle(col.name || col.title || '');
      const chs = col.channels || [];
      lines.push(`## 【${title}】（${chs.length} 頻道）`, '');
      const desc = normalizeExcerpt(col.description != null ? col.description : (col.desc || ''));
      if (desc) {
        for (const dl of desc.split('\n')) {
          lines.push(dl ? `> ${dl}` : '>');
        }
        lines.push('');
      }
      for (const ch of chs) {
        const chTitle = normalizeTitle(ch.title || ch.name || ch.uuid);
        const tg = ch.tags && ch.tags.length ? `　〔${ch.tags.join('、')}〕` : '';
        lines.push(`- **${chTitle}**${tg}`);
        const ex = normalizeExcerpt(ch.excerpt || ch.desc || '');
        if (ex) {
          for (const el of ex.split('\n')) {
            lines.push(el ? `  > ${el}` : '  >');
          }
        }
      }
      lines.push('');
    }

    if (integ.orphans && integ.orphans.length) {
      lines.push(`## 【未歸類孤兒頻道】（${integ.orphans.length} 頻道）`, '');
      for (const o of integ.orphans) {
        lines.push(`- **${normalizeTitle(o.title || o.uuid)}** (\`${o.uuid}\`, type=${o.item_type})`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  return {
    SCHEMA_V2,
    stripPii,
    normalizeTitle,
    normalizeExcerpt,
    normalizeTags,
    parseItemType,
    sanitizeChannel,
    countMultiCollectionChannels,
    buildDocument,
    normalizeDesiredDocument,
    toMarkdown,
  };
});
