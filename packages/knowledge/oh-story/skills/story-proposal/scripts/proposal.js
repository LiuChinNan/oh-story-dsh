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
const CORE_SCHEMA = loadSchema('core.schema.json');
const TRACKING_SCHEMA = loadSchema('tracking.schema.json');
const SCHEMA_REFS = { 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/tracking/v1': TRACKING_SCHEMA };

function assertSchema(schema, value, label, root = schema) {
  try {
    jsonSchema.assertValid(schema, value, label, root, SCHEMA_REFS);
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
  'prose-style': {
    singleton: true,
    path: (layout) => layout.path('style'),
    document: (layout) => path.join(layout.root, 'settings', 'style.json'),
  },
  'relationship-map': {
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
  'visual-setting': {
    singleton: true,
    path: (layout) => layout.path('visualAssets'),
    document: (layout) => path.join(layout.root, 'settings', 'visual-assets.json'),
  },
  'image-prompt-set': {
    singleton: true,
    path: (layout) => layout.path('visualPrompts'),
    document: (layout) => path.join(layout.root, 'settings', 'visual-prompts.json'),
  },
  'book-outline': {
    singleton: true,
    path: (layout) => layout.path('outline'),
    document: (layout) => path.join(layout.root, 'outline', 'outline.json'),
  },
  'volume-outline': {
    numeric: true,
    path: (layout, id) => layout.path('volume', Number(id)),
    document: (layout, id) => path.join(layout.root, 'outline', 'volume-' + pad(Number(id), 2) + '.json'),
  },
  'plot-event': {
    path(layout, id) {
      const [volume] = id.split('/');
      return layout.path('volume', Number(volume));
    },
  },
  'chapter-card': {
    numeric: true,
    path: (layout, id) => layout.path('chapterOutline', Number(id)),
    document: (layout, id) => path.join(layout.root, 'outline', 'chapter-' + pad(Number(id), 3) + '.json'),
  },
  'scene-plan': {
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
  'tracking-event': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-knowledge': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-secret': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-promise': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-relation': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-character-state': { tracking: true, path: (layout) => layout.path('trackingState') },
  'tracking-open-thread': { tracking: true, path: (layout) => layout.path('trackingState') },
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
  'volume.settings-backfill': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread'],
  'volume.next': ['volume-outline'],
  'closing.checkup': ['volume-outline', 'tracking.state'],
  'closing.settings-final': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread'],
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
  } else if (ref.startsWith('oh-story/core/v1#/')) {
    node = CORE_SCHEMA;
    pointer = ref.slice('oh-story/core/v1#/'.length);
  } else {
    return undefined;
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

const SLASH_KINDS = new Set(['plot-event', 'illustration', 'tracking-knowledge', 'tracking-relation']);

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
  if (!SLASH_KINDS.has(kind) && id.includes('/')) {
    throw new ProposalError('target id 不可含 /：' + kind + ':' + id);
  }
  if (kind === 'plot-event' && !/^\d+\/[^/]+$/.test(id)) {
    throw new ProposalError('plot-event 的 id 必須是 <卷號>/<slot 或 eventId>：' + id);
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
  const writePath = documentPath ?? targetPath;
  return {
    target: { kind: target.kind, id: target.id },
    path: targetPath,
    relative,
    documentPath,
    documentRelative: documentPath === null ? null : layout.rel(documentPath),
    writePath,
    writeRelative: writePath === null ? null : layout.rel(writePath),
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

/** Key-sorted JSON so equal values always hash the same. */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort()
      .map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

/** A string hashes as its own text; any other JSON value hashes canonically. */
function contentHash(value) {
  return sha256(typeof value === 'string' ? value : canonical(value));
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
// Similarity.
// ---------------------------------------------------------------------------

/**
 * Approximate-duplicate guard. The exact fingerprint catches byte-identical
 * re-proposals; a reworded version of a rejected idea needs a fuzzy check or
 * it slips back in. Tokens keep CJK characters separate and Latin words whole,
 * and overlapping token shingles make the comparison order-sensitive.
 */
const SIMILARITY_THRESHOLD = 0.8;
const SHINGLE_SIZE = 3;

function tokensOf(value) {
  const text = typeof value === 'string' ? value : canonical(value);
  return text.toLowerCase().match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? [];
}

function shinglesOf(value) {
  const tokens = tokensOf(value);
  if (tokens.length === 0) return new Set();
  if (tokens.length <= SHINGLE_SIZE) return new Set([tokens.join(' ')]);
  const shingles = new Set();
  for (let index = 0; index + SHINGLE_SIZE <= tokens.length; index += 1) {
    shingles.add(tokens.slice(index, index + SHINGLE_SIZE).join(' '));
  }
  return shingles;
}

function jaccard(left, right) {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const shingle of left) if (right.has(shingle)) shared += 1;
  return shared / (left.size + right.size - shared);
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
    if (raw.role !== undefined && !['change', 'finding'].includes(raw.role)) {
      throw new ProposalError('未知的 role：' + raw.role);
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
      ? sha256(fs.readFileSync(resolved.writePath, 'utf8'))
      : null;
    const afterSha = contentHash(raw.after);
    const duplicate = rejected.find(({ item }) => formatTarget(item.target) === formatTarget(target)
      && item.after_sha256 === afterSha);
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
      role: raw.role || 'change',
      parent_item_id: raw.parent_item_id === undefined ? null : raw.parent_item_id,
      path_hint: resolved.writeRelative,
      before_sha256: before,
      after: raw.after,
      after_sha256: afterSha,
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
    document = { schema_version: 1, kind: documentKind(item.target.kind), id: item.target.id };
  }
  if (!isObject(document)) throw new ProposalError('文件必須是 JSON 物件：' + resolved.documentRelative);
  if (item.section === null) {
    document.body = item.after;
  } else {
    if (!isObject(document.sections)) document.sections = {};
    document.sections[item.section] = item.after;
  }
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
    const current = exists ? sha256(fs.readFileSync(target, 'utf8')) : null;
    if (current !== item.before_sha256) {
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
  const document = { schema_version: 1, kind, id: target.id };
  const whole = pool.sections['']?.current;
  if (whole !== null && whole !== undefined) document.body = whole;
  document.sections = {};
  for (const [name, section] of Object.entries(pool.sections)) {
    if (name !== '' && section.current !== null) document.sections[name] = section.current;
  }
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

/**
 * Project the tracking ledger into the tracking-* address layer. Read-only:
 * the ledger stays the single structured authority.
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

  const events = Array.isArray(ledger.timeline_events) ? ledger.timeline_events
    : Array.isArray(ledger.timeline) ? ledger.timeline : [];
  events.forEach((event, index) => {
    if (!isObject(event)) return;
    const id = typeof event.id === 'string' && event.id ? event.id : numbered('E', index);
    push('tracking-event', id, event, 'timeline_events[' + index + ']');
  });

  const promises = Array.isArray(ledger.foreshadow) ? ledger.foreshadow : [];
  promises.forEach((promise, index) => {
    if (!isObject(promise)) return;
    const id = typeof promise.id === 'string' && promise.id ? promise.id : numbered('F', index);
    push('tracking-promise', id, promise, 'foreshadow[' + index + ']');
  });

  const snapshots = isObject(ledger.character_snapshots) ? ledger.character_snapshots
    : isObject(ledger.characters) ? ledger.characters : {};
  for (const [name, snapshot] of Object.entries(snapshots)) {
    if (!isObject(snapshot)) continue;
    push('tracking-character-state', name, snapshot, 'character_snapshots.' + name);
    (Array.isArray(snapshot.knowledge) ? snapshot.knowledge : []).forEach((fact, index) => {
      push('tracking-knowledge', name + '/' + numbered('K', index), { character_id: name, fact },
        'character_snapshots.' + name + '.knowledge[' + index + ']');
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
  assertSchema({ $ref: '#/$defs/Envelope' }, payload, 'proposal 輸出', RECORD_SCHEMA);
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
  contextFor,
  createProposal,
  documentKind,
  findProposal,
  formatRetryBrief,
  formatTarget,
  listProposals,
  main,
  materialize,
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
