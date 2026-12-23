#!/usr/bin/env node
'use strict';
/**
 * reverse-settings.js - reverse-extract settings from finished chapters.
 *
 * plan    scans the named chapters and lists what can be reverse-extracted:
 *         known characters, new bracketed terms and tracking facts already in
 *         the ledger. It never writes anything.
 * ingest  takes an AI-produced JSON of proposed settings and stores DRAFTS only
 *         under {book}/.story/work/reverse/<run>/drafts.json. It never touches
 *         settings/ or tracking/. Each entry also becomes a Review candidate in
 *         that entry's logical settings target's ledger
 *         (.story/reviews/<kind>/<id>.json, review-ledger.js): the candidate id
 *         is `<run>-<kind>-<entry index>`, its target is the logical subject
 *         and its content is { target, value, evidence } from the draft.
 * apply   merges a draft run into the real JSON settings files, after backing
 *         every changed file up under
 *         {book}/.story/work/reverse-backup/<timestamp>/<same relative path>.
 *         Every entry must pass its Review ledger first, the same merge rule as
 *         tracking apply: accepted or still-undecided candidates project, a
 *         rejected one is refused, and a draft whose content differs from the
 *         ledger entry (a hand-edited drafts file) is refused too. Any refusal
 *         means nothing at all is written.
 *         Merge is by key/id: new keys are added, equal values are left alone,
 *         and a key whose existing value differs is a conflict that is refused
 *         unless --force. No existing key is ever deleted.
 * status  reports pending drafts, applied runs, conflicts and review refusals.
 *
 * The logical target of a draft path comes from story-proposal's own target
 * registry (targets.js `document` paths, reached by sibling path like
 * project_layers.js): singleton documents map to their kind (premise, synopsis,
 * prose-style, relationship-map, visual-setting, image-prompt-set) and files
 * under settings/characters|factions|world map to character:<id>, faction:<id>,
 * world:<id>. The ledger identity is the settings document's own `id` field
 * when it has one, else the file stem, else "main" for a singleton. A path the
 * registry has no document for (e.g. tracking/reverse-facts.json) has no
 * logical target and is refused by apply.
 *
 * Draft entry shape: { target, kind, value, evidence }
 *   - target   book-relative .json path under settings/ or tracking/
 *              (tracking/_tracking-state.json is refused: it is the ledger)
 *   - kind     character | faction | term | tracking | world | setting
 *   - value    JSON object merged key by key into the target document
 *   - evidence string or array of strings pointing back at the chapters
 *
 * A target document must be a JSON object. Nested objects merge recursively;
 * arrays and scalars are atomic values. Existing keys are never removed.
 *
 * CLI:
 *   node reverse-settings.js plan   --book <dir> [--chapters <range>] [--json]
 *   node reverse-settings.js ingest --book <dir> --from <file> [--json]
 *   node reverse-settings.js apply  --book <dir> [--run <id>] [--force]
 *   node reverse-settings.js status --book <dir> [--json]
 *
 * --chapters accepts 3, 1-5, 1-, -5 and comma-separated combinations.
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const layoutCore = require('./layout.js');
const reviewLedger = require('./review-ledger.js');

const REVERSE_DIR = path.join('.story', 'work', 'reverse');
const BACKUP_DIR = path.join('.story', 'work', 'reverse-backup');
const DRAFTS_FILE = 'drafts.json';
const APPLIED_FILE = 'applied.json';
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const KINDS = new Set(['character', 'faction', 'term', 'tracking', 'world', 'setting']);
const ALLOWED_TARGET_ROOTS = new Set(['settings', 'tracking']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TERM_TARGET = 'settings/world/terms.json';
const TRACKING_FACTS_TARGET = 'tracking/reverse-facts.json';

class ReverseSettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReverseSettingsError';
  }
}

class UsageError extends ReverseSettingsError {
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

function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new ReverseSettingsError('書目錄不存在：' + root);
  return root;
}

/** Resolve a book-relative path and prove it stays inside the book. */
function resolveInside(book, rel, label) {
  return fsSafe.resolveInside(book, rel, label, { ErrorClass: ReverseSettingsError });
}

/**
 * A reverse target is a JSON document under settings/ or tracking/, never the
 * tracking ledger itself.
 */
function resolveTarget(book, rel) {
  const resolved = resolveInside(book, rel, 'target');
  if (!resolved.relative.toLowerCase().endsWith('.json')) {
    throw new ReverseSettingsError('target 必須是 .json 檔：' + rel);
  }
  const top = resolved.relative.split('/')[0];
  if (!ALLOWED_TARGET_ROOTS.has(top)) {
    throw new ReverseSettingsError('target 只允許 settings/ 或 tracking/ 底下的檔案：' + rel);
  }
  if (fsSafe.isTrackingLedger(resolved.relative)) {
    throw new ReverseSettingsError('target 不可指向追蹤主帳 ' + fsSafe.TRACKING_LEDGER + '：主帳只由 tracking_commit.js 寫入');
  }
  return resolved;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function readJsonFile(file, label) {
  return fsSafe.readJsonFile(file, label, { ErrorClass: ReverseSettingsError });
}

// ---------------------------------------------------------------------------
// Chapters and plans (read-only).
// ---------------------------------------------------------------------------

function chapterNumber(name) {
  const stem = name.replace(/\.md$/i, '');
  let match = /^(?:ch|chapter)[-_ ]?0*(\d+)/i.exec(stem);
  if (!match) match = /^第\s*0*(\d+)\s*章/.exec(stem);
  if (!match) match = /^0*(\d+)(?:[-_ ]|$)/.exec(stem);
  return match ? Number(match[1]) : null;
}

function listChapters(book) {
  const layout = layoutCore.resolveBookLayout(book);
  const dir = layout.dir('chapters');
  if (!isDir(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (!name.toLowerCase().endsWith('.md')) continue;
    const no = chapterNumber(name);
    if (no === null) continue;
    out.push({ no, name, file: path.join(dir, name) });
  }
  out.sort((left, right) => left.no - right.no || left.name.localeCompare(right.name));
  return out;
}

/** Parse `3`, `1-5`, `1-`, `-5` and comma-separated combinations into ranges. */
function parseChaptersRange(text) {
  if (text === undefined || text === null || String(text).trim() === '') return null;
  const ranges = [];
  for (const part of String(text).split(',')) {
    const token = part.trim();
    if (!token) continue;
    let match;
    if ((match = /^(\d+)$/.exec(token))) {
      ranges.push([Number(match[1]), Number(match[1])]);
    } else if ((match = /^(\d+)\s*-\s*(\d+)$/.exec(token))) {
      const first = Number(match[1]);
      const last = Number(match[2]);
      if (first < 1 || last < first) throw new UsageError('章節範圍不合法：' + token);
      ranges.push([first, last]);
    } else if ((match = /^(\d+)\s*-$/.exec(token))) {
      if (Number(match[1]) < 1) throw new UsageError('章節範圍不合法：' + token);
      ranges.push([Number(match[1]), Infinity]);
    } else if ((match = /^-\s*(\d+)$/.exec(token))) {
      if (Number(match[1]) < 1) throw new UsageError('章節範圍不合法：' + token);
      ranges.push([1, Number(match[1])]);
    } else {
      throw new UsageError('章節範圍不合法：' + token);
    }
  }
  if (!ranges.length) throw new UsageError('章節範圍是空的');
  return ranges;
}

function inRange(ranges, chapter) {
  return ranges === null || ranges.some(([first, last]) => chapter >= first && chapter <= last);
}

function rangesToText(ranges) {
  if (ranges === null) return '全部';
  return ranges.map(([first, last]) => (last === Infinity ? first + '-' : first + '-' + last)).join(',');
}

function countOccurrences(text, needle) {
  let count = 0;
  let index = text.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(needle, index + needle.length);
  }
  return count;
}

function safeComponent(name) {
  const cleaned = String(name)
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '');
  return cleaned || 'unnamed';
}

function readTrackingState(layout) {
  const file = layout.path('trackingState');
  if (!isFile(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function knownTermNames(layout) {
  const dir = layout.dir('settings.world');
  const file = path.join(dir, 'terms.json');
  const names = new Set();
  if (!isFile(file)) return names;
  try {
    const document = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (isObject(document)) for (const key of Object.keys(document)) names.add(key);
  } catch {
    // A broken term index only means no exclusions; plan still works.
  }
  return names;
}

function plan(book, options = {}) {
  const root = requireBook(book);
  const ranges = parseChaptersRange(options.chapters);
  const all = listChapters(root);
  const chapters = all.filter((chapter) => inRange(ranges, chapter.no));
  const layout = layoutCore.resolveBookLayout(root);
  const texts = chapters.map((chapter) => ({ no: chapter.no, text: fs.readFileSync(chapter.file, 'utf8') }));
  const state = readTrackingState(layout);
  const targets = [];

  const characterNames = new Set();
  if (isObject(state) && isObject(state.characters)) {
    for (const name of Object.keys(state.characters)) characterNames.add(name);
  }
  const characterDir = layout.dir('settings.characters');
  if (isDir(characterDir)) {
    for (const name of fs.readdirSync(characterDir).sort()) {
      if (name.toLowerCase().endsWith('.md')) characterNames.add(name.slice(0, -3));
    }
  }
  for (const name of [...characterNames].sort()) {
    if (name.length < 2) continue;
    const hits = texts.filter((chapter) => countOccurrences(chapter.text, name) > 0).map((chapter) => chapter.no);
    if (!hits.length) continue;
    targets.push({
      kind: 'character',
      target: 'settings/characters/' + safeComponent(name) + '.json',
      name,
      chapters: hits,
    });
  }

  // 派系與世界觀條目：settings 目錄的 .md 條目與 checkpoint 的活狀態取並集，
  // 與角色迴圈同一規則（名稱少於 2 字跳過、正文出現過才列）。
  const collectSubjectTargets = (stateMap, settingsKey, kind, targetDir) => {
    const names = new Set();
    if (isObject(state) && isObject(state[stateMap])) {
      for (const id of Object.keys(state[stateMap])) names.add(id);
    }
    const dir = layout.dir(settingsKey);
    if (isDir(dir)) {
      for (const name of fs.readdirSync(dir).sort()) {
        if (name.toLowerCase().endsWith('.md')) names.add(name.slice(0, -3));
      }
    }
    for (const name of [...names].sort()) {
      if (name.length < 2) continue;
      const hits = texts.filter((chapter) => countOccurrences(chapter.text, name) > 0).map((chapter) => chapter.no);
      if (!hits.length) continue;
      targets.push({
        kind,
        target: targetDir + safeComponent(name) + '.json',
        name,
        chapters: hits,
      });
    }
  };
  collectSubjectTargets('factions', 'settings.factions', 'faction', 'settings/factions/');
  collectSubjectTargets('world', 'settings.world', 'world', 'settings/world/');

  const knownTerms = knownTermNames(layout);
  for (const name of characterNames) knownTerms.add(name);
  const termHits = new Map();
  for (const chapter of texts) {
    for (const match of chapter.text.matchAll(/《([^》\n]{2,24})》|【([^】\n]{2,24})】/g)) {
      const term = (match[1] || match[2]).trim();
      if (term.length < 2 || knownTerms.has(term)) continue;
      if (!termHits.has(term)) termHits.set(term, []);
      const hits = termHits.get(term);
      if (!hits.includes(chapter.no)) hits.push(chapter.no);
    }
  }
  for (const [term, hits] of [...termHits].sort((left, right) => left[0].localeCompare(right[0]))) {
    targets.push({ kind: 'term', target: TERM_TARGET, name: term, chapters: hits });
  }

  if (isObject(state)) {
    const selected = new Set(chapters.map((chapter) => chapter.no));
    const pushFact = (id, numbers) => {
      const hits = [...new Set(numbers.filter((no) => Number.isInteger(no) && selected.has(no)))].sort((a, b) => a - b);
      if (hits.length) targets.push({ kind: 'tracking', target: TRACKING_FACTS_TARGET, name: id, chapters: hits });
    };
    for (const [id, row] of Object.entries(isObject(state.foreshadow) ? state.foreshadow : {})) {
      if (!isObject(row)) continue;
      pushFact(id, [row.opened_at_chapter, row.planned_at_chapter, row.updated_at_chapter]);
    }
    for (const [id, row] of Object.entries(isObject(state.timeline) ? state.timeline : {})) {
      if (!isObject(row)) continue;
      pushFact(id, [row.first_recorded_at_chapter, row.reveal_chapter, row.updated_at_chapter]);
    }
  }

  const counts = { character: 0, faction: 0, term: 0, tracking: 0, world: 0 };
  for (const item of targets) counts[item.kind] += 1;
  return {
    book: root,
    range: rangesToText(ranges),
    totalChapters: all.length,
    chapters: chapters.map((chapter) => chapter.no),
    targets,
    counts,
  };
}

// ---------------------------------------------------------------------------
// Draft runs.
// ---------------------------------------------------------------------------

function reverseRoot(book) {
  return path.join(path.resolve(book), REVERSE_DIR);
}

function listRuns(book) {
  const root = reverseRoot(book);
  if (!isDir(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && RUN_ID_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function runDir(book, id) {
  if (typeof id !== 'string' || !RUN_ID_RE.test(id)) throw new ReverseSettingsError('run id 不合法：' + id);
  const base = reverseRoot(book);
  const dir = path.resolve(base, id);
  const relative = path.relative(base, dir);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ReverseSettingsError('run id 不合法：' + id);
  }
  return dir;
}

function appliedFile(book, id) {
  return path.join(runDir(book, id), APPLIED_FILE);
}

function assertSafeKeys(value, label) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertSafeKeys(item, label + '[' + index + ']'));
    return;
  }
  if (!isObject(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (!key) throw new ReverseSettingsError(label + ' 含空鍵名');
    if (UNSAFE_KEYS.has(key)) throw new ReverseSettingsError(label + ' 含不安全的鍵名：' + key);
    assertSafeKeys(item, label + '.' + key);
  }
}

function normalizeEvidence(raw, label) {
  if (raw === undefined || raw === null) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const evidence = [];
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index];
    if (typeof item !== 'string' || !item.trim()) {
      throw new ReverseSettingsError(label + '.evidence[' + index + '] 必須是非空字串');
    }
    evidence.push(item.trim());
  }
  return evidence;
}

function normalizeEntry(root, raw, index) {
  const label = 'entries[' + index + ']';
  if (!isObject(raw)) throw new ReverseSettingsError(label + ' 必須是 JSON 物件');
  const { target, kind, value } = raw;
  const resolved = resolveTarget(root, target);
  if (typeof kind !== 'string' || !KINDS.has(kind)) {
    throw new ReverseSettingsError(label + '.kind 必須是 ' + [...KINDS].join('／') + ' 之一');
  }
  if (!isObject(value)) throw new ReverseSettingsError(label + '.value 必須是 JSON 物件');
  assertSafeKeys(value, label + '.value');
  return { target: resolved.relative, kind, value, evidence: normalizeEvidence(raw.evidence, label) };
}

function readRun(book, id) {
  const root = requireBook(book);
  const dir = runDir(root, id);
  if (!isDir(dir)) throw new ReverseSettingsError('找不到草稿 run：' + id);
  const document = readJsonFile(path.join(dir, DRAFTS_FILE), '草稿');
  if (!isObject(document) || !Array.isArray(document.entries)) {
    throw new ReverseSettingsError('草稿格式不合法：' + path.join(dir, DRAFTS_FILE));
  }
  const entries = document.entries.map((raw, index) => normalizeEntry(root, raw, index));
  return {
    run: id,
    dir,
    createdAt: typeof document.createdAt === 'string' ? document.createdAt : '',
    source: typeof document.source === 'string' ? document.source : null,
    entries,
  };
}

function readApplied(book, id) {
  const file = appliedFile(book, id);
  if (!isFile(file)) return null;
  const document = readJsonFile(file, '套用紀錄');
  if (!isObject(document)) throw new ReverseSettingsError('套用紀錄格式不合法：' + file);
  return document;
}

function ingest(book, options = {}) {
  const root = requireBook(book);
  if (typeof options.from !== 'string' || !options.from.trim()) throw new UsageError('缺少 --from');
  const from = path.resolve(options.from);
  if (!isFile(from)) throw new ReverseSettingsError('讀不到草稿來源：' + from);
  const payload = readJsonFile(from, '草稿來源');
  const rawEntries = Array.isArray(payload)
    ? payload
    : isObject(payload) && Array.isArray(payload.entries) ? payload.entries : null;
  if (!rawEntries) throw new ReverseSettingsError('草稿必須是條目陣列，或含 entries 陣列的 JSON 物件');
  if (!rawEntries.length) throw new ReverseSettingsError('草稿沒有條目');
  const entries = rawEntries.map((raw, index) => normalizeEntry(root, raw, index));

  const base = reverseRoot(root);
  fs.mkdirSync(base, { recursive: true });
  const stamp = timestamp();
  let id = stamp;
  let dir = path.join(base, id);
  for (let counter = 2; fs.existsSync(dir); counter += 1) {
    id = stamp + '-' + counter;
    dir = path.join(base, id);
  }
  fs.mkdirSync(dir);
  const document = {
    run: id,
    createdAt: new Date().toISOString(),
    source: path.basename(from),
    entries,
  };
  fsSafe.writeAtomic(path.join(dir, DRAFTS_FILE), JSON.stringify(document, null, 2) + '\n');

  // The decision record: every draft entry becomes a Review candidate on that
  // entry's logical settings target (the same rule and merge policy as tracking
  // apply: candidates are appended here, apply projects only what Review has
  // seen). Compute and validate every ledger before writing the first file: a
  // refused ingest leaves nothing behind. Entries whose path has no registered
  // logical target (e.g. tracking/reverse-facts.json) get no candidate; apply
  // refuses them instead of letting them bypass Review.
  const at = new Date().toISOString();
  const ledgers = new Map();
  let candidates = 0;
  entries.forEach((entry, index) => {
    const located = locateLedger(root, entry);
    if (located === null) return;
    let slot = ledgers.get(located.file);
    if (slot === undefined) {
      const ledger = isFile(located.file)
        ? readLedgerDocument(located)
        : reviewLedger.createLedger(located.ledgerId, located.subject);
      slot = { located, ledger };
      ledgers.set(located.file, slot);
    }
    slot.ledger = reviewLedger.appendReview(slot.ledger, {
      id: reviewCandidateId(id, entry.kind, index),
      target: located.subject,
      created_at: at,
      source: 'reverse:' + id,
      content: entryContent(entry),
    }, 'candidate');
    candidates += 1;
  });
  for (const slot of ledgers.values()) {
    fsSafe.writeAtomic(slot.located.file, JSON.stringify(slot.ledger, null, 2) + '\n');
  }
  return {
    run: id,
    dir,
    entries: entries.length,
    reviewCandidates: candidates,
    reviewLedgers: ledgers.size,
  };
}

// ---------------------------------------------------------------------------
// The Review gate: logical targets, candidate ids, and the projection rule.
// ---------------------------------------------------------------------------

/**
 * Reach story-proposal's target registry by sibling path, the established
 * cross-skill pattern (project_layers.js's siblingScript): these skills ship
 * in the same bundle. Lazy so plan never loads it.
 */
function siblingScript(skill, name) {
  const file = path.resolve(__dirname, '..', '..', skill, 'scripts', name);
  if (!fs.existsSync(file)) throw new ReverseSettingsError('找不到 ' + skill + '/scripts/' + name + '：' + file + '（這些技能必須一起部署）');
  return require(file);
}

let targetRegistryCache = null;
function targetRegistry() {
  if (targetRegistryCache === null) targetRegistryCache = siblingScript('story-proposal', 'targets.js');
  return targetRegistryCache;
}

// The registry kinds reverse drafts may belong to: singleton settings documents
// by exact path, per-id settings documents by directory. Any other path (for
// example tracking/reverse-facts.json) has no logical target.
const REVIEW_SINGLETON_KINDS = [
  'premise', 'synopsis', 'prose-style', 'relationship-map', 'visual-setting', 'image-prompt-set',
];
const REVIEW_PARAMETER_KINDS = ['character', 'faction', 'world'];

/**
 * The ledger identity of one settings document: the document's own `id` field
 * (the x-tag id story-bible's attachReviewRef/mintLedgerId already keys its
 * ledgers by), so one entity has exactly one ledger. The fallback — the file
 * stem, or "main" for a singleton — only answers when the document does not
 * exist yet or carries no non-empty string id. A document that is unreadable
 * or not a JSON object falls back too; apply still refuses to merge it later.
 */
function documentIdentity(root, relative, fallback) {
  let document;
  try {
    document = JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
  } catch {
    return fallback;
  }
  if (!isObject(document)) return fallback;
  const id = document.id;
  return typeof id === 'string' && id !== '' ? id : fallback;
}

/**
 * The logical settings target a draft path belongs to, resolved through
 * story-proposal's own registry (`document` paths), so the same target survives
 * legacy directory names. The identity is the settings document's own `id`
 * field when it has one (see documentIdentity), else the file stem for a
 * per-id document, else "main" for a singleton. Returns null when no registry
 * document owns the path.
 */
function logicalTargetFor(root, relative) {
  const registry = targetRegistry();
  const layout = layoutCore.resolveBookLayout(root);
  const answer = (kind, fallbackId) => {
    const id = documentIdentity(root, relative, fallbackId);
    return { kind, id, subject: kind + ':' + id };
  };
  for (const kind of REVIEW_SINGLETON_KINDS) {
    const entry = registry.TARGETS[kind];
    if (entry === undefined || typeof entry.document !== 'function') continue;
    if (layout.rel(entry.document(layout)) === relative) return answer(kind, 'main');
  }
  for (const kind of REVIEW_PARAMETER_KINDS) {
    const entry = registry.TARGETS[kind];
    if (entry === undefined || typeof entry.document !== 'function') continue;
    const directory = path.posix.dirname(layout.rel(entry.document(layout, 'probe-id')));
    if (!relative.startsWith(directory + '/')) continue;
    const rest = relative.slice(directory.length + 1);
    if (!rest.endsWith('.json') || rest.includes('/')) continue;
    const stem = rest.slice(0, -'.json'.length);
    if (stem) return answer(kind, stem);
  }
  return null;
}

/**
 * The candidate id of one draft entry: `<run>-<kind>-<index>`, all slugs. The
 * run id is created from an ISO timestamp; folding it to slug characters keeps
 * the id stable for this run without colliding with another run's ledger
 * entries (a collision surfaces as an append refusal, never a silent merge).
 */
function reviewCandidateId(runId, kind, index) {
  return String(runId).toLowerCase().replace(/[^a-z0-9-]/g, '-') + '-' + kind + '-' + index;
}

/** The ledger content of a normalized draft entry: exactly what apply compares. */
function entryContent(entry) {
  return { target: entry.target, kind: entry.kind, value: entry.value, evidence: entry.evidence };
}

/** Where the Review ledger of one normalized draft entry lives. Null when the path has no logical target. */
function locateLedger(root, entry) {
  const logical = logicalTargetFor(root, entry.target);
  if (logical === null) return null;
  const layout = layoutCore.resolveBookLayout(root);
  const ledgerId = reviewLedger.mintLedgerId(logical.kind, logical.id);
  const file = reviewLedger.reviewLedgerFile(layout, ledgerId, logical.kind);
  return { ...logical, ledgerId, file, relative: layout.rel(file) };
}

/** Read and validate an existing ledger, and prove it is this target's ledger. */
function readLedgerDocument(located) {
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(located.file, 'utf8'));
  } catch {
    throw new ReverseSettingsError('review 帳本不是合法 JSON：' + located.relative);
  }
  try {
    reviewLedger.validateAgainst('Review.Document', ledger, 'review 帳本');
  } catch (error) {
    throw new ReverseSettingsError(error.message + '：' + located.relative);
  }
  if (ledger.id !== located.ledgerId || ledger.subject !== located.subject) {
    throw new ReverseSettingsError('review 帳本與這個設定目標不符，拒絕繼續：' + located.relative
      + ' 應為 id「' + located.ledgerId + '」subject「' + located.subject + '」');
  }
  return ledger;
}

/**
 * Refuse the run when any entry did not pass Review, the same merge rule as
 * tracking apply: an accepted or still-undecided candidate projects; a rejected
 * one is refused; an entry the ledger never saw is refused; a draft whose
 * content differs from the ledger entry (a hand-edited drafts file) is refused.
 * The caller writes nothing at all when this returns any refusal.
 */
function reviewRefusals(root, run) {
  const refusals = [];
  run.entries.forEach((entry, index) => {
    const located = locateLedger(root, entry);
    const candidateId = reviewCandidateId(run.run, entry.kind, index);
    if (located === null) {
      refusals.push({ index, target: entry.target, reason: '這個 target 沒有登錄的邏輯設定目標，不能繞過 Review' });
      return;
    }
    if (!isFile(located.file)) {
      refusals.push({ index, target: entry.target, ledger: located.relative, reason: '沒有 Review 帳本：先用 ingest 匯入，才有可決定的候選' });
      return;
    }
    const ledger = readLedgerDocument(located);
    const decision = reviewLedger.decisionsOf(ledger)[candidateId];
    if (decision !== undefined && decision.outcome === 'reject') {
      refusals.push({ index, target: entry.target, ledger: located.relative, reason: '已被否決：' + (decision.reason || '未附理由') });
      return;
    }
    const candidate = reviewLedger.listsOf(ledger).candidates.find((item) => item !== null && typeof item === 'object' && item.id === candidateId);
    if (decision === undefined && candidate === undefined) {
      refusals.push({ index, target: entry.target, ledger: located.relative, reason: '不在 Review 帳本裡：apply 只投影帳本看過的草稿' });
      return;
    }
    const content = decision !== undefined ? decision.content : candidate.content;
    if (JSON.stringify(content) !== JSON.stringify(entryContent(entry))) {
      refusals.push({ index, target: entry.target, ledger: located.relative, reason: '與帳本內容不同：手改草稿不能繞過 Review' });
    }
  });
  return refusals;
}

// ---------------------------------------------------------------------------
// Key merge.
// ---------------------------------------------------------------------------

function deepEqual(left, right) {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isObject(left) && isObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return leftKeys.length === rightKeys.length
      && leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * Merge `proposed` into `current` by key.
 *
 * - a key that does not exist yet is added;
 * - a key with an equal value is left alone (reported as merged);
 * - nested objects merge recursively;
 * - a key with a different value is a conflict, kept as the existing value
 *   unless `force` is set (then the proposed value wins and is reported forced).
 *
 * Returns { value, added, merged, conflicts } with dotted paths.
 */
function mergeValue(current, proposed, segments = [], options = {}) {
  const force = options.force === true;
  const added = [];
  const merged = [];
  const conflicts = [];
  const result = isObject(current) ? { ...current } : {};
  for (const key of Object.keys(proposed)) {
    const childSegments = [...segments, key];
    const at = childSegments.join('.');
    const next = proposed[key];
    if (!Object.prototype.hasOwnProperty.call(result, key)) {
      result[key] = clone(next);
      added.push(at);
    } else if (isObject(result[key]) && isObject(next)) {
      const sub = mergeValue(result[key], next, childSegments, options);
      result[key] = sub.value;
      added.push(...sub.added);
      merged.push(...sub.merged);
      conflicts.push(...sub.conflicts);
    } else if (deepEqual(result[key], next)) {
      merged.push(at);
    } else if (force) {
      conflicts.push({ path: at, segments: childSegments, existing: clone(result[key]), proposed: clone(next), forced: true });
      result[key] = clone(next);
    } else {
      conflicts.push({ path: at, segments: childSegments, existing: clone(result[key]), proposed: clone(next), forced: false });
    }
  }
  return { value: result, added, merged, conflicts };
}

function planMerge(root, entries, options = {}) {
  const byTarget = new Map();
  for (const entry of entries) {
    if (!byTarget.has(entry.target)) byTarget.set(entry.target, []);
    byTarget.get(entry.target).push(entry);
  }
  const plans = [];
  for (const [relative, list] of byTarget) {
    const { target } = resolveTarget(root, relative);
    let current = {};
    let exists = false;
    if (isFile(target)) {
      exists = true;
      current = readJsonFile(target, 'target');
      if (!isObject(current)) throw new ReverseSettingsError('target 必須是 JSON 物件：' + relative);
    } else if (fs.existsSync(target)) {
      throw new ReverseSettingsError('target 不是檔案：' + relative);
    }
    let document = current;
    const added = [];
    const merged = [];
    const conflicts = [];
    for (const entry of list) {
      const result = mergeValue(document, entry.value, [], { force: options.force === true });
      document = result.value;
      added.push(...result.added);
      merged.push(...result.merged);
      conflicts.push(...result.conflicts);
    }
    plans.push({ target: relative, exists, current, document, added, merged, conflicts });
  }
  return plans;
}

function summarize(plans) {
  const totals = { added: 0, merged: 0, forced: 0, conflicts: 0 };
  for (const planItem of plans) {
    totals.added += planItem.added.length;
    totals.merged += planItem.merged.length;
    totals.forced += planItem.conflicts.filter((item) => item.forced).length;
    totals.conflicts += planItem.conflicts.filter((item) => !item.forced).length;
  }
  return totals;
}

function collectConflicts(plans) {
  return plans.flatMap((planItem) => planItem.conflicts
    .filter((item) => !item.forced)
    .map((item) => ({ target: planItem.target, path: item.path, existing: item.existing, proposed: item.proposed })));
}

// ---------------------------------------------------------------------------
// Apply.
// ---------------------------------------------------------------------------

function apply(book, options = {}) {
  const root = requireBook(book);
  let id = options.run;
  if (id !== undefined) {
    if (typeof id !== 'string') throw new UsageError('--run 需要 run id');
    if (!isDir(runDir(root, id))) throw new ReverseSettingsError('找不到草稿 run：' + id);
  } else {
    const pending = listRuns(root).filter((run) => !isFile(appliedFile(root, run)));
    if (!pending.length) throw new ReverseSettingsError('沒有待套用的草稿 run（先用 ingest 匯入）');
    const latest = pending
      .map((run) => ({ run, createdAt: readRun(root, run).createdAt }))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.run.localeCompare(right.run));
    id = latest[latest.length - 1].run;
  }
  const run = readRun(root, id);
  // The Review gate runs before anything is planned or written: a rejected or
  // mismatched target means the whole run writes nothing, not just that file.
  const refused = reviewRefusals(root, run);
  if (refused.length > 0) {
    return {
      run: id,
      applied: false,
      refused,
      backup: null,
      targets: [],
      totals: { added: 0, merged: 0, forced: 0, conflicts: 0 },
    };
  }
  const force = options.force === true;
  const plans = planMerge(root, run.entries, { force });
  const totals = summarize(plans);
  const report = {
    run: id,
    applied: false,
    backup: null,
    targets: plans.map((planItem) => ({
      target: planItem.target,
      created: !planItem.exists,
      added: planItem.added,
      merged: planItem.merged,
      forced: planItem.conflicts.filter((item) => item.forced).map((item) => item.path),
      conflicts: planItem.conflicts
        .filter((item) => !item.forced)
        .map((item) => ({ path: item.path, existing: item.existing, proposed: item.proposed })),
    })),
    totals,
  };
  if (totals.conflicts > 0) return report;

  const changed = plans.filter((planItem) => planItem.added.length > 0
    || planItem.conflicts.some((item) => item.forced));
  if (changed.length) {
    const backupDir = fsSafe.backupDir(root, BACKUP_DIR);
    for (const planItem of changed) {
      if (planItem.exists) fsSafe.backupTarget(backupDir, planItem.target, path.resolve(root, planItem.target));
    }
    for (const planItem of changed) {
      const { target } = resolveTarget(root, planItem.target);
      fsSafe.writeAtomic(target, JSON.stringify(planItem.document, null, 2) + '\n');
    }
    report.backup = path.relative(root, backupDir).split(path.sep).join('/');
  }

  report.applied = true;
  // A re-apply with no changes keeps the first applied record, including its backup.
  if (report.backup !== null || !isFile(appliedFile(root, id))) {
    const record = {
      run: id,
      appliedAt: new Date().toISOString(),
      forced: force,
      backup: report.backup,
      totals,
      targets: report.targets.map((item) => ({
        target: item.target,
        created: item.created,
        added: item.added,
        merged: item.merged,
        forced: item.forced,
        conflicts: item.conflicts.map((conflict) => conflict.path),
      })),
    };
    fsSafe.writeAtomic(appliedFile(root, id), JSON.stringify(record, null, 2) + '\n');
  }
  return report;
}

// ---------------------------------------------------------------------------
// Status.
// ---------------------------------------------------------------------------

function status(book) {
  const root = requireBook(book);
  const runs = listRuns(root).map((id) => {
    const run = readRun(root, id);
    const applied = readApplied(root, id);
    const item = {
      run: id,
      createdAt: run.createdAt,
      entries: run.entries.length,
      targets: [...new Set(run.entries.map((entry) => entry.target))],
      applied: Boolean(applied),
      appliedAt: applied && typeof applied.appliedAt === 'string' ? applied.appliedAt : null,
      backup: applied && typeof applied.backup === 'string' ? applied.backup : null,
      conflicts: [],
    };
    if (applied) {
      item.conflicts = (Array.isArray(applied.targets) ? applied.targets : [])
        .flatMap((target) => (Array.isArray(target.conflicts) ? target.conflicts : [])
          .map((conflict) => ({ target: target.target, path: String(conflict) })));
    } else {
      item.conflicts = collectConflicts(planMerge(root, run.entries));
    }
    return item;
  });
  return {
    book: root,
    pending: runs.filter((item) => !item.applied).length,
    applied: runs.filter((item) => item.applied).length,
    runs,
  };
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
    if (name === 'force') {
      options.values.force = true;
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

const USAGE = [
  '用法：',
  '  node reverse-settings.js plan   --book <dir> [--chapters <range>] [--json]',
  '  node reverse-settings.js ingest --book <dir> --from <file> [--json]',
  '  node reverse-settings.js apply  --book <dir> [--run <id>] [--force]',
  '  node reverse-settings.js status --book <dir> [--json]',
].join('\n');

function printPlan(result) {
  process.stdout.write('書：' + result.book + '\n');
  process.stdout.write('章節：' + result.range + '（選中 ' + result.chapters.length + '／' + result.totalChapters + ' 章）\n');
  if (!result.targets.length) {
    process.stdout.write('（沒有可反推的目標）\n');
    return;
  }
  process.stdout.write('可反推目標：\n');
  for (const item of result.targets) {
    process.stdout.write('- ' + item.kind + '  ' + item.target + '  ' + item.name + '（第' + item.chapters.join(',') + '章）\n');
  }
  process.stdout.write('合計：角色 ' + result.counts.character + '、派閥 ' + result.counts.faction + '、世界觀 '
    + result.counts.world + '、名詞 ' + result.counts.term + '、追蹤 ' + result.counts.tracking + '\n');
}

function printApply(report) {
  if (report.applied) {
    process.stdout.write('已套用草稿：' + report.run + '\n');
  } else if (Array.isArray(report.refused) && report.refused.length > 0) {
    process.stdout.write('拒絕套用：' + report.run + '（' + report.refused.length + ' 筆未通過 Review，一個檔案都沒寫）\n');
    for (const item of report.refused) {
      process.stdout.write('    拒絕 ' + item.target + '：' + item.reason
        + (item.ledger ? '（帳本 ' + item.ledger + '）' : '') + '\n');
    }
    return;
  } else {
    process.stdout.write('拒絕套用：' + report.run + '（' + report.totals.conflicts + ' 個衝突，確認後可用 --force 覆蓋）\n');
  }
  process.stdout.write('備份：' + (report.backup || '無（沒有變更）') + '\n');
  for (const item of report.targets) {
    process.stdout.write('- ' + item.target + (item.created ? '（新建）' : '')
      + '：新增 ' + item.added.length + '、相同 ' + item.merged.length
      + '、強制 ' + item.forced.length + '、衝突 ' + item.conflicts.length + '\n');
    for (const conflict of item.conflicts) {
      process.stdout.write('    衝突 ' + conflict.path + '：現有 ' + JSON.stringify(conflict.existing)
        + '，草稿 ' + JSON.stringify(conflict.proposed) + '\n');
    }
    for (const forced of item.forced) process.stdout.write('    強制覆蓋 ' + forced + '\n');
  }
}

function printStatus(result) {
  process.stdout.write('待套用 ' + result.pending + '、已套用 ' + result.applied + '\n');
  if (!result.runs.length) {
    process.stdout.write('（沒有草稿 run）\n');
    return;
  }
  for (const item of result.runs) {
    process.stdout.write('- ' + item.run + '  ' + (item.applied ? 'applied  ' + (item.appliedAt || '') : 'pending')
      + '  ' + item.entries + ' 條'
      + (item.conflicts.length ? '  ' + item.conflicts.length + ' 個衝突' : '') + '\n');
    for (const conflict of item.conflicts) {
      process.stdout.write('    衝突 ' + conflict.target + ':' + conflict.path + '\n');
    }
  }
}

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
    if (command === 'plan') {
      const result = plan(requiredOption(options, 'book'), { chapters: options.values.chapters });
      if (options.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      else printPlan(result);
      return 0;
    }
    if (command === 'ingest') {
      const result = ingest(requiredOption(options, 'book'), { from: requiredOption(options, 'from') });
      if (options.json) {
        process.stdout.write(JSON.stringify({
          run: result.run,
          entries: result.entries,
          review_candidates: result.reviewCandidates,
          review_ledgers: result.reviewLedgers,
        }, null, 2) + '\n');
      } else {
        process.stdout.write('已存入草稿：' + result.run + '（' + result.entries + ' 條）\n');
        process.stdout.write('草稿目錄：' + path.relative(process.cwd(), result.dir) + '\n');
        process.stdout.write('已登記 Review 候選：' + result.reviewCandidates + ' 筆（' + result.reviewLedgers
          + ' 個帳本，在 .story/reviews/ 下；決定後再 apply）\n');
      }
      return 0;
    }
    if (command === 'apply') {
      const report = apply(requiredOption(options, 'book'), {
        run: options.values.run,
        force: options.values.force === true,
      });
      printApply(report);
      return report.applied ? 0 : 1;
    }
    if (command === 'status') {
      const result = status(requiredOption(options, 'book'));
      if (options.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      else printStatus(result);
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
  APPLIED_FILE,
  BACKUP_DIR,
  DRAFTS_FILE,
  KINDS,
  REVERSE_DIR,
  ReverseSettingsError,
  TRACKING_FACTS_TARGET,
  UsageError,
  apply,
  chapterNumber,
  collectConflicts,
  deepEqual,
  ingest,
  listChapters,
  listRuns,
  logicalTargetFor,
  locateLedger,
  main,
  mergeValue,
  parseChaptersRange,
  plan,
  planMerge,
  readRun,
  resolveInside,
  resolveTarget,
  reviewCandidateId,
  reviewRefusals,
  status,
};
