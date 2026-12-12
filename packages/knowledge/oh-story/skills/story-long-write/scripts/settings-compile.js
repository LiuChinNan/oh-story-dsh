#!/usr/bin/env node
'use strict';
/**
 * settings-compile.js - settings change log, merge, timeline and integrity check.
 *
 * Four categories share the same shape: world, character, fiction, asset
 * (--category, default world).
 *
 * record    Append one entry to
 *           {book}/.story/settings-log/<category>/<domain>.json.
 *           The id is a stable content id ("sc-" + 16 hex of category,
 *           domain, date, why, effect and source), so recording the same
 *           entry twice is refused instead of overwriting it.
 * merge     Merge the log entries into the subdomain JSON
 *           (default {book}/settings/<category>/<domain>.json) keyed by
 *           entry id. Existing keys are kept; a key with a different value
 *           is a conflict, refused unless --force.
 * timeline  Aggregate every subdomain entry of all four categories into one
 *           timeline (default {book}/settings/world/年月日.json), sorted by
 *           date, then domain, then id. Items are
 *           { date, category, domain, event, effect, refs }; duplicates by id
 *           are merged into one item, conflicting dates are reported and
 *           nothing is written.
 * check     Validate the logs, the subdomain JSON of all four categories
 *           and the timeline: dates parse, every timeline ref resolves to an
 *           existing domain entry, no orphan entries, no duplicate ids or
 *           refs.
 *
 * Entry: { id, date, why, effect, source }
 *   id      stable content id, "sc-" + 16 lowercase hex
 *   date    ISO calendar date YYYY-MM-DD
 *   why     why the setting changed (event in the timeline)
 *   effect  what the setting now says
 *   source  optional reference (chapter, file, decision); null when absent
 *
 * CLI:
 *   node settings-compile.js record   --book <dir> [--category world|character|fiction|asset] --domain <id> --date YYYY-MM-DD --why <text> --effect <text> [--source <text>]
 *   node settings-compile.js merge    --book <dir> [--category world|character|fiction|asset] --domain <id> [--target <path>] [--force]
 *   node settings-compile.js timeline --book <dir> [--out <path>]
 *   node settings-compile.js check    --book <dir> [--json]
 *
 * Paths are book-relative and must stay inside the book directory.
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');

const CATEGORIES = ['world', 'character', 'fiction', 'asset'];
const LOG_DIR = '.story/settings-log';
const SETTINGS_DIR = 'settings';
const TIMELINE_BASENAME = '年月日.json';
const TIMELINE_FILE = `${SETTINGS_DIR}/world/${TIMELINE_BASENAME}`;
const ID_RE = /^sc-[0-9a-f]{16}$/u;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/u;
const REF_RE = /^([a-z]+)\/([^/]+)#(sc-[0-9a-f]{16})$/u;

class SettingsCompileError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'SettingsCompileError';
    if (details !== undefined) this.details = details;
  }
}

class UsageError extends SettingsCompileError {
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

/** A calendar date that exists: 2026-02-30 is refused, not silently rolled over. */
function parseDate(text, label) {
  if (typeof text !== 'string' || !DATE_RE.test(text)) {
    throw new SettingsCompileError(label + ' 必須是 YYYY-MM-DD：' + String(text));
  }
  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new SettingsCompileError(label + ' 不是有效日期：' + text);
  }
  return text;
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new SettingsCompileError('缺少 ' + label);
  }
  return value.trim();
}

/** A domain id is one file stem: no separators, no dot segments, no .json suffix. */
function requireDomain(domain) {
  if (typeof domain !== 'string' || domain.trim() === '') throw new UsageError('缺少 --domain');
  if (domain !== domain.trim()) throw new SettingsCompileError('domain 前後不可有空白：' + JSON.stringify(domain));
  if (domain === '.' || domain === '..' || /[/\\\0]/u.test(domain)) {
    throw new SettingsCompileError('domain 必須是單一安全檔名：' + domain);
  }
  if (domain.endsWith('.json')) throw new SettingsCompileError('domain 不要帶 .json：' + domain);
  return domain;
}

/** One of the four settings categories; world when omitted. */
function requireCategory(category) {
  if (category === undefined || category === null || category === '') return 'world';
  if (!CATEGORIES.includes(category)) {
    throw new SettingsCompileError('category 必須是 ' + CATEGORIES.join('/') + '：' + String(category));
  }
  return category;
}

function requireBook(book) {
  if (typeof book !== 'string' || book.trim() === '') throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new SettingsCompileError('書目錄不存在：' + root);
  return root;
}

function resolvePath(book, relative, label) {
  return fsSafe.resolveInside(book, relative, label, { ErrorClass: SettingsCompileError });
}

/** Stable content id: same category, domain and entry text always produce the same id. */
function entryId(category, domain, entry) {
  const payload = JSON.stringify([category, domain, entry.date, entry.why, entry.effect, entry.source ?? null]);
  return 'sc-' + crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

/** One stored entry with a fixed key order and validated fields. */
function normalizeEntry(raw, label) {
  if (!isObject(raw)) throw new SettingsCompileError(label + ' 不是物件');
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) {
    throw new SettingsCompileError(label + ' id 不合法：' + String(raw.id));
  }
  return {
    id: raw.id,
    date: parseDate(raw.date, label + ' date'),
    why: requireText(raw.why, label + ' why'),
    effect: requireText(raw.effect, label + ' effect'),
    source: raw.source === null || raw.source === undefined ? null : requireText(raw.source, label + ' source'),
  };
}

function logPath(book, category, domain) {
  return resolvePath(book, `${LOG_DIR}/${category}/${domain}.json`, 'settings-log 路徑').target;
}

/** Read one domain log; a missing log is empty, a malformed or duplicated one is an error. */
function readLog(book, category, domain) {
  const file = logPath(book, category, domain);
  if (!fs.existsSync(file)) return { file, entries: [] };
  const data = fsSafe.readJsonFile(file, 'settings log', { ErrorClass: SettingsCompileError });
  const list = Array.isArray(data)
    ? data
    : isObject(data) && data.kind === 'settings-log' && Array.isArray(data.entries) ? data.entries : null;
  if (list === null) throw new SettingsCompileError('settings log 必須是陣列或 kind: settings-log 的文件：' + file);
  const entries = list.map((entry, index) => normalizeEntry(entry, `settings log[${index}]`));
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) throw new SettingsCompileError('settings log 有重複 id ' + entry.id + '：' + file);
    seen.add(entry.id);
  }
  return { file, entries };
}

/** Append one entry; an existing id is never overwritten. */
function record(book, options = {}) {
  const root = requireBook(book);
  const category = requireCategory(options.category);
  const domain = requireDomain(options.domain);
  const date = parseDate(options.date, '--date');
  const why = requireText(options.why, '--why');
  const effect = requireText(options.effect, '--effect');
  const source = options.source === undefined || options.source === null ? null : requireText(options.source, '--source');
  const entry = { id: entryId(category, domain, { date, why, effect, source }), date, why, effect, source };
  const { file, entries } = readLog(root, category, domain);
  if (entries.some((existing) => existing.id === entry.id)) {
    throw new SettingsCompileError('條目已存在，不覆寫：' + entry.id);
  }
  entries.push(entry);
  fsSafe.writeAtomic(file, JSON.stringify({ schema_version: 1, kind: 'settings-log', category, domain, entries }, null, 2) + '\n');
  return { file, entry, count: entries.length };
}

function deepEqual(left, right) {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((value, index) => deepEqual(value, right[index]));
  }
  if (isObject(left) && isObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) return false;
    return leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]));
  }
  return false;
}

/** Merge the log entries into the subdomain JSON; conflicts refuse the whole merge unless forced. */
function merge(book, options = {}) {
  const root = requireBook(book);
  const category = requireCategory(options.category);
  const domain = requireDomain(options.domain);
  const { file: log, entries } = readLog(root, category, domain);
  const targetRel = options.target === undefined ? `${SETTINGS_DIR}/${category}/${domain}.json` : options.target;
  const target = resolvePath(root, targetRel, 'target');
  if (!target.relative.endsWith('.json')) throw new SettingsCompileError('target 必須是 .json：' + targetRel);
  let document = {};
  if (fs.existsSync(target.target)) {
    document = fsSafe.readJsonFile(target.target, 'target', { ErrorClass: SettingsCompileError });
    if (!isObject(document)) throw new SettingsCompileError('target 必須是 JSON 物件：' + target.relative);
  }
  const added = [];
  const kept = [];
  const forced = [];
  const conflicts = [];
  for (const entry of entries) {
    const value = { date: entry.date, why: entry.why, effect: entry.effect, source: entry.source };
    if (!Object.prototype.hasOwnProperty.call(document, entry.id)) {
      document[entry.id] = value;
      added.push(entry.id);
    } else if (deepEqual(document[entry.id], value)) {
      kept.push(entry.id);
    } else if (options.force === true) {
      document[entry.id] = value;
      forced.push(entry.id);
    } else {
      conflicts.push({ id: entry.id, existing: document[entry.id], incoming: value });
    }
  }
  if (conflicts.length > 0) {
    throw new SettingsCompileError('merge 有 ' + String(conflicts.length) + ' 筆衝突，未寫入（--force 可覆寫）：' + target.relative, {
      conflicts,
    });
  }
  if (entries.length > 0 || fs.existsSync(target.target)) {
    fsSafe.writeAtomic(target.target, JSON.stringify(document, null, 2) + '\n');
  }
  return { log, target: target.target, added, kept, forced };
}

/** Every subdomain entry of the four categories, skipping the timeline output itself. */
function collectDomainEntries(book, outTarget) {
  const collected = [];
  for (const category of CATEGORIES) {
    const dir = path.join(book, SETTINGS_DIR, category);
    if (!isDir(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.json')) continue;
      const file = path.join(dir, name);
      if (path.resolve(file) === path.resolve(outTarget)) continue;
      const domain = name.slice(0, -'.json'.length);
      let document;
      try {
        document = fsSafe.readJsonFile(file, 'subdomain', { ErrorClass: SettingsCompileError });
      } catch (error) {
        throw new SettingsCompileError(error.message + '（timeline 跳過不了壞檔，先修好或移走）');
      }
      if (!isObject(document)) continue;
      for (const [key, value] of Object.entries(document)) {
        if (!ID_RE.test(key)) continue;
        if (!isObject(value)) throw new SettingsCompileError(`${category}/${domain}#${key} 條目不是物件`);
        collected.push({ category, domain, ...normalizeEntry({ id: key, ...value }, `${category}/${domain}#${key}`) });
      }
    }
  }
  return collected;
}

/** Aggregate every subdomain entry into one sorted, id-deduplicated timeline. */
function timeline(book, options = {}) {
  const root = requireBook(book);
  const outRel = options.out === undefined ? TIMELINE_FILE : options.out;
  const out = resolvePath(root, outRel, 'out');
  if (!out.relative.endsWith('.json')) throw new SettingsCompileError('out 必須是 .json：' + outRel);
  const collected = collectDomainEntries(root, out.target);
  const groups = new Map();
  for (const entry of collected) {
    const group = groups.get(entry.id) ?? [];
    group.push(entry);
    groups.set(entry.id, group);
  }
  const conflicts = [];
  const rows = [];
  let duplicates = 0;
  for (const [id, group] of groups) {
    if (group.length > 1) duplicates += 1;
    const dates = [...new Set(group.map((entry) => entry.date))].sort();
    const locations = [...new Set(group.map((entry) => `${entry.category}/${entry.domain}`))].sort();
    if (dates.length > 1) {
      conflicts.push({ id, dates, locations });
      continue;
    }
    const ordered = [...group].sort(
      (left, right) => left.category.localeCompare(right.category) || left.domain.localeCompare(right.domain)
    );
    rows.push({
      id,
      date: dates[0],
      category: ordered[0].category,
      domain: ordered[0].domain,
      event: ordered[0].why,
      effect: ordered[0].effect,
      refs: locations.map((location) => `${location}#${id}`),
    });
  }
  if (conflicts.length > 0) {
    throw new SettingsCompileError('timeline 有 ' + String(conflicts.length) + ' 筆 id 日期衝突，未寫入', { conflicts });
  }
  rows.sort((left, right) => left.date.localeCompare(right.date) || left.domain.localeCompare(right.domain) || left.id.localeCompare(right.id));
  const items = rows.map(({ id, date, category, domain, event, effect, refs }) => ({ date, category, domain, event, effect, refs }));
  fsSafe.writeAtomic(out.target, JSON.stringify(items, null, 2) + '\n');
  return { out: out.target, items, duplicates, entries: collected.length };
}

/** Validate dates, references, orphans and duplicates across logs, domains and timeline. */
function check(book) {
  const root = requireBook(book);
  const errors = [];
  const counts = { logs: 0, logEntries: 0, domains: 0, domainEntries: 0, timelineItems: 0, refs: 0 };
  for (const category of CATEGORIES) {
    const logDir = path.join(root, LOG_DIR, category);
    if (!isDir(logDir)) continue;
    for (const name of fs.readdirSync(logDir).sort()) {
      if (!name.endsWith('.json')) continue;
      counts.logs += 1;
      try {
        const domain = requireDomain(name.slice(0, -'.json'.length));
        counts.logEntries += readLog(root, category, domain).entries.length;
      } catch (error) {
        errors.push(`log ${category}/${name}：` + error.message);
      }
    }
  }
  const entries = new Map();
  const timelineFile = path.join(root, TIMELINE_FILE);
  for (const category of CATEGORIES) {
    const dir = path.join(root, SETTINGS_DIR, category);
    if (!isDir(dir)) continue;
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.json')) continue;
      const file = path.join(dir, name);
      if (path.resolve(file) === path.resolve(timelineFile)) continue;
      const domain = name.slice(0, -'.json'.length);
      let document;
      try {
        document = fsSafe.readJsonFile(file, 'subdomain', { ErrorClass: SettingsCompileError });
      } catch (error) {
        errors.push(`domain ${category}/${name}：` + error.message);
        continue;
      }
      if (!isObject(document)) continue;
      let found = 0;
      for (const [key, value] of Object.entries(document)) {
        if (!ID_RE.test(key)) continue;
        found += 1;
        if (!isObject(value)) {
          errors.push(`${category}/${domain}#${key} 條目不是物件`);
          continue;
        }
        let entry;
        try {
          entry = normalizeEntry({ id: key, ...value }, `${category}/${domain}#${key}`);
        } catch (error) {
          errors.push(error.message);
          continue;
        }
        counts.domainEntries += 1;
        const previous = entries.get(key);
        if (previous !== undefined) errors.push(`重複 id ${key}：${previous.category}/${previous.domain} 與 ${category}/${domain}`);
        else entries.set(key, { category, domain, entry });
      }
      if (found > 0) counts.domains += 1;
    }
  }
  if (fs.existsSync(timelineFile)) {
    let items;
    try {
      items = fsSafe.readJsonFile(timelineFile, 'timeline', { ErrorClass: SettingsCompileError });
    } catch (error) {
      errors.push('timeline：' + error.message);
    }
    if (items !== undefined) {
      if (!Array.isArray(items)) {
        errors.push('timeline 必須是陣列');
      } else {
        const referenced = new Set();
        items.forEach((item, index) => {
          counts.timelineItems += 1;
          const label = `timeline[${String(index)}]`;
          if (!isObject(item)) {
            errors.push(label + ' 不是物件');
            return;
          }
          try {
            parseDate(item.date, label + ' date');
          } catch (error) {
            errors.push(error.message);
          }
          if (!CATEGORIES.includes(item.category)) errors.push(label + ' category 不合法：' + String(item.category));
          if (!Array.isArray(item.refs) || item.refs.length === 0) {
            errors.push(label + ' 缺少 refs');
            return;
          }
          for (const ref of item.refs) {
            counts.refs += 1;
            const match = REF_RE.exec(String(ref));
            if (match === null) {
              errors.push(label + ' ref 格式錯誤：' + String(ref));
              continue;
            }
            const [, category, domain, id] = match;
            if (!CATEGORIES.includes(category)) {
              errors.push(label + ' ref 領域不合法：' + ref);
              continue;
            }
            const source = entries.get(id);
            if (source === undefined) errors.push(label + ' ref 指向不存在的條目：' + ref);
            else if (source.category !== category) errors.push(label + ' ref 領域不符：' + ref + '（實際 ' + source.category + '）');
            else if (source.domain !== domain) errors.push(label + ' ref 網域不符：' + ref + '（實際 ' + source.domain + '）');
            else if (source.entry.date !== item.date) errors.push(label + ' ref 日期不符：' + ref + '（' + item.date + ' vs ' + source.entry.date + '）');
            if (referenced.has(ref)) errors.push(label + ' 重複 ref：' + ref);
            referenced.add(ref);
          }
        });
        for (const [id, { category, domain }] of entries) {
          const ref = `${category}/${domain}#${id}`;
          if (!referenced.has(ref)) errors.push('孤兒條目（timeline 未引用）：' + ref);
        }
      }
    }
  }
  return { ok: errors.length === 0, counts, errors };
}


function usage() {
  process.stdout.write(
    'Usage: node settings-compile.js <record|merge|timeline|check> --book <dir> [options]\n'
    + '  record   [--category world|character|fiction|asset] --domain <id> --date YYYY-MM-DD --why <text> --effect <text> [--source <text>]\n'
    + '  merge    [--category world|character|fiction|asset] --domain <id> [--target <path>] [--force]\n'
    + '  timeline [--out <path>]\n'
    + '  check    [--json]\n'
  );
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    if (argument === '--force') {
      options.force = true;
      continue;
    }
    if (argument === '--json') {
      options.json = true;
      continue;
    }
    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }
    if (!argument.startsWith('--')) throw new UsageError('未知參數：' + argument);
    const value = rest[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(argument + ' 需要值');
    index += 1;
    options[argument.slice(2)] = value;
  }
  return { command, options };
}

function requireOptions(options, names) {
  for (const name of names) {
    if (options[name] === undefined) throw new UsageError('缺少 --' + name);
  }
}

function run(argv) {
  const { command, options } = parseArgs(argv);
  if (command === undefined || command === '--help' || command === '-h' || options.help === true) {
    usage();
    return 0;
  }
  if (command === 'record') {
    requireOptions(options, ['book', 'domain', 'date', 'why', 'effect']);
    const result = record(options.book, options);
    process.stdout.write('recorded ' + result.entry.id + ' -> ' + result.file + '（' + String(result.count) + ' 筆）\n');
    return 0;
  }
  if (command === 'merge') {
    requireOptions(options, ['book', 'domain']);
    const result = merge(options.book, options);
    process.stdout.write(
      'merged into ' + result.target + '（added ' + String(result.added.length) + ', kept ' + String(result.kept.length) + ', forced ' + String(result.forced.length) + '）\n'
    );
    return 0;
  }
  if (command === 'timeline') {
    requireOptions(options, ['book']);
    const result = timeline(options.book, options);
    process.stdout.write('timeline ' + result.out + '（' + String(result.items.length) + ' items, ' + String(result.duplicates) + ' duplicate ids merged）\n');
    return 0;
  }
  if (command === 'check') {
    requireOptions(options, ['book']);
    const report = check(options.book);
    if (options.json === true) {
      process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    } else {
      for (const error of report.errors) process.stderr.write('settings-compile: ' + error + '\n');
      process.stdout.write(
        'settings-compile check ' + (report.ok ? 'OK' : 'FAILED')
        + '（logs ' + String(report.counts.logs) + ', log entries ' + String(report.counts.logEntries)
        + ', domains ' + String(report.counts.domains) + ', domain entries ' + String(report.counts.domainEntries)
        + ', timeline items ' + String(report.counts.timelineItems) + ', refs ' + String(report.counts.refs) + '）\n'
      );
    }
    return report.ok ? 0 : 1;
  }
  throw new UsageError('未知指令：' + command);
}

function main(argv) {
  try {
    return run(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(error.message + '\n');
      usage();
      return 2;
    }
    if (error instanceof SettingsCompileError) {
      process.stderr.write(error.message + '\n');
      for (const conflict of error.details?.conflicts ?? []) {
        if (conflict.dates !== undefined) {
          process.stderr.write('  ' + conflict.id + '：' + conflict.dates.join(' / ') + '（' + conflict.locations.join(', ') + '）\n');
        } else {
          process.stderr.write('  ' + conflict.id + '：' + JSON.stringify(conflict.existing) + ' != ' + JSON.stringify(conflict.incoming) + '\n');
        }
      }
      return 1;
    }
    throw error;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = {
  CATEGORIES,
  DATE_RE,
  ID_RE,
  SettingsCompileError,
  UsageError,
  check,
  entryId,
  merge,
  record,
  timeline,
};
