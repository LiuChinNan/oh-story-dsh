#!/usr/bin/env node
'use strict';
/**
 * candidate.js - candidate drafts to final copy (first slice).
 *
 * The AI writes only into a "Suggested" area. The author reviews the saved
 * candidate and either accepts it or discards it.
 *
 * Storage, per book:
 *   {book}/.story/candidates/<target-path-slug>/<candidate-id>.json
 * A candidate file is { id, target, createdAt, source, content }:
 *   - target  book-relative document path, posix separators
 *   - content the candidate document text (UTF-8)
 * Existing candidates are never overwritten: files are created with O_EXCL.
 * Every path is resolved inside the book directory; ../ and absolute paths are
 * refused.
 *
 * Accept first backs the target up (atomically) to
 *   {book}/.story/work/candidate-backup/<timestamp>/<same relative path>
 * and then applies the candidate:
 *   - when the target uses the author convention
 *       #### <label> Reviewed（AI Read-Only）
 *       #### <label> Suggested（AI Read-Write）
 *     the candidate's Suggested bullet items move into the matching Reviewed
 *     section and Suggested is left as `  - 無`; every other byte stays as it is;
 *   - otherwise the target is replaced by the candidate content.
 * All writes are atomic (temporary file + rename).
 *
 * CLI:
 *   node candidate.js save    --book <dir> --target <doc> --from <file> [--source <text>]
 *   node candidate.js list    --book <dir> [--target <doc>] [--json]
 *   node candidate.js show    --book <dir> --id <id> [--json]
 *   node candidate.js accept  --book <dir> --id <id>
 *   node candidate.js discard --book <dir> --id <id>
 *
 * Exit codes: 0 ok, 1 invalid, 2 usage error.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CANDIDATES_DIR = path.join('.story', 'candidates');
const BACKUP_DIR = path.join('.story', 'work', 'candidate-backup');
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REVIEWED_HEADING_RE = /^####\s+(.+?)\s+Reviewed[（(]AI Read-Only[）)]\s*$/;
const SUGGESTED_HEADING_RE = /^####\s+(.+?)\s+Suggested[（(]AI Read-Write[）)]\s*$/;
const HEADING_END_RE = /^#{1,4}(?:\s|$)/;
const BULLET_RE = /^(\s*)-(?:\s|$)/;
const PLACEHOLDER_RE = /^\s*-\s*(?:無|无)\s*$/;

class CandidateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CandidateError';
  }
}

class UsageError extends CandidateError {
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
  if (!isDir(root)) throw new CandidateError('書目錄不存在：' + root);
  return root;
}

/**
 * Resolve a book-relative path and prove it stays inside the book.
 * Refuses absolute paths, drive letters, backslashes and any `..` segment.
 * Returns { root, target, relative } with posix separators.
 */
function resolveInside(book, rel, label) {
  if (typeof rel !== 'string' || !rel.trim()) throw new CandidateError('缺少 ' + label);
  if (rel.includes('\0')) throw new CandidateError(label + ' 含非法字元');
  if (rel.includes('\\')) throw new CandidateError(label + ' 不可使用反斜線，請用 /：' + rel);
  if (path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    throw new CandidateError(label + ' 必須是書目錄內的相對路徑：' + rel);
  }
  const segments = rel.split('/');
  if (segments.includes('..')) throw new CandidateError(label + ' 不可包含 ..：' + rel);
  const normalized = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  if (!normalized) throw new CandidateError(label + ' 不能是空路徑');
  const root = path.resolve(book);
  const target = path.resolve(root, normalized);
  const relative = path.relative(root, target);
  if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new CandidateError(label + ' 必須在書目錄內：' + rel);
  }
  return { root, target, relative: normalized };
}

function truncateBytes(text, max) {
  let out = '';
  let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (bytes + size > max) break;
    out += char;
    bytes += size;
  }
  return out;
}

/** Filesystem-safe, readable directory name for a target path. */
function slugifyTarget(target) {
  const segments = target.split('/').filter(Boolean).map((segment) => segment
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^[.-]+/, '')
    .replace(/[.-]+$/, ''));
  const readable = segments.filter(Boolean).join('__') || 'target';
  if (Buffer.byteLength(readable) <= 120) return readable;
  const hash = crypto.createHash('sha1').update(target).digest('hex').slice(0, 8);
  return truncateBytes(readable, 80).replace(/[.-]+$/, '') + '-' + hash;
}

function newCandidateId() {
  return 'c-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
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

function readCandidateFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new CandidateError('讀不到候選稿：' + file + '（' + error.message + '）');
  }
  let record;
  try {
    record = JSON.parse(text);
  } catch (error) {
    throw new CandidateError('候選稿 JSON 解析失敗：' + file + '（' + error.message + '）');
  }
  if (!isObject(record)) throw new CandidateError('候選稿必須是 JSON 物件：' + file);
  for (const field of ['id', 'target', 'createdAt', 'content']) {
    if (typeof record[field] !== 'string') throw new CandidateError('候選稿缺少字串欄位 ' + field + '：' + file);
  }
  if (!ID_RE.test(record.id)) throw new CandidateError('候選稿 id 不合法：' + record.id);
  if (path.basename(file) !== record.id + '.json') {
    throw new CandidateError('候選稿檔名與 id 不一致：' + file);
  }
  if (record.source !== undefined && record.source !== null && typeof record.source !== 'string') {
    throw new CandidateError('候選稿 source 必須是字串或 null：' + file);
  }
  return record;
}

function listCandidateFiles(book) {
  const root = path.join(path.resolve(book), CANDIDATES_DIR);
  if (!isDir(root)) return [];
  const files = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.json')) files.push(full);
    }
  };
  walk(root);
  return files;
}

function saveCandidate(book, options = {}) {
  const { root, relative } = resolveInside(book, options.target, '--target');
  if (!isDir(root)) throw new CandidateError('書目錄不存在：' + root);
  if (typeof options.from !== 'string' || !options.from.trim()) throw new UsageError('缺少 --from');
  const from = path.resolve(options.from);
  if (!isFile(from)) throw new CandidateError('讀不到候選稿來源：' + from);
  const content = fs.readFileSync(from, 'utf8');
  const dir = path.join(root, CANDIDATES_DIR, slugifyTarget(relative));
  fs.mkdirSync(dir, { recursive: true });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = newCandidateId();
    const record = {
      id,
      target: relative,
      createdAt: new Date().toISOString(),
      source: options.source === undefined ? null : String(options.source),
      content,
    };
    const file = path.join(dir, id + '.json');
    try {
      // O_EXCL: an existing candidate is never overwritten.
      fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
      return record;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new CandidateError('無法產生唯一的候選稿 id');
}

function listCandidates(book, options = {}) {
  requireBook(book);
  let wanted = null;
  if (options.target !== undefined) wanted = resolveInside(book, options.target, '--target').relative;
  const records = listCandidateFiles(book).map(readCandidateFile);
  const filtered = wanted === null ? records : records.filter((record) => record.target === wanted);
  return filtered.sort((left, right) => {
    if (left.createdAt !== right.createdAt) return left.createdAt.localeCompare(right.createdAt);
    return left.id.localeCompare(right.id);
  });
}

function findCandidate(book, id) {
  requireBook(book);
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new CandidateError('候選稿 id 不合法：' + id);
  const hits = listCandidateFiles(book).filter((file) => path.basename(file) === id + '.json');
  if (hits.length === 0) throw new CandidateError('找不到候選稿：' + id);
  if (hits.length > 1) throw new CandidateError('候選稿 id 重複，請先清理：' + id);
  return { record: readCandidateFile(hits[0]), file: hits[0] };
}

function showCandidate(book, id) {
  return findCandidate(book, id).record;
}

function removeEmptyParents(dir, stop) {
  let current = dir;
  while (current !== stop && current.startsWith(stop + path.sep)) {
    try {
      fs.rmdirSync(current);
    } catch {
      return;
    }
    current = path.dirname(current);
  }
}

function discardCandidate(book, id) {
  const { record, file } = findCandidate(book, id);
  fs.unlinkSync(file);
  removeEmptyParents(path.dirname(file), path.join(path.resolve(book), CANDIDATES_DIR));
  return record;
}

// ---------------------------------------------------------------------------
// Suggested -> Reviewed merge.
// ---------------------------------------------------------------------------

/** Split text into lines that keep their own line endings, so joining is lossless. */
function splitLines(text) {
  return text.match(/[^\n]*\n|[^\n]+$/g) || [];
}

function lineBody(line) {
  return line.replace(/\r?\n$/, '');
}

function lineEnding(line, fallback) {
  const match = line.match(/\r?\n$/);
  return match ? match[0] : fallback;
}

function preferredEnding(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

/** One entry per Reviewed/Suggested section: heading line, body range, label. */
function parseSections(lines) {
  const sections = [];
  for (let index = 0; index < lines.length; index += 1) {
    const body = lineBody(lines[index]);
    const reviewed = REVIEWED_HEADING_RE.exec(body);
    const suggested = reviewed ? null : SUGGESTED_HEADING_RE.exec(body);
    if (!reviewed && !suggested) continue;
    let end = index + 1;
    while (end < lines.length && !HEADING_END_RE.test(lineBody(lines[end]))) end += 1;
    sections.push({
      kind: reviewed ? 'reviewed' : 'suggested',
      label: (reviewed || suggested)[1].trim(),
      heading: index,
      bodyStart: index + 1,
      bodyEnd: end,
    });
    index = end - 1;
  }
  return sections;
}

/**
 * Split a Suggested body into bullet items. An item is a bullet line plus the
 * deeper-indented continuation lines that follow it. Non-item lines stay in
 * `leftover`.
 */
function extractItems(bodyLines) {
  const items = [];
  const leftover = [];
  let current = null;
  let currentIndent = 0;
  for (const line of bodyLines) {
    const body = lineBody(line);
    const bullet = BULLET_RE.exec(body);
    if (bullet) {
      current = [line];
      currentIndent = bullet[1].length;
      items.push(current);
      continue;
    }
    if (current && body.trim() && body.match(/^\s*/)[0].length > currentIndent) {
      current.push(line);
      continue;
    }
    current = null;
    leftover.push(line);
  }
  return { items, leftover };
}

function ensureTrailingNewline(out, ending) {
  if (out.length && !out[out.length - 1].endsWith('\n')) out[out.length - 1] += ending;
}

/**
 * Merge a candidate document into a target document that uses the
 * Reviewed/Suggested convention.
 *
 * Returns the merged target text, or null when the target does not use the
 * convention (the caller then replaces the target with the candidate content).
 * Refuses (throws) when the convention is present but cannot be merged safely.
 */
function mergeSuggested(targetText, candidateText) {
  const targetLines = splitLines(targetText);
  const candidateLines = splitLines(candidateText);
  const targetEnding = preferredEnding(targetText);
  const candidateEnding = preferredEnding(candidateText);

  const targetSections = parseSections(targetLines);
  const suggestedInTarget = targetSections.filter((section) => section.kind === 'suggested');
  const reviewedByLabel = new Map();
  for (const section of targetSections) {
    if (section.kind !== 'reviewed') continue;
    if (reviewedByLabel.has(section.label)) {
      throw new CandidateError('目標文件的 Reviewed 區段重複：' + section.label);
    }
    reviewedByLabel.set(section.label, section);
  }

  if (!suggestedInTarget.length) return null;
  if (!reviewedByLabel.size) {
    throw new CandidateError('目標文件有 Suggested 區段但沒有 Reviewed 區段');
  }

  // Unreviewed content already sitting in the target must be resolved by the
  // author first; accepting a candidate must not silently promote or lose it.
  for (const section of suggestedInTarget) {
    const pending = targetLines
      .slice(section.bodyStart, section.bodyEnd)
      .map(lineBody)
      .filter((body) => body.trim() !== '' && !PLACEHOLDER_RE.test(body));
    if (pending.length) {
      throw new CandidateError('目標文件的 Suggested 區段還有未處理的項目：' + section.label);
    }
  }

  // Candidate Suggested items, grouped by label.
  const itemsByLabel = new Map();
  for (const section of parseSections(candidateLines)) {
    if (section.kind !== 'suggested') continue;
    const { items } = extractItems(candidateLines.slice(section.bodyStart, section.bodyEnd));
    for (const item of items) {
      if (item.length === 1 && PLACEHOLDER_RE.test(lineBody(item[0]))) continue;
      const lines = item.map((line) => (line.endsWith('\n') ? line : line + candidateEnding));
      if (!itemsByLabel.has(section.label)) itemsByLabel.set(section.label, []);
      itemsByLabel.get(section.label).push(...lines);
    }
  }
  if (!itemsByLabel.size) throw new CandidateError('候選稿沒有 Suggested 項目可定稿');

  // Insert after the last non-blank line of each Reviewed body.
  const insertBefore = new Map();
  for (const [label, lines] of itemsByLabel) {
    const reviewed = reviewedByLabel.get(label);
    if (!reviewed) throw new CandidateError('目標文件沒有對應的 Reviewed 區段：' + label);
    let index = reviewed.bodyEnd;
    while (index > reviewed.bodyStart && lineBody(targetLines[index - 1]).trim() === '') index -= 1;
    const existing = insertBefore.get(index) || [];
    insertBefore.set(index, existing.concat(lines));
  }

  // Empty the target Suggested bodies.
  const replacements = new Map();
  for (const section of suggestedInTarget) {
    const body = targetLines.slice(section.bodyStart, section.bodyEnd);
    const meaningful = body.filter((line) => lineBody(line).trim() !== '');
    if (meaningful.length === 1 && PLACEHOLDER_RE.test(lineBody(meaningful[0]))) continue;
    let trailingBlanks = 0;
    while (trailingBlanks < body.length && lineBody(body[body.length - 1 - trailingBlanks]).trim() === '') {
      trailingBlanks += 1;
    }
    const ending = lineEnding(targetLines[section.heading], targetEnding);
    replacements.set(section.bodyStart, {
      end: section.bodyEnd,
      lines: ['  - 無' + ending].concat(body.slice(body.length - trailingBlanks)),
    });
  }

  const out = [];
  for (let index = 0; index < targetLines.length; index += 1) {
    if (insertBefore.has(index)) {
      ensureTrailingNewline(out, targetEnding);
      out.push(...insertBefore.get(index));
    }
    const replacement = replacements.get(index);
    if (replacement) {
      ensureTrailingNewline(out, targetEnding);
      out.push(...replacement.lines);
      index = replacement.end - 1;
      continue;
    }
    out.push(targetLines[index]);
  }
  if (insertBefore.has(targetLines.length)) {
    ensureTrailingNewline(out, targetEnding);
    out.push(...insertBefore.get(targetLines.length));
  }
  const tailReplacement = replacements.get(targetLines.length);
  if (tailReplacement) {
    ensureTrailingNewline(out, targetEnding);
    out.push(...tailReplacement.lines);
  }
  return out.join('');
}

// ---------------------------------------------------------------------------
// Accept / discard.
// ---------------------------------------------------------------------------

function backupTarget(root, relative, target) {
  const base = path.join(root, BACKUP_DIR);
  const stamp = timestamp();
  let dir = path.join(base, stamp);
  for (let index = 2; fs.existsSync(dir); index += 1) dir = path.join(base, stamp + '-' + index);
  const destination = path.join(dir, relative);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const tmp = destination + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
  try {
    fs.copyFileSync(target, tmp);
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

function acceptCandidate(book, id) {
  const { record, file } = findCandidate(book, id);
  const { root, target, relative } = resolveInside(book, record.target, '候選稿 target');
  const exists = isFile(target);
  if (!exists && fs.existsSync(target)) throw new CandidateError('目標不是檔案：' + target);

  const isJsonTarget = path.extname(target).toLowerCase() === '.json';
  let next = record.content;
  if (isJsonTarget) {
    let parsed;
    try {
      parsed = JSON.parse(record.content);
    } catch (error) {
      throw new CandidateError('候選稿不是合法 JSON：' + error.message);
    }
    next = JSON.stringify(parsed, null, 2) + '\n';
  } else if (exists) {
    const current = fs.readFileSync(target, 'utf8');
    const merged = mergeSuggested(current, record.content);
    if (merged !== null) next = merged;
  }

  const backup = exists ? backupTarget(root, relative, target) : null;
  writeAtomic(target, next);
  fs.unlinkSync(file);
  removeEmptyParents(path.dirname(file), path.join(root, CANDIDATES_DIR));
  return { target: relative, backup };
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

const USAGE = [
  '用法：',
  '  node candidate.js save    --book <dir> --target <doc> --from <file> [--source <text>]',
  '  node candidate.js list    --book <dir> [--target <doc>] [--json]',
  '  node candidate.js show    --book <dir> --id <id> [--json]',
  '  node candidate.js accept  --book <dir> --id <id>',
  '  node candidate.js discard --book <dir> --id <id>',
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
    if (command === 'save') {
      const record = saveCandidate(requiredOption(options, 'book'), {
        target: requiredOption(options, 'target'),
        from: requiredOption(options, 'from'),
        source: options.values.source,
      });
      process.stdout.write(record.id + '\n');
      return 0;
    }
    if (command === 'list') {
      const records = listCandidates(requiredOption(options, 'book'), { target: options.values.target });
      if (options.json) {
        process.stdout.write(JSON.stringify(records.map((record) => ({
          id: record.id,
          target: record.target,
          createdAt: record.createdAt,
          source: record.source,
        })), null, 2) + '\n');
      } else if (!records.length) {
        process.stdout.write('（沒有候選稿）\n');
      } else {
        for (const record of records) {
          process.stdout.write(
            record.id + '  ' + record.target + '  ' + record.createdAt
            + (record.source ? '  ' + record.source : '') + '\n',
          );
        }
      }
      return 0;
    }
    if (command === 'show') {
      const record = showCandidate(requiredOption(options, 'book'), requiredOption(options, 'id'));
      if (options.json) {
        process.stdout.write(JSON.stringify(record, null, 2) + '\n');
      } else {
        process.stdout.write(
          'id: ' + record.id + '\ntarget: ' + record.target + '\ncreatedAt: ' + record.createdAt
          + '\nsource: ' + (record.source || '') + '\n---\n' + record.content,
        );
        if (!record.content.endsWith('\n')) process.stdout.write('\n');
      }
      return 0;
    }
    if (command === 'accept') {
      const book = requiredOption(options, 'book');
      const result = acceptCandidate(book, requiredOption(options, 'id'));
      process.stdout.write('已定稿：' + result.target + '\n');
      if (result.backup) process.stdout.write('備份：' + path.relative(path.resolve(book), result.backup) + '\n');
      return 0;
    }
    if (command === 'discard') {
      const record = discardCandidate(requiredOption(options, 'book'), requiredOption(options, 'id'));
      process.stdout.write('已丟棄：' + record.id + '\n');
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
  CANDIDATES_DIR,
  CandidateError,
  UsageError,
  acceptCandidate,
  discardCandidate,
  findCandidate,
  listCandidates,
  main,
  mergeSuggested,
  parseSections,
  resolveInside,
  saveCandidate,
  showCandidate,
  slugifyTarget,
  splitLines,
};
