#!/usr/bin/env node
'use strict';

/**
 * concept.js - append a phase to, or list the decisions of, a concept document.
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
 * leaves the existing file untouched. `list` only reads; it never writes back.
 *
 * `list` prints the three phase lists through the shared Decision view
 * (`decision.js`) — the same six-field shape `review.js list` prints for a
 * document's review ledger. 兩個工具用同一種 list 回答「這一筆准了、否了、還是還沒
 * 表態」，所以概念帳本與文件審核帳本可以逐筆放在一起看。
 *
 * CLI:
 *   node concept.js append --file <concept.json> --phase <phase.json> --to accepted|candidate|rejected [--json]
 *   node concept.js list --file <concept.json> [--json]
 *
 * Exit codes: 0 ok, 1 read, schema or duplicate refusal, 2 usage error.
 *
 * Export:
 *   appendPhase(document, phase, target) -> a new document with the phase appended
 *   findPhase(document, phase)           -> "<list>[<index>]" when it is already there, else null
 *   decisionViews(document)              -> 三個清單每一筆的 Decision 視圖，順序是 accepted_items→current_proposal→rejected_items
 *   TARGETS                              -> the --to values this tool accepts
 */

const fs = require('node:fs');
const path = require('node:path');
const { assertValid } = require('./json-schema.js');
const { readJsonFile, writeAtomic } = require('./fs-safe.js');
const { fromConceptPhase, renderDecisionLine } = require('./decision.js');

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
/**
 * 概念檔的清單欄位名 → `decision.js` 的 list 值。兩邊名字不同（檔面叫
 * accepted_items，視圖叫 accepted），這裡是唯一對照點；順序就是 list 的輸出順序。
 */
const VIEW_LISTS = {
  accepted_items: 'accepted',
  current_proposal: 'current_proposal',
  rejected_items: 'rejected',
};

/** Usage errors exit 2; anything else is a read, schema or refusal error and exits 1. */
class UsageError extends Error {}

const USAGE = [
  '用法：node concept.js append --file <concept.json> --phase <phase.json> --to accepted|candidate|rejected [--json]',
  '用法：node concept.js list --file <concept.json> [--json]',
  '',
  'append：把一個 phase 追加到概念檔的其中一個清單；只追加，不改寫也不刪除既有條目。',
  '  --file      概念檔（kind: concept），讀它也寫回同一個檔（必填）',
  '  --phase     一個 Concept.Phase 的 JSON 檔（必填）',
  '  --to        accepted（accepted_items）／candidate（current_proposal）／rejected（rejected_items）（必填）',
  '  --json      印出更新後的三個清單計數，而不是文字結果',
  'list：讀概念檔的三個清單，把每一筆 phase 轉成同一種 Decision 視圖，只讀不寫。',
  '  --file      要讀的概念檔（必填）',
  '  --json      印出 Decision 陣列；文字模式一行一筆 `<outcome> <subject> <reason 或 ->`',
  '              三個清單都是空的就是空陣列（不報錯）',
  '',
  '同一個 phase 已在三個清單任何一個裡時拒絕並退出 1，檔案不變；',
  '已接受的 phase 想改成否決，要作者自己編輯，這個工具不做。',
  '結束碼：0 成功，1 讀取、驗證或重複被拒（不寫回檔案），2 參數錯誤。',
].join('\n');

const COMMANDS = ['append', 'list'];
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
  if (options.command === 'list') {
    // list 只讀一份概念檔：append 的旗標出現在這裡通常是打錯了子命令。
    if (!options.file) problems.push('必填參數缺失：--file');
    for (const name of ['phase', 'to']) {
      if (options[name] !== undefined) problems.push('--' + name + ' 只用在 append；list 只讀 --file。');
    }
  } else {
    for (const name of ['file', 'phase', 'to']) {
      if (!options[name]) problems.push('必填參數缺失：--' + name);
    }
  }
  if (options.command !== null && !COMMANDS.includes(options.command)) {
    problems.push('不認識的子命令：' + options.command + '，這個工具只有 ' + COMMANDS.join('/'));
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

/**
 * Turn every phase of the three lists into one Decision view (`decision.js`).
 * The order is fixed: accepted_items, then current_proposal, then rejected_items.
 * A phase carries no decision time, so `at` stays null: the concept file does not
 * record when the author agreed, and the view invents nothing.
 * A malformed phase names its place in the file instead of throwing a bare type
 * error, so the author can find it.
 */
function decisionViews(document) {
  const conceptId = document.id;
  if (typeof conceptId !== 'string' || conceptId === '') {
    throw new Error('概念檔缺少 id：沒有它就沒法把 phase 歸到某個概念。');
  }
  const views = [];
  for (const [field, list] of Object.entries(VIEW_LISTS)) {
    const items = Array.isArray(document[field]) ? document[field] : [];
    items.forEach((phase, index) => {
      try {
        views.push(fromConceptPhase({ concept_id: conceptId, list, phase }));
      } catch (error) {
        throw new Error(field + '[' + index + ']：' + (error && error.message ? error.message : String(error)));
      }
    });
  }
  return views;
}

/** list only reads: a concept with empty lists is an empty list, not an error. */
function listFromFile(options) {
  return decisionViews(readJsonFile(options.file, '概念檔'));
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return usageFailure([error.message]);
  }
  if (options.help || options.command === null) {
    const problems = options.command === null && !options.help ? ['缺少子命令：' + COMMANDS.join('/')] : [];
    process.stderr.write((problems.length ? problems.join('\n') + '\n' + USAGE : USAGE) + '\n');
    return options.help ? 0 : 2;
  }
  const problems = missingRequired(options);
  if (problems.length > 0) return usageFailure(problems);

  if (options.command === 'list') {
    try {
      const views = listFromFile(options);
      if (options.json) {
        process.stdout.write(JSON.stringify(views) + '\n');
        return 0;
      }
      if (views.length > 0) process.stdout.write(views.map(renderDecisionLine).join('\n') + '\n');
      return 0;
    } catch (error) {
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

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
  decisionViews,
};
