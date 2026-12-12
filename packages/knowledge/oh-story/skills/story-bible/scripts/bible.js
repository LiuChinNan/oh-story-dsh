#!/usr/bin/env node
'use strict';
/**
 * bible.js - the settings index and consistency check for one book.
 *
 * The settings layer is the book's bible: characters, factions and world
 * entries, each one file. This script reads them by the layout contract,
 * builds a deterministic index at settings/_index.json, and reports the
 * conflicts a human would otherwise find by hand:
 *   - a frontmatter name that disagrees with its file name,
 *   - two entries that are the same name after punctuation or a place suffix,
 *   - a missing or stale index.
 *
 * It never edits the setting entries and never merges them. Merging is the
 * author's decision (and a later proposal), because it can lose content.
 *
 * CLI:
 *   node bible.js list  --book <dir> [--json]
 *   node bible.js check --book <dir> [--json]
 *   node bible.js index --book <dir> [--apply] [--json]
 *
 * Exit codes: 0 ok, 1 errors found (check), 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutModule = require('./layout.js');

const BIBLE_SCHEMA = 'story-bible/v1';
const INDEX_FILE = '_index.json';
const OUTPUT_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'bible-output.schema.json'), 'utf8'));
const INDEX_SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'bible-index.schema.json'), 'utf8'));

const GROUPS = [
  { key: 'characters', dir: 'settings.characters', label: '角色' },
  { key: 'factions', dir: 'settings.factions', label: '勢力' },
  { key: 'world', dir: 'settings.world', label: '世界觀' },
];

// Only suffixes that name a place at a bigger scale; not 走廊/要塞, which can be different places.
const LOOSE_SUFFIXES = ['星系', '星域', '星區', '市', '家'];
const PUNCT_RE = /[\s・·•\-—－_()（）「」『』＝]/gu;
const ALIAS_SPLIT_RE = /[、,，/／]/u;

class BibleError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BibleError';
  }
}

class UsageError extends BibleError {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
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
  if (!isDir(root)) throw new BibleError('書目錄不存在：' + root);
  return root;
}

function unquote(value) {
  const text = String(value).trim();
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    return text.slice(1, -1);
  }
  return text;
}

function aliasList(value) {
  if (Array.isArray(value)) return value.map((item) => unquote(item)).filter(Boolean);
  if (typeof value !== 'string') return [];
  return value.split(ALIAS_SPLIT_RE).map((item) => unquote(item)).filter(Boolean);
}

/** A deliberately small YAML subset: `key: value`, inline arrays, quoted strings. */
function parseFrontmatter(text) {
  const source = String(text);
  const match = /^(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1(?:\r?\n|$)/u.exec(source);
  if (!match) return { data: {}, body: source };
  const data = {};
  for (const line of match[2].split(/\r?\n/u)) {
    const pair = /^([^:#][^:]*):(.*)$/u.exec(line);
    if (!pair) continue;
    const key = pair[1].trim();
    const raw = pair[2].trim();
    if (key === 'aliases' || key === 'alias') {
      data.aliases = raw.startsWith('[') && raw.endsWith(']')
        ? aliasList(raw.slice(1, -1))
        : aliasList(raw);
    } else if (raw.startsWith('[') && raw.endsWith(']')) {
      data[key] = aliasList(raw.slice(1, -1));
    } else {
      data[key] = unquote(raw);
    }
  }
  return { data, body: source.slice(match[0].length) };
}

function firstLine(body) {
  for (const line of String(body).split(/\r?\n/u)) {
    const text = line.trim();
    if (text && !text.startsWith('#') && !text.startsWith('>') && !text.startsWith('<!--')) return text;
  }
  return '';
}

function strictNorm(name) {
  return String(name).normalize('NFC').replace(PUNCT_RE, '').toLowerCase();
}

function looseNorm(name) {
  const strict = strictNorm(name);
  for (const suffix of LOOSE_SUFFIXES) {
    if (strict.endsWith(suffix) && strict.length > suffix.length + 1) return strict.slice(0, -suffix.length);
  }
  return strict;
}

function markdownFiles(dir) {
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.md') && !name.startsWith('_') && isFile(path.join(dir, name)))
    .sort((left, right) => left.localeCompare(right))
    .map((name) => path.join(dir, name));
}

function countFiles(dir, extensions) {
  if (!isDir(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += countFiles(full, extensions);
    else if (extensions.some((extension) => entry.name.endsWith(extension))) total += 1;
  }
  return total;
}

/** Every formal setting entry plus the draft count. */
function readEntries(book) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const formal = [];
  const counts = {};
  for (const group of GROUPS) {
    const files = markdownFiles(layout.dir(group.dir));
    counts[group.key] = files.length;
    for (const file of files) {
      const { data, body } = parseFrontmatter(fs.readFileSync(file, 'utf8'));
      const stem = path.basename(file, '.md');
      const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : stem;
      formal.push({
        group: group.key,
        label: group.label,
        name,
        aliases: aliasList(data.aliases),
        category: typeof data.category === 'string' ? data.category : '',
        status: typeof data.status === 'string' ? data.status : '',
        summary: firstLine(body).slice(0, 80),
        path: layout.rel(file),
      });
    }
  }
  const drafts = countFiles(path.join(root, '.story', 'candidates'), ['.md']);
  return { formal, counts, drafts };
}

/** Strict (same name after punctuation) and loose (only a place suffix differs) duplicate groups. */
function findDuplicates(entries) {
  const items = entries.flatMap((entry) => [entry.name, ...entry.aliases]
    .map((name) => ({ name, entry })));
  const groupBy = (fn) => {
    const groups = new Map();
    for (const item of items) {
      const key = fn(item.name);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return groups;
  };
  const make = (key, members, loose) => {
    const unique = [];
    const seen = new Set();
    for (const member of members) {
      const id = member.entry.path + '\u0000' + member.name;
      if (seen.has(id)) continue;
      seen.add(id);
      unique.push(member);
    }
    if (new Set(unique.map((member) => member.entry.path)).size < 2) return null;
    return {
      key,
      loose,
      suggest: unique[0].entry.path,
      members: unique.map((member) => ({ name: member.name, path: member.entry.path })),
    };
  };
  const out = [];
  for (const [key, members] of groupBy(strictNorm)) {
    const group = make(key, members, false);
    if (group) out.push(group);
  }
  for (const [key, members] of groupBy(looseNorm)) {
    if (new Set(members.map((member) => strictNorm(member.name))).size < 2) continue;
    const group = make(key, members, true);
    if (group) out.push(group);
  }
  return out.sort((left, right) => Number(left.loose) - Number(right.loose) || left.key.localeCompare(right.key));
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function buildIndex(book) {
  const entries = readEntries(book);
  const duplicates = findDuplicates(entries.formal);
  return {
    schemaVersion: 1,
    kind: 'bible-index',
    generatedBy: 'story-bible',
    counts: { ...entries.counts, settings: entries.formal.length, drafts: entries.drafts },
    entries: entries.formal,
    duplicates,
  };
}

function indexPath(book) {
  const root = requireBook(book);
  return path.join(layoutModule.resolveBookLayout(root).dir('settings'), INDEX_FILE);
}

function assertIndex(document) {
  try {
    jsonSchema.assertValid(INDEX_SCHEMA, document, '設定索引');
  } catch (error) {
    throw new BibleError(error.message);
  }
}

/** Write the JSON index; returns { path, changed }. */
function writeIndex(book) {
  const root = requireBook(book);
  const document = buildIndex(root);
  assertIndex(document);
  const file = indexPath(root);
  const text = JSON.stringify(document, null, 2) + '\n';
  const before = isFile(file) ? fs.readFileSync(file, 'utf8') : null;
  fsSafe.writeAtomic(file, text);
  return { path: layoutModule.resolveBookLayout(root).rel(file), changed: before !== text };
}

function checkBible(book) {
  const root = requireBook(book);
  const entries = readEntries(root);
  const findings = [];
  for (const entry of entries.formal) {
    const stem = path.basename(entry.path, '.md');
    if (entry.name !== stem) {
      findings.push({ rule: 'name-mismatch', severity: 'error', path: entry.path, message: 'frontmatter name「' + entry.name + '」與檔名「' + stem + '」不一致' });
    }
  }
  for (const group of findDuplicates(entries.formal)) {
    findings.push({
      rule: 'duplicate-name',
      severity: 'warning',
      path: group.members.map((member) => member.path).join(','),
      message: (group.loose ? '近似重複：' : '重複名稱：') + group.members.map((member) => member.name).join('、'),
    });
  }
  const file = indexPath(root);
  if (!isFile(file)) {
    findings.push({ rule: 'index-missing', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '尚未建立設定索引' });
  } else {
    let current;
    try {
      current = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      current = undefined;
    }
    if (current === undefined || stable(current) !== stable(buildIndex(root))) {
      findings.push({ rule: 'index-stale', severity: 'warning', path: path.relative(root, file).split(path.sep).join('/'), message: '設定索引已過時，請重建' });
    }
  }
  return findings;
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

function jsonLine(command, payload) {
  try {
    jsonSchema.assertValid({ $ref: '#/$defs/' + command }, payload, 'bible ' + command + ' 輸出', OUTPUT_SCHEMA);
  } catch (error) {
    throw new BibleError(error.message);
  }
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

const USAGE = [
  '用法：',
  '  node bible.js list  --book <dir> [--json]',
  '  node bible.js check --book <dir> [--json]',
  '  node bible.js index --book <dir> [--apply] [--json]',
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
    if (command === 'list') {
      const book = requiredOption(options, 'book');
      const entries = readEntries(book);
      if (options.json) {
        jsonLine('list', { schema: BIBLE_SCHEMA, counts: entries.counts, drafts: entries.drafts, entries: entries.formal });
      } else {
        for (const entry of entries.formal) process.stdout.write(entry.label + '  ' + entry.name + '  ' + entry.path + '\n');
        process.stdout.write('草稿  ' + entries.drafts + '\n');
      }
      return 0;
    }
    if (command === 'check') {
      const book = requiredOption(options, 'book');
      const findings = checkBible(book);
      if (options.json) {
        jsonLine('check', { schema: BIBLE_SCHEMA, findings });
      } else if (!findings.length) {
        process.stdout.write('設定集檢查通過\n');
      } else {
        for (const finding of findings) process.stdout.write(finding.rule + '  ' + finding.path + '  ' + finding.message + '\n');
      }
      return findings.some((finding) => finding.severity === 'error') ? 1 : 0;
    }
    if (command === 'index') {
      const book = requiredOption(options, 'book');
      if (options.values.apply === true) {
        const result = writeIndex(book);
        process.stdout.write((result.changed ? '已重建：' : '無變更：') + result.path + '\n');
      } else {
        const document = buildIndex(book);
        if (options.json) jsonLine('index', { schema: BIBLE_SCHEMA, document });
        else process.stdout.write('將寫入 settings/' + INDEX_FILE + '：設定 ' + document.counts.settings + ' 筆、疑似重複 ' + document.duplicates.length + ' 組（乾跑）\n');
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
  BIBLE_SCHEMA,
  BibleError,
  GROUPS,
  INDEX_FILE,
  UsageError,
  buildIndex,
  checkBible,
  findDuplicates,
  looseNorm,
  main,
  parseFrontmatter,
  readEntries,
  strictNorm,
  writeIndex,
};
