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

function assertSchema(schema, value, label, root = schema) {
  try {
    jsonSchema.assertValid(schema, value, label, root);
  } catch (error) {
    throw new ProposalError(error.message);
  }
}

class ProposalError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProposalError';
  }
}

class UsageError extends ProposalError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isDir(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

function pad(value, width) {
  return String(value).padStart(width, '0');
}

function chapterPath(layout, number) {
  const dir = layout.dir('chapters');
  let names = [];
  try {
    names = fs.readdirSync(dir).sort((left, right) => left.localeCompare(right));
  } catch {
    names = [];
  }
  const pattern = /^(?:第)?(\d{1,5})(?:章|[_\-. ]|$)/;
  const hits = names.filter((name) => name.endsWith('.md') && Number(pattern.exec(name)?.[1]) === number);
  const chHits = names.filter((name) => name === 'ch-' + pad(number, 4) + '.md');
  const all = [...new Set([...hits, ...chHits])];
  if (all.length > 1) throw new ProposalError('章節檔重複，先收斂成一個：第' + number + '章（' + all.join('、') + '）');
  return all.length === 1 ? path.join(dir, all[0]) : path.join(dir, '第' + pad(number, 3) + '章.md');
}

/**
 * One entry per target kind. `singleton` targets have no id; `numeric` ids are
 * canonicalised to their integer form; `tracking` targets are owned by
 * tracking_commit.js and can never be written here; `apply: "external"` means
 * the proposal is a decision only and the owning flow performs the action.
 */
const TARGETS = {
  book: { singleton: true, apply: 'external' },
  'book.config': { singleton: true, path: (layout) => path.join(layout.root, '.story', 'config.json') },
  'rules.project': { singleton: true, apply: 'external' },
  premise: {
    singleton: true,
    path: (layout) => layout.path('premise'),
    document: (layout) => path.join(layout.root, 'settings', 'premise.json'),
  },
  synopsis: {
    singleton: true,
    path: (layout) => layout.path('synopsis'),
    document: (layout) => path.join(layout.root, 'settings', 'synopsis.json'),
  },
  style: {
    singleton: true,
    path: (layout) => layout.path('style'),
    document: (layout) => path.join(layout.root, 'settings', 'style.json'),
  },
  relationships: {
    singleton: true,
    path: (layout) => layout.path('relationships'),
    document: (layout) => path.join(layout.root, 'settings', 'relationships.json'),
  },
  character: {
    path: (layout, id) => path.join(layout.dir('settings.characters'), id + '.md'),
    document: (layout, id) => path.join(layout.root, 'settings', 'characters', id + '.json'),
  },
  faction: {
    path: (layout, id) => path.join(layout.dir('settings.factions'), id + '.md'),
    document: (layout, id) => path.join(layout.root, 'settings', 'factions', id + '.json'),
  },
  world: {
    path: (layout, id) => path.join(layout.dir('settings.world'), id + '.md'),
    document: (layout, id) => path.join(layout.root, 'settings', 'world', id + '.json'),
  },
  'visual-assets': {
    singleton: true,
    path: (layout) => layout.path('visualAssets'),
    document: (layout) => path.join(layout.root, 'settings', 'visual-assets.json'),
  },
  'visual-prompts': {
    singleton: true,
    path: (layout) => layout.path('visualPrompts'),
    document: (layout) => path.join(layout.root, 'settings', 'visual-prompts.json'),
  },
  'outline.book': {
    singleton: true,
    path: (layout) => layout.path('outline'),
    document: (layout) => path.join(layout.root, 'outline', 'outline.json'),
  },
  'outline.volume': {
    numeric: true,
    path: (layout, id) => layout.path('volume', Number(id)),
    document: (layout, id) => path.join(layout.root, 'outline', 'volume-' + pad(Number(id), 2) + '.json'),
  },
  'outline.event': {
    path(layout, id) {
      const [volume] = id.split('/');
      return layout.path('volume', Number(volume));
    },
  },
  'outline.chapter': {
    numeric: true,
    path: (layout, id) => layout.path('chapterOutline', Number(id)),
    document: (layout, id) => path.join(layout.root, 'outline', 'chapter-' + pad(Number(id), 3) + '.json'),
  },
  'outline.storyboard': {
    numeric: true,
    path: (layout, id) => layout.path('storyboard', Number(id)),
    document: (layout, id) => path.join(layout.root, 'outline', 'storyboard-' + pad(Number(id), 3) + '.json'),
  },
  chapter: { numeric: true, path: (layout, id) => chapterPath(layout, Number(id)) },
  'tracking.state': { singleton: true, tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking.context': { singleton: true, tracking: true, path: (layout) => layout.path('context') },
  'tracking.foreshadow': { singleton: true, tracking: true, path: (layout) => layout.path('foreshadow') },
  'tracking.timeline': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.timeline'), id + '.md') },
  'tracking.character': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking.characters'), id + '.md') },
  'tracking.personal': { tracking: true, path: (layout, id) => path.join(layout.dir('tracking'), 'personal', id + '.json') },
  'tracking.record': { numeric: true, tracking: true, path: (layout, id) => layout.path('record', Number(id)) },
  illustration: { apply: 'external' },
  cover: { singleton: true, apply: 'external' },
  'export.epub': { singleton: true, apply: 'external' },
};

const TARGET_KINDS = Object.keys(TARGETS);

const OPS = ['create', 'replace', 'append', 'delete'];
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Flow nodes and the target kinds each node may propose. */
const NODES = {
  'opening.book-create': ['book', 'rules.project'],
  'opening.core': ['synopsis'],
  'opening.book-outline': ['outline.book'],
  'opening.volume-outline': ['outline.volume'],
  'opening.chapter-outlines': ['outline.chapter'],
  'opening.settings': ['character', 'faction', 'world'],
  'opening.rules': ['rules.project'],
  'volume.chapter-outlines': ['outline.chapter'],
  'volume.chapter.write': ['chapter'],
  'volume.chapter.deslop': ['chapter'],
  'volume.chapter.review': ['chapter'],
  'volume.chapter.revise': ['chapter'],
  'volume.chapter.adopt': ['chapter'],
  'volume.autopilot': ['chapter'],
  'volume.checkup': ['outline.volume', 'tracking.state'],
  'volume.settings-backfill': ['character', 'faction', 'world', 'tracking.character', 'tracking.state'],
  'volume.next': ['outline.volume'],
  'closing.checkup': ['outline.volume', 'tracking.state'],
  'closing.settings-final': ['character', 'faction', 'world', 'tracking.character', 'tracking.state'],
  'closing.illustrate': ['illustration'],
  'closing.export': ['export.epub'],
  'closing.cover': ['cover'],
};

const STATUSES = ['pending', 'accepted', 'rejected'];

/** Section ids per document kind, taken from the upstream document templates. */
const KIND_SECTIONS = {
  character: ['one_line', 'exterior', 'interior', 'voice', 'relations', 'arc', 'notes'],
  faction: ['one_line', 'profile', 'goals', 'rules', 'attitude', 'notes'],
  world: ['one_line', 'rules', 'costs', 'reader_reveal', 'plot_relation', 'notes'],
};

/** Parse "kind:id" (or "kind" for a singleton) into a logical target. */
function parseTarget(text) {
  if (typeof text !== 'string' || !text.trim()) throw new ProposalError('target 不能是空字串');
  const trimmed = text.trim();
  const colon = trimmed.indexOf(':');
  const kind = colon < 0 ? trimmed : trimmed.slice(0, colon);
  let id = colon < 0 ? null : trimmed.slice(colon + 1);
  const entry = TARGETS[kind];
  if (!entry) throw new ProposalError('未知的 target kind：' + kind + '（可用：' + TARGET_KINDS.join('、') + '）');
  if (entry.singleton) {
    if (id !== null) throw new ProposalError('target ' + kind + ' 不接受 id');
    return { kind, id: null };
  }
  if (id === null || id === '') throw new ProposalError('target ' + kind + ' 缺少 id');
  if (id.includes('\0') || id.includes('\\') || id.split('/').includes('..')) {
    throw new ProposalError('target id 含非法路徑：' + id);
  }
  if (kind !== 'outline.event' && kind !== 'illustration' && id.includes('/')) {
    throw new ProposalError('target id 不可含 /：' + kind + ':' + id);
  }
  if (kind === 'outline.event' && !/^\d+\/[^/]+$/.test(id)) {
    throw new ProposalError('outline.event 的 id 必須是 <卷號>/<slot 或 eventId>：' + id);
  }
  if (entry.numeric) {
    const number = Number(id);
    if (!Number.isInteger(number) || number < 1 || String(number) !== id.replace(/^0+(?=\d)/, '')) {
      throw new ProposalError('target ' + kind + ' 的 id 必須是正整數：' + id);
    }
    id = String(number);
  }
  return { kind, id };
}

function formatTarget(target) {
  return target.id === null || target.id === undefined ? target.kind : target.kind + ':' + target.id;
}

/** Resolve a logical target to its book-relative path through layout.js. */
function resolveTarget(book, target) {
  const root = path.resolve(book);
  if (!isDir(root)) throw new ProposalError('書目錄不存在：' + root);
  const entry = TARGETS[target.kind];
  if (!entry) throw new ProposalError('未知的 target kind：' + target.kind);
  const layout = layoutModule.resolveBookLayout(root);
  const targetPath = entry.path ? entry.path(layout, target.id) : null;
  const relative = targetPath === null ? null : layout.rel(targetPath);
  const documentPath = entry.document ? entry.document(layout, target.id) : null;
  return {
    target: { kind: target.kind, id: target.id },
    path: targetPath,
    relative,
    documentPath,
    documentRelative: documentPath === null ? null : layout.rel(documentPath),
    tracking: Boolean(entry.tracking),
    apply: entry.tracking ? 'tracking' : entry.apply || 'file',
  };
}

// ---------------------------------------------------------------------------
// Ledger storage.
// ---------------------------------------------------------------------------

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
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
  for (const field of ['id', 'node', 'status']) {
    if (typeof record[field] !== 'string') throw new ProposalError('提案缺少字串欄位 ' + field + '：' + file);
  }
  if (!Array.isArray(record.items)) throw new ProposalError('提案缺少 items：' + file);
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
    if (filter.status !== undefined && record.status !== filter.status) return false;
    if (filter.node !== undefined && record.node !== filter.node) return false;
    if (filter.target !== undefined) {
      const wanted = formatTarget(parseTarget(filter.target));
      if (!record.items.some((item) => formatTarget(item.target) === wanted)) return false;
    }
    return true;
  });
}

/** Every rejected item, from fully rejected proposals and partial ones. */
function rejectedMemory(book) {
  const entries = [];
  for (const status of ['pending', 'rejected']) {
    for (const file of listProposalFiles(book, status)) {
      const record = readProposalFile(file);
      for (const item of record.items) {
        if (item.status === 'rejected') entries.push({ record, item });
      }
    }
  }
  return entries;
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
    const sections = KIND_SECTIONS[target.kind];
    if (raw.section !== undefined && raw.section !== null) {
      if (!sections) throw new ProposalError('target ' + formatTarget(target) + ' 沒有宣告 section');
      if (!sections.includes(raw.section)) {
        throw new ProposalError('未知的 section：' + raw.section + '（可用：' + sections.join('、') + '）');
      }
    }
    if (!OPS.includes(raw.op)) throw new ProposalError('未知的 op：' + raw.op);
    if (typeof raw.after !== 'string') throw new ProposalError('item ' + itemId + ' 缺少 after 字串');
    if (raw.role !== undefined && !['change', 'finding'].includes(raw.role)) {
      throw new ProposalError('未知的 role：' + raw.role);
    }
    const resolved = resolveTarget(root, target);
    if (raw.after && resolved.path !== null && resolved.path.toLowerCase().endsWith('.json') && raw.op !== 'delete') {
      try {
        JSON.parse(raw.after);
      } catch (error) {
        throw new ProposalError('item ' + itemId + ' 的 after 不是合法 JSON：' + error.message);
      }
    }
    const before = resolved.path !== null && fs.existsSync(resolved.path)
      ? sha256(fs.readFileSync(resolved.path, 'utf8'))
      : null;
    const afterSha = sha256(raw.after);
    const duplicate = rejected.find(({ item }) => formatTarget(item.target) === formatTarget(target)
      && item.after_sha256 === afterSha);
    if (duplicate) {
      throw new ProposalError('已否決的提案不要重提：' + formatTarget(target)
        + '（' + duplicate.record.id + '：' + (duplicate.item.rejection?.reason || '') + '）');
    }
    seen.add(itemId);
    return {
      item_id: itemId,
      target,
      section: raw.section === undefined ? null : raw.section,
      op: raw.op,
      role: raw.role || 'change',
      parent_item_id: raw.parent_item_id === undefined ? null : raw.parent_item_id,
      path_hint: resolved.relative,
      before_sha256: before,
      after: raw.after,
      after_sha256: afterSha,
      status: 'pending',
      rejection: null,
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
    status: 'pending',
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
    if (item.status !== 'pending') continue;
    item.status = 'rejected';
    item.rejection = { reason, at };
  }
  const anyPending = record.items.some((item) => item.status === 'pending');
  const anyAccepted = record.items.some((item) => item.status === 'accepted');
  record.status = anyPending || anyAccepted ? 'partial' : 'rejected';
  if (record.status === 'rejected') record.rejection = { reason, at };
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, record.status === 'rejected' ? 'rejected' : 'pending');
  return record;
}

/** A compact prompt block of rejected items, filtered by target or node. */
function contextFor(book, options = {}) {
  const root = requireBook(book);
  const target = options.target === undefined ? null : formatTarget(parseTarget(options.target));
  const node = options.node;
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 20;
  const entries = [];
  for (const status of ['pending', 'rejected']) {
    for (const file of listProposalFiles(root, status)) {
      const record = readProposalFile(file);
      for (const item of record.items) {
        if (item.status !== 'rejected') continue;
        if (target !== null && formatTarget(item.target) !== target) continue;
        if (node !== undefined && record.node !== node) continue;
        entries.push({ record, item, at: item.rejection?.at || record.created_at });
      }
    }
  }
  entries.sort((left, right) => right.at.localeCompare(left.at) || left.record.id.localeCompare(right.record.id));
  const lines = ['## 已否決提案（不要重提）'];
  if (entries.length === 0) lines.push('（無）');
  for (const { record, item } of entries.slice(0, limit)) {
    const excerpt = String(item.after).split('\n')[0].trim().slice(0, 80);
    lines.push('- [' + formatTarget(item.target) + '｜' + record.id + '] '
      + (item.rejection?.reason || '') + '：' + excerpt);
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Accept.
// ---------------------------------------------------------------------------

function normalizedContent(target, op, after, exists) {
  if (op === 'delete') return '';
  if (op === 'append' && exists) return fs.readFileSync(target, 'utf8') + after;
  if (target.toLowerCase().endsWith('.json')) return JSON.stringify(JSON.parse(after), null, 2) + '\n';
  return after;
}

function aggregateStatus(items) {
  const statuses = new Set(items.map((item) => item.status));
  if (statuses.has('pending')) return statuses.has('accepted') ? 'partial' : 'pending';
  if (statuses.size === 1) return statuses.has('accepted') ? 'accepted' : 'rejected';
  return 'partial';
}

function acceptProposal(book, id, options = {}) {
  const root = requireBook(book);
  const { record, file } = findProposal(root, id);
  if (record.status === 'accepted') throw new ProposalError('提案已接受：' + id);
  const all = options.all === true;
  const selected = Array.isArray(options.items) ? options.items : null;
  if (all ? selected !== null : selected === null) throw new UsageError('accept 需要 --all 或 --items 其中一個');
  const pending = record.items.filter((item) => item.status === 'pending');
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
    const target = resolved.path;
    const exists = fs.existsSync(target);
    if (exists && !isFile(target)) throw new ProposalError('目標不是檔案：' + resolved.relative);
    const current = exists ? sha256(fs.readFileSync(target, 'utf8')) : null;
    if (current !== item.before_sha256) {
      throw new ProposalError('目標已被修改，提案衝突：' + resolved.relative + '（請重新建立提案）');
    }
    return { item, external: false, resolved, target, exists };
  });

  const at = new Date().toISOString();
  const backup = plans.some((plan) => !plan.external && plan.exists) ? fsSafe.backupDir(root, BACKUP_DIR) : null;
  for (const plan of plans) {
    if (plan.external) {
      plan.item.status = 'accepted';
      plan.item.accepted_at = at;
      continue;
    }
    const { item, resolved, target, exists } = plan;
    if (exists) fsSafe.backupTarget(backup, resolved.relative, target);
    if (item.op === 'delete') {
      if (exists) fs.unlinkSync(target);
    } else {
      fsSafe.writeAtomic(target, normalizedContent(target, item.op, item.after, exists));
    }
    item.status = 'accepted';
    item.accepted_at = at;
  }
  for (const item of rest) {
    item.status = 'rejected';
    item.rejection = { reason, at };
  }

  record.status = aggregateStatus(record.items);
  const location = record.status === 'accepted' ? 'accepted' : record.status === 'rejected' ? 'rejected' : 'pending';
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
      status: record.status,
      proposal_id: record.id,
      targets: [...new Set(record.items.map((item) => formatTarget(item.target)))],
    }));
}

// ---------------------------------------------------------------------------
// Section pool.
// ---------------------------------------------------------------------------

/** Per-section candidates and the accepted pool for one target. */
function poolFor(book, target) {
  const root = requireBook(book);
  const wanted = formatTarget(target);
  const records = [];
  for (const status of STATUSES) {
    for (const file of listProposalFiles(root, status)) records.push(readProposalFile(file));
  }
  records.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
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
        status: item.status,
        reason: item.rejection?.reason ?? null,
        at: item.accepted_at || item.rejection?.at || record.created_at,
      };
      sections[key].candidates.push(candidate);
      if (item.status === 'accepted') sections[key].accepted_pool.push(candidate);
    }
  }
  for (const section of Object.values(sections)) {
    section.current = section.accepted_pool.at(-1)?.value ?? null;
  }
  return { target: { kind: target.kind, id: target.id }, sections };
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
  const document = { schemaVersion: 1, kind: target.kind, id: target.id };
  const whole = pool.sections['']?.current;
  if (whole !== null && whole !== undefined) document.body = whole;
  document.sections = {};
  for (const [name, section] of Object.entries(pool.sections)) {
    if (name !== '' && section.current !== null) document.sections[name] = section.current;
  }
  assertSchema(DOCUMENT_SCHEMA, document, '文件');
  const text = JSON.stringify(document, null, 2) + '\n';
  const before = isFile(resolved.documentPath) ? fs.readFileSync(resolved.documentPath, 'utf8') : null;
  if (options.apply === true) fsSafe.writeAtomic(resolved.documentPath, text);
  return { path: resolved.documentRelative, changed: before !== text, document };
}

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { json: false, help: false, positional: [], values: {} };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) {
      options.positional.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === 'json') {
      options.json = true;
      continue;
    }
    if (name === 'help') {
      options.help = true;
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      options.values[name] = next;
      index += 1;
    } else {
      options.values[name] = true;
    }
  }
  return options;
}

function requiredOption(options, name) {
  const value = options.values[name];
  if (typeof value !== 'string') throw new UsageError('缺少 --' + name);
  return value;
}

function jsonLine(payload) {
  assertSchema({ $ref: '#/$defs/envelope' }, payload, 'proposal 輸出', RECORD_SCHEMA);
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

const USAGE = [
  '用法：',
  '  node proposal.js create  --book <dir> --input <提案.json>',
  '  node proposal.js list    --book <dir> [--node <node>] [--target <kind:id>] [--status <status>] [--json]',
  '  node proposal.js show    --book <dir> --id <id> [--json]',
  '  node proposal.js accept  --book <dir> --id <id> [--all | --items i1,i2 --reason <text>]',
  '  node proposal.js reject  --book <dir> --id <id> --reason <text>',
  '  node proposal.js context --book <dir> [--node <node>] [--target <kind:id>] [--limit N]',
  '  node proposal.js pool    --book <dir> --target <kind:id> [--json]',
  '  node proposal.js materialize --book <dir> --target <kind:id> [--apply] [--json]',
  '  node proposal.js nodes   --book <dir> [--json]',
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
        status: options.values.status,
      });
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, proposals: records });
      } else if (!records.length) {
        process.stdout.write('（沒有提案）\n');
      } else {
        for (const record of records) {
          process.stdout.write(record.id + '  ' + record.node + '  ' + record.status + '  '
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
      else process.stdout.write('已決定：' + record.id + '（' + record.status + '）\n');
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
    if (command === 'nodes') {
      const decisions = nodeDecisions(requiredOption(options, 'book'));
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, nodes: decisions });
      } else if (!decisions.length) {
        process.stdout.write('（沒有節點決策）\n');
      } else {
        for (const entry of decisions) {
          process.stdout.write(entry.node + '  #' + entry.attempt + '  ' + entry.status + '  ' + entry.proposal_id + '\n');
        }
      }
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
  UsageError,
  acceptProposal,
  contextFor,
  createProposal,
  findProposal,
  formatTarget,
  listProposals,
  main,
  materialize,
  nodeDecisions,
  parseTarget,
  poolFor,
  rejectProposal,
  resolveTarget,
  showProposal,
};
