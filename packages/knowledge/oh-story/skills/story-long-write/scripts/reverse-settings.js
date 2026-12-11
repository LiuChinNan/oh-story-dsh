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
 *         settings/ or tracking/.
 * apply   merges a draft run into the real JSON settings files, after backing
 *         every changed file up under
 *         {book}/.story/work/reverse-backup/<timestamp>/<same relative path>.
 *         Merge is by key/id: new keys are added, equal values are left alone,
 *         and a key whose existing value differs is a conflict that is refused
 *         unless --force. No existing key is ever deleted.
 * status  reports pending drafts, applied runs and conflicts.
 *
 * Draft entry shape: { target, kind, value, evidence }
 *   - target   book-relative .json path under settings/ or tracking/
 *              (tracking/_tracking-state.json is refused: it is the ledger)
 *   - kind     character | term | tracking | world | setting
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

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const layoutCore = require('./layout.js');

const REVERSE_DIR = path.join('.story', 'work', 'reverse');
const BACKUP_DIR = path.join('.story', 'work', 'reverse-backup');
const DRAFTS_FILE = 'drafts.json';
const APPLIED_FILE = 'applied.json';
const RUN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const KINDS = new Set(['character', 'term', 'tracking', 'world', 'setting']);
const ALLOWED_TARGET_ROOTS = new Set(['settings', 'tracking']);
const LEDGER_TARGET = 'tracking/_tracking-state.json';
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

/**
 * Resolve a book-relative path and prove it stays inside the book.
 * Refuses absolute paths, drive letters, backslashes and any `..` segment.
 * Returns { root, target, relative } with posix separators.
 */
function resolveInside(book, rel, label) {
  if (typeof rel !== 'string' || !rel.trim()) throw new ReverseSettingsError('缺少 ' + label);
  if (rel.includes('\0')) throw new ReverseSettingsError(label + ' 含非法字元');
  if (rel.includes('\\')) throw new ReverseSettingsError(label + ' 不可使用反斜線，請用 /：' + rel);
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    throw new ReverseSettingsError(label + ' 必須是書目錄內的相對路徑：' + rel);
  }
  const segments = rel.split('/');
  if (segments.includes('..')) throw new ReverseSettingsError(label + ' 不可包含 ..：' + rel);
  const normalized = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  if (!normalized) throw new ReverseSettingsError(label + ' 不能是空路徑');
  const root = path.resolve(book);
  const target = path.resolve(root, normalized);
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new ReverseSettingsError(label + ' 必須在書目錄內：' + rel);
  }
  return { root, target, relative: normalized };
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
  if (resolved.relative === LEDGER_TARGET) {
    throw new ReverseSettingsError('target 不可指向追蹤主帳 ' + LEDGER_TARGET + '：主帳只由 tracking_commit.js 寫入');
  }
  return resolved;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/** Write through a temporary file in the same directory, then rename. */
function writeAtomic(file, data) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, '.' + path.basename(file) + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex'));
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // The temporary file may not exist; the original error is the useful one.
    }
    throw error;
  }
}

function readJsonFile(file, label) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new ReverseSettingsError('讀不到' + label + '：' + file + '（' + error.message + '）');
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new ReverseSettingsError(label + ' JSON 解析失敗：' + file + '（' + error.message + '）');
  }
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
      pushFact(id, [row.planted_chapter, row.planned_resolution_chapter, row.updated_chapter]);
    }
    for (const [id, row] of Object.entries(isObject(state.timeline) ? state.timeline : {})) {
      if (!isObject(row)) continue;
      pushFact(id, [row.first_recorded_chapter, row.reveal_chapter, row.updated_chapter]);
    }
  }

  const counts = { character: 0, term: 0, tracking: 0 };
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
  writeAtomic(path.join(dir, DRAFTS_FILE), JSON.stringify(document, null, 2) + '\n');
  return { run: id, dir, entries: entries.length };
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

function backupDirFor(root) {
  const base = path.join(root, BACKUP_DIR);
  const stamp = timestamp();
  let dir = path.join(base, stamp);
  for (let counter = 2; fs.existsSync(dir); counter += 1) dir = path.join(base, stamp + '-' + counter);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function backupFile(backupDir, root, relative) {
  const source = path.resolve(root, relative);
  const destination = path.join(backupDir, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const tmp = destination + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
  try {
    fs.copyFileSync(source, tmp);
    fs.renameSync(tmp, destination);
  } catch (error) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // Nothing to clean up.
    }
    throw error;
  }
  return destination;
}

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
    const backupDir = backupDirFor(root);
    for (const planItem of changed) {
      if (planItem.exists) backupFile(backupDir, root, planItem.target);
    }
    for (const planItem of changed) {
      const { target } = resolveTarget(root, planItem.target);
      writeAtomic(target, JSON.stringify(planItem.document, null, 2) + '\n');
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
    writeAtomic(appliedFile(root, id), JSON.stringify(record, null, 2) + '\n');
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
  process.stdout.write('合計：角色 ' + result.counts.character + '、名詞 ' + result.counts.term + '、追蹤 ' + result.counts.tracking + '\n');
}

function printApply(report) {
  if (report.applied) {
    process.stdout.write('已套用草稿：' + report.run + '\n');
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
        process.stdout.write(JSON.stringify({ run: result.run, entries: result.entries }, null, 2) + '\n');
      } else {
        process.stdout.write('已存入草稿：' + result.run + '（' + result.entries + ' 條）\n');
        process.stdout.write('草稿目錄：' + path.relative(process.cwd(), result.dir) + '\n');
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
  main,
  mergeValue,
  parseChaptersRange,
  plan,
  planMerge,
  readRun,
  resolveInside,
  resolveTarget,
  status,
};
