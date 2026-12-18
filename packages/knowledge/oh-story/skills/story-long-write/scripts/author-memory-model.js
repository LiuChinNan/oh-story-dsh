'use strict';

/**
 * Author-memory model: normalization, validation and the deterministic Markdown
 * views. It owns no store and no filesystem layout.
 */

const fs = require('node:fs');
const path = require('node:path');

const { STATE_SCHEMA_VERSION, STATE_MAX_BYTES, VIEW_HARD_CAP_BYTES, PROFILE_MAX_BYTES, JOURNAL_MAX_BYTES, LEGACY_ASSERTION_MAX_BYTES, KINDS, KIND_TITLES, SCOPE_LEVELS, STATUSES, LEGACY_PENDING_VIEW, CONFIDENCE_LEVELS, IMPORTANCE_LEVELS, SOURCES, ID_PREFIXES } = require('./author-memory-contract.js');
const { atomicWriteText, isPlainObject, jsonPayload, requireCondition, requireKnownKeys } = require('./author-memory-utils.js');

const _SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));


function asInt(value, label, { minimum = 0 } = {}) {
  requireCondition(Number.isInteger(value), `${label} must be an integer`);
  requireCondition(value >= minimum, `${label} must be >= ${minimum}`);
  return value;
}


function asList(value, label) {
  requireCondition(Array.isArray(value), `${label} must be a JSON array`);
  return value;
}


function asMapping(value, label) {
  requireCondition(isPlainObject(value), `${label} must be a JSON object`);
  return value;
}


function choice(value, allowed, label) {
  requireCondition(typeof value === 'string' && allowed.includes(value), `${label} must be one of: ${allowed.join(', ')}`);
  return value;
}


function cleanIdList(value, label, { maximum = 32 } = {}) {
  const raw = asList(value, label);
  requireCondition(raw.length <= maximum, `${label} may contain at most ${maximum} items`);
  const result = [];
  for (let index = 0; index < raw.length; index += 1) {
    const itemId = cleanText(raw[index], `${label}[${index}]`, { maxBytes: 32 });
    requireCondition(isItemId(itemId), `${label}[${index}] is not an author-memory id`);
    if (!result.includes(itemId)) {
      result.push(itemId);
    }
  }
  return result;
}


function cleanText(value, label, { maxBytes = 768, hardMaxBytes = null } = {}) {
  requireCondition(typeof value === 'string', `${label} must be a string`);
  const cleaned = value.replace(/\|/g, '｜').trim().replace(/\s+/g, ' ');
  requireCondition(Boolean(cleaned), `${label} must not be empty`);
  const cap = hardMaxBytes !== null ? hardMaxBytes : maxBytes;
  if (cap !== null) {
    requireCondition(utf8Bytes(cleaned) <= cap, `${label} exceeds ${cap} bytes`);
  }
  return cleaned;
}


function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}


function idNumber(itemId) {
  return Number(itemId.slice(2));
}


function isDir(filePath) {
  try {
    return fs.statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}


function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}


function isItemId(value) {
  if (typeof value !== 'string' || value.length < 3) return false;
  if (!ID_PREFIXES.includes(value.slice(0, 2))) return false;
  const digits = value.slice(2);
  return /^\d+$/.test(digits) && Number(digits) >= 1;
}


function normalizeEvidence(value, label) {
  const evidence = asMapping(value, label);
  requireKnownKeys(evidence, new Set(['quote', 'source_ref']), label);
  return {
    quote: cleanText(evidence.quote, `${label}.quote`, { maxBytes: 768 }),
    source_ref: optionalText(evidence.source_ref, `${label}.source_ref`, { maxBytes: 240 }),
  };
}


function normalizeItem(value, label) {
  const item = asMapping(value, label);
  const allowed = new Set([
    'id', 'kind', 'scope', 'assertion', 'confidence', 'importance', 'status', 'source',
    'reason', 'conflicts_with', 'confirmation_count', 'evidence', 'created_revision',
    'updated_revision', 'superseded_by',
  ]);
  requireKnownKeys(item, allowed, label);
  const itemId = cleanText(item.id, `${label}.id`, { maxBytes: 32 });
  requireCondition(isItemId(itemId), `${label}.id is invalid`);
  const evidence = asList(item.evidence, `${label}.evidence`).map((entry, idx) =>
    normalizeEvidence(entry, `${label}.evidence[${idx}]`)
  );
  requireCondition(evidence.length > 0, `${label}.evidence must not be empty`);
  const status = choice(item.status, STATUSES, `${label}.status`);
  const conflicts = cleanIdList(item.conflicts_with, `${label}.conflicts_with`);
  const supersededBy = optionalText(item.superseded_by, `${label}.superseded_by`, { maxBytes: 32 });
  if (supersededBy !== null) {
    requireCondition(isItemId(supersededBy), `${label}.superseded_by is invalid`);
  }
  return {
    id: itemId,
    kind: choice(item.kind, KINDS, `${label}.kind`),
    scope: normalizeScope(item.scope, `${label}.scope`),
    assertion: cleanText(item.assertion, `${label}.assertion`, { maxBytes: LEGACY_ASSERTION_MAX_BYTES }),
    confidence: choice(item.confidence, CONFIDENCE_LEVELS, `${label}.confidence`),
    importance: choice(item.importance, IMPORTANCE_LEVELS, `${label}.importance`),
    status,
    source: choice(item.source, SOURCES, `${label}.source`),
    reason: cleanText(item.reason, `${label}.reason`, { maxBytes: 480 }),
    conflicts_with: conflicts,
    confirmation_count: asInt(item.confirmation_count, `${label}.confirmation_count`, { minimum: 1 }),
    evidence,
    created_revision: asInt(item.created_revision, `${label}.created_revision`, { minimum: 1 }),
    updated_revision: asInt(item.updated_revision, `${label}.updated_revision`, { minimum: 1 }),
    superseded_by: supersededBy,
  };
}


function normalizeScope(value, label) {
  const scope = asMapping(value, label);
  requireKnownKeys(scope, new Set(['level', 'value']), label);
  const level = choice(scope.level, SCOPE_LEVELS, `${label}.level`);
  const rawValue = scope.value;
  let normalizedValue;
  if (level === 'global') {
    requireCondition(rawValue === null || rawValue === undefined, `${label}.value must be null for global scope`);
    normalizedValue = null;
  } else {
    normalizedValue = cleanText(rawValue, `${label}.value`, { maxBytes: 180 });
  }
  return { level, value: normalizedValue };
}


function optionalText(value, label, { maxBytes = 768 } = {}) {
  if (value === null || value === undefined) {
    return null;
  }
  return cleanText(value, label, { maxBytes });
}


function renderJournal(state) {
  const lines = [
    '# 作者记忆变更记录',
    '',
    '<!-- 由 author_memory_commit.js 生成，请勿手改；最近记录在前。 -->',
    '',
    `> ${storeCaption(state)}`,
    '',
  ];
  if (!state.journal.length) {
    lines.push('暂无变更。', '');
  }
  const recent = state.journal.slice(-100).reverse();
  for (const entry of recent) {
    lines.push(`## r${entry.revision} · ${entry.committed_at}`, '', `- 事务：\`${entry.transaction_id}\``);
    for (const summary of entry.summaries) {
      lines.push(`- ${summary}`);
    }
    lines.push('');
  }
  return `${lines.join('\n').replace(/\s+$/, '')}\n`;
}


function renderProfile(state) {
  const lines = [
    '# 作者画像',
    '',
    '<!-- 由 author_memory_commit.js 生成，请勿手改；修改请提交事务。 -->',
    '',
    `> 状态修订：${state.state_revision}。${storeCaption(state)}仅列出已确认偏好；当前明确要求、本书设定与硬性门禁优先。`,
    '',
  ];
  const active = Object.values(state.items).filter((item) => item.status === 'active');
  for (const kind of KINDS) {
    lines.push(`## ${KIND_TITLES[kind]}`, '');
    const items = active
      .filter((item) => item.kind === kind)
      .sort((a, b) => idNumber(a.id) - idNumber(b.id));
    if (!items.length) {
      lines.push('- 暂无', '');
      continue;
    }
    for (const item of items) {
      lines.push(
        `- **${item.id}**〔${scopeLabel(item.scope)}｜重要 ${item.importance}` +
          `｜把握 ${item.confidence}｜确认 ${item.confirmation_count} 次〕${item.assertion}`
      );
    }
    lines.push('');
  }
  return `${lines.join('\n').replace(/\s+$/, '')}\n`;
}


function renderViews(state) {
  const views = {
    '作者画像.md': renderProfile(state),
    '变更记录.md': renderJournal(state),
  };
  const softTargets = { '作者画像.md': PROFILE_MAX_BYTES, '变更记录.md': JOURNAL_MAX_BYTES };
  const viewWarnings = [];
  for (const [name, payload] of Object.entries(views)) {
    const size = utf8Bytes(payload);
    requireCondition(
      size <= VIEW_HARD_CAP_BYTES,
      `${name} (${size} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes; consolidate old memory first`
    );
    if (size > softTargets[name]) {
      viewWarnings.push(
        `${name} 当前 ${size} 字节，超出建议上限 ${softTargets[name]} 字节（不影响本次写入；说「整理作者记忆」可合并旧条目）`
      );
    }
  }
  return { views, viewWarnings };
}


function scopeFitsStore(scope, book) {
  if (book === null) return true;
  return scope.level === 'book' && (scope.value || '').toLowerCase() === book.toLowerCase();
}


function scopeLabel(scope) {
  if (scope.level === 'global') return '全局';
  const labels = { genre: '题材', book: '本书', workflow: '流程' };
  return `${labels[scope.level]}：${scope.value}`;
}


function sleepMs(ms) {
  Atomics.wait(_SLEEP_ARR, 0, 0, ms);
}


function storeCaption(state) {
  const book = state.book ?? null;
  if (book === null) {
    return '项目级记忆（全局、题材、流程）；各书的书级记忆住在各自书目录的 .story/author-memory/。';
  }
  return `本书「${book}」的书级记忆；全局、题材、流程记忆住在工作区的 .story/author-memory/。`;
}


function utf8Bytes(str) {
  return Buffer.byteLength(str, 'utf8');
}


function validateState(value, { store }) {
  const state = asMapping(value, 'state');
  const allowed = new Set([
    'schema_version', 'state_revision', 'next_item_number', 'items', 'journal', 'applied_transactions', 'book',
  ]);
  requireKnownKeys(state, allowed, 'state');
  requireCondition(
    state.schema_version === STATE_SCHEMA_VERSION,
    `state.schema_version must be ${STATE_SCHEMA_VERSION}`
  );
  let book = null;
  if (store.kind === 'book') {
    book = cleanText(state.book, 'state.book', { maxBytes: 180 });
    requireCondition(
      store.book !== null && book.toLowerCase() === store.book.toLowerCase(),
      `state.book「${book}」与目标书「${store.book}」不一致`
    );
  } else {
    requireCondition(
      !Object.prototype.hasOwnProperty.call(state, 'book'),
      'project-level state must not carry state.book：这份其实是书级 state。--workspace 指到了' +
        '长篇/、短篇/ 下的书目录时，改传创作工作区根、书目录放 --book-root；只有书根就是工作区' +
        '（单书布局）时，带 --book-root {工作区} 重跑任一命令即自动移进 .story/author-memory/书级/'
    );
  }
  const revision = asInt(state.state_revision, 'state.state_revision');
  const nextNumber = asInt(state.next_item_number, 'state.next_item_number', { minimum: 1 });
  const rawItems = asMapping(state.items, 'state.items');
  const items = {};
  let maxNumber = 0;
  for (const [rawId, rawItem] of Object.entries(rawItems)) {
    const normalized = normalizeItem(rawItem, `state.items.${rawId}`);
    requireCondition(rawId === normalized.id, `state.items key ${rawId} does not match item id`);
    requireCondition(
      rawId.startsWith(store.prefix),
      `state.items.${rawId} does not belong to the ${store.label} store（前缀应为 ${store.prefix}）`
    );
    requireCondition(
      scopeFitsStore(normalized.scope, book),
      `state.items.${rawId} scope does not belong to book「${book}」`
    );
    maxNumber = Math.max(maxNumber, idNumber(rawId));
    requireCondition(
      normalized.created_revision <= normalized.updated_revision && normalized.updated_revision <= revision,
      `state.items.${rawId} revision is ahead of state`
    );
    items[rawId] = normalized;
  }
  requireCondition(nextNumber > maxNumber, 'state.next_item_number must be greater than every allocated item id');
  for (const [itemId, item] of Object.entries(items)) {
    for (const conflictId of item.conflicts_with) {
      requireCondition(
        Object.prototype.hasOwnProperty.call(items, conflictId) && conflictId !== itemId,
        `state.items.${itemId} has an invalid conflict id`
      );
    }
    if (item.superseded_by !== null) {
      requireCondition(
        Object.prototype.hasOwnProperty.call(items, item.superseded_by) && item.superseded_by !== itemId,
        `state.items.${itemId} has an invalid superseded_by id`
      );
    }
    if (item.status === 'active') {
      requireCondition(item.conflicts_with.length === 0, `active item ${itemId} cannot retain conflicts`);
    }
    if (item.status === 'pending') {
      requireCondition(item.conflicts_with.length === 0, `pending item ${itemId} cannot retain conflicts`);
    }
    if (item.status === 'conflict') {
      requireCondition(item.conflicts_with.length > 0, `conflict item ${itemId} must reference an active item`);
      requireCondition(
        item.conflicts_with.every((cid) => items[cid].status === 'active'),
        `conflict item ${itemId} must reference only active items`
      );
    }
    if (item.status !== 'superseded') {
      requireCondition(item.superseded_by === null, `only superseded item ${itemId} may set superseded_by`);
    }
  }
  const journal = asList(state.journal, 'state.journal');
  requireCondition(journal.length === revision, 'state.journal length must equal state.state_revision');
  const journalRevisions = new Map();
  for (let index = 0; index < journal.length; index += 1) {
    const mapping = asMapping(journal[index], `state.journal[${index}]`);
    requireKnownKeys(
      mapping,
      new Set(['revision', 'transaction_id', 'committed_at', 'summaries']),
      `state.journal[${index}]`
    );
    const entryRevision = asInt(mapping.revision, `state.journal[${index}].revision`, { minimum: 1 });
    requireCondition(entryRevision === index + 1, `state.journal[${index}].revision must be ${index + 1}`);
    const transactionId = cleanText(mapping.transaction_id, `state.journal[${index}].transaction_id`, { maxBytes: 128 });
    requireCondition(!journalRevisions.has(transactionId), `state.journal repeats transaction_id ${transactionId}`);
    journalRevisions.set(transactionId, entryRevision);
    cleanText(mapping.committed_at, `state.journal[${index}].committed_at`, { maxBytes: 64 });
    const summaries = asList(mapping.summaries, `state.journal[${index}].summaries`);
    requireCondition(summaries.length > 0, `state.journal[${index}].summaries must not be empty`);
    for (let sIdx = 0; sIdx < summaries.length; sIdx += 1) {
      cleanText(summaries[sIdx], `state.journal[${index}].summaries[${sIdx}]`, { maxBytes: 768 });
    }
  }
  const transactions = asMapping(state.applied_transactions, 'state.applied_transactions');
  const txKeys = Object.keys(transactions);
  requireCondition(
    txKeys.length === journalRevisions.size && txKeys.every((k) => journalRevisions.has(k)),
    'state.applied_transactions must match state.journal transaction ids'
  );
  for (const [transactionId, record] of Object.entries(transactions)) {
    cleanText(transactionId, 'state.applied_transactions key', { maxBytes: 128 });
    const mapping = asMapping(record, `state.applied_transactions.${transactionId}`);
    requireKnownKeys(mapping, new Set(['revision', 'digest', 'item_ids']), `state.applied_transactions.${transactionId}`);
    const txRevision = asInt(mapping.revision, `state.applied_transactions.${transactionId}.revision`, { minimum: 1 });
    requireCondition(
      txRevision === journalRevisions.get(transactionId),
      `state.applied_transactions.${transactionId}.revision does not match journal`
    );
    const digest = cleanText(mapping.digest, `state.applied_transactions.${transactionId}.digest`, { maxBytes: 64 });
    requireCondition(
      /^[0-9a-f]{32}$/.test(digest),
      `state.applied_transactions.${transactionId}.digest is invalid`
    );
    const itemIds = cleanIdList(mapping.item_ids, `state.applied_transactions.${transactionId}.item_ids`);
    requireCondition(itemIds.length > 0, `state.applied_transactions.${transactionId}.item_ids must not be empty`);
    requireCondition(
      itemIds.every((id) => Object.prototype.hasOwnProperty.call(items, id)),
      `state.applied_transactions.${transactionId}.item_ids references an unknown item`
    );
  }
  const result = {
    schema_version: STATE_SCHEMA_VERSION,
    state_revision: revision,
    next_item_number: nextNumber,
    items,
    journal: deepClone(journal),
    applied_transactions: deepClone(transactions),
  };
  if (book !== null) {
    result.book = book;
  }
  return result;
}


function writeIfChanged(filePath, payload) {
  try {
    if (fs.readFileSync(filePath, 'utf8') === payload) {
      return;
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  atomicWriteText(filePath, payload);
}


function writeSnapshot(store, state) {
  const { views, viewWarnings } = renderViews(state);
  const statePayload = jsonPayload(state);
  requireCondition(
    utf8Bytes(statePayload) <= STATE_MAX_BYTES,
    `_author-memory-state.json exceeds ${STATE_MAX_BYTES} bytes`
  );
  for (const [name, payload] of Object.entries(views)) {
    writeIfChanged(path.join(store.root, name), payload);
  }
  const legacyView = path.join(store.root, LEGACY_PENDING_VIEW);
  if (isFile(legacyView)) {
    fs.unlinkSync(legacyView);
  }
  writeIfChanged(store.statePath, statePayload);
  return viewWarnings;
}

module.exports = { asInt, asList, asMapping, choice, cleanIdList, cleanText, deepClone, idNumber, isDir, isFile, isItemId, normalizeEvidence, normalizeItem, normalizeScope, optionalText, renderJournal, renderProfile, renderViews, scopeFitsStore, scopeLabel, sleepMs, storeCaption, utf8Bytes, validateState, writeIfChanged, writeSnapshot };
