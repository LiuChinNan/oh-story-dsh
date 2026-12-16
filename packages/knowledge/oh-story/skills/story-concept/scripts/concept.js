#!/usr/bin/env node
'use strict';

/**
 * concept.js - append one phase to a concept document's three ledgers.
 *
 * 概念檔有三個 phase 清單：accepted_items（作者已同意）、current_proposal（等作者
 * 表態的候選）、rejected_items（已否決，連同 reason）。兩條作者定的規則決定這個工具
 * 能做什麼：
 *   - accepted_items 只能追加。只有作者可以編輯或撤回一條已同意的 phase，所以這個
 *     工具只追加，不改寫、不刪除任何既有條目。
 *   - 一個 phase 由它的完整內容識別，同一個 phase 只能出現在三個清單之一。這同時
 *     擋住把 accepted 的 phase「搬」到 rejected：那是改寫，要作者動手。
 *
 * The library part reads no file and writes none. Only the CLI does file IO, and
 * it writes the concept back only after every check passed, so a refused phase
 * leaves the existing file untouched.
 *
 * CLI:
 *   node concept.js append --file <concept.json> --phase <phase.json> --to accepted|candidate|rejected [--json]
 *
 * Exit codes: 0 ok, 1 read, schema or duplicate refusal, 2 usage error.
 *
 * Export:
 *   appendPhase(document, phase, target) -> a new document with the phase appended
 *   findPhase(document, phase)           -> "<list>[<index>]" when it is already there, else null
 *   TARGETS                              -> the --to values this tool accepts
 */

const fs = require('node:fs');
const path = require('node:path');
const { assertValid } = require('./json-schema.js');
const { readJsonFile, writeAtomic } = require('./fs-safe.js');

const CONCEPT_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'concept.schema.json'), 'utf8')
);

/** --to 的值 → 它追加到哪個清單。 */
const LISTS = {
  accepted: 'accepted_items',
  candidate: 'current_proposal',
  rejected: 'rejected_items',
};
const TARGETS = Object.keys(LISTS);

/** Usage errors exit 2; anything else is a read, schema or refusal error and exits 1. */
class UsageError extends Error {}

const USAGE = [
  '用法：node concept.js append --file <concept.json> --phase <phase.json> --to accepted|candidate|rejected [--json]',
  '',
  '把一個 phase 追加到概念檔的其中一個清單；只追加，不改寫也不刪除既有條目。',
  '  append      唯一的子命令',
  '  --file      概念檔（kind: concept），讀它也寫回同一個檔（必填）',
  '  --phase     一個 Concept.Phase 的 JSON 檔（必填）',
  '  --to        accepted（accepted_items）／candidate（current_proposal）／rejected（rejected_items）（必填）',
  '  --json      印出更新後的三個清單計數，而不是文字結果',
  '',
  '同一個 phase 已在三個清單任何一個裡時拒絕並退出 1，檔案不變；',
  '已接受的 phase 想改成否決，要作者自己編輯，這個工具不做。',
  '結束碼：0 成功，1 讀取、驗證或重複被拒（不寫回檔案），2 參數錯誤。',
].join('\n');

const VALUE_FLAGS = ['file', 'phase', 'to'];

/** Read the flags. A bad flag or a missing value is a usage error. */
function parseArgs(argv) {
  const options = { json: false };
  let command = null;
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
    if (!arg.startsWith('--')) {
      if (command !== null) throw new UsageError('只接受一個子命令，收到第二個：' + arg);
      command = arg;
      continue;
    }
    const name = arg.slice(2);
    if (!VALUE_FLAGS.includes(name)) throw new UsageError('不認識的旗標：--' + name);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError('旗標缺少值：--' + name);
    options[name] = value;
    index += 1;
  }
  options.command = command;
  return options;
}

/** Report every missing required option, so the author fixes them in one pass. */
function missingRequired(options) {
  const problems = [];
  for (const name of ['file', 'phase', 'to']) {
    if (!options[name]) problems.push('必填參數缺失：--' + name);
  }
  if (options.command !== null && options.command !== 'append') {
    problems.push('不認識的子命令：' + options.command + '，這個工具只有 append');
  }
  if (options.to && !LISTS[options.to]) {
    problems.push('--to 必須是 ' + TARGETS.join('/') + ' 之一，收到：' + options.to);
  }
  return problems;
}

function usageFailure(problems) {
  process.stderr.write(problems.join('\n') + '\n' + USAGE + '\n');
  return 2;
}

/**
 * A phase is the same phase whatever order its keys were written in, so compare a
 * sorted-key form instead of the raw bytes.
 */
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

/** Name the place a phase already sits, so the author can find it in the file. */
function findPhase(document, phase) {
  const wanted = canonical(phase);
  for (const list of Object.values(LISTS)) {
    const items = Array.isArray(document[list]) ? document[list] : [];
    const index = items.findIndex((item) => canonical(item) === wanted);
    if (index >= 0) return list + '[' + index + ']';
  }
  return null;
}

/**
 * Return a new document with one phase appended to the chosen list.
 * The document given is never modified, so a refusal costs nothing.
 */
function appendPhase(document, phase, target) {
  const list = LISTS[target];
  if (list === undefined) {
    throw new UsageError('--to 必須是 ' + TARGETS.join('/') + ' 之一，收到：' + JSON.stringify(target));
  }
  const existing = findPhase(document, phase);
  if (existing !== null) {
    throw new Error('概念檔裡已經有同一個 phase：' + existing + '。三個清單共用一套 phase 身分，只追加不重複；要改或撤回請作者自己編輯。');
  }
  const items = Array.isArray(document[list]) ? document[list] : [];
  return { ...document, [list]: [...items, phase] };
}

/** Read the two files, validate both, append, then write the concept back. */
function appendFromFiles(options) {
  const document = readJsonFile(options.file, '概念檔');
  const phase = readJsonFile(options.phase, 'phase 檔');
  assertValid(CONCEPT_SCHEMA, document, '概念檔 ' + options.file, CONCEPT_SCHEMA);
  assertValid(CONCEPT_SCHEMA.$defs['Concept.Phase'], phase, 'phase 檔 ' + options.phase, CONCEPT_SCHEMA);
  const next = appendPhase(document, phase, options.to);
  // Check the document that is about to be written, never a half-built file.
  assertValid(CONCEPT_SCHEMA, next, '追加後的概念檔 ' + options.file, CONCEPT_SCHEMA);
  writeAtomic(options.file, JSON.stringify(next, null, 2) + '\n');
  return { document: next, list: LISTS[options.to] };
}

function countsOf(document) {
  const counts = {};
  for (const [target, list] of Object.entries(LISTS)) counts[target] = (document[list] || []).length;
  return counts;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return usageFailure([error.message]);
  }
  if (options.help || options.command === null) {
    const problems = options.command === null && !options.help ? ['缺少子命令：append'] : [];
    process.stderr.write((problems.length ? problems.join('\n') + '\n' + USAGE : USAGE) + '\n');
    return options.help ? 0 : 2;
  }
  const problems = missingRequired(options);
  if (problems.length > 0) return usageFailure(problems);

  try {
    const { document, list } = appendFromFiles(options);
    const counts = countsOf(document);
    if (options.json) {
      process.stdout.write(JSON.stringify({
        file: options.file,
        to: options.to,
        list,
        appended: 1,
        counts,
      }) + '\n');
      return 0;
    }
    process.stdout.write('appended ' + options.to + ' (' + counts[options.to] + ' total)\n');
    return 0;
  } catch (error) {
    if (error instanceof UsageError) return usageFailure([error.message]);
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  TARGETS,
  appendPhase,
  findPhase,
};
