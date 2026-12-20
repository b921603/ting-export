'use strict';
/* Declarative Subscription & Collection Tree Protocol v2 (shared by CLI + Web). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./products.cjs'), require('./i18n.cjs'));
  } else {
    root.TingProtocol = factory(root.TingProducts, root.TingI18n);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Products, I18n) {
  const SCHEMA_V2 = 'ting-tree/v2';
  const NAME_WARN_LEN = 180;
  const NAME_MAX_LEN = 200;
  const DESC_WARN_LEN = 450;
  const DESC_MAX_LEN = 512;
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

    const resolvedProd = (Products && Products.resolveProduct(lang)) || (Products && Products.PRODUCTS.en) || { id: 'en', label: '英語聽力' };

    return stripPii({
      schema: SCHEMA_V2,
      lang: resolvedProd.id,
      label: label || resolvedProd.label,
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
    let resolvedLang = undefined;
    let prodFromLang = null;
    if (rawDoc.lang != null && rawDoc.lang !== '') {
      prodFromLang = Products ? Products.resolveProduct(rawDoc.lang) : null;
      if (!prodFromLang) {
        errors.push(`不支援的語言版本：${rawDoc.lang}（支援 en / es / fr / de 或 2–8 碼小寫實驗代碼）`);
      } else {
        resolvedLang = prodFromLang.id;
        if (prodFromLang.experimental) {
          warnings.push(`使用實驗性語言代碼：${prodFromLang.id}（${prodFromLang.product}）`);
        }
      }
    }
    if (rawDoc.product != null && rawDoc.product !== '') {
      const prodFromField = Products ? Products.resolveProduct(rawDoc.product) : null;
      if (!prodFromField) {
        errors.push(`不支援的產品代碼：${rawDoc.product}`);
      } else if (prodFromLang && prodFromLang.id !== prodFromField.id) {
        errors.push(`lang（${prodFromLang.id}）與 product（${prodFromField.product}）不一致`);
      } else if (!resolvedLang) {
        resolvedLang = prodFromField.id;
        if (prodFromField.experimental) {
          warnings.push(`使用實驗性產品代碼：${prodFromField.product}`);
        }
      }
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
      } else {
        if (name.length > NAME_MAX_LEN) {
          errors.push(`collections[${i}] 收藏夾名稱「${name.slice(0, 30)}…」長度 ${name.length} 超過上限 ${NAME_MAX_LEN}（UTF-16 字元）`);
        } else if (name.length > NAME_WARN_LEN) {
          warnings.push(`collections[${i}] 收藏夾名稱「${name.slice(0, 30)}…」長度 ${name.length} 接近上限 ${NAME_MAX_LEN}`);
        }
        if (seenNames.has(name)) {
          errors.push(`收藏夾名稱重複：「${name}」`);
        } else {
          seenNames.add(name);
        }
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
      if (description.length > DESC_MAX_LEN) {
        errors.push(`collections[${i}]（「${name || i}」）描述長度 ${description.length} 超過上限 ${DESC_MAX_LEN}（UTF-16 字元）`);
      } else if (description.length > DESC_WARN_LEN) {
        warnings.push(`collections[${i}]（「${name || i}」）描述長度 ${description.length} 接近上限 ${DESC_MAX_LEN}`);
      }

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
        lang: resolvedLang,
        collections,
      } : null,
    };
  }

  function toMarkdown(doc, opts) {
    const o = opts || {};
    const locale = o.locale || 'zh-Hant';
    const tr = (key, params) => {
      if (I18n && typeof I18n.t === 'function') return I18n.t(locale, key, params);
      return key;
    };
    const resolvedProd = (Products && Products.resolveProduct(doc && doc.lang)) || (Products && Products.PRODUCTS.en) || { id: 'en', label: '英語聽力' };
    const prodKeyMap = { en: 'auth.productEn', es: 'auth.productEs', fr: 'auth.productFr', de: 'auth.productDe' };
    const localizedDefaultLabel = prodKeyMap[resolvedProd.id] && I18n && o.locale
      ? tr(prodKeyMap[resolvedProd.id])
      : resolvedProd.label;
    const rawDocLabel = doc && doc.label ? String(doc.label).trim() : '';
    const isDefaultProdLabel = !rawDocLabel || rawDocLabel === resolvedProd.label;
    const label = (o.locale && isDefaultProdLabel) ? localizedDefaultLabel : (rawDocLabel || localizedDefaultLabel);
    const isCjkLocale = !o.locale || /^zh(?:-|$)/i.test(String(locale));
    const integ = (doc && doc.integrity) || {};
    const cols = (doc && doc.collections) || [];
    const totalMemberships = cols.reduce((a, c) => a + (c.channels ? c.channels.length : 0), 0);
    const uniqueCount = integ.unique_channels != null
      ? integ.unique_channels
      : new Set(cols.flatMap((c) => (c.channels || []).map((x) => x.uuid))).size;
    const multiCount = integ.multi_collection_channels != null
      ? integ.multi_collection_channels
      : countMultiCollectionChannels(cols);
    const multiPart = multiCount > 0 ? tr('md.statsMulti', { multi: multiCount }) : '';

    const lines = [
      tr('md.heading', { label }),
      '',
    ];
    if (doc && doc.account) lines.push(tr('md.account', { account: doc.account }));
    lines.push(tr('md.exportedAt', { time: (doc && doc.exported_at) || new Date().toISOString() }));
    lines.push(tr('md.schema', { schema: (doc && doc.schema) || SCHEMA_V2 }));
    lines.push(tr('md.stats', {
      cols: cols.length,
      unique: uniqueCount,
      memberships: totalMemberships,
      multiPart,
    }));
    if (integ.complete === false) {
      lines.push(tr('md.integrityWarn', {
        failed: integ.collections_failed || 0,
        orphans: (integ.orphans || []).length,
        mismatches: (integ.detail_mismatches || []).length,
      }));
    }
    if (integ.child_count_drifts && integ.child_count_drifts.length) {
      lines.push(tr('md.driftNotice', { count: integ.child_count_drifts.length }));
    }
    lines.push('');

    for (const col of cols) {
      const title = normalizeTitle(col.name || col.title || '');
      const chs = col.channels || [];
      lines.push(tr('md.colHeading', { title, count: chs.length }), '');
      const desc = normalizeExcerpt(col.description != null ? col.description : (col.desc || ''));
      if (desc) {
        for (const dl of desc.split('\n')) {
          lines.push(dl ? `> ${dl}` : '>');
        }
        lines.push('');
      }
      for (const ch of chs) {
        const chTitle = normalizeTitle(ch.title || ch.name || ch.uuid);
        const tg = ch.tags && ch.tags.length
          ? (isCjkLocale ? `　〔${ch.tags.join('、')}〕` : ` [${ch.tags.join(', ')}]`)
          : '';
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
      lines.push(tr('md.orphansHeading', { count: integ.orphans.length }), '');
      for (const oItem of integ.orphans) {
        lines.push(`- **${normalizeTitle(oItem.title || oItem.uuid)}** (\`${oItem.uuid}\`, type=${oItem.item_type})`);
      }
      lines.push('');
    }

    return lines.join('\n');
  }

  return {
    SCHEMA_V2,
    NAME_WARN_LEN,
    NAME_MAX_LEN,
    DESC_WARN_LEN,
    DESC_MAX_LEN,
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
