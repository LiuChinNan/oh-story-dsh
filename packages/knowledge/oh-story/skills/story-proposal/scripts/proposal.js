#!/usr/bin/env node
'use strict';
/**
 * proposal.js - typed proposal ledger for Oh Story drafts.
 *
 * The AI drafts into a proposal, never straight into the book. The author
 * accepts all, accepts part, or rejects. Rejected proposals stay on disk and
 * are fed back into the next draft so the same idea is not proposed again.
 *
 * Storage, per book:
 *   {book}/.story/proposals/pending/<id>.json
 *   {book}/.story/proposals/accepted/<id>.json
 *   {book}/.story/proposals/rejected/<id>.json
 *
 * A target is a logical identity, not a file path: { kind, id } (written
 * "kind:id"). The registry below resolves it through layout.js, so the same
 * target survives legacy directory names and spec_file_names changes.
 *
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutModule = require('./layout.js');
const {
  ProposalError, UsageError, canonical, isDir, isFile, isObject, parseArgs, requiredOption
} = require('./support.js');
const { SIMILARITY_THRESHOLD, jaccard, shinglesOf } = require('./similarity.js');
const { OPS, TARGETS, TARGET_KINDS, formatTarget, parseTarget, resolveTarget } = require('./targets.js');
const { mintXTag } = require('./x-tag.js');

const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// 與 core.schema.json 的 Slug 一致：只有這樣才配得上 identity.slug，否則可讀代稱留在檔名。
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

const PROPOSALS_DIR = path.join('.story', 'proposals');
const BACKUP_DIR = path.join('.story', 'work', 'proposal-backup');
const SCHEMA_VERSION = 2;
const PROPOSAL_SCHEMA = 'story-proposal/v1';

function loadSchema(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', name), 'utf8'));
}

const INPUT_SCHEMA = loadSchema('proposal-input.schema.json');
const RECORD_SCHEMA = loadSchema('proposal.schema.json');
const DOCUMENT_SCHEMA = loadSchema('document.schema.json');
const CORE_SCHEMA = loadSchema('core.schema.json');
const INTIMACY_SCHEMA = loadSchema('intimacy.module.schema.json');
const KNOWLEDGE_SCHEMA = loadSchema('knowledge.schema.json');
const TRACKING_SCHEMA = loadSchema('tracking.schema.json');
const SCHEMA_REFS = {
  ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')),
  'oh-story/core/v1': CORE_SCHEMA,
  'oh-story/intimacy/v1': INTIMACY_SCHEMA,
  'oh-story/knowledge/v1': KNOWLEDGE_SCHEMA,
  'oh-story/tracking/v1': TRACKING_SCHEMA
};

function assertSchema(schema, value, label, root = schema) {
  try {
    jsonSchema.assertValid(schema, value, label, root, SCHEMA_REFS);
  } catch (error) {
    throw new ProposalError(error.message);
  }
}

/** Flow nodes and the target kinds each node may propose. */
const NODES = {
  'opening.book-create': ['book', 'rules.project'],
  'opening.core': ['premise', 'synopsis'],
  'opening.book-outline': ['book-outline'],
  'opening.volume-outline': ['volume-outline'],
  'opening.chapter-outlines': ['chapter-card'],
  'opening.settings': ['character', 'faction', 'world'],
  'opening.rules': ['rules.project'],
  'volume.chapter-outlines': ['chapter-card'],
  'volume.chapter.write': ['chapter'],
  'volume.chapter.deslop': ['chapter'],
  'volume.chapter.review': ['chapter'],
  'volume.chapter.revise': ['chapter'],
  'volume.chapter.adopt': ['chapter'],
  'volume.autopilot': ['chapter'],
  'volume.checkup': ['volume-outline', 'tracking.state'],
  'volume.settings-backfill': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread', 'tracking-faction', 'tracking-world'],
  'volume.next': ['volume-outline'],
  'closing.checkup': ['volume-outline', 'tracking.state'],
  'closing.settings-final': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread', 'tracking-faction', 'tracking-world'],
  'closing.illustrate': ['illustration'],
  'closing.export': ['export.epub'],
  'closing.cover': ['cover'],
};

const STATUSES = ['pending', 'accepted', 'rejected'];

/** Kinds with a typed document schema; the schema is the single source of sections. */
const KIND_SCHEMA_FILES = {
  character: 'character.schema.json',
  faction: 'faction.schema.json',
  world: 'world.schema.json',
  premise: 'premise.schema.json',
  synopsis: 'synopsis.schema.json',
  'prose-style': 'prose-style.schema.json',
  'relationship-map': 'relationship-map.schema.json',
  'visual-setting': 'visual-setting.schema.json',
  'image-prompt-set': 'image-prompt-set.schema.json',
  'volume-outline': 'volume-outline.schema.json',
  'book-outline': 'book-outline.schema.json',
  'chapter-card': 'chapter-card.schema.json',
  'scene-plan': 'scene-plan.schema.json',
  'tracking-event': 'tracking-event.schema.json',
  'tracking-knowledge': 'tracking-knowledge.schema.json',
  'tracking-secret': 'tracking-secret.schema.json',
  'tracking-promise': 'tracking-promise.schema.json',
  'tracking-relation': 'tracking-relation.schema.json',
  'tracking-character-state': 'tracking-character-state.schema.json',
  'tracking-open-thread': 'tracking-open-thread.schema.json',
  candidate: 'candidate.schema.json',
  'settings-log': 'settings-log.schema.json',
  'tracking-state': 'tracking-state.schema.json',
  'tracking-context': 'tracking-context.schema.json',
  'tracking-foreshadow': 'tracking-foreshadow.schema.json',
  'tracking-record': 'tracking-record.schema.json',
  'tracking-character': 'tracking-character.schema.json',
  'tracking-faction': 'tracking-faction.schema.json',
  'tracking-world': 'tracking-world.schema.json',
  'tracking-timeline': 'tracking-timeline.schema.json',
};

const KIND_SCHEMAS = Object.fromEntries(Object.entries(KIND_SCHEMA_FILES)
  .map(([kind, file]) => [kind, loadSchema(file)]));

/** Document kinds that are not the mechanical projection of the target kind. */
const DOCUMENT_KINDS = {};

/** A target kind's document kind: volume-outline -> volume-outline, world -> world. */
function documentKind(kind) {
  return DOCUMENT_KINDS[kind] ?? kind.replaceAll('.', '-');
}

/** Section ids come from the kind's schema, never from a second literal list. */
/** Resolve a local or core `$ref` to its schema node. */
function resolveSchemaRef(ref, root) {
  if (typeof ref !== 'string') return undefined;
  let node;
  let pointer;
  if (ref.startsWith('#/')) {
    node = root;
    pointer = ref.slice(2);
  } else {
    const match = /^(oh-story\/[^#]+)#\/(.*)$/u.exec(ref);
    if (match === null || SCHEMA_REFS[match[1]] === undefined) return undefined;
    node = SCHEMA_REFS[match[1]];
    pointer = match[2];
  }
  for (const raw of pointer.split('/')) {
    const part = raw.replace(/~1/gu, '/').replace(/~0/gu, '~');
    node = node?.[part];
  }
  return node;
}

/** The declared sections of a kind, following $ref and allOf through a composed document. */
function sectionsOf(schema, root = schema, seen = new Set()) {
  if (schema === null || typeof schema !== 'object' || seen.has(schema)) return undefined;
  seen.add(schema);
  if (schema.properties?.sections?.properties !== undefined) return schema.properties.sections.properties;
  const referenced = schema.$ref === undefined ? undefined : sectionsOf(resolveSchemaRef(schema.$ref, root), root, seen);
  if (referenced !== undefined) return referenced;
  for (const sub of schema.allOf ?? []) {
    const found = sectionsOf(sub, root, seen);
    if (found !== undefined) return found;
  }
  return undefined;
}

function sectionsFor(kind) {
  const sections = sectionsOf(KIND_SCHEMAS[documentKind(kind)]);
  return sections === undefined ? undefined : Object.keys(sections);
}

const KIND_SECTIONS = Object.fromEntries(Object.keys(TARGETS)
  .map((kind) => [kind, sectionsFor(kind)])
  .filter(([, sections]) => sections !== undefined));

// ---------------------------------------------------------------------------
// Ledger storage.
// ---------------------------------------------------------------------------

function md5(text) {
  return crypto.createHash('md5').update(text, 'utf8').digest('hex');
}

/** A string hashes as its own text; any other JSON value hashes canonically. */
function contentHash(value) {
  return md5(typeof value === 'string' ? value : canonical(value));
}

function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new ProposalError('書目錄不存在：' + root);
  return root;
}

function proposalsRoot(book) {
  return path.join(path.resolve(book), PROPOSALS_DIR);
}

function proposalDir(book, status) {
  if (!STATUSES.includes(status)) throw new ProposalError('未知的提案狀態：' + status);
  return path.join(proposalsRoot(book), status);
}

function newProposalId() {
  return 'prop-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
}

function readProposalFile(file) {
  const record = fsSafe.readJsonFile(file, '提案', { ErrorClass: ProposalError });
  if (!isObject(record)) throw new ProposalError('提案必須是 JSON 物件：' + file);
  for (const field of ['id', 'node', 'proposal_status']) {
    if (typeof record[field] !== 'string') throw new ProposalError('提案缺少字串欄位 ' + field + '：' + file);
  }
  if (!Array.isArray(record.items)) throw new ProposalError('提案缺少 items：' + file);
  // Legacy records called the item kind `role`; normalize on read, write only `item_type`.
  for (const item of record.items) {
    if (isObject(item) && item.item_type === undefined && item.role !== undefined) {
      item.item_type = item.role;
      delete item.role;
    }
  }
  if (path.basename(file) !== record.id + '.json') throw new ProposalError('提案檔名與 id 不一致：' + file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  return record;
}

function listProposalFiles(book, status) {
  const dir = proposalDir(book, status);
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => path.join(dir, name));
}

function writeProposal(book, record, status) {
  const file = path.join(proposalDir(book, status), record.id + '.json');
  fsSafe.writeAtomic(file, JSON.stringify(record, null, 2) + '\n');
  return file;
}

function findProposal(book, id) {
  requireBook(book);
  if (typeof id !== 'string' || !ITEM_ID_RE.test(id)) throw new ProposalError('提案 id 不合法：' + id);
  for (const status of STATUSES) {
    const file = path.join(proposalDir(book, status), id + '.json');
    if (fs.existsSync(file)) return { record: readProposalFile(file), file, location: status };
  }
  throw new ProposalError('找不到提案：' + id);
}

function showProposal(book, id) {
  const { record, location } = findProposal(book, id);
  return { ...record, location };
}

function listProposals(book, filter = {}) {
  const root = requireBook(book);
  const records = [];
  for (const status of STATUSES) {
    for (const file of listProposalFiles(root, status)) {
      records.push({ ...readProposalFile(file), location: status });
    }
  }
  records.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
  return records.filter((record) => {
    if (filter.proposal_status !== undefined && record.proposal_status !== filter.proposal_status) return false;
    if (filter.node !== undefined && record.node !== filter.node) return false;
    if (filter.target !== undefined) {
      const wanted = formatTarget(parseTarget(filter.target));
      if (!record.items.some((item) => formatTarget(item.target) === wanted)) return false;
    }
    return true;
  });
}

/** Every rejected item, from pending partial proposals and fully rejected ones. */
function* rejectedEntries(book) {
  for (const status of ['pending', 'rejected']) {
    for (const file of listProposalFiles(book, status)) {
      const record = readProposalFile(file);
      for (const item of record.items) {
        if (item.item_status === 'rejected') yield { record, item };
      }
    }
  }
}

function rejectedMemory(book) {
  return [...rejectedEntries(book)];
}

/** One line of a candidate value, for prompt blocks and briefs. */
function excerptOf(value, limit = 80) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.split('\n')[0].trim().slice(0, limit);
}

// ---------------------------------------------------------------------------
// Create.
// ---------------------------------------------------------------------------

function createProposal(book, input = {}) {
  const root = requireBook(book);
  if (!isObject(input)) throw new ProposalError('提案必須是 JSON 物件');
  assertSchema(INPUT_SCHEMA, input, '提案輸入');
  if (input.schema_version !== undefined && input.schema_version !== SCHEMA_VERSION) {
    throw new ProposalError('提案輸入 schema_version 必須是 ' + SCHEMA_VERSION);
  }
  const node = input.node;
  if (typeof node !== 'string' || !NODES[node]) throw new ProposalError('未知的 node：' + node);
  if (!Array.isArray(input.items) || input.items.length === 0) throw new ProposalError('提案至少要有一個 item');

  const seen = new Set();
  const rejected = rejectedMemory(root);
  const rejectedShingles = new Map(rejected.map(({ item }) => [item, shinglesOf(item.after)]));
  const items = input.items.map((raw, index) => {
    if (!isObject(raw)) throw new ProposalError('item 必須是 JSON 物件：#' + index);
    const itemId = raw.item_id;
    if (typeof itemId !== 'string' || !ITEM_ID_RE.test(itemId)) throw new ProposalError('item_id 不合法：' + itemId);
    if (seen.has(itemId)) throw new ProposalError('item_id 重複：' + itemId);
    if (raw.parent_item_id !== undefined && raw.parent_item_id !== null && !seen.has(raw.parent_item_id)) {
      throw new ProposalError('parent_item_id 必須指向同提案中較早的 item：' + raw.parent_item_id);
    }
    const target = parseTarget(raw.target);
    if (!NODES[node].includes(target.kind)) {
      throw new ProposalError('target ' + formatTarget(target) + ' 不屬於 node ' + node);
    }
    const sections = sectionsFor(target.kind);
    if (raw.section !== undefined && raw.section !== null) {
      if (!sections) throw new ProposalError('target ' + formatTarget(target) + ' 沒有宣告 section');
      if (!sections.includes(raw.section)) {
        throw new ProposalError('未知的 section：' + raw.section + '（可用：' + sections.join('、') + '）');
      }
    }
    if (!OPS.includes(raw.op)) throw new ProposalError('未知的 op：' + raw.op);
    if (raw.after === undefined) throw new ProposalError('item ' + itemId + ' 缺少 after');
    if (raw.item_type !== undefined && !['change', 'finding'].includes(raw.item_type)) {
      throw new ProposalError('未知的 item_type：' + raw.item_type);
    }
    let override = null;
    if (raw.override_reason !== undefined) {
      const reason = typeof raw.override_reason === 'string' ? raw.override_reason.trim() : '';
      if (!reason) throw new ProposalError('override 需要理由：' + itemId);
      override = { reason, at: new Date().toISOString() };
    }
    const resolved = resolveTarget(root, target);
    if (typeof raw.after === 'string' && raw.after && resolved.path !== null
      && resolved.apply === 'file' && resolved.path.toLowerCase().endsWith('.json') && raw.op !== 'delete') {
      try {
        JSON.parse(raw.after);
      } catch (error) {
        throw new ProposalError('item ' + itemId + ' 的 after 不是合法 JSON：' + error.message);
      }
    }
    const before = resolved.writePath !== null && fs.existsSync(resolved.writePath)
      ? md5(fs.readFileSync(resolved.writePath, 'utf8'))
      : null;
    const afterSha = contentHash(raw.after);
    const duplicate = rejected.find(({ item }) => formatTarget(item.target) === formatTarget(target)
      && item.after_md5 === afterSha);
    if (duplicate) {
      throw new ProposalError('已否決的提案不要重提：' + formatTarget(target)
        + '（' + duplicate.record.id + '：' + (duplicate.item.rejection?.reason || '') + '）');
    }
    const afterShingles = shinglesOf(raw.after);
    let similar = null;
    for (const { record, item } of rejected) {
      if (formatTarget(item.target) !== formatTarget(target)) continue;
      const score = jaccard(afterShingles, rejectedShingles.get(item));
      if (score > SIMILARITY_THRESHOLD && (similar === null || score > similar.score)) {
        similar = { record, item, score };
      }
    }
    if (similar !== null && override === null) {
      throw new ProposalError('近似已否決的提案：' + formatTarget(target)
        + '（' + similar.record.id + '：' + (similar.item.rejection?.reason || '')
        + '；相似度 ' + similar.score.toFixed(2) + '。如仍要提案，附 override_reason）');
    }
    seen.add(itemId);
    return {
      item_id: itemId,
      target,
      section: raw.section === undefined ? null : raw.section,
      op: raw.op,
      item_type: raw.item_type || 'change',
      parent_item_id: raw.parent_item_id === undefined ? null : raw.parent_item_id,
      path_hint: resolved.writeRelative,
      before_md5: before,
      after: raw.after,
      after_md5: afterSha,
      item_status: 'pending',
      rejection: null,
      override,
    };
  });

  const record = {
    schema_version: SCHEMA_VERSION,
    kind: 'proposal',
    id: newProposalId(),
    node,
    attempt: listProposals(root).filter((entry) => entry.node === node)
      .reduce((max, entry) => Math.max(max, entry.attempt || 0), 0) + 1,
    origin: isObject(input.origin) ? input.origin : null,
    created_at: new Date().toISOString(),
    proposal_status: 'pending',
    items,
    rejection: null,
    supersedes: typeof input.supersedes === 'string' ? input.supersedes : null,
  };
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, 'pending');
  return record;
}

// ---------------------------------------------------------------------------
// Reject and rejected memory.
// ---------------------------------------------------------------------------

function rejectProposal(book, id, options = {}) {
  const root = requireBook(book);
  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  if (!reason) throw new ProposalError('否決必須附理由');
  const { record, file, location } = findProposal(root, id);
  if (location === 'accepted') throw new ProposalError('已接受的提案不能再否決：' + id);
  const at = new Date().toISOString();
  for (const item of record.items) {
    if (item.item_status !== 'pending') continue;
    item.item_status = 'rejected';
    item.rejection = { reason, at };
  }
  const anyPending = record.items.some((item) => item.item_status === 'pending');
  const anyAccepted = record.items.some((item) => item.item_status === 'accepted');
  record.proposal_status = anyPending || anyAccepted ? 'partial' : 'rejected';
  if (record.proposal_status === 'rejected') record.rejection = { reason, at };
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, record.proposal_status === 'rejected' ? 'rejected' : 'pending');
  return record;
}

/** A compact prompt block of rejected items, filtered by target or node. */
function contextFor(book, options = {}) {
  const root = requireBook(book);
  const target = options.target === undefined ? null : formatTarget(parseTarget(options.target));
  const node = options.node;
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 20;
  const entries = [];
  for (const { record, item } of rejectedEntries(root)) {
    if (target !== null && formatTarget(item.target) !== target) continue;
    if (node !== undefined && record.node !== node) continue;
    entries.push({ record, item, at: item.rejection?.at || record.created_at });
  }
  entries.sort((left, right) => right.at.localeCompare(left.at) || left.record.id.localeCompare(right.record.id));
  const lines = ['## 已否決提案（不要重提）'];
  if (entries.length === 0) lines.push('（無）');
  for (const { record, item } of entries.slice(0, limit)) {
    lines.push('- [' + formatTarget(item.target) + '｜' + record.id + '] '
      + (item.rejection?.reason || '') + '：' + excerptOf(item.after));
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Accept.
// ---------------------------------------------------------------------------

function normalizedContent(target, op, after, exists) {
  if (op === 'delete') return '';
  if (typeof after !== 'string') return JSON.stringify(after, null, 2) + '\n';
  if (op === 'append' && exists) return fs.readFileSync(target, 'utf8') + after;
  if (target.toLowerCase().endsWith('.json')) return JSON.stringify(JSON.parse(after), null, 2) + '\n';
  return after;
}

/** 角色文件的 id 一律是 x-tag；可讀 slug 由 identity.slug 或檔名承擔。 */
function documentId(kind, slug) {
  return kind === 'character' ? mintXTag('characters.id', slug) : slug;
}

/** 已有 identity 段落卻沒有 slug 時，把可讀 slug 補回去；不是合法 slug 就交給檔名。 */
function keepReadableSlug(document, slug) {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return;
  const identity = document.sections !== null && typeof document.sections === 'object' ? document.sections.identity : undefined;
  if (identity !== null && typeof identity === 'object' && identity.slug === undefined) identity.slug = slug;
}

/** Merge one accepted section into the kind's JSON document, creating the envelope when absent. */
function mergeDocument(resolved, item) {
  const file = resolved.documentPath;
  let document;
  if (isFile(file)) {
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new ProposalError('文件不是合法 JSON：' + resolved.documentRelative + '（' + error.message + '）');
    }
  } else {
    const kind = documentKind(item.target.kind);
    document = { schema_version: 1, kind, id: documentId(kind, item.target.id) };
  }
  if (!isObject(document)) throw new ProposalError('文件必須是 JSON 物件：' + resolved.documentRelative);
  if (item.section === null) {
    throw new ProposalError('提案必須指定段落，不能只改正文：' + resolved.documentRelative);
  }
  {
    if (!isObject(document.sections)) document.sections = {};
    document.sections[item.section] = item.after;
  }
  if (document.kind === 'character') keepReadableSlug(document, item.target.id);
  return JSON.stringify(document, null, 2) + '\n';
}

function aggregateStatus(items) {
  const statuses = new Set(items.map((item) => item.item_status));
  if (statuses.has('pending')) return statuses.has('accepted') ? 'partial' : 'pending';
  if (statuses.size === 1) return statuses.has('accepted') ? 'accepted' : 'rejected';
  return 'partial';
}

function acceptProposal(book, id, options = {}) {
  const root = requireBook(book);
  const { record, file } = findProposal(root, id);
  if (record.proposal_status === 'accepted') throw new ProposalError('提案已接受：' + id);
  const all = options.all === true;
  const selected = Array.isArray(options.items) ? options.items : null;
  if (all ? selected !== null : selected === null) throw new UsageError('accept 需要 --all 或 --items 其中一個');
  const pending = record.items.filter((item) => item.item_status === 'pending');
  const chosen = all ? pending : pending.filter((item) => selected.includes(item.item_id));
  if (!all && chosen.length !== selected.length) throw new ProposalError('--items 含不存在或已決定的 item');
  if (chosen.length === 0) throw new ProposalError('沒有可接受的 item：' + id);
  const rest = pending.filter((item) => !chosen.includes(item));
  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  if (rest.length > 0 && !reason) throw new ProposalError('部分接受時，未選的 item 需要 --reason');

  // Validate every chosen item before writing anything.
  const plans = chosen.map((item) => {
    const resolved = resolveTarget(root, item.target);
    if (resolved.apply === 'tracking') {
      throw new ProposalError('tracking target 只能由 tracking_commit.js 寫入：' + formatTarget(item.target));
    }
    if (resolved.apply === 'external') return { item, external: true };
    const target = resolved.writePath;
    const exists = fs.existsSync(target);
    if (exists && !isFile(target)) throw new ProposalError('目標不是檔案：' + resolved.writeRelative);
    const current = exists ? md5(fs.readFileSync(target, 'utf8')) : null;
    if (current !== item.before_md5) {
      throw new ProposalError('目標已被修改，提案衝突：' + resolved.writeRelative + '（請重新建立提案）');
    }
    return { item, external: false, resolved, target, exists };
  });

  const at = new Date().toISOString();
  const backup = plans.some((plan) => !plan.external && plan.exists) ? fsSafe.backupDir(root, BACKUP_DIR) : null;
  for (const plan of plans) {
    if (plan.external) {
      plan.item.item_status = 'accepted';
      plan.item.accepted_at = at;
      continue;
    }
    const { item, resolved, target, exists } = plan;
    if (exists) fsSafe.backupTarget(backup, resolved.writeRelative, target);
    if (item.op === 'delete') {
      if (exists) fs.unlinkSync(target);
    } else if (resolved.documentPath !== null) {
      fsSafe.writeAtomic(target, mergeDocument(resolved, item));
    } else {
      fsSafe.writeAtomic(target, normalizedContent(target, item.op, item.after, exists));
    }
    item.item_status = 'accepted';
    item.accepted_at = at;
  }
  for (const item of rest) {
    item.item_status = 'rejected';
    item.rejection = { reason, at };
  }

  record.proposal_status = aggregateStatus(record.items);
  const location = record.proposal_status === 'accepted' ? 'accepted' : record.proposal_status === 'rejected' ? 'rejected' : 'pending';
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, location);
  return record;
}

// ---------------------------------------------------------------------------
// Node decisions.
// ---------------------------------------------------------------------------

/** The latest attempt per flow node: the overview's accept/reject state. */
function nodeDecisions(book) {
  const root = requireBook(book);
  const latest = new Map();
  for (const record of listProposals(root)) {
    const current = latest.get(record.node);
    if (!current || (record.attempt || 0) >= (current.attempt || 0)) latest.set(record.node, record);
  }
  return [...latest.values()]
    .sort((left, right) => left.node.localeCompare(right.node))
    .map((record) => ({
      node: record.node,
      attempt: record.attempt || 1,
      proposal_status: record.proposal_status,
      proposal_id: record.id,
      targets: [...new Set(record.items.map((item) => formatTarget(item.target)))],
    }));
}

/**
 * A retry brief: the rejected items of the node's latest attempt plus the
 * author's new direction. It writes nothing; the next create records the new
 * attempt, so the rejection memory stays intact.
 */
function retryBrief(book, options = {}) {
  const root = requireBook(book);
  const node = options.node;
  if (typeof node !== 'string' || !NODES[node]) throw new ProposalError('未知的 node：' + node);
  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  if (!reason) throw new ProposalError('重試需要新方向：--reason');
  const latest = nodeDecisions(root).find((entry) => entry.node === node);
  if (!latest) throw new ProposalError('這個節點還沒有提案：' + node);
  if (latest.proposal_status === 'accepted') throw new ProposalError('這個節點已接受，不需要重試：' + node);
  if (latest.proposal_status === 'pending') throw new ProposalError('這個節點仍有待決提案，先接受或否決：' + node);
  const { record } = findProposal(root, latest.proposal_id);
  const rejected = record.items
    .filter((item) => item.item_status === 'rejected')
    .map((item) => {
      return {
        target: formatTarget(item.target),
        section: item.section,
        reason: item.rejection?.reason || '',
        excerpt: excerptOf(item.after),
      };
    });
  return {
    node,
    attempt: latest.attempt,
    proposal_id: latest.proposal_id,
    proposal_status: latest.proposal_status,
    direction: reason,
    rejected,
  };
}

function formatRetryBrief(brief) {
  const lines = [
    '## 重試：' + brief.node + '（第 ' + (brief.attempt + 1) + ' 次）',
    '新方向：' + brief.direction,
    '',
    '## 上次被否決（不要重提）',
  ];
  if (brief.rejected.length === 0) lines.push('（無）');
  for (const entry of brief.rejected) {
    lines.push('- [' + entry.target + (entry.section === null ? '' : '#' + entry.section) + '] '
      + entry.reason + '：' + entry.excerpt);
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Section pool.
// ---------------------------------------------------------------------------
/** Per-section candidates and the accepted pool for one target. */
function poolFor(book, target) {
  const root = requireBook(book);
  const wanted = formatTarget(target);
  const records = listProposals(root);
  const sections = {};
  for (const record of records) {
    for (const item of record.items) {
      if (formatTarget(item.target) !== wanted) continue;
      const key = item.section || '';
      if (!sections[key]) sections[key] = { accepted_pool: [], candidates: [] };
      const candidate = {
        proposal_id: record.id,
        item_id: item.item_id,
        value: item.after,
        status: item.item_status,
        reason: item.rejection?.reason ?? null,
        at: item.accepted_at || item.rejection?.at || record.created_at,
      };
      sections[key].candidates.push(candidate);
      if (item.item_status === 'accepted') sections[key].accepted_pool.push(candidate);
    }
  }
  for (const section of Object.values(sections)) {
    section.current = section.accepted_pool.at(-1)?.value ?? null;
  }
  return { target: { kind: target.kind, id: target.id }, sections };
}

/**
 * Read an old boolean belief as the state enum, and write only the new name.
 * True means the holder accepts the fact; false means they accept a wrong version.
 */
function normalizeBelief(sections) {
  if (sections.belief === undefined) return sections;
  const { belief, ...rest } = sections;
  if (rest.belief_state === undefined) rest.belief_state = belief === true ? 'believes_true' : 'believes_false';
  return rest;
}

/**
 * Project the accepted pool into the kind's JSON document. Reads the pool,
 * writes the document only with { apply: true }, and never deletes the legacy
 * Markdown entry.
 */
function materialize(book, target, options = {}) {
  const root = requireBook(book);
  const resolved = resolveTarget(root, target);
  if (resolved.documentPath === null) throw new ProposalError('這個 kind 尚未支援物化：' + formatTarget(target));
  const pool = poolFor(root, target);
  const kind = documentKind(target.kind);
  const document = { schema_version: 1, kind, id: documentId(kind, target.id) };
  const whole = pool.sections['']?.current;
  if (whole !== null && whole !== undefined) throw new ProposalError('提案必須指定段落，不能只改正文：' + formatTarget(target));
  document.sections = {};
  for (const [name, section] of Object.entries(pool.sections)) {
    if (name !== '' && section.current !== null) document.sections[name] = section.current;
  }
  if (kind === 'tracking-knowledge') document.sections = normalizeBelief(document.sections);
  if (kind === 'character') keepReadableSlug(document, target.id);
  assertSchema(KIND_SCHEMAS[kind] ?? DOCUMENT_SCHEMA, document, '文件');
  const text = JSON.stringify(document, null, 2) + '\n';
  const before = isFile(resolved.documentPath) ? fs.readFileSync(resolved.documentPath, 'utf8') : null;
  if (options.apply === true) fsSafe.writeAtomic(resolved.documentPath, text);
  return { path: resolved.documentRelative, changed: before !== text, document };
}

// ---------------------------------------------------------------------------
// Tracking views.
// ---------------------------------------------------------------------------

function readJsonObject(file, label) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ProposalError(label + ' 不是合法 JSON：' + file + '（' + error.message + '）');
  }
  if (!isObject(value)) throw new ProposalError(label + ' 必須是 JSON 物件：' + file);
  return value;
}

/** List sections of a tracking-character entry file. */
const LIST_SECTIONS = ['abilities_resources', 'relationships', 'beliefs', 'open_threads'];

/** The Markdown renderer writes 无 for an empty list; it is not an entry. */
function livingList(value) {
  return value.filter((item) => item !== '无' && item !== '無');
}

/**
 * Character entry files: the layout's directory first, the canonical English
 * one last so a canonical file wins over a legacy duplicate.
 */
function characterEntryFiles(layout) {
  const files = new Map();
  for (const dir of [layout.dir('tracking.characters'), path.join(layout.root, 'tracking', 'characters')]) {
    if (!isDir(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
      files.set(path.basename(name, '.json'), path.join(dir, name));
    }
  }
  return files;
}

/**
 * Ledger rows as id/value pairs: an array (init input) or an object map
 * (committed ledger). Ids come from the row, or from position/key.
 */
function ledgerRows(value, prefix, sourceKey) {
  const rows = new Map();
  if (Array.isArray(value)) {
    value.forEach((row, index) => {
      if (!isObject(row)) return;
      const id = typeof row.id === 'string' && row.id ? row.id : prefix + String(index + 1).padStart(3, '0');
      rows.set(id, { value: row, source: sourceKey + '[' + index + ']' });
    });
  } else if (isObject(value)) {
    for (const [id, row] of Object.entries(value)) {
      if (!isObject(row)) continue;
      rows.set(id, { value: row, source: sourceKey + '.' + id });
    }
  }
  return rows;
}

/**
 * Trusted entry files in one tracking directory. Only the commit writer's
 * output is authority; a file without its origin marker is legacy and ignored.
 */
function trackingEntryFiles(layout, sub) {
  const files = new Map();
  const dir = path.join(layout.dir('tracking'), sub);
  if (!isDir(dir)) return files;
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.json')).sort()) {
    const file = path.join(dir, name);
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new ProposalError('追蹤條目不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
    }
    if (!isObject(entry) || entry.origin !== 'tracking-commit' || !isObject(entry.sections)) continue;
    files.set(path.basename(name, '.json'), { sections: entry.sections, source: layout.rel(file) });
  }
  return files;
}

const PROMISE_STATUS_BACK = { planted: '已埋', advanced: '已埋', paid: '已回收', abandoned: '放弃' };
const REVEAL_STATUS_BACK = { hidden: '未揭示', partial: '部分揭示', revealed: '已揭示' };

/** The ledger row a tracking-promise entry projects back to (same map as tracking_commit). */
function promiseRowFromSections(id, sections) {
  return {
    id,
    summary: sections.summary,
    planted_chapter: sections.opened_at?.chapter,
    planned_resolution_chapter: sections.due?.chapter ?? null,
    status: sections.ledger_status ?? PROMISE_STATUS_BACK[sections.status] ?? '已埋',
    importance: sections.importance ?? '中',
    updated_chapter: sections.updated_at?.chapter ?? sections.opened_at?.chapter,
  };
}

/** The ledger row a tracking-event entry projects back to (same map as tracking_commit). */
function eventRowFromSections(id, sections) {
  return {
    id,
    story_time: sections.at?.story_time ?? '',
    objective_fact: sections.fact ?? '',
    reader_belief: sections.reader?.belief ?? '',
    reveal_status: REVEAL_STATUS_BACK[sections.reader?.reveal_status] ?? '未揭示',
    reveal_chapter: sections.reader?.reveal_chapter ?? null,
    characters: (sections.participants ?? []).map((ref) => String(ref).slice(String(ref).indexOf(':') + 1)),
    first_recorded_chapter: sections.at?.chapter,
    updated_chapter: sections.updated_at?.chapter ?? sections.at?.chapter,
  };
}

/**
 * Project the tracking state into the tracking-* address layer. Read-only:
 * entry files are the living state, the ledger is the checkpoint and legacy
 * fallback.
 */
function trackingViews(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const ledgerPath = layout.path('trackingState');
  if (!isFile(ledgerPath)) return [];
  const ledger = readJsonObject(ledgerPath, '追蹤主帳');
  const entries = [];
  const push = (kind, id, value, source) => entries.push({ target: { kind, id }, value, source });
  const numbered = (prefix, index) => prefix + String(index + 1).padStart(3, '0');

  const events = Array.isArray(ledger.timeline_events)
    ? ledgerRows(ledger.timeline_events, 'E', 'timeline_events')
    : ledgerRows(ledger.timeline, 'E', 'timeline');
  for (const [id, item] of trackingEntryFiles(layout, 'timeline')) {
    events.set(id, { value: eventRowFromSections(id, item.sections), source: item.source });
  }
  for (const [id, item] of events) push('tracking-event', id, item.value, item.source);

  const promises = ledgerRows(ledger.foreshadow, 'F', 'foreshadow');
  for (const [id, item] of trackingEntryFiles(layout, 'foreshadow')) {
    promises.set(id, { value: promiseRowFromSections(id, item.sections), source: item.source });
  }
  for (const [id, item] of promises) push('tracking-promise', id, item.value, item.source);


  const snapshots = isObject(ledger.character_snapshots) ? ledger.character_snapshots
    : isObject(ledger.characters) ? ledger.characters : {};  const entryFiles = characterEntryFiles(layout);
  const names = [...new Set([...Object.keys(snapshots), ...entryFiles.keys()])]
    .sort((left, right) => left.localeCompare(right));
  for (const name of names) {
    const entryFile = entryFiles.get(name);
    if (entryFile !== undefined) {
      const entry = readJsonObject(entryFile, '角色條目');
      const sections = isObject(entry.sections) ? entry.sections : {};
      for (const key of LIST_SECTIONS) {
        if (Array.isArray(sections[key])) sections[key] = livingList(sections[key]);
      }
      const source = layout.rel(entryFile);
      push('tracking-character-state', name, sections, source);
      (Array.isArray(sections.beliefs) ? sections.beliefs : []).forEach((fact, index) => {
        push('tracking-knowledge', name + '/' + numbered('K', index), { holder_id: name, statement: fact },
          source + '.beliefs[' + index + ']');
      });
      (Array.isArray(sections.open_threads) ? sections.open_threads : []).forEach((thread, index) => {
        push('tracking-open-thread', name + '/' + numbered('T', index), { owner: name, summary: thread },
          source + '.open_threads[' + index + ']');
      });
      (Array.isArray(sections.relationships) ? sections.relationships : []).forEach((relation, index) => {
        push('tracking-relation', name + '/' + numbered('R', index), { owner: name, summary: relation },
          source + '.relationships[' + index + ']');
      });
      continue;
    }
    const snapshot = snapshots[name];
    if (!isObject(snapshot)) continue;
    push('tracking-character-state', name, snapshot, 'character_snapshots.' + name);
    (Array.isArray(snapshot.beliefs) ? snapshot.beliefs : []).forEach((fact, index) => {
      push('tracking-knowledge', name + '/' + numbered('K', index), { holder_id: name, statement: fact },
        'character_snapshots.' + name + '.beliefs[' + index + ']');
    });
    (Array.isArray(snapshot.open_threads) ? snapshot.open_threads : []).forEach((thread, index) => {
      push('tracking-open-thread', name + '/' + numbered('T', index), { owner: name, summary: thread },
        'character_snapshots.' + name + '.open_threads[' + index + ']');
    });
    (Array.isArray(snapshot.relationships) ? snapshot.relationships : []).forEach((relation, index) => {
      push('tracking-relation', name + '/' + numbered('R', index), { owner: name, summary: relation },
        'character_snapshots.' + name + '.relationships[' + index + ']');
    });
  }

  for (const [sub, kind] of [['factions', 'tracking-faction'], ['world', 'tracking-world']]) {
    for (const [id, item] of trackingEntryFiles(layout, sub)) {
      push(kind, id, item.sections, item.source);
    }
  }

  const personalDir = path.join(layout.dir('tracking'), 'personal');
  if (isDir(personalDir)) {
    for (const name of fs.readdirSync(personalDir).filter((file) => file.endsWith('.json')).sort()) {
      let person;
      try {
        person = JSON.parse(fs.readFileSync(path.join(personalDir, name), 'utf8'));
      } catch {
        continue;
      }
      if (!isObject(person)) continue;
      const slug = path.basename(name, '.json');
      (Array.isArray(person.secrets) ? person.secrets : []).forEach((secret, index) => {
        push('tracking-secret', slug + '/' + numbered('S', index), secret, 'personal/' + name + '.secrets[' + index + ']');
      });
      (Array.isArray(person.relations) ? person.relations : []).forEach((relation, index) => {
        push('tracking-relation', slug + '/personal-' + numbered('R', index), relation,
          'personal/' + name + '.relations[' + index + ']');
      });
    }
  }

  const filtered = options.type === undefined ? entries : entries.filter((entry) => entry.target.kind === options.type);
  return filtered.sort((left, right) => formatTarget(left.target).localeCompare(formatTarget(right.target)));
}

// ---------------------------------------------------------------------------
// Adopt: prose, tracking and the proposal decision in one journaled step.
// ---------------------------------------------------------------------------

/** A script from the sibling story skill; both ship in the same Oh Story bundle. */
function siblingScript(skill, name) {
  const file = path.resolve(__dirname, '..', '..', skill, 'scripts', name);
  if (!isFile(file)) {
    throw new ProposalError('找不到 ' + skill + '/scripts/' + name + '：' + file + '（這些技能必須一起部署）');
  }
  return require(file);
}

function adoptJournalPath(root, id) {
  return path.join(root, '.story', 'work', 'adopt', id + '.json');
}

function readAdoptJournal(file) {
  return isFile(file) ? readJsonObject(file, 'adopt journal') : null;
}

function writeAdoptJournal(file, journal) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fsSafe.writeAtomic(file, JSON.stringify(journal, null, 2) + '\n');
}

/** Beat ids of the chapter card, or null when the book has no card yet. */
function chapterCardBeatIds(root, chapter) {
  const layout = layoutModule.resolveBookLayout(root);
  const file = path.join(layout.root, 'outline', 'chapter-' + String(chapter).padStart(3, '0') + '.json');
  if (!isFile(file)) return null;
  const document = readJsonObject(file, '章卡');
  const beats = document?.sections?.beats;
  if (!Array.isArray(beats)) return null;
  return beats.map((beat) => beat?.id).filter((id) => typeof id === 'string' && id !== '');
}

/** Prose paragraphs as the beat map counts them: blank-line separated blocks. */
function countProseParagraphs(text) {
  return String(text).replace(/\r\n/g, '\n').split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean).length;
}

/** One chapter item checked and resolved, without touching disk. */
function planAdoptable(root, item) {
  if (item.target.kind !== 'chapter') throw new ProposalError('adopt 只接受 chapter target：' + formatTarget(item.target));
  if (item.op === 'delete') throw new ProposalError('adopt 不接受刪除正文：' + formatTarget(item.target));
  if (typeof item.after !== 'string' || item.after === '') {
    throw new ProposalError('adopt 需要 after 是正文文字：' + item.item_id);
  }
  const resolved = resolveTarget(root, item.target);
  if (resolved.apply !== 'file') throw new ProposalError('adopt 只寫檔案型 target：' + formatTarget(item.target));
  return { item, resolved, target: resolved.writePath };
}

/**
 * Merge a tracking patch (from story-sim plan apply) into a transaction.
 * Same id with different content is a conflict, never a silent overwrite.
 */
function mergeTrackingPatch(transaction, patch) {
  if (patch === undefined || patch === null) return transaction;
  if (!isObject(patch)) throw new UsageError('tracking patch 必須是物件');
  const allowed = ['faction_snapshots', 'world_snapshots'];
  for (const key of Object.keys(patch)) {
    if (!allowed.includes(key)) throw new ProposalError('tracking patch 有不支援的鍵：' + key);
  }
  const next = { ...transaction };
  for (const key of allowed) {
    if (patch[key] === undefined) continue;
    if (!isObject(patch[key])) throw new ProposalError('tracking patch.' + key + ' 必須是物件');
    const merged = { ...(isObject(next[key]) ? next[key] : {}) };
    for (const [id, value] of Object.entries(patch[key])) {
      if (merged[id] !== undefined && canonical(merged[id]) !== canonical(value)) {
        throw new ProposalError('tracking patch 與交易衝突：' + key + '.' + id);
      }
      merged[id] = value;
    }
    next[key] = merged;
  }
  return next;
}

/**
 * Apply one chapter proposal and commit its tracking transaction.
 *
 * Order: validate, write prose, commit tracking, mark the proposal last. A
 * journal under .story/work/adopt/ records each finished step with its hash or
 * state revision, so an interrupted run resumes instead of repeating.
 */
function adoptProposal(book, id, { items, transaction: rawTransaction, beatMap, deviation, patch } = {}) {
  const root = requireBook(book);
  const { record, file } = findProposal(root, id);
  if (record.proposal_status === 'accepted') return record;
  if (!isObject(rawTransaction)) throw new UsageError('adopt 需要一份追蹤交易（--input）');
  const transaction = mergeTrackingPatch(rawTransaction, patch);

  const pending = record.items.filter((item) => item.item_status === 'pending');
  const chosen = Array.isArray(items)
    ? pending.filter((item) => items.includes(item.item_id))
    : pending.filter((item) => item.target.kind === 'chapter');
  if (chosen.length !== 1) throw new ProposalError('adopt 一次只接受一個 chapter item（找到 ' + chosen.length + ' 個）');
  const plan = planAdoptable(root, chosen[0]);
  const chapter = Number(plan.item.target.id);
  if (transaction.chapter !== chapter) {
    throw new ProposalError('追蹤交易章號 ' + String(transaction.chapter) + ' 與提案 ' + chapter + ' 不同');
  }

  const triggerLog = siblingScript('story-long-write', 'trigger_log.js');
  const records = triggerLog.readTriggerLog(root, chapter);
  const beatContract = beatMap === undefined && records.length === 0
    ? null
    : siblingScript('story-long-write', 'beat_contract.js');
  const preflight = beatContract === null || beatMap === undefined ? null : beatContract.preflightBeatMap({
    beatMap,
    beatIds: chapterCardBeatIds(root, chapter),
    paragraphCount: countProseParagraphs(plan.item.after),
    transaction,
    deviation,
  });
  if (preflight !== null && preflight.errors.length) {
    throw new ProposalError('beat map 未通過：' + preflight.errors.join('；'));
  }
  const triggerPreflight = beatContract === null || records.length === 0
    ? null
    : beatContract.preflightTriggerCommit({ transaction, records, deviation });
  if (triggerPreflight !== null && triggerPreflight.errors.length) {
    throw new ProposalError(triggerPreflight.errors.join('；'));
  }

  const journalFile = adoptJournalPath(root, id);
  const journal = readAdoptJournal(journalFile) ?? {
    schema_version: 1,
    kind: 'adopt-journal',
    proposal_id: id,
    chapter,
    beat_map: beatMap ?? null,
    deviation: preflight !== null ? preflight.deviation : (triggerPreflight === null ? null : triggerPreflight.deviation),
    patch: patch === undefined || patch === null ? null : {
      faction_ids: Object.keys(isObject(patch.faction_snapshots) ? patch.faction_snapshots : {}),
      world_ids: Object.keys(isObject(patch.world_snapshots) ? patch.world_snapshots : {}),
    },
    prose: null,
    tracking: null,
    status: 'running',
    updated_at: new Date().toISOString(),
  };
  if (journal.status === 'done') return record;
  if (journal.chapter !== chapter) throw new ProposalError('adopt journal 的章號與提案不同：' + journalFile);

  // 1. Prose. A journal entry with the same hash means a previous run wrote it.
  const current = isFile(plan.target) ? md5(fs.readFileSync(plan.target, 'utf8')) : null;
  const proseSha = md5(plan.item.after);
  const proseDone = isObject(journal.prose) && current === journal.prose.md5;
  if (!proseDone) {
    if (current !== plan.item.before_md5) {
      throw new ProposalError('正文已被修改，adopt 衝突：' + plan.resolved.writeRelative + '（請重新建立提案）');
    }
    journal.prose = { path: plan.resolved.writeRelative, md5: proseSha, at: new Date().toISOString() };
    writeAdoptJournal(journalFile, journal);
    const backup = current === null ? null : fsSafe.backupDir(root, BACKUP_DIR);
    if (backup !== null) fsSafe.backupTarget(backup, plan.resolved.writeRelative, plan.target);
    fsSafe.writeAtomic(plan.target, plan.item.after);
  }

  // 2. Tracking. The checkpoint revision is the evidence that it committed.
  const trackingCommit = siblingScript('story-long-write', 'tracking_commit.js');
  const state = trackingCommit.loadState(root);
  const alreadyApplied = isObject(journal.tracking) && state.state_revision >= journal.tracking.state_revision;
  const recovered = journal.tracking === null
    && Number.isInteger(transaction.expected_state_revision)
    && state.state_revision > transaction.expected_state_revision
    && state.last_committed_chapter >= chapter;
  if (!alreadyApplied && !recovered) {
    const next = trackingCommit.applyTransaction(root, transaction);
    journal.tracking = { state_revision: next.state_revision, at: new Date().toISOString() };
    writeAdoptJournal(journalFile, journal);
  } else if (recovered) {
    journal.tracking = { state_revision: state.state_revision, at: new Date().toISOString(), recovered: true };
    writeAdoptJournal(journalFile, journal);
  }

  // 3. The proposal decision is last: it records the work, it is not the work.
  const at = new Date().toISOString();
  plan.item.item_status = 'accepted';
  plan.item.accepted_at = at;
  record.proposal_status = aggregateStatus(record.items);
  const location = record.proposal_status === 'accepted' ? 'accepted' : record.proposal_status === 'rejected' ? 'rejected' : 'pending';
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, location);

  journal.status = 'done';
  journal.updated_at = at;
  writeAdoptJournal(journalFile, journal);
  return record;
}

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------

function jsonLine(payload) {
  assertSchema({ $ref: '#/$defs/Proposal.ProposalEnvelope' }, payload, 'proposal 輸出', RECORD_SCHEMA);
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

const USAGE = [
  '用法：',
  '  node proposal.js create  --book <dir> --input <提案.json>',
  '  node proposal.js list    --book <dir> [--node <node>] [--target <kind:id>] [--status <status>] [--json]',
  '  node proposal.js show    --book <dir> --id <id> [--json]',
  '  node proposal.js accept  --book <dir> --id <id> [--all | --items i1,i2 --reason <text>]',
  '  node proposal.js adopt   --book <dir> --id <id> --input <追蹤交易.json> [--beat-map <file>] [--patch <file>] [--deviation <text>] [--items i1]',
  '  node proposal.js reject  --book <dir> --id <id> --reason <text>',
  '  node proposal.js context --book <dir> [--node <node>] [--target <kind:id>] [--limit N]',
  '  node proposal.js pool    --book <dir> --target <kind:id> [--json]',
  '  node proposal.js views   --book <dir> [--type <tracking-kind>] [--json]',
  '  node proposal.js materialize --book <dir> --target <kind:id> [--apply] [--json]',
  '  node proposal.js nodes   --book <dir> [--json]',
  '  node proposal.js retry   --book <dir> --node <node> --reason <text> [--json]',
].join('\n');

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const command = options.positional[0];
  if (!command) {
    process.stderr.write(USAGE + '\n');
    return 2;
  }
  try {
    if (command === 'create') {
      const input = fsSafe.readJsonFile(path.resolve(requiredOption(options, 'input')), '提案輸入', { ErrorClass: ProposalError });
      const record = createProposal(requiredOption(options, 'book'), input);
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write(record.id + '\n');
      return 0;
    }
    if (command === 'list') {
      const records = listProposals(requiredOption(options, 'book'), {
        node: options.values.node,
        target: options.values.target,
        proposal_status: options.values.status,
      });
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, proposals: records });
      } else if (!records.length) {
        process.stdout.write('（沒有提案）\n');
      } else {
        for (const record of records) {
          process.stdout.write(record.id + '  ' + record.node + '  ' + record.proposal_status + '  '
            + record.items.map((item) => formatTarget(item.target)).join(',') + '\n');
        }
      }
      return 0;
    }
    if (command === 'show') {
      const record = showProposal(requiredOption(options, 'book'), requiredOption(options, 'id'));
      jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      return 0;
    }
    if (command === 'accept') {
      const items = typeof options.values.items === 'string'
        ? options.values.items.split(',').map((item) => item.trim()).filter(Boolean)
        : undefined;
      const record = acceptProposal(requiredOption(options, 'book'), requiredOption(options, 'id'), {
        all: options.values.all === true,
        items,
        reason: options.values.reason,
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write('已決定：' + record.id + '（' + record.proposal_status + '）\n');
      return 0;
    }
    if (command === 'adopt') {
      const items = typeof options.values.items === 'string'
        ? options.values.items.split(',').map((item) => item.trim()).filter(Boolean)
        : undefined;
      const transaction = fsSafe.readJsonFile(path.resolve(requiredOption(options, 'input')), '追蹤交易', { ErrorClass: ProposalError });
      const beatMap = options.values['beat-map'] === undefined
        ? undefined
        : fsSafe.readJsonFile(path.resolve(options.values['beat-map']), 'beat map', { ErrorClass: ProposalError });
      const patch = options.values.patch === undefined
        ? undefined
        : fsSafe.readJsonFile(path.resolve(options.values.patch), 'tracking patch', { ErrorClass: ProposalError });
      const record = adoptProposal(requiredOption(options, 'book'), requiredOption(options, 'id'), {
        items,
        transaction,
        beatMap,
        deviation: options.values.deviation,
        patch,
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write('已採用：' + record.id + '（' + record.proposal_status + '）\n');
      return 0;
    }
    if (command === 'reject') {
      const record = rejectProposal(requiredOption(options, 'book'), requiredOption(options, 'id'), {
        reason: requiredOption(options, 'reason'),
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write('已否決：' + record.id + '\n');
      return 0;
    }
    if (command === 'context') {
      const text = contextFor(requiredOption(options, 'book'), {
        node: options.values.node,
        target: options.values.target,
        limit: options.values.limit === undefined ? undefined : Number(options.values.limit),
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, context: text });
      else process.stdout.write(text);
      return 0;
    }
    if (command === 'pool') {
      const pool = poolFor(requiredOption(options, 'book'), parseTarget(requiredOption(options, 'target')));
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, pool });
      } else if (Object.keys(pool.sections).length === 0) {
        process.stdout.write('（沒有候選）\n');
      } else {
        for (const [name, section] of Object.entries(pool.sections)) {
          process.stdout.write((name || '（整份文件）') + '  accepted=' + section.accepted_pool.length + '  candidates=' + section.candidates.length + '\n');
        }
      }
      return 0;
    }
    if (command === 'materialize') {
      const result = materialize(requiredOption(options, 'book'), parseTarget(requiredOption(options, 'target')), {
        apply: options.values.apply === true,
      });
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, materialized: result });
      } else {
        process.stdout.write((result.changed ? '將寫入：' : '無變更：') + result.path
          + '（' + Object.keys(result.document.sections).length + ' 個段落）\n');
      }
      return 0;
    }
    if (command === 'views') {
      const views = trackingViews(requiredOption(options, 'book'), { type: options.values.type });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, views });
      else if (!views.length) process.stdout.write('（沒有追蹤視圖）\n');
      else for (const entry of views) process.stdout.write(formatTarget(entry.target) + '  ' + entry.source + '\n');
      return 0;
    }
    if (command === 'nodes') {
      const decisions = nodeDecisions(requiredOption(options, 'book'));
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, nodes: decisions });
      } else if (!decisions.length) {
        process.stdout.write('（沒有節點決策）\n');
      } else {
        for (const entry of decisions) {
          process.stdout.write(entry.node + '  #' + entry.attempt + '  ' + entry.proposal_status + '  ' + entry.proposal_id + '\n');
        }
      }
      return 0;
    }
    if (command === 'retry') {
      const brief = retryBrief(requiredOption(options, 'book'), {
        node: requiredOption(options, 'node'),
        reason: requiredOption(options, 'reason'),
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, retry: brief });
      else process.stdout.write(formatRetryBrief(brief));
      return 0;
    }
    process.stderr.write('未知指令：' + command + '\n' + USAGE + '\n');
    return 2;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return error instanceof UsageError ? 2 : 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  BACKUP_DIR,
  NODES,
  OPS,
  PROPOSALS_DIR,
  PROPOSAL_SCHEMA,
  ProposalError,
  SCHEMA_VERSION,
  TARGETS,
  TARGET_KINDS,
  KIND_SECTIONS,
  KIND_SCHEMA_FILES,
  KIND_SCHEMAS,
  UsageError,
  acceptProposal,
  adoptProposal,
  contextFor,
  createProposal,
  documentKind,
  findProposal,
  formatRetryBrief,
  formatTarget,
  listProposals,
  main,
  materialize,
  mergeTrackingPatch,
  nodeDecisions,
  parseTarget,
  poolFor,
  rejectProposal,
  resolveTarget,
  retryBrief,
  sectionsFor,
  showProposal,
  trackingViews,
};
