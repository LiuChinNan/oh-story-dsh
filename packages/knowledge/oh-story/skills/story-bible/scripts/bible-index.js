'use strict';

/**
 * Settings index: read one entry per file, detect duplicate names, build and
 * write the deterministic _index.json, and expose a character's personal state.
 */

const fs = require('node:fs');
const path = require('node:path');

const layoutModule = require('./layout.js');
const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const { BibleError, isDir, isFile, requireBook, unquote, aliasList } = require('./bible-utils.js');
const { INDEX_SCHEMA, SCHEMA_REFS } = require('./bible-schema.js');

const INDEX_FILE = '_index.json';
const GROUPS = [
  { key: 'characters', dir: 'settings.characters', label: '角色' },
  { key: 'factions', dir: 'settings.factions', label: '勢力' },
  { key: 'world', dir: 'settings.world', label: '世界觀' },
];
const LOOSE_SUFFIXES = ['星系', '星域', '星區', '市', '家'];
const PUNCT_RE = /[\s・·•\-—－_()（）「」『』＝]/gu;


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


function entryFiles(dir) {
  if (!isDir(dir)) return [];
  const names = fs.readdirSync(dir)
    .filter((name) => !name.startsWith('_') && isFile(path.join(dir, name)))
    .filter((name) => name.endsWith('.md') || name.endsWith('.json'))
    .sort((left, right) => left.localeCompare(right));
  const json = names.filter((name) => name.endsWith('.json'));
  const covered = new Set(json.map((name) => path.basename(name, '.json')));
  const markdown = names.filter((name) => name.endsWith('.md') && !covered.has(path.basename(name, '.md')));
  return [...json.map((name) => ({ name, json: true })), ...markdown.map((name) => ({ name, json: false }))];
}


/** One entry from a JSON document (canonical) or a Markdown legacy file. */
function readEntry(file, group, dir, layout) {
  if (file.json) {
    const document = JSON.parse(fs.readFileSync(path.join(dir, file.name), 'utf8'));
    const stem = path.basename(file.name, '.json');
    const name = typeof document.sections?.identity?.name === 'string' && document.sections.identity.name.trim()
      ? document.sections.identity.name.trim()
      : stem;
    const sections = document.sections !== null && typeof document.sections === 'object' ? document.sections : {};
    const summary = firstLine(document.md_body ?? '')
      || Object.values(sections)
        .map((value) => firstLine(typeof value === 'string' ? value : String(value?.text ?? value?.summary ?? '')))
        .find(Boolean)
      || '';
    return {
      group: group.key,
      label: group.label,
      name,
      aliases: [],
      category: '',
      status: '',
      summary: summary.slice(0, 80),
      path: layout.rel(path.join(dir, file.name)),
    };
  }
  const full = path.join(dir, file.name);
  const { data, body } = parseFrontmatter(fs.readFileSync(full, 'utf8'));
  const stem = path.basename(file.name, '.md');
  return {
    group: group.key,
    label: group.label,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : stem,
    aliases: aliasList(data.aliases),
    category: typeof data.category === 'string' ? data.category : '',
    status: typeof data.status === 'string' ? data.status : '',
    summary: firstLine(body).slice(0, 80),
    path: layout.rel(full),
  };
}


/** Every formal setting entry plus the draft count. JSON documents win over Markdown. */
function readEntries(book) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const formal = [];
  const counts = {};
  for (const group of GROUPS) {
    const dir = layout.dir(group.dir);
    const files = entryFiles(dir);
    counts[group.key] = files.length;
    for (const file of files) formal.push(readEntry(file, group, dir, layout));
  }
  const drafts = countFiles(path.join(root, '.story', 'candidates'), ['.md']);
  return { formal, counts, drafts };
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
    schema_version: 1,
    kind: 'setting-index',
    generated_by: 'story-bible',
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
    jsonSchema.assertValid(INDEX_SCHEMA, document, '設定索引', INDEX_SCHEMA, SCHEMA_REFS);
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


/** Parsed tracking/personal/<x-tag>.json, when that file exists. */
function personalState(root, slug) {
  try {
    const tracking = layoutModule.resolveBookLayout(root).dir('tracking');
    const file = path.join(tracking, 'personal', slug + '.json');
    if (!fs.existsSync(file)) return undefined;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

module.exports = { parseFrontmatter, firstLine, strictNorm, looseNorm, entryFiles, readEntry, readEntries, countFiles, findDuplicates, stable, buildIndex, indexPath, assertIndex, writeIndex, personalState, INDEX_FILE, GROUPS, LOOSE_SUFFIXES, PUNCT_RE };
