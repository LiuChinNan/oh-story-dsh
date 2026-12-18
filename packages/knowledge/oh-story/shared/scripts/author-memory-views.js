'use strict';

/**
 * Author-memory views: deterministic rendering, query merging and the byte
 * budget that keeps a query answer inside its cap.
 */

const { QUERY_MAX_BYTES, QUERY_COMBOS, RANK, SCOPE_RANK } = require('./author-memory-contract.js');
const { idNumber, utf8Bytes } = require('./author-memory-model.js');


function sameScopeValue(itemValue, requested) {
  return (
    requested !== null &&
    requested !== undefined &&
    itemValue !== null &&
    itemValue !== undefined &&
    itemValue.toLowerCase() === requested.toLowerCase()
  );
}


function summarizeAssertion(assertion, limit = 14) {
  const chars = Array.from(assertion);
  return chars.length <= limit ? assertion : `${chars.slice(0, limit).join('')}…`;
}


function compactItem(item) {
  return { id: item.id, kind: item.kind, scope: item.scope, assertion: item.assertion };
}


function renderLine(item) {
  return `- ${item.assertion}（${item.id}）`;
}


function lineBytes(item) {
  return utf8Bytes(`${renderLine(item)}\n`);
}


function compareQueryItems(a, b) {
  const aKey = [
    -RANK[a.importance],
    SCOPE_RANK[a.scope.level],
    -a.updated_revision,
    -a.confirmation_count,
    idNumber(a.id),
  ];
  const bKey = [
    -RANK[b.importance],
    SCOPE_RANK[b.scope.level],
    -b.updated_revision,
    -b.confirmation_count,
    idNumber(b.id),
  ];
  for (let i = 0; i < aKey.length; i += 1) {
    if (aKey[i] !== bKey[i]) return aKey[i] - bKey[i];
  }
  return 0;
}


function fitItems(sortedItems, revision, extra = null) {
  const kept = [];
  const dropped = [];
  let used = 0;
  for (const item of sortedItems) {
    const size = lineBytes(item);
    if (used + size > QUERY_MAX_BYTES) {
      dropped.push(item);
      continue;
    }
    kept.push(item);
    used += size;
  }
  const omittedSummaries = {};
  const omittedImportance = {};
  for (const item of dropped) {
    omittedSummaries[item.id] = summarizeAssertion(item.assertion);
    omittedImportance[item.id] = item.importance;
  }
  const result = {
    ok: true,
    command: 'query',
    initialized: true,
    revision,
    items: kept.map(compactItem),
    lines: kept.map(renderLine),
    omitted: dropped.length,
    omitted_ids: dropped.map((item) => item.id),
    omitted_summaries: omittedSummaries,
    omitted_importance: omittedImportance,
    ...(extra || {}),
  };
  return { result, omittedIds: result.omitted_ids };
}


function buildQueryResult(candidates, projectState, bookState) {
  const extra = {};
  if (bookState !== null) {
    extra.book_revision = bookState.state_revision;
  }
  const revision = projectState !== null ? projectState.state_revision : 0;
  return fitItems(candidates, revision, extra);
}


function activeOfKinds(state, kinds) {
  if (state === null) return [];
  const kindSet = kinds instanceof Set ? kinds : new Set(kinds);
  return Object.values(state.items).filter((item) => item.status === 'active' && kindSet.has(item.kind));
}


function mergedQuery(projectState, bookState, kinds, requestedScopes) {
  const relevant = (item) => {
    if (item.status !== 'active' || !kinds.has(item.kind)) return false;
    const level = item.scope.level;
    if (level === 'global') return true;
    return level !== 'book' && sameScopeValue(item.scope.value, requestedScopes[level]);
  };
  const candidates = [];
  if (projectState !== null) {
    for (const item of Object.values(projectState.items)) {
      if (relevant(item)) candidates.push(item);
    }
  }
  if (bookState !== null) {
    candidates.push(...activeOfKinds(bookState, kinds));
  }
  candidates.sort(compareQueryItems);
  return buildQueryResult(candidates, projectState, bookState);
}


function sliceWeight(items) {
  return items.reduce((acc, item) => acc + lineBytes(item), 0);
}


function worstCaseItems(projectState, bookState, kinds) {
  const pool = activeOfKinds(projectState, kinds).filter((item) => item.scope.level !== 'book');
  const worst = pool.filter((item) => item.scope.level === 'global');
  const slices = { genre: new Map(), workflow: new Map() };
  for (const item of pool) {
    const level = item.scope.level;
    if (level !== 'global') {
      const key = (item.scope.value || '').toLowerCase();
      if (!slices[level].has(key)) slices[level].set(key, []);
      slices[level].get(key).push(item);
    }
  }
  for (const level of ['genre', 'workflow']) {
    if (slices[level].size > 0) {
      let heaviest = null;
      let maxWeight = -1;
      for (const group of slices[level].values()) {
        const w = sliceWeight(group);
        if (w > maxWeight) {
          maxWeight = w;
          heaviest = group;
        }
      }
      if (heaviest) worst.push(...heaviest);
    }
  }
  worst.push(...activeOfKinds(bookState, kinds));
  worst.sort(compareQueryItems);
  return worst;
}


function legacyBookItems(projectState) {
  if (projectState === null) return [];
  return Object.values(projectState.items).filter(
    (item) => item.scope.level === 'book' && ['active', 'pending', 'conflict'].includes(item.status)
  );
}


function queryBudgetWarnings(projectState, bookState) {
  const warnings = [];
  for (const [task, kinds] of Object.entries(QUERY_COMBOS)) {
    const worst = worstCaseItems(projectState, bookState, kinds);
    const { omittedIds } = buildQueryResult(worst, projectState, bookState);
    if (!omittedIds.length) continue;
    const assertions = Object.fromEntries(worst.map((item) => [item.id, item.assertion]));
    const shown = omittedIds
      .slice(0, 3)
      .map((id) => `${id}「${summarizeAssertion(assertions[id])}」`)
      .join('；');
    const more = omittedIds.length > 3 ? ` 等 ${omittedIds.length} 条` : '';
    warnings.push(
      `「${task}」最坏查询装不下 ${omittedIds.length} 条，它们不会进入 prompt：` +
        `${shown}${more}——超出 ${QUERY_MAX_BYTES} 字节注入预算。` +
        '说「整理作者记忆」可合并同义条、退役过时条。'
    );
  }
  return warnings;
}

module.exports = { activeOfKinds, buildQueryResult, compactItem, compareQueryItems, fitItems, legacyBookItems, lineBytes, mergedQuery, queryBudgetWarnings, renderLine, sameScopeValue, sliceWeight, summarizeAssertion, worstCaseItems };
