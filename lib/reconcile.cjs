'use strict';
/* Declarative 6-phase safe Reconcile planner & executor (shared by CLI + Web). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./protocol.cjs'));
  } else {
    root.TingReconcile = factory(root.TingProtocol);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (P) {
  const DEFAULT_BATCH_SIZE = 25;

  function chunkArray(arr, size) {
    const n = Math.max(1, Number(size || DEFAULT_BATCH_SIZE));
    const out = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  }

  function arraysEqual(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function buildMergedDesiredDocument(liveDoc, incomingDoc, options) {
    const opts = Object.assign({ conflictStrategy: 'merge', suffixLabel: ' (Import)' }, options || {});
    const strategy = opts.conflictStrategy === 'suffix' ? 'suffix' : 'merge';
    const suffixLabel = typeof opts.suffixLabel === 'string' && opts.suffixLabel ? opts.suffixLabel : ' (Import)';
    const errors = [];
    const warnings = [];

    if (!liveDoc || !Array.isArray(liveDoc.collections)) {
      return { ok: false, errors: ['目前線上匯出資料無效'], warnings, doc: null, stats: null };
    }

    const norm = P.normalizeDesiredDocument(incomingDoc);
    if (!norm.ok) {
      return { ok: false, errors: norm.errors.slice(), warnings: (norm.warnings || []).slice(), doc: null, stats: null };
    }
    const incoming = norm.doc;
    if (norm.warnings && norm.warnings.length) warnings.push(...norm.warnings);

    if (liveDoc.lang && incoming.lang && liveDoc.lang !== incoming.lang) {
      return {
        ok: false,
        errors: [`產品語言不符：線上帳號為 ${liveDoc.lang}，匯入檔為 ${incoming.lang}`],
        warnings,
        doc: null,
        stats: null,
      };
    }

    const liveChannelMeta = new Map();
    const mergedCols = [];
    let liveDefaultEntry = null;
    const liveCustomByName = new Map();
    const usedNames = new Set();

    for (const c of liveDoc.collections) {
      const isDefault = Boolean(c.is_default || Number(c.collection_type) === 0);
      const name = P.normalizeTitle(c.name || c.title || '');
      const clonedChannels = (c.channels || []).map((ch) => {
        const clean = P.sanitizeChannel(ch);
        if (!clean) return null;
        if (!liveChannelMeta.has(clean.uuid)) liveChannelMeta.set(clean.uuid, clean);
        return Object.assign({}, clean);
      }).filter(Boolean);

      const entry = {
        id: String(c.id || c.uuid || '').trim(),
        name,
        is_default: isDefault,
        collection_type: isDefault ? 0 : 1,
        description: P.normalizeExcerpt(c.description != null ? c.description : (c.excerpt || '')),
        channels: clonedChannels,
      };
      mergedCols.push(entry);
      if (name) usedNames.add(name);
      if (isDefault && !liveDefaultEntry) {
        liveDefaultEntry = entry;
      } else if (!isDefault && name && !liveCustomByName.has(name)) {
        liveCustomByName.set(name, entry);
      }
    }

    if (liveDoc.integrity && Array.isArray(liveDoc.integrity.orphans)) {
      for (const o of liveDoc.integrity.orphans) {
        const clean = P.sanitizeChannel(o);
        if (clean && !liveChannelMeta.has(clean.uuid)) liveChannelMeta.set(clean.uuid, clean);
      }
    }

    // Validate item_type consistency of incoming channels against live account
    for (const inc of incoming.collections) {
      for (const ch of inc.channels) {
        const liveMeta = liveChannelMeta.get(ch.uuid);
        if (liveMeta && liveMeta.item_type !== null && liveMeta.item_type !== ch.item_type) {
          errors.push(`頻道「${ch.title || ch.uuid}」的 item_type（${ch.item_type}）與線上實際值（${liveMeta.item_type}）不符，已禁止合併以防幽靈列`);
        }
      }
    }
    if (errors.length > 0) {
      return { ok: false, errors, warnings, doc: null, stats: null };
    }

    function allocUniqueName(baseName) {
      const maxLen = P.NAME_MAX_LEN || 200;
      const makeCandidate = (suffix) => {
        const cleanSuffix = suffix.length >= maxLen
          ? suffix.slice(0, Math.max(1, maxLen - 1))
          : suffix;
        const avail = Math.max(1, maxLen - cleanSuffix.length);
        const trimmedBase = baseName.length > avail
          ? baseName.slice(0, avail).trimEnd()
          : baseName;
        let combined = P.normalizeTitle(trimmedBase + cleanSuffix);
        if (combined.length > maxLen) {
          combined = P.normalizeTitle(combined.slice(0, maxLen));
        }
        return combined;
      };
      let cand = makeCandidate(suffixLabel);
      let n = 2;
      while (usedNames.has(cand)) {
        const numTag = ' ' + n;
        const maxSfx = Math.max(1, maxLen - 1 - numTag.length);
        const boundedSfx = suffixLabel.length > maxSfx ? suffixLabel.slice(0, maxSfx).trimEnd() : suffixLabel;
        cand = makeCandidate(boundedSfx + numTag);
        n++;
      }
      usedNames.add(cand);
      return cand;
    }

    let mergedFolders = 0;
    let createdFolders = 0;
    let suffixedFolders = 0;
    let addedMemberships = 0;
    const newChannelUuids = new Set();

    function cloneIncomingChannel(ch) {
      const liveMeta = liveChannelMeta.get(ch.uuid);
      if (!liveMeta) newChannelUuids.add(ch.uuid);
      const out = {
        uuid: ch.uuid,
        item_type: ch.item_type,
        title: ch.title || (liveMeta && liveMeta.title) || '',
      };
      const ex = ch.excerpt || (liveMeta && liveMeta.excerpt) || '';
      if (ex) out.excerpt = ex;
      const tags = (ch.tags && ch.tags.length) ? ch.tags : ((liveMeta && liveMeta.tags) || []);
      if (tags.length) out.tags = tags;
      return out;
    }

    for (const inc of incoming.collections) {
      // Intentionally strip incoming id and rename_from in merge mode
      if (inc.is_default) {
        if (liveDefaultEntry) {
          const existingSet = new Set(liveDefaultEntry.channels.map((x) => x.uuid));
          let addedHere = 0;
          for (const ch of inc.channels) {
            if (existingSet.has(ch.uuid)) continue;
            existingSet.add(ch.uuid);
            liveDefaultEntry.channels.push(cloneIncomingChannel(ch));
            addedHere++;
            addedMemberships++;
          }
          if (addedHere > 0) mergedFolders++;
        } else if (inc.channels.length > 0) {
          const uniqueName = usedNames.has(inc.name) ? allocUniqueName(inc.name) : (usedNames.add(inc.name), inc.name);
          mergedCols.push({
            id: '',
            name: uniqueName,
            is_default: false,
            collection_type: 1,
            description: inc.description || '',
            channels: inc.channels.map(cloneIncomingChannel),
          });
          createdFolders++;
          addedMemberships += inc.channels.length;
        }
        continue;
      }

      const matchedLive = liveCustomByName.get(inc.name) || null;
      if (matchedLive && strategy === 'merge') {
        const existingSet = new Set(matchedLive.channels.map((x) => x.uuid));
        let addedHere = 0;
        for (const ch of inc.channels) {
          if (existingSet.has(ch.uuid)) continue;
          existingSet.add(ch.uuid);
          matchedLive.channels.push(cloneIncomingChannel(ch));
          addedHere++;
          addedMemberships++;
        }
        if (addedHere > 0) mergedFolders++;
      } else if (matchedLive && strategy === 'suffix') {
        const uniqueName = allocUniqueName(inc.name);
        const newEntry = {
          id: '',
          name: uniqueName,
          is_default: false,
          collection_type: 1,
          description: inc.description || '',
          channels: inc.channels.map(cloneIncomingChannel),
        };
        mergedCols.push(newEntry);
        liveCustomByName.set(uniqueName, newEntry);
        createdFolders++;
        suffixedFolders++;
        addedMemberships += newEntry.channels.length;
      } else {
        const uniqueName = usedNames.has(inc.name) ? allocUniqueName(inc.name) : (usedNames.add(inc.name), inc.name);
        const newEntry = {
          id: '',
          name: uniqueName,
          is_default: false,
          collection_type: 1,
          description: inc.description || '',
          channels: inc.channels.map(cloneIncomingChannel),
        };
        mergedCols.push(newEntry);
        liveCustomByName.set(uniqueName, newEntry);
        createdFolders++;
        addedMemberships += newEntry.channels.length;
      }
    }

    return {
      ok: true,
      errors: [],
      warnings,
      doc: {
        schema: P.SCHEMA_V2,
        lang: liveDoc.lang || incoming.lang,
        collections: mergedCols,
      },
      stats: {
        strategy,
        mergedFolders,
        createdFolders,
        suffixedFolders,
        addedMemberships,
        newChannels: newChannelUuids.size,
      },
    };
  }

  function planReconcile(liveDoc, rawDesiredDoc, options) {
    const opts = Object.assign({
      mode: 'replace',
      conflictStrategy: 'merge',
      suffixLabel: ' (Import)',
      allowUnsubscribe: false,
      allowNewSubscribes: true,
      renameDefault: false,
      forceIncomplete: false,
    }, options || {});
    const mode = opts.mode === 'merge' ? 'merge' : 'replace';
    const errors = [];
    const warnings = [];

    if (!liveDoc || !Array.isArray(liveDoc.collections)) {
      return { ok: false, blocked: false, blocked_code: '', hasChanges: false, mode, errors: ['目前線上匯出資料無效'], warnings };
    }
    if (liveDoc.integrity && liveDoc.integrity.complete === false && !opts.forceIncomplete) {
      errors.push('目前線上快照不完整（存在讀取失敗、明細偏差或孤兒頻道），已中止對帳以避免誤刪資料');
    }

    let effectiveDesiredRaw = rawDesiredDoc;
    let mergeStats = null;
    let mergedDesired = null;
    if (mode === 'merge') {
      const merged = buildMergedDesiredDocument(liveDoc, rawDesiredDoc, {
        conflictStrategy: opts.conflictStrategy || opts.mergeStrategy || 'merge',
        suffixLabel: opts.suffixLabel,
      });
      if (!merged.ok) {
        return {
          ok: false,
          blocked: false,
          blocked_code: '',
          hasChanges: false,
          mode,
          errors: errors.concat(merged.errors),
          warnings: warnings.concat(merged.warnings || []),
        };
      }
      effectiveDesiredRaw = merged.doc;
      mergedDesired = merged.doc;
      mergeStats = merged.stats;
    }

    const norm = P.normalizeDesiredDocument(effectiveDesiredRaw);
    if (!norm.ok) {
      return { ok: false, blocked: false, blocked_code: '', hasChanges: false, mode, errors: errors.concat(norm.errors), warnings: warnings.concat(norm.warnings) };
    }
    if (norm.warnings && norm.warnings.length) warnings.push(...norm.warnings);
    const desired = norm.doc;
    if (liveDoc.lang && desired.lang && liveDoc.lang !== desired.lang) {
      errors.push(`產品語言不符：線上帳號為 ${liveDoc.lang}，目標檔為 ${desired.lang}`);
    }

    const liveCols = liveDoc.collections.map((c, idx) => ({
      index: idx,
      id: String(c.id || '').trim(),
      name: P.normalizeTitle(c.name || ''),
      is_default: Boolean(c.is_default || Number(c.collection_type) === 0),
      description: P.normalizeExcerpt(c.description || ''),
      channels: (c.channels || []).map((ch) => ({
        uuid: String(ch.uuid || '').trim(),
        item_type: P.parseItemType(ch.item_type),
        title: P.normalizeTitle(ch.title || ''),
      })).filter((ch) => ch.uuid),
    }));

    const liveDefault = liveCols.find((c) => c.is_default) || null;
    const liveCustoms = liveCols.filter((c) => !c.is_default);

    // Index all live channels (including any orphans)
    const liveChannelMeta = new Map();
    const liveChannelCols = new Map();
    for (const c of liveCols) {
      for (const ch of c.channels) {
        if (!liveChannelMeta.has(ch.uuid)) {
          liveChannelMeta.set(ch.uuid, { uuid: ch.uuid, item_type: ch.item_type, title: ch.title });
        }
        if (!liveChannelCols.has(ch.uuid)) liveChannelCols.set(ch.uuid, []);
        liveChannelCols.get(ch.uuid).push(c.name || c.id);
      }
    }
    if (liveDoc.integrity && Array.isArray(liveDoc.integrity.orphans)) {
      for (const o of liveDoc.integrity.orphans) {
        if (o && o.uuid && !liveChannelMeta.has(o.uuid)) {
          liveChannelMeta.set(o.uuid, { uuid: o.uuid, item_type: P.parseItemType(o.item_type), title: P.normalizeTitle(o.title || '') });
          liveChannelCols.set(o.uuid, ['(orphan)']);
        }
      }
    }

    // Verify item_type consistency between live and desired, and count multi-collection channels
    const desiredAllChannels = new Map();
    const desiredColCount = new Map();
    for (const c of desired.collections) {
      for (const ch of c.channels) {
        desiredAllChannels.set(ch.uuid, ch);
        desiredColCount.set(ch.uuid, (desiredColCount.get(ch.uuid) || 0) + 1);
        const liveMeta = liveChannelMeta.get(ch.uuid);
        if (liveMeta && liveMeta.item_type !== null && liveMeta.item_type !== ch.item_type) {
          errors.push(`頻道「${ch.title || ch.uuid}」的 item_type（${ch.item_type}）與線上實際值（${liveMeta.item_type}）不符，已禁止寫入以防幽靈列`);
        }
      }
    }
    let multiCollectionCount = 0;
    for (const cnt of desiredColCount.values()) {
      if (cnt > 1) multiCollectionCount++;
    }

    const desiredDefault = desired.collections.find((c) => c.is_default) || null;
    const desiredCustoms = desired.collections.filter((c) => !c.is_default);
    if (desiredDefault && !liveDefault) {
      errors.push('目標檔包含預設收藏夾，但線上帳號不存在預設收藏夾');
    }

    // Match custom collections in strict priority: id -> rename_from -> name
    const claimedLiveIds = new Set();
    const matchedTargetToLive = new Map(); // targetIdx (in desiredCustoms) -> liveCol

    const liveCustomById = new Map(liveCustoms.map((c) => [c.id, c]));
    const liveCustomByName = new Map();
    for (const c of liveCustoms) {
      if (!liveCustomByName.has(c.name)) liveCustomByName.set(c.name, []);
      liveCustomByName.get(c.name).push(c);
    }

    // Priority A: match by id
    for (let i = 0; i < desiredCustoms.length; i++) {
      const t = desiredCustoms[i];
      if (t.id && liveCustomById.has(t.id) && !claimedLiveIds.has(t.id)) {
        const lc = liveCustomById.get(t.id);
        claimedLiveIds.add(lc.id);
        matchedTargetToLive.set(i, lc);
      }
    }
    // Priority B: match by rename_from
    for (let i = 0; i < desiredCustoms.length; i++) {
      if (matchedTargetToLive.has(i)) continue;
      const t = desiredCustoms[i];
      if (t.rename_from) {
        const candidates = (liveCustomByName.get(t.rename_from) || []).filter((lc) => !claimedLiveIds.has(lc.id));
        if (candidates.length === 1) {
          claimedLiveIds.add(candidates[0].id);
          matchedTargetToLive.set(i, candidates[0]);
        } else if (candidates.length > 1) {
          errors.push(`rename_from「${t.rename_from}」在線上符合多個同名收藏夾，請改用 id 指定`);
        } else {
          warnings.push(`rename_from「${t.rename_from}」在線上找不到對應舊夾，將改為按名稱比對或新建「${t.name}」`);
        }
      }
    }
    // Priority C: match by exact trimmed name
    for (let i = 0; i < desiredCustoms.length; i++) {
      if (matchedTargetToLive.has(i)) continue;
      const t = desiredCustoms[i];
      const candidates = (liveCustomByName.get(t.name) || []).filter((lc) => !claimedLiveIds.has(lc.id));
      if (candidates.length >= 1) {
        claimedLiveIds.add(candidates[0].id);
        matchedTargetToLive.set(i, candidates[0]);
      }
    }

    if (errors.length > 0) {
      return { ok: false, blocked: false, blocked_code: '', hasChanges: false, mode, errors, warnings };
    }

    const creates = [];
    const updates = [];
    const adds = [];
    const removes = [];
    const deletes = [];
    const channelReorders = [];
    const targetEntries = []; // unified target list (default + customs) for Phase 4 & 6

    // Default collection handling (rename/description update only when opt-in opts.renameDefault === true)
    if (liveDefault) {
      const targetDefChannels = desiredDefault ? desiredDefault.channels : [];
      const targetDefName = (opts.renameDefault && desiredDefault && desiredDefault.name)
        ? desiredDefault.name
        : liveDefault.name;
      const targetDefDesc = (opts.renameDefault && desiredDefault)
        ? (desiredDefault.description || '')
        : liveDefault.description;

      if (opts.renameDefault && desiredDefault && (targetDefName !== liveDefault.name || targetDefDesc !== liveDefault.description)) {
        updates.push({
          key: 'default',
          targetIndex: -1,
          id: liveDefault.id,
          is_default: true,
          old_name: liveDefault.name,
          new_name: targetDefName,
          old_description: liveDefault.description,
          new_description: targetDefDesc,
        });
      }

      const liveSet = new Set(liveDefault.channels.map((x) => x.uuid));
      const targetSet = new Set(targetDefChannels.map((x) => x.uuid));
      const toAdd = targetDefChannels.filter((ch) => !liveSet.has(ch.uuid));
      const toRem = liveDefault.channels.filter((ch) => !targetSet.has(ch.uuid));
      if (toAdd.length) {
        adds.push({
          key: 'default',
          targetIndex: -1,
          collection_id: liveDefault.id,
          collection_name: targetDefName,
          is_default: true,
          channels: toAdd,
        });
      }
      if (toRem.length) {
        removes.push({
          collection_id: liveDefault.id,
          collection_name: liveDefault.name,
          is_default: true,
          channels: toRem,
        });
      }
      const targetUuids = targetDefChannels.map((x) => x.uuid);
      const liveUuids = liveDefault.channels.map((x) => x.uuid);
      if (targetUuids.length >= 2 && (toAdd.length > 0 || toRem.length > 0 || !arraysEqual(liveUuids, targetUuids))) {
        channelReorders.push({
          key: 'default',
          targetIndex: -1,
          collection_id: liveDefault.id,
          collection_name: targetDefName,
          is_default: true,
          uuids: targetUuids,
        });
      }
      targetEntries.push({
        key: 'default',
        targetIndex: -1,
        is_default: true,
        collection_id: liveDefault.id,
        name: targetDefName,
        description: targetDefDesc,
        channels: targetDefChannels,
      });
    }

    // Custom collections: creates, updates, adds, removes, channel reorders
    for (let i = 0; i < desiredCustoms.length; i++) {
      const t = desiredCustoms[i];
      const lc = matchedTargetToLive.get(i) || null;
      const key = 'custom:' + i;
      if (!lc) {
        creates.push({
          key,
          targetIndex: i,
          name: t.name,
          description: t.description,
        });
        if (t.channels.length) {
          adds.push({
            key,
            targetIndex: i,
            collection_id: null,
            collection_name: t.name,
            is_default: false,
            channels: t.channels,
          });
        }
        if (t.channels.length >= 2) {
          channelReorders.push({
            key,
            targetIndex: i,
            collection_id: null,
            collection_name: t.name,
            is_default: false,
            uuids: t.channels.map((x) => x.uuid),
          });
        }
      } else {
        if (lc.name !== t.name || lc.description !== t.description) {
          updates.push({
            key,
            targetIndex: i,
            id: lc.id,
            old_name: lc.name,
            new_name: t.name,
            old_description: lc.description,
            new_description: t.description,
          });
        }
        const liveSet = new Set(lc.channels.map((x) => x.uuid));
        const targetSet = new Set(t.channels.map((x) => x.uuid));
        const toAdd = t.channels.filter((ch) => !liveSet.has(ch.uuid));
        const toRem = lc.channels.filter((ch) => !targetSet.has(ch.uuid));
        if (toAdd.length) {
          adds.push({
            key,
            targetIndex: i,
            collection_id: lc.id,
            collection_name: t.name,
            is_default: false,
            channels: toAdd,
          });
        }
        if (toRem.length) {
          removes.push({
            collection_id: lc.id,
            collection_name: lc.name,
            is_default: false,
            channels: toRem,
          });
        }
        const targetUuids = t.channels.map((x) => x.uuid);
        const liveUuids = lc.channels.map((x) => x.uuid);
        if (targetUuids.length >= 2 && (toAdd.length > 0 || toRem.length > 0 || !arraysEqual(liveUuids, targetUuids))) {
          channelReorders.push({
            key,
            targetIndex: i,
            collection_id: lc.id,
            collection_name: t.name,
            is_default: false,
            uuids: targetUuids,
          });
        }
      }
      targetEntries.push({
        key,
        targetIndex: i,
        is_default: false,
        collection_id: lc ? lc.id : null,
        name: t.name,
        description: t.description,
        channels: t.channels,
      });
    }

    // Unmatched live custom collections -> remove remaining channels then delete empty folder
    for (const lc of liveCustoms) {
      if (claimedLiveIds.has(lc.id)) continue;
      if (lc.channels.length) {
        removes.push({
          collection_id: lc.id,
          collection_name: lc.name,
          is_default: false,
          for_delete: true,
          channels: lc.channels,
        });
      }
      deletes.push({ id: lc.id, name: lc.name });
    }

    // Collection order check (custom collections only; default stays pinned first)
    const liveSurvivingOrder = liveCustoms.filter((c) => claimedLiveIds.has(c.id)).map((c) => c.id);
    const desiredOrderRefs = desiredCustoms.map((t, i) => {
      const lc = matchedTargetToLive.get(i);
      return { key: 'custom:' + i, targetIndex: i, id: lc ? lc.id : null, name: t.name };
    });
    const desiredExistingOrder = desiredOrderRefs.filter((r) => r.id).map((r) => r.id);
    const collectionReorderNeeded = desiredOrderRefs.length >= 2 && (
      creates.length > 0 ||
      !arraysEqual(liveSurvivingOrder, desiredExistingOrder)
    );

    // Safety gates: detect unsubscribes & new subscribes
    const unsubscribes = [];
    for (const [uuid, meta] of liveChannelMeta.entries()) {
      if (!desiredAllChannels.has(uuid)) {
        unsubscribes.push({
          uuid,
          item_type: meta.item_type,
          title: meta.title,
          from_collections: liveChannelCols.get(uuid) || [],
        });
      }
    }
    const newSubscribes = [];
    for (const [uuid, ch] of desiredAllChannels.entries()) {
      if (!liveChannelMeta.has(uuid)) {
        newSubscribes.push({ uuid, item_type: ch.item_type, title: ch.title });
      }
    }

    const newSubsBlocked = newSubscribes.length > 0 && opts.allowNewSubscribes === false;
    const unsubBlocked = unsubscribes.length > 0 && !opts.allowUnsubscribe;
    const blocked = newSubsBlocked || unsubBlocked;
    let blockedCode = '';
    let blockedReason = '';
    if (newSubsBlocked) {
      blockedCode = 'NEW_SUBSCRIBES_BLOCKED';
      blockedReason = `安全閘門攔截（防幻覺守衛）：有 ${newSubscribes.length} 個目標頻道 UUID 不在目前線上訂閱中，已禁止新增未訂閱頻道以防 AI 幻覺或無效 UUID。`;
    } else if (unsubBlocked) {
      blockedCode = 'UNSUBSCRIBE_BLOCKED';
      blockedReason = `安全閘門攔截：有 ${unsubscribes.length} 個既有訂閱頻道不在任何目標收藏夾中，若繼續執行將會永久退訂。請先補回目標檔，或明確開啟 allowUnsubscribe。`;
    }

    const hasChanges = Boolean(
      creates.length ||
      updates.length ||
      adds.length ||
      removes.length ||
      deletes.length ||
      collectionReorderNeeded ||
      channelReorders.length
    );

    return {
      ok: true,
      mode,
      merge_stats: mergeStats,
      merged_desired: mergedDesired,
      blocked,
      blocked_code: blockedCode,
      blocked_reason: blockedReason,
      hasChanges,
      errors,
      warnings,
      creates,
      updates,
      adds,
      removes,
      deletes,
      collection_reorder: {
        needed: collectionReorderNeeded,
        order: desiredOrderRefs,
      },
      channel_reorders: channelReorders,
      unsubscribes,
      new_subscribes: newSubscribes,
      multi_collection_count: multiCollectionCount,
      surviving_uuids: Array.from(desiredAllChannels.keys()),
      target_entries: targetEntries,
    };
  }

  async function verifyNewChannels(adapter, plan, liveLang) {
    const newSubs = (plan && Array.isArray(plan.new_subscribes)) ? plan.new_subscribes : [];
    if (newSubs.length === 0) {
      return { ok: true, checked: 0, verified: [], rejected: [], skipped: false };
    }
    if (!adapter || typeof adapter.getChannelGroup !== 'function') {
      return {
        ok: false,
        checked: 0,
        verified: [],
        rejected: newSubs.map((ch) => ({
          uuid: ch.uuid,
          item_type: ch.item_type,
          title: ch.title || '',
          reason: 'ADAPTER_UNSUPPORTED',
          message: 'Adapter 不支援寫入前遠端頻道驗證（缺少 getChannelGroup）',
        })),
        skipped: true,
      };
    }

    const expectedLang = liveLang ? String(liveLang).trim().toLowerCase() : '';
    const verified = [];
    const rejected = [];

    for (const ch of newSubs) {
      let res = null;
      try {
        res = await adapter.getChannelGroup(ch.uuid);
      } catch (e) {
        res = { ok: false, exists: false, status: 0, error: String(e && e.message ? e.message : e) };
      }

      if (!res || !res.ok || !res.exists) {
        rejected.push({
          uuid: ch.uuid,
          item_type: ch.item_type,
          title: ch.title || '',
          reason: 'NOT_FOUND',
          status: res ? res.status : 0,
          message: `遠端不存在或無效（${(res && res.error) || 'NOT_FOUND'}）`,
        });
        continue;
      }

      if (res.item_type !== null && res.item_type !== undefined && ch.item_type !== null && res.item_type !== ch.item_type) {
        rejected.push({
          uuid: ch.uuid,
          item_type: ch.item_type,
          remote_item_type: res.item_type,
          title: ch.title || res.title || '',
          reason: 'ITEM_TYPE_MISMATCH',
          message: `item_type 不符（目標為 ${ch.item_type}，遠端實際為 ${res.item_type}）`,
        });
        continue;
      }

      const remoteLang = res.language ? String(res.language).trim().toLowerCase() : '';
      if (remoteLang === 'nu' || (expectedLang && remoteLang && remoteLang !== expectedLang)) {
        rejected.push({
          uuid: ch.uuid,
          item_type: ch.item_type,
          remote_language: remoteLang,
          expected_language: expectedLang,
          title: ch.title || res.title || '',
          reason: 'LANGUAGE_MISMATCH',
          message: `語言不符（帳號為 ${expectedLang || '?'}，遠端頻道為 ${remoteLang}）`,
        });
        continue;
      }

      verified.push({
        uuid: ch.uuid,
        item_type: ch.item_type,
        remote_item_type: res.item_type,
        remote_language: remoteLang,
        remote_title: res.title || ch.title || '',
      });
    }

    return {
      ok: rejected.length === 0,
      checked: newSubs.length,
      verified,
      rejected,
      skipped: false,
    };
  }

  function formatPlanSummary(plan) {
    const lines = [];
    if (!plan.ok) {
      lines.push('✗ 驗證失敗：');
      for (const e of plan.errors || []) lines.push('  - ' + e);
      return lines.join('\n');
    }
    if (plan.warnings && plan.warnings.length) {
      lines.push('⚠ 提示：');
      for (const w of plan.warnings) lines.push('  - ' + w);
    }
    if (plan.blocked) {
      lines.push('🛑 ' + plan.blocked_reason);
      if (plan.blocked_code === 'NEW_SUBSCRIBES_BLOCKED') {
        for (const n of (plan.new_subscribes || []).slice(0, 20)) {
          lines.push(`  - [未知新頻道] ${n.title || n.uuid} (${n.uuid}, item_type=${n.item_type})`);
        }
        if ((plan.new_subscribes || []).length > 20) lines.push(`  …另 ${plan.new_subscribes.length - 20} 個`);
      } else {
        for (const u of (plan.unsubscribes || []).slice(0, 20)) {
          lines.push(`  - [退訂風險] ${u.title || u.uuid} (${u.uuid}) ← ${u.from_collections.join(', ')}`);
        }
        if ((plan.unsubscribes || []).length > 20) lines.push(`  …另 ${plan.unsubscribes.length - 20} 個`);
      }
      return lines.join('\n');
    }
    if (!plan.hasChanges) {
      const multiNote = plan.multi_collection_count > 0 ? `（含 ${plan.multi_collection_count} 個跨夾頻道）` : '';
      lines.push(`✓ 線上狀態與目標分類樹完全一致，無需任何變更${multiNote}。`);
      return lines.join('\n');
    }

    const addTotal = plan.adds.reduce((a, x) => a + x.channels.length, 0);
    const remTotal = plan.removes.reduce((a, x) => a + x.channels.length, 0);
    const modeTag = plan.mode === 'merge' ? '（合併匯入模式：零刪除／零退訂）' : '';
    lines.push('📋 變更預覽（Dry-Run Diff）' + modeTag + '：');
    lines.push(`  - 新建收藏夾：${plan.creates.length}`);
    for (const c of plan.creates) lines.push(`      + 【${c.name}】`);
    lines.push(`  - 改名／改描述：${plan.updates.length}`);
    for (const u of plan.updates) lines.push(`      ~ 【${u.old_name}】→【${u.new_name}】`);
    lines.push(`  - 新增頻道歸屬：${addTotal} 筆（跨 ${plan.adds.length} 夾）`);
    lines.push(`  - 移除舊歸屬：${remTotal} 筆（跨 ${plan.removes.length} 夾）`);
    lines.push(`  - 刪除空舊收藏夾：${plan.deletes.length}`);
    for (const d of plan.deletes) lines.push(`      - 【${d.name}】`);
    lines.push(`  - 收藏夾排序調整：${plan.collection_reorder.needed ? '是（全陣列）' : '否'}`);
    lines.push(`  - 夾內頻道排序調整：${plan.channel_reorders.length} 夾`);
    if (plan.multi_collection_count > 0) {
      lines.push(`  - 跨夾頻道數（一頻多夾）：${plan.multi_collection_count} 個頻道同時歸屬多個收藏夾`);
    }
    if (plan.new_subscribes.length) lines.push(`  - 新訂閱頻道（自動加入）：${plan.new_subscribes.length}`);
    if (plan.unsubscribes.length) lines.push(`  - ⚠ 明確允許退訂頻道：${plan.unsubscribes.length}`);
    return lines.join('\n');
  }

  async function applyReconcile(adapter, liveDoc, rawDesiredDoc, options, onProgress) {
    const opts = Object.assign({
      mode: 'replace',
      conflictStrategy: 'merge',
      suffixLabel: ' (Import)',
      allowUnsubscribe: false,
      allowNewSubscribes: true,
      renameDefault: false,
      batchSize: DEFAULT_BATCH_SIZE,
    }, options || {});
    const log = typeof onProgress === 'function' ? onProgress : () => {};

    const plan = planReconcile(liveDoc, rawDesiredDoc, opts);
    if (!plan.ok) {
      const err = new Error('驗證失敗：' + plan.errors.join('；'));
      err.code = 'VALIDATION_ERROR';
      err.plan = plan;
      throw err;
    }
    if (plan.blocked) {
      const err = new Error(plan.blocked_reason);
      err.code = plan.blocked_code || 'UNSUBSCRIBE_BLOCKED';
      err.plan = plan;
      throw err;
    }
    if (!plan.hasChanges) {
      log('線上狀態已完全符合目標，略過寫入', true);
      return { applied: false, noop: true, plan, after: liveDoc, remaining_diff: plan, zero_diff: true };
    }

    const shouldVerifyNew = opts.verifyNewChannels === true || (plan.mode === 'merge' && opts.verifyNewChannels !== false);
    let verification = null;
    if (shouldVerifyNew && plan.new_subscribes.length > 0) {
      log(`[Pre-Write] 遠端驗證 ${plan.new_subscribes.length} 個新頻道 UUID…`);
      verification = await verifyNewChannels(adapter, plan, liveDoc.lang);
      if (!verification.ok) {
        const preview = verification.rejected.slice(0, 5).map((r) => `${r.uuid}(${r.reason})`).join(', ');
        const err = new Error(`寫入前遠端驗證失敗：有 ${verification.rejected.length} 個新頻道無效或不相容，已中止寫入：${preview}`);
        err.code = 'NEW_CHANNEL_VERIFY_FAILED';
        err.plan = plan;
        err.verification = verification;
        err.rejected = verification.rejected;
        throw err;
      }
      log(`[Pre-Write] ${verification.verified.length} 個新頻道遠端驗證通過`, true);
    }

    const createdIds = new Map(); // targetIndex -> newCid
    const resolveCid = (entry) => entry.collection_id || createdIds.get(entry.targetIndex);

    // Phase 1: Create new custom folders
    if (plan.creates.length) {
      log(`[Phase 1/6] 建立 ${plan.creates.length} 個新收藏夾…`);
      for (const c of plan.creates) {
        const res = await adapter.createCollection(c.name, c.description);
        if (!res || !res.id) throw new Error(`建立收藏夾「${c.name}」未回傳有效 uuid`);
        createdIds.set(c.targetIndex, res.id);
      }
      log(`[Phase 1/6] 新建 ${plan.creates.length} 個收藏夾完成`, true);
    }

    // Phase 2: In-place rename / description updates
    if (plan.updates.length) {
      log(`[Phase 2/6] 更新 ${plan.updates.length} 個收藏夾名稱／描述…`);
      for (const u of plan.updates) {
        await adapter.updateCollection(u.id, u.new_name, u.new_description);
      }
      log(`[Phase 2/6] 更新 ${plan.updates.length} 個收藏夾完成`, true);
    }

    // Phase 3: Additive membership writes (opt_type = 2)
    if (plan.adds.length) {
      const totalAdds = plan.adds.reduce((a, x) => a + x.channels.length, 0);
      log(`[Phase 3/6] 寫入 ${totalAdds} 筆頻道歸屬（每批 ${opts.batchSize}）…`);
      for (const a of plan.adds) {
        const cid = resolveCid(a);
        if (!cid) throw new Error(`找不到收藏夾「${a.collection_name}」的 uuid`);
        for (const batch of chunkArray(a.channels, opts.batchSize)) {
          await adapter.modifyCollectionChannels(cid, 2, batch);
        }
      }
      log(`[Phase 3/6] 寫入 ${totalAdds} 筆頻道歸屬完成`, true);
    }

    // Phase 4: Surviving membership verification gate BEFORE any removals/deletes
    if (plan.removes.length || plan.deletes.length) {
      log('[Phase 4/6] 驗證所有保留頻道皆已安全寫入目標收藏夾…');
      const unsubSet = new Set(plan.unsubscribes.map((x) => x.uuid));
      const uuidsToRemoveSomewhere = new Set();
      for (const r of plan.removes) {
        for (const ch of r.channels) {
          if (!unsubSet.has(ch.uuid)) uuidsToRemoveSomewhere.add(ch.uuid);
        }
      }
      if (uuidsToRemoveSomewhere.size > 0) {
        const confirmedPresent = new Set();
        for (const te of plan.target_entries) {
          const cid = resolveCid(te);
          if (!cid) continue;
          // Only need to inspect target collections that are supposed to contain at least one surviving channel being removed elsewhere
          const relevant = te.channels.some((ch) => uuidsToRemoveSomewhere.has(ch.uuid));
          if (!relevant) continue;
          const det = await adapter.getCollectionDetail(cid);
          for (const ch of (det && det.channels) || []) {
            if (ch && ch.uuid) confirmedPresent.add(ch.uuid);
          }
        }
        const missing = [];
        for (const uuid of uuidsToRemoveSomewhere) {
          if (!confirmedPresent.has(uuid)) missing.push(uuid);
        }
        if (missing.length > 0) {
          const err = new Error(`安全閘門中止（Phase 4）：有 ${missing.length} 個保留頻道尚未在目標收藏夾確認存在，已中止後續移除以防意外退訂：${missing.slice(0, 5).join(', ')}`);
          err.code = 'VERIFY_GATE_FAILED';
          err.missing = missing;
          throw err;
        }
      }
      log('[Phase 4/6] 保留頻道安全閘門通過（零誤退訂風險）', true);
    }

    // Phase 5: Safe removals (opt_type = 3) + verified empty-folder deletions
    if (plan.removes.length || plan.deletes.length) {
      const totalRems = plan.removes.reduce((a, x) => a + x.channels.length, 0);
      log(`[Phase 5/6] 移除 ${totalRems} 筆舊歸屬並清理 ${plan.deletes.length} 個空舊夾…`);
      for (const r of plan.removes) {
        for (const batch of chunkArray(r.channels, opts.batchSize)) {
          await adapter.modifyCollectionChannels(r.collection_id, 3, batch);
        }
      }
      for (const d of plan.deletes) {
        const det = await adapter.getCollectionDetail(d.id);
        const childCount = Number(det && det.child_count != null ? det.child_count : (det && det.channels ? det.channels.length : 0));
        const actualLen = (det && Array.isArray(det.channels)) ? det.channels.length : 0;
        if (childCount !== 0 || actualLen !== 0) {
          const err = new Error(`安全閘門中止（Phase 5）：舊收藏夾「${d.name}」非空（child_count=${childCount}, channels=${actualLen}），拒絕刪除`);
          err.code = 'NON_EMPTY_DELETE_BLOCKED';
          throw err;
        }
        await adapter.deleteCollection(d.id);
      }
      log('[Phase 5/6] 舊歸屬與空舊夾清理完成', true);
    }

    // Phase 6: Full-array reorders + post-apply zero-diff audit
    log('[Phase 6/6] 套用完整排序並進行最終零差異驗證…');
    if (plan.collection_reorder.needed) {
      const fullCustomOrder = plan.collection_reorder.order.map((o) => o.id || createdIds.get(o.targetIndex));
      if (fullCustomOrder.some((x) => !x)) throw new Error('收藏夾排序清單含無效 uuid');
      await adapter.reorderCollections(fullCustomOrder);
    }

    // Check every target collection with >=2 channels for exact order
    for (const te of plan.target_entries) {
      if (te.channels.length < 2) continue;
      const cid = resolveCid(te);
      if (!cid) continue;
      const desiredUuids = te.channels.map((x) => x.uuid);
      const needsCheck = plan.channel_reorders.some((r) => r.key === te.key);
      if (!needsCheck) continue;
      const det = await adapter.getCollectionDetail(cid);
      const currentUuids = ((det && det.channels) || []).map((x) => x.uuid);
      if (!arraysEqual(currentUuids, desiredUuids)) {
        await adapter.reorderChannels(cid, desiredUuids);
      }
    }

    // Post-apply zero-diff verification against resolved post-apply target (without stale rename_from)
    const afterDoc = await adapter.exportTree();
    const postApplyDesired = {
      schema: P.SCHEMA_V2,
      lang: afterDoc.lang || (rawDesiredDoc && rawDesiredDoc.lang),
      collections: plan.target_entries.map((te) => ({
        id: resolveCid(te) || '',
        name: te.name,
        is_default: te.is_default,
        collection_type: te.is_default ? 0 : 1,
        description: te.description || '',
        channels: te.channels,
      })),
    };
    const verifyPlan = planReconcile(afterDoc, postApplyDesired, {
      mode: 'replace',
      allowUnsubscribe: true,
      allowNewSubscribes: true,
      renameDefault: Boolean(opts.renameDefault),
    });
    const zeroDiff = Boolean(verifyPlan.ok && !verifyPlan.hasChanges);
    log(zeroDiff ? '[Phase 6/6] 最終驗證通過：差異為 0' : '[Phase 6/6] 最終驗證發現殘餘差異', zeroDiff);

    return {
      applied: true,
      noop: false,
      plan,
      verification,
      after: afterDoc,
      remaining_diff: verifyPlan,
      zero_diff: zeroDiff,
    };
  }

  return {
    DEFAULT_BATCH_SIZE,
    chunkArray,
    buildMergedDesiredDocument,
    planReconcile,
    verifyNewChannels,
    formatPlanSummary,
    applyReconcile,
  };
});
