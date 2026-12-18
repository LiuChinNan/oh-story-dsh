'use strict';

/**
 * Author-memory transactions: normalize a transaction, apply remember／replace
 * ／forget, resolve conflicts and seal the committed state.
 */

const crypto = require('node:crypto');

const { INPUT_SCHEMA_VERSION, ASSERTION_MAX_BYTES, LEGACY_ASSERTION_MAX_BYTES, KINDS, LEGACY_LIVE_STATUSES, CONFIDENCE_LEVELS, IMPORTANCE_LEVELS, WRITE_SOURCES, RANK, STORE_PREFIX, NO_CANDIDATES, AuthorMemoryError } = require('./author-memory-contract.js');
const { requireCondition, requireKnownKeys, sortKeysDeep } = require('./author-memory-utils.js');
const { asInt, asList, asMapping, choice, cleanIdList, cleanText, deepClone, idNumber, normalizeScope, optionalText, scopeFitsStore, utf8Bytes, validateState } = require('./author-memory-model.js');


function normalizePreference(value, label, { allowStatus }) {
  const preference = asMapping(value, label);
  const allowed = new Set([
    'kind', 'scope', 'assertion', 'quote', 'source_ref', 'source', 'confidence', 'importance', 'reason',
  ]);
  if (allowStatus) {
    allowed.add('status');
    allowed.add('conflicts_with');
  }
  requireKnownKeys(preference, allowed, label);
  const rawSource = preference.source;
  requireCondition(
    rawSource !== 'repeated_correction' && rawSource !== 'inferred_pattern',
    `${label}.source「${rawSource}」已不再写入：作者记忆只记作者明确表达的偏好，` +
      '不从重复修改或成稿轨迹推断；作者原话说的用 explicit_user'
  );
  const source = choice(rawSource, WRITE_SOURCES, `${label}.source`);
  const status = allowStatus && preference.status !== undefined ? preference.status : 'active';
  requireCondition(status === 'active', `${label}.status「${status}」：${NO_CANDIDATES}`);
  const conflicts =
    allowStatus && preference.conflicts_with !== undefined
      ? cleanIdList(preference.conflicts_with, `${label}.conflicts_with`)
      : [];
  requireCondition(conflicts.length === 0, `${label}.conflicts_with：${NO_CANDIDATES}`);
  return {
    kind: choice(preference.kind, KINDS, `${label}.kind`),
    scope: normalizeScope(preference.scope, `${label}.scope`),
    assertion: cleanText(preference.assertion, `${label}.assertion`, { maxBytes: LEGACY_ASSERTION_MAX_BYTES }),
    quote: cleanText(preference.quote, `${label}.quote`, { maxBytes: 768 }),
    source_ref: optionalText(preference.source_ref, `${label}.source_ref`, { maxBytes: 240 }),
    source,
    confidence: choice(preference.confidence, CONFIDENCE_LEVELS, `${label}.confidence`),
    importance: choice(preference.importance, IMPORTANCE_LEVELS, `${label}.importance`),
    status,
    reason: cleanText(preference.reason, `${label}.reason`, { maxBytes: 480 }),
    conflicts_with: conflicts,
  };
}


function normalizeTransaction(value) {
  const transaction = asMapping(value, 'transaction');
  requireKnownKeys(
    transaction,
    new Set(['schema_version', 'transaction_id', 'expected_state_revision', 'operations']),
    'transaction'
  );
  requireCondition(
    transaction.schema_version === INPUT_SCHEMA_VERSION,
    `transaction.schema_version must be ${INPUT_SCHEMA_VERSION}`
  );
  const transactionId = cleanText(transaction.transaction_id, 'transaction.transaction_id', { maxBytes: 128 });
  const operations = asList(transaction.operations, 'transaction.operations');
  requireCondition(
    operations.length >= 1 && operations.length <= 32,
    'transaction.operations must contain 1-32 operations'
  );
  const normalizedOperations = [];
  for (let index = 0; index < operations.length; index += 1) {
    const label = `transaction.operations[${index}]`;
    const operation = asMapping(operations[index], label);
    const action = operation.action;
    if (action === 'remember') {
      requireKnownKeys(operation, new Set(['action', 'preference']), label);
      normalizedOperations.push({
        action,
        preference: normalizePreference(operation.preference, `${label}.preference`, { allowStatus: true }),
      });
    } else if (action === 'decide') {
      throw new AuthorMemoryError(`${label}.action decide 已移除：${NO_CANDIDATES}`);
    } else if (action === 'replace') {
      requireKnownKeys(operation, new Set(['action', 'old_ids', 'preference']), label);
      const oldIds = cleanIdList(operation.old_ids, `${label}.old_ids`);
      requireCondition(oldIds.length > 0, `${label}.old_ids must not be empty`);
      normalizedOperations.push({
        action,
        old_ids: oldIds,
        preference: normalizePreference(operation.preference, `${label}.preference`, { allowStatus: false }),
      });
    } else if (action === 'forget') {
      requireKnownKeys(operation, new Set(['action', 'item_id', 'quote', 'reason']), label);
      normalizedOperations.push({
        action,
        item_id: cleanIdList([operation.item_id], `${label}.item_id`, { maximum: 1 })[0],
        quote: cleanText(operation.quote, `${label}.quote`, { maxBytes: 768 }),
        reason: cleanText(operation.reason, `${label}.reason`, { maxBytes: 480 }),
      });
    } else {
      throw new AuthorMemoryError(`${label}.action must be one of: remember, replace, forget`);
    }
  }
  return {
    schema_version: INPUT_SCHEMA_VERSION,
    transaction_id: transactionId,
    expected_state_revision: asInt(transaction.expected_state_revision, 'transaction.expected_state_revision'),
    operations: normalizedOperations,
  };
}


function normalizeRecordEvent(value) {
  const event = asMapping(value, 'event');
  requireKnownKeys(event, new Set(['schema_version', 'event_id', 'operation']), 'event');
  requireCondition(event.schema_version === INPUT_SCHEMA_VERSION, `event.schema_version must be ${INPUT_SCHEMA_VERSION}`);
  const eventId = cleanText(event.event_id, 'event.event_id', { maxBytes: 120 });
  const normalized = normalizeTransaction({
    schema_version: INPUT_SCHEMA_VERSION,
    transaction_id: `record:${eventId}`,
    expected_state_revision: 0,
    operations: [event.operation],
  });
  return { event_id: eventId, operation: normalized.operations[0] };
}


function transactionDigest(transaction) {
  const canonical = JSON.stringify(sortKeysDeep(transaction));
  return crypto.createHash('md5').update(canonical, 'utf8').digest('hex');
}


function fingerprint(preference) {
  const scope = preference.scope;
  const value = {
    kind: preference.kind,
    scope: { level: scope.level, value: scope.value === null ? null : scope.value.toLowerCase() },
    assertion: preference.assertion.toLowerCase(),
  };
  return JSON.stringify(sortKeysDeep(value));
}


function checkNewItemAssertion(preference, warnings) {
  const size = utf8Bytes(preference.assertion);
  if (size > ASSERTION_MAX_BYTES) {
    warnings.push(
      `新条目的 assertion ${size} 字节，超出建议上限 ${ASSERTION_MAX_BYTES} 字节（不影响本次写入；` +
        '建议后续精简为一句话，背景写进 reason；若是对已有条目的重申，原样使用该条目的 assertion 即可强化）。'
    );
  }
}


function requireScopeFitsStore(state, scope) {
  const book = state.book ?? null;
  if (book === null) {
    requireCondition(
      scope.level !== 'book',
      'book 级条目须传 --book-root {书目录}——记忆随书存放在 {书}/.story/author-memory/，不再写进工作区的项目级 store'
    );
  } else {
    requireCondition(
      scopeFitsStore(scope, book),
      `book 条目的范围「${scope.value}」与本书 store「${book}」不一致——只有这本书的条目才住在这个书目录`
    );
  }
}


function nextItemId(state) {
  const prefix = state.book !== undefined && state.book !== null ? STORE_PREFIX.book : STORE_PREFIX.project;
  const itemId = `${prefix}${String(state.next_item_number).padStart(3, '0')}`;
  state.next_item_number += 1;
  return itemId;
}


function allocateItem(state, preference, revision, warnings = []) {
  checkNewItemAssertion(preference, warnings);
  requireScopeFitsStore(state, preference.scope);
  return {
    id: nextItemId(state),
    kind: preference.kind,
    scope: deepClone(preference.scope),
    assertion: preference.assertion,
    confidence: preference.confidence,
    importance: preference.importance,
    status: preference.status,
    source: preference.source,
    reason: preference.reason,
    conflicts_with: [...preference.conflicts_with],
    confirmation_count: 1,
    evidence: [{ quote: preference.quote, source_ref: preference.source_ref }],
    created_revision: revision,
    updated_revision: revision,
    superseded_by: null,
  };
}


function bestLevel(first, second) {
  return RANK[first] >= RANK[second] ? first : second;
}


function addEvidence(item, quote, sourceRef) {
  const existsEntry = item.evidence.some((e) => e.quote === quote && e.source_ref === sourceRef);
  if (!existsEntry) {
    item.evidence.push({ quote, source_ref: sourceRef });
  }
}


function requireItem(state, itemId, label) {
  requireCondition(Object.prototype.hasOwnProperty.call(state.items, itemId), `${label} references unknown item ${itemId}`);
  return state.items[itemId];
}


function applyRemember(state, preference, revision, warnings = []) {
  requireScopeFitsStore(state, preference.scope);
  const prefFp = fingerprint(preference);
  for (const item of Object.values(state.items)) {
    if (!['active', ...LEGACY_LIVE_STATUSES].includes(item.status) || fingerprint(item) !== prefFp) {
      continue;
    }
    requireCondition(item.status !== 'conflict', `旧版冲突候选 ${item.id} 要用 replace 换掉它冲突的旧条，或 forget 掉它`);
    addEvidence(item, preference.quote, preference.source_ref);
    item.confirmation_count += 1;
    item.confidence = bestLevel(item.confidence, preference.confidence);
    item.importance = bestLevel(item.importance, preference.importance);
    item.updated_revision = revision;
    item.reason = preference.reason;
    item.status = 'active';
    return `强化 ${item.id}：${item.assertion}`;
  }
  const item = allocateItem(state, preference, revision, warnings);
  state.items[item.id] = item;
  return `新增 ${item.id}（${item.status}）：${item.assertion}`;
}


function releaseConflicts(state, removedIds, revision) {
  let released = 0;
  for (const candidate of Object.values(state.items)) {
    if (candidate.status !== 'conflict') continue;
    const retained = candidate.conflicts_with.filter((id) => !removedIds.has(id));
    if (retained.length === candidate.conflicts_with.length) continue;
    candidate.conflicts_with = retained;
    candidate.updated_revision = revision;
    if (retained.length === 0) {
      candidate.status = 'pending';
      released += 1;
    }
  }
  return released;
}


function applyReplace(state, operation, revision, warnings = []) {
  const oldItems = operation.old_ids.map((itemId) => requireItem(state, itemId, 'replace'));
  for (const item of oldItems) {
    requireCondition(
      ['active', 'conflict', 'pending'].includes(item.status),
      `replace target ${item.id} is already ${item.status}`
    );
  }
  const replacement = allocateItem(state, operation.preference, revision, warnings);
  replacement.status = 'active';
  replacement.conflicts_with = [];
  state.items[replacement.id] = replacement;
  for (const item of oldItems) {
    item.status = 'superseded';
    item.superseded_by = replacement.id;
    item.updated_revision = revision;
  }
  const released = releaseConflicts(state, new Set(oldItems.map((i) => i.id)), revision);
  const replaced = oldItems.map((i) => i.id).join(', ');
  const suffix = released ? `；${released} 个其他冲突候选退回待确认` : '';
  return `用 ${replacement.id} 替代 ${replaced}：${replacement.assertion}${suffix}`;
}


function applyForget(state, operation, revision) {
  const item = requireItem(state, operation.item_id, 'forget');
  requireCondition(
    ['active', 'pending', 'conflict'].includes(item.status),
    `forget target ${item.id} is already ${item.status}`
  );
  item.status = 'superseded';
  item.superseded_by = null;
  item.reason = operation.reason;
  item.updated_revision = revision;
  addEvidence(item, operation.quote, null);
  const released = releaseConflicts(state, new Set([item.id]), revision);
  const suffix = released ? `；${released} 个冲突候选退回待确认` : '';
  return `忘记 ${item.id}：${item.assertion}${suffix}`;
}


function committedNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
}


function sealTransaction(updated, transactionId, digest, summaries, { store }) {
  const revision = updated.state_revision + 1;
  updated.state_revision = revision;
  updated.journal.push({
    revision,
    transaction_id: transactionId,
    committed_at: committedNow(),
    summaries,
  });
  const itemIds = Object.entries(updated.items)
    .filter(([, item]) => item.updated_revision === revision)
    .map(([id]) => id)
    .sort((a, b) => idNumber(a) - idNumber(b));
  requireCondition(itemIds.length > 0, 'transaction did not update any author-memory item');
  updated.applied_transactions[transactionId] = {
    revision,
    digest,
    item_ids: itemIds,
  };
  return validateState(updated, { store });
}


function applyTransaction(state, transaction, digest, { store }) {
  const applied = state.applied_transactions[transaction.transaction_id];
  if (applied !== undefined) {
    requireCondition(applied.digest === digest, 'transaction_id was already used with different content');
    return {
      updated: state,
      summaries: [`事务已应用于修订 ${applied.revision}，本次为幂等重放`],
      replayed: true,
      txWarnings: [],
    };
  }
  requireCondition(
    transaction.expected_state_revision === state.state_revision,
    `stale state revision: expected ${transaction.expected_state_revision}, current ${state.state_revision}`
  );
  const updated = deepClone(state);
  const revision = updated.state_revision + 1;
  const summaries = [];
  const txWarnings = [];
  for (const operation of transaction.operations) {
    if (operation.action === 'remember') {
      summaries.push(applyRemember(updated, operation.preference, revision, txWarnings));
    } else if (operation.action === 'replace') {
      summaries.push(applyReplace(updated, operation, revision, txWarnings));
    } else {
      summaries.push(applyForget(updated, operation, revision));
    }
  }
  return {
    updated: sealTransaction(updated, transaction.transaction_id, digest, summaries, { store }),
    summaries,
    replayed: false,
    txWarnings,
  };
}

module.exports = { normalizePreference, normalizeTransaction, normalizeRecordEvent, transactionDigest, fingerprint, checkNewItemAssertion, requireScopeFitsStore, nextItemId, allocateItem, bestLevel, addEvidence, requireItem, applyRemember, releaseConflicts, applyReplace, applyForget, committedNow, sealTransaction, applyTransaction };
