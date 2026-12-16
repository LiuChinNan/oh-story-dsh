#!/usr/bin/env node
'use strict';

/**
 * review.js - append an entry to, or list the decisions of, a document's review
 * ledger (core `$defs.Review`).
 *
 * 一份契約、一個工具、三個採用者：world 設定、角色檔案、場景計畫都在自己的
 * `sections.review` 裡帶同一份帳本（candidates／accepted／rejected），不各開一套。
 * 兩條作者定的規則決定這個工具能做什麼：
 *   - 三份清單只追加。已接受的內容只有作者可以編輯或撤回，工具不改寫、不刪除。
 *   - 一個 id 只能出现在三份清單之一。這同时擋住把 accepted 的條目「搬」到
 *     rejected：那是改寫，要作者動手。
 *
 * The library part reads no file and writes none. Only the CLI does file IO, and it
 * writes back only after every check passed, so a refused entry leaves the file
 * untouched, byte for byte. `list` only reads; it never writes the file back.
 *
 * `list` prints the ledger through the shared Decision view (`decision.js`) — the
 * same six-field shape `concept.js list` prints for a concept file. Both tools
 * answer「這一筆准了、否了、還是還沒表態」in one vocabulary, so the two ledgers
 * can be read together and compared entry by entry.
 *
 * CLI:
 *   node review.js append --file <doc.json> --item <item.json> --to candidate|accepted|rejected [--reason <text>] [--json]
 *   node review.js list --file <doc.json> [--json]
 *
 * Exit codes: 0 ok, 1 read, schema or duplicate refusal, 2 usage error.
 *
 * Export:
 *   appendReview(document, item, target) -> a new document with the entry appended
 *   findEntry(document, id)              -> "<list>[<index>]" when that id is already there, else null
 *   decisionViews(document)              -> 三份清單每一筆的 Decision 視圖，順序是 candidates→accepted→rejected
 *   renderDecisionLine(view)             -> list 文字模式的一行（由 decision.js 提供，兩個工具同一種輸出）
 *   TARGETS                              -> the --to values this tool accepts
 */

const fs = require('node:fs');
const path = require('node:path');
const { validate } = require('./json-schema.js');
const { readJsonFile, writeAtomic } = require('./fs-safe.js');
const { fromReviewEntry, renderDecisionLine } = require('./decision.js');

const CORE_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'core.schema.json'), 'utf8')
);
const DEFS = CORE_SCHEMA.$defs;
const SCHEMA_REFS = { 'oh-story/core/v1': CORE_SCHEMA };

/** --to 的值 → 它追加到哪份清單、那一筆照哪個 $defs 驗。 */
const LISTS = {
  candidate: { list: 'candidates', def: 'Candidate.Metadata' },
  accepted: { list: 'accepted', def: 'Candidate.Accepted' },
  rejected: { list: 'rejected', def: 'Candidate.Rejected' },
};
const TARGETS = Object.keys(LISTS);

/** Usage errors exit 2; anything else is a read, schema or refusal error and exits 1. */
class UsageError extends Error {}

const USAGE = [
  '用法：node review.js append --file <doc.json> --item <item.json> --to candidate|accepted|rejected [--reason <text>] [--json]',
  '用法：node review.js list --file <doc.json> [--json]',
  '',
  'append：把一筆條目追加到文件的 sections.review；只追加，不改寫也不刪除既有條目。',
  '  --file      帶有 sections.review 的文件（world／character／scene-plan），讀它也寫回同一個檔（必填）',
  '  --item      一筆條目的 JSON 檔（必填）',
  '  --to        candidate（candidates）／accepted（accepted）／rejected（rejected）（必填）',
  '  --reason    只給 --to rejected 用：沒有時條目自帶 reason，有時以這個值補進條目',
  '  --json      印出更新後三份清單的計數，而不是文字結果',
  'list：讀文件的 sections.review，把三份清單的每一筆轉成同一種 Decision 視圖，只讀不寫。',
  '  --file      要讀的文件（必填）',
  '  --json      印出 Decision 陣列；文字模式一行一筆 `<outcome> <subject> <reason 或 ->`',
  '              帳本是空的就輸出空陣列（不報錯）',
  '',
  '同一個 id 已在三份清單任何一個裡時拒絕並退出 1，檔案不變；',
  '已接受的條目要改成否決或撤回，是作者編輯那份 accepted，這個工具不做。',
  '結束碼：0 成功，1 讀取、驗證或重複被拒（不寫回檔案），2 參數錯誤。',
].join('\n');

const COMMANDS = ['append', 'list'];
const VALUE_FLAGS = ['file', 'item', 'to', 'reason'];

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

/** Report every missing or impossible option at once, so the author fixes them in one pass. */
function missingRequired(options) {
  const problems = [];
  if (options.command === 'list') {
    // list 只讀一個檔案：其他 append 的旗標出現在這裡通常是打錯了子命令。
    if (!options.file) problems.push('必填參數缺失：--file');
    for (const name of ['item', 'to', 'reason']) {
      if (options[name] !== undefined) problems.push('--' + name + ' 只用在 append；list 只讀 --file。');
    }
  } else {
    for (const name of ['file', 'item', 'to']) {
      if (!options[name]) problems.push('必填參數缺失：--' + name);
    }
  }
  if (options.command !== null && !COMMANDS.includes(options.command)) {
    problems.push('不認識的子命令：' + options.command + '，這個工具只有 ' + COMMANDS.join('/'));
  }
  if (options.to && !LISTS[options.to]) {
    problems.push('--to 必須是 ' + TARGETS.join('/') + ' 之一，收到：' + options.to);
  }
  if (options.reason !== undefined && options.to && options.to !== 'rejected') {
    problems.push('--reason 只用在 --to rejected；' + options.to + ' 的條目沒有 reason 欄位。');
  }
  return problems;
}

function usageFailure(problems) {
  process.stderr.write(problems.join('\n') + '\n' + USAGE + '\n');
  return 2;
}

/** The ledger of a document; a file without one yet starts empty, which is a valid Review. */
function reviewOf(document) {
  const sections = document.sections && typeof document.sections === 'object' ? document.sections : {};
  const review = sections.review && typeof sections.review === 'object' ? sections.review : {};
  for (const { list } of Object.values(LISTS)) {
    if (review[list] === undefined) review[list] = [];
  }
  return review;
}

function errorsAgainst(defName, value, label) {
  const found = validate(DEFS[defName], value, CORE_SCHEMA, '$', SCHEMA_REFS);
  if (found.length > 0) {
    throw new Error(label + ' 不符合 core $defs.' + defName + '：' + found.join('；'));
  }
}

/** Name the place an id already sits, so the author can find it in the file. */
function findEntry(document, id) {
  const review = reviewOf(document);
  for (const { list } of Object.values(LISTS)) {
    const index = review[list].findIndex((entry) => entry !== null && typeof entry === 'object' && entry.id === id);
    if (index >= 0) return 'sections.review.' + list + '[' + index + ']';
  }
  return null;
}

/**
 * Return a new document with one entry appended to the chosen list.
 * The document given is never modified, so a refusal costs nothing.
 */
function appendReview(document, item, target) {
  const entry = LISTS[target];
  if (entry === undefined) {
    throw new UsageError('--to 必須是 ' + TARGETS.join('/') + ' 之一，收到：' + JSON.stringify(target));
  }
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error('item 必須是一個 JSON 物件，收到：' + JSON.stringify(item));
  }
  const existing = findEntry(document, item.id);
  if (existing !== null) {
    throw new Error('這份文件的 sections.review 已經有 id「' + item.id + '」：它在 ' + existing + '。三份清單共用一個 id 空間，只追加不重複；要改或撤回請作者自己編輯。');
  }
  errorsAgainst(entry.def, item, 'item');
  const review = reviewOf(document);
  const sections = document.sections && typeof document.sections === 'object' ? document.sections : {};
  const next = {
    ...document,
    sections: { ...sections, review: { ...review, [entry.list]: [...review[entry.list], item] } },
  };
  // Check the ledger that is about to be written, never a half-built file.
  errorsAgainst('Review', next.sections.review, '追加後的 sections.review');
  return next;
}

function countsOf(document) {
  const review = reviewOf(document);
  const counts = {};
  for (const [target, { list }] of Object.entries(LISTS)) counts[target] = review[list].length;
  return counts;
}

/** Read the two files, apply --reason when asked, append, then write the document back. */
function appendFromFiles(options) {
  const document = readJsonFile(options.file, '文件');
  let item = readJsonFile(options.item, 'item 檔');
  if (options.reason !== undefined && options.to === 'rejected') {
    if (item !== null && typeof item === 'object') item = { ...item, reason: options.reason };
  }
  const next = appendReview(document, item, options.to);
  writeAtomic(options.file, JSON.stringify(next, null, 2) + '\n');
  return { document: next, list: LISTS[options.to].list };
}

/**
 * Turn every entry of the three lists into one Decision view (`decision.js`).
 * The order is fixed: candidates, then accepted, then rejected. An id only ever
 * sits in one list, so this list is that document's current answer per decision.
 * A malformed entry names its place in the file instead of throwing a bare
 * type error, so the author can find it.
 */
function decisionViews(document) {
  const review = reviewOf(document);
  const views = [];
  for (const { list } of Object.values(LISTS)) {
    review[list].forEach((entry, index) => {
      try {
        views.push(fromReviewEntry({ list, entry }));
      } catch (error) {
        throw new Error('sections.review.' + list + '[' + index + ']：' + (error && error.message ? error.message : String(error)));
      }
    });
  }
  return views;
}

/** list only reads: a file without a ledger yet is an empty list, not an error. */
function listFromFile(options) {
  return decisionViews(readJsonFile(options.file, '文件'));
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
        list: 'sections.review.' + list,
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
  appendReview,
  findEntry,
  decisionViews,
  renderDecisionLine,
};
