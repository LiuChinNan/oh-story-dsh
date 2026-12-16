#!/usr/bin/env node
'use strict';

/**
 * build-world.js - turn world ledger lines into a chronicle document.
 *
 * A ledger line names a concept with an inline <x-tag> marker and states when it
 * takes effect. A Chronicle.Entry is the same fact in the shipped document shape:
 * which concept, for how long, with what effect. This module only converts and
 * orders; it reads no file and writes none, and it does not merge entries.
 *
 * One rule the conversion must keep: the ledger writes the precision it knows
 * (a year, a quarter, a month or a day), so the entry keeps that precision.
 * Padding a month up to a day would invent a date the author never wrote.
 *
 * The library part reads no file and writes none. Only the CLI does file IO, and
 * it writes the output after the whole document built without an error, so a bad
 * ledger never replaces a good chronicle file.
 *
 * CLI:
 *   node build-world.js --ledger <path> --topic <name> --out <path> [--category <world|character|fiction|asset>] [--json]
 *
 * Exit codes: 0 ok, 1 read or build error, 2 usage error.
 *
 * Export:
 *   toChronicleEntry(parsed, options)   -> one Chronicle.Entry
 *   buildWorldChronicle(lines, options) -> { schema_version, kind, entries }
 */

const fs = require('node:fs');
const { writeAtomic } = require('./fs-safe.js');
const { parseLedgerLine } = require('./world-ledger.js');
const { compareStoryDates, toSortKey } = require('./story-date.js');

/** Open-ended as far as the chronicle schema is concerned. */
const OPEN_ENDED = '9999';
/** Categories the chronicle schema allows. */
const CATEGORIES = ['world', 'character', 'fiction', 'asset'];

/** Render a parsed story date back at the precision it was written with. */
function formatStoryDate(date) {
  const year = String(date.year).padStart(4, '0');
  if (date.precision === 'year') return year;
  if (date.precision === 'quarter') return `${year}-Q${date.quarter}`;
  if (date.precision === 'month') return `${year}-${String(date.month).padStart(2, '0')}`;
  // A day-precision date is exactly what the sort key already spells out.
  return toSortKey(date);
}

function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`build-world: ${field} 必須是非空字串，收到：${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * Convert one parsed ledger line into a Chronicle.Entry.
 * @param {{tags:Array<{id:string,name:string}>, from:object, to:object|null,
 *          active:string|null, effect:string|null}} parsed result of parseLedgerLine
 * @param {{topic:string, category?:string}} options topic is required; category defaults to world
 * @returns {object} a Chronicle.Entry, with no key outside that shape
 */
function toChronicleEntry(parsed, options) {
  if (parsed === null || typeof parsed !== 'object') {
    throw new TypeError(`build-world: toChronicleEntry 需要 parseLedgerLine 的物件，收到：${JSON.stringify(parsed)}`);
  }
  const settings = options === null || typeof options !== 'object' ? {} : options;
  const topic = requireNonEmptyString(settings.topic, 'options.topic');
  const category = settings.category === undefined ? 'world' : settings.category;
  if (!CATEGORIES.includes(category)) {
    throw new TypeError(`build-world: options.category 必須是 ${CATEGORIES.join('/')} 之一，收到：${JSON.stringify(category)}`);
  }
  const tag = Array.isArray(parsed.tags) ? parsed.tags[0] : undefined;
  if (tag === undefined) {
    throw new TypeError('build-world: 這一行沒有 x-tag，無法決定 concept_id，不自帶 id：' + JSON.stringify(parsed.raw ?? null));
  }
  const text = parsed.effect ?? parsed.active;
  if (typeof text !== 'string' || text.length === 0) {
    throw new TypeError('build-world: 這一行沒有生效或效果段落，text 不能是空的：' + JSON.stringify(parsed.raw ?? null));
  }
  return {
    concept_id: tag.id,
    topic,
    name: tag.name,
    active_from: formatStoryDate(parsed.from),
    active_until: parsed.to === null || parsed.to === undefined ? OPEN_ENDED : formatStoryDate(parsed.to),
    effect_id: null,
    text,
    awareness: null,
    visibility: null,
    apply: null,
    category,
  };
}

/** Skip blank lines and Markdown headings before parsing. */
function isSkippable(line) {
  if (typeof line !== 'string') return false;
  const text = line.trim();
  return text.length === 0 || text.startsWith('#');
}

/** Order by story date first, then by concept name; ties keep the ledger order. */
function compareEntries(left, right) {
  const byDate = compareStoryDates(left.from, right.from);
  if (byDate !== 0) return byDate;
  const byName = String(left.entry.name) < String(right.entry.name) ? -1 : String(left.entry.name) > String(right.entry.name) ? 1 : 0;
  return byName;
}

/**
 * Build a chronicle document from ledger lines.
 * @param {Array<string>} lines ledger lines; blank lines and # headings are ignored
 * @param {{topic:string, category?:string}} options
 * @returns {{schema_version:number, kind:string, entries:Array<object>}}
 */
function buildWorldChronicle(lines, options) {
  if (!Array.isArray(lines)) {
    throw new TypeError(`build-world: buildWorldChronicle 需要行的陣列，收到：${JSON.stringify(lines)}`);
  }
  const records = [];
  for (const line of lines) {
    if (isSkippable(line)) continue;
    const parsed = parseLedgerLine(line);
    records.push({ from: parsed.from, entry: toChronicleEntry(parsed, options) });
  }
  records.sort(compareEntries);
  return { schema_version: 1, kind: 'chronicle', entries: records.map((record) => record.entry) };
}

/** Flags that need a value after them. */
const VALUE_FLAGS = ['ledger', 'topic', 'out', 'category'];

class UsageError extends Error {}

const USAGE = [
  '用法：node build-world.js --ledger <path> --topic <name> --out <path> [--category <world|character|fiction|asset>] [--json]',
  '',
  '把世界編年史的 ledger（一行一事件）編成 chronicle JSON。',
  '  --ledger    ledger 檔，UTF-8，一行一事件（必填）',
  '  --topic     chronicle 的分類詞，也是 $TOPIC 檔名（必填）',
  '  --out       輸出檔；沒有 --json 時必填',
  '  --category  world（預設）／character／fiction／asset',
  '  --json      只把文件印到 stdout，不寫檔',
  '',
  '結束碼：0 成功，1 讀取或建置失敗（不留下也不覆蓋輸出檔），2 參數錯誤。',
].join('\n');

/** Read the flags. A bad flag or a missing value is a usage error. */
function parseArgs(argv) {
  const options = { json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (!arg.startsWith('--')) throw new UsageError('不認識的參數：' + arg);
    const name = arg.slice(2);
    if (!VALUE_FLAGS.includes(name)) throw new UsageError('不認識的旗標：--' + name);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError('旗標缺少值：--' + name);
    options[name] = value;
    index += 1;
  }
  return options;
}

/** Report every missing required option, so the author fixes them in one pass. */
function missingRequired(options) {
  const problems = [];
  for (const name of ['ledger', 'topic']) {
    if (!options[name]) problems.push('必填參數缺失：--' + name);
  }
  if (!options.json && !options.out) problems.push('沒有 --json 時 --out 是必填');
  if (options.category !== undefined && !CATEGORIES.includes(options.category)) {
    problems.push('--category 必須是 ' + CATEGORIES.join('/') + ' 之一，收到：' + options.category);
  }
  return problems;
}

function usageFailure(problems) {
  process.stderr.write(problems.join('\n') + '\n' + USAGE + '\n');
  return 2;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return usageFailure([error.message]);
  }
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const problems = missingRequired(options);
  if (problems.length > 0) return usageFailure(problems);

  try {
    const lines = fs.readFileSync(options.ledger, 'utf8').split(/\r?\n/);
    const document = buildWorldChronicle(lines, {
      topic: options.topic,
      category: options.category === undefined ? 'world' : options.category,
    });
    const text = JSON.stringify(document, null, 2) + '\n';
    // Build first, write after: a bad ledger leaves the old file untouched.
    if (options.json) {
      process.stdout.write(text);
      return 0;
    }
    writeAtomic(options.out, text);
    process.stdout.write('wrote ' + options.out + ' (' + document.entries.length + ' entries)\n');
    return 0;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  buildWorldChronicle,
  toChronicleEntry,
};
