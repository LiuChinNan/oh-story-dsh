#!/usr/bin/env node
'use strict';
/**
 * tracking_project.js - project the tracking ledger's living state into
 * per-character JSON documents.
 *
 * First slice of the tracking entry-file migration: one character at a time.
 * The ledger is only read here, never written. Authority order: a trusted
 * entry file (tracking/characters/<name>.json signed with
 * origin: "tracking-commit" and carrying a sections object) is the authority;
 * the ledger's character_snapshots / characters map is the fallback for books
 * that have no entry files yet.
 *
 *   tracking/_tracking-state.json -> tracking/characters/<name>.json
 *   tracking/characters/<name>.json (trusted) -> already authoritative
 *
 * Existing documents are never overwritten unless identical (unchanged) or
 * --force is given (update), and a trusted entry file is never replaced by a
 * ledger projection of itself: that row reports unchanged and skips the write.
 *
 * CLI:
 *   node tracking_project.js project --book <dir> --target tracking-character-state:<name> [--apply] [--force] [--json]
 *
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const layoutModule = require('./layout.js');
const { UsageError, isDir, isFile, isObject, parseArgs, requiredOption } = require('./support.js');
const { mintXTag } = require('./x-tag.js');

const SCHEMA = 'story-tracking-project/v1';
const TARGET_KIND = 'tracking-character-state';

class TrackingProjectError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TrackingProjectError';
  }
}

function loadSchema(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', name), 'utf8'));
}

const CHARACTER_SCHEMA = loadSchema('tracking-character.schema.json');
const CORE_SCHEMA = loadSchema('core.schema.json');
const INTIMACY_SCHEMA = loadSchema('intimacy.module.schema.json');
const SCHEMA_REFS = { ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')), 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/intimacy/v1': INTIMACY_SCHEMA };

function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new TrackingProjectError('書目錄不存在：' + root);
  return root;
}

/** One safe file component: no separators, no traversal, no NUL. */
function isSafeName(id) {
  return typeof id === 'string' && id.trim() !== '' && id !== '.' && id !== '..' && !/[/\\\0]/u.test(id);
}

function safeName(id) {
  if (!isSafeName(id)) throw new TrackingProjectError('target id 不是安全的檔名：' + String(id));
  return id;
}

function parseTarget(text) {
  if (typeof text !== 'string' || !text.trim()) throw new UsageError('缺少 --target');
  const colon = text.indexOf(':');
  const kind = colon < 0 ? text.trim() : text.slice(0, colon);
  const id = colon < 0 ? null : text.slice(colon + 1);
  if (kind !== TARGET_KIND) {
    throw new TrackingProjectError('不支援的 target：' + text + '（目前只支援 ' + TARGET_KIND + ':<角色名>）');
  }
  return { kind, id: safeName(id) };
}

/** One text value: strings stay, arrays and objects are joined instead of dropped. */
function textOf(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join('；');
  if (typeof value === 'object') return Object.values(value).map(textOf).filter(Boolean).join('；');
  return String(value);
}

/** One list value: entries stay whole, objects keep their JSON rather than vanishing. */
function listOf(value) {
  if (value === undefined || value === null) return [];
  const items = Array.isArray(value) ? value : [value];
  return items
    .map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry)))
    .filter((entry) => entry !== '');
}

function headerOf(ledger, name) {
  // Same title as tracking_commit.js renders, so both producers agree byte for byte.
  const header = { title: name + '｜当前状态' };
  if (Number.isInteger(ledger.state_revision) && ledger.state_revision >= 0) {
    header.state_revision = ledger.state_revision;
  }
  const through = [ledger.last_committed_chapter, ledger.last_chapter]
    .find((number) => Number.isInteger(number) && number >= 1);
  if (through !== undefined) header.through_chapter = through;
  return header;
}

/** Project one normalized snapshot into the tracking-character document. */
function characterDocument(name, snapshot, ledger) {
  return {
    schema_version: 1,
    kind: 'tracking-character',
    id: mintXTag('characters.id', name),
    slug: name,
    origin: 'tracking-migrate',
    sections: {
      identity: textOf(snapshot.identity),
      location: textOf(snapshot.location),
      goal: textOf(snapshot.goal),
      state: textOf(snapshot.state),
      abilities_resources: listOf(snapshot.abilities_resources),
      relationships: listOf(snapshot.relationships),
      beliefs: listOf(snapshot.beliefs),
      open_threads: listOf(snapshot.open_threads),
      header: headerOf(ledger, name),
    },
  };
}

function readLedger(root, layout) {
  const file = layout.path('trackingState');
  if (!isFile(file)) throw new TrackingProjectError('找不到追蹤主帳：' + layout.rel(file));
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new TrackingProjectError('追蹤主帳不是合法 JSON：' + layout.rel(file) + '（' + error.message + '）');
  }
  if (!isObject(ledger)) throw new TrackingProjectError('追蹤主帳必須是 JSON 物件：' + layout.rel(file));
  return ledger;
}

/** The ledger's snapshot map, under either the init name or the stored name. */
function ledgerSnapshots(ledger) {
  if (isObject(ledger.character_snapshots)) return ledger.character_snapshots;
  if (isObject(ledger.characters)) return ledger.characters;
  return {};
}

/** The canonical character entry directory, the same one this tool writes. */
function characterDir(root) {
  return path.join(root, 'tracking', 'characters');
}

/** The x-tag file name of one character entry. */
function characterEntryName(name) {
  return mintXTag('characters.id', name) + '.json';
}

/**
 * A trusted character entry file, or null when it is absent, unreadable or
 * not signed by the commit writer. Only tracking_commit.js sets
 * origin: "tracking-commit"; anything else (including this tool's own
 * tracking-migrate output) is never treated as the authority.
 */
function readTrustedEntry(dir, name) {
  if (!isSafeName(name)) return null;
  for (const fileName of [characterEntryName(name), name + '.json']) {
    const file = path.join(dir, fileName);
    if (!isFile(file)) continue;
    let entry;
    try {
      entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (!isObject(entry) || entry.origin !== 'tracking-commit') continue;
    if (!isObject(entry.sections)) continue;
    return entry;
  }
  return null;
}

/** Characters that already have a trusted entry file. */
function trustedEntryNames(dir) {
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir)
    .filter((fileName) => fileName.endsWith('.json'))
    .map((fileName) => {
      try {
        const entry = JSON.parse(fs.readFileSync(path.join(dir, fileName), 'utf8'));
        return typeof entry.slug === 'string' && entry.slug !== '' ? entry.slug : path.basename(fileName, '.json');
      } catch {
        return null;
      }
    })
    .filter((name) => name !== null && readTrustedEntry(dir, name) !== null);
}

/** Plan or apply one character's entry file. The ledger is only read. */
function projectOne(root, layout, ledger, name, options = {}) {
  const snapshots = ledgerSnapshots(ledger);
  const canonicalDir = characterDir(root);
  const layoutDir = layout.dir('tracking.characters');
  if (path.resolve(layoutDir) !== path.resolve(canonicalDir) && isFile(path.join(layoutDir, name + '.json'))) {
    throw new TrackingProjectError('舊目錄已有同名檔，先跑 migrate-layout：'
      + layout.rel(path.join(layoutDir, name + '.json')));
  }

  const targetFile = path.join(canonicalDir, characterEntryName(name));
  const entry = readTrustedEntry(canonicalDir, name);
  const snapshot = snapshots[name];
  if (!isObject(snapshot)) {
    if (entry === null) throw new TrackingProjectError('找不到角色快照：' + name);
    // 條目檔就是權威：這個檔案已經是它的現況，不由主帳投影覆寫，也不寫入。
    return {
      target: TARGET_KIND + ':' + name,
      path: layout.rel(targetFile),
      action: 'unchanged',
      sections: Object.keys(entry.sections).length,
    };
  }

  const document = characterDocument(name, snapshot, ledger);
  try {
    jsonSchema.assertValid(CHARACTER_SCHEMA, document, 'tracking-character', CHARACTER_SCHEMA, SCHEMA_REFS);
  } catch (error) {
    throw new TrackingProjectError(error.message);
  }

  const targetText = JSON.stringify(document, null, 2) + '\n';
  let action = 'create';
  if (isFile(targetFile)) {
    action = fs.readFileSync(targetFile, 'utf8') === targetText ? 'unchanged' : 'conflict';
    if (action === 'conflict' && options.force === true) action = 'update';
  }
  if (options.apply === true && (action === 'create' || action === 'update')) {
    fsSafe.writeAtomic(targetFile, targetText);
  }
  return {
    target: TARGET_KIND + ':' + name,
    path: layout.rel(targetFile),
    action,
    sections: Object.keys(document.sections).length,
  };
}

/** Plan or apply character entry files. The ledger is only read. */
function projectBookTracking(book, options = {}) {
  const root = requireBook(book);
  const layout = layoutModule.resolveBookLayout(root);
  const ledger = readLedger(root, layout);
  let names;
  if (options.all === true) {
    // 名字集合是主帳快照與可信條目檔的聯集：分割後的主帳可能沒有任何快照。
    const collected = new Set(Object.keys(ledgerSnapshots(ledger)));
    for (const name of trustedEntryNames(characterDir(root))) collected.add(name);
    names = [...collected].sort((left, right) => left.localeCompare(right));
  } else {
    names = [parseTarget(options.target).id];
  }
  return names.map((name) => projectOne(root, layout, ledger, name, options));
}

const USAGE = [
  '用法：',
  '  node tracking_project.js project --book <dir> (--target tracking-character-state:<name> | --all)',
  '                                      [--apply] [--force] [--strict] [--json]',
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
    if (command === 'project') {
      const rows = projectBookTracking(requiredOption(options, 'book'), {
        target: options.values.target,
        all: options.values.all === true,
        apply: options.values.apply === true,
        force: options.values.force === true,
      });
      if (options.json) {
        process.stdout.write(JSON.stringify({ schema: SCHEMA, rows }, null, 2) + '\n');
      } else {
        for (const row of rows) process.stdout.write(row.action + '  ' + row.target + '  ' + row.path + '\n');
      }
      return options.values.strict === true && rows.some((row) => row.action === 'conflict') ? 1 : 0;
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
  SCHEMA,
  TrackingProjectError,
  UsageError,
  characterDocument,
  main,
  parseTarget,
  projectBookTracking,
};
