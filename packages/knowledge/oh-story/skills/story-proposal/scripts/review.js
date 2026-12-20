#!/usr/bin/env node
'use strict';

/**
 * review.js - create, append to, or list the decisions of a review ledger.
 *
 * 一份契約、一個工具、三個採用者：world 設定、角色檔案、場景計畫都不再自己帶
 * 帳本，而是在 `sections.review_id` 放一個 Ref（`review:<id>`）指向獨立主帳
 * `.story/reviews/<kind>/<id>.json`。一個帳本一個檔案，這份工具只寫那個檔案，
 * 不碰採用者的文件；要把 `review_id` 放進設定文件，是寫那份文件時的事。
 * 兩條作者定的規則決定這個工具能做什麼：
 *   - 四份清單（raw_inputs、candidates、accepted、rejected）只追加。已接受的內容只有作者可以編輯或撤回，工具不改寫、不刪除。
 *   - 一個 id 只能出現在帳本的四份清單之一。這同時擋住把 accepted 的條目「搬」到 rejected：那是改寫，要作者動手。
 *
 * The library part reads no file and writes none. Only the CLI does file IO, and it
 * writes back only after every check passed, so a refused entry leaves the ledger
 * untouched, byte for byte. `create` refuses an existing file instead of overwriting
 * it; `list` only reads and never writes anything back.
 *
 * `list` prints the ledger through the shared Decision view (`decision.js`).
 *
 * CLI:
 *   node review.js create  --review <ledger.json> --id <slug> --subject <ref> [--json]
 *   node review.js append  --review <ledger.json> --item <item.json> --to candidate|accepted|rejected|raw-input [--reason <text>] [--json]
 *   node review.js list    --review <ledger.json> [--json]
 *   node review.js context --review <ledger.json> [--raw-input <id>] [--limit <n>] [--json]
 *   node review.js check   --review <ledger.json> [--json]
 *   node review.js decide  --review <ledger.json> --candidate <slug> --id <slug> --decision accept|reject [--reason <text>] [--json]
 *   node review.js pool    --review <ledger.json> [--target <ref>] [--json]
 *   node review.js project --review <ledger.json> [--base <document.json>] [--out <file.json>] [--json]
 *   node review.js seed    --review <ledger.json> --base <document.json> [--subject <ref>] [--id <ledger id>] [--at <timestamp>] [--json]
 *
 * `<ledger.json>` is the ledger file itself, normally `.story/reviews/<kind>/<id>.json`;
 * its file name must be `<id>.json`.
 *
 * Exit codes: 0 ok, 1 read, schema, duplicate or existing-file refusal, 2 usage error.
 *
 * Export:
 *   createLedger(id, subject)              -> an empty Review.Document
 *   appendReview(ledger, item, target)     -> a new ledger with the entry appended
 *   findEntry(ledger, id)                  -> "<list>[<index>]" when that id is already there, else null
 *   decisionViews(ledger)                  -> 三份決策清單每一筆的 Decision 視圖，順序是 candidates→accepted→rejected
 *   contextOf(ledger, {rawInput, limit})   -> 生成前 context：原話、已接受、已否決
 *   checkLedger(ledger)                   -> {ok, errors, counts}：id 唯一、原話引用可解析
 *   decideLedger(ledger, {candidate, id, decision, reason, at}) -> {ledger, item}：接受或否決一個候選
 *   poolOf(ledger, {target})             -> {targets}：每個 target 的候選、已接受池、已否決與 current
 *   formatPool(pool)                     -> pool 文字模式的 Markdown
 *   projectDocument(ledger, {base})      -> {document, source}：把帳本投影成一份文件
 *   seedLedger(base, {subject, id, at})  -> Review.Document：把既有文件的每個段落變成 baseline accepted
 *   summaryOf(ledger, {volume})           -> {volume, targets, totals}：卷末摘要
 *   formatSummary(summary)               -> 摘要文字模式的 Markdown
 *   settleCandidates(ledger, {target, decision, reason, volume, idPrefix, at}) -> {ledger, items}：批次決定
 *   renderDecisionLine(view)               -> list 文字模式的一行（由 decision.js 提供）
 *   formatContext(context)                 -> context 文字模式的 Markdown
 *   TARGETS                                -> the --to values this tool accepts
 */

const fs = require('node:fs');
const path = require('node:path');
const jsonSchema = require('./json-schema.js');
const { validate } = jsonSchema;
const { readJsonFile, writeAtomic } = require('./fs-safe.js');
const { mintLedgerId } = require('./review-ledger.js');
const { fromReviewEntry, renderDecisionLine } = require('./decision.js');

const CORE_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'core.schema.json'), 'utf8')
);
const INTIMACY_SCHEMA = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'references', 'data', 'intimacy.module.schema.json'), 'utf8')
);
const DEFS = CORE_SCHEMA.$defs;
const SCHEMA_REFS = { ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')), 'oh-story/core/v1': CORE_SCHEMA, 'oh-story/intimacy/v1': INTIMACY_SCHEMA };

/** --to 的值 → 它追加到哪份清單、那一筆照哪個 $defs 驗。 */
const LISTS = {
  candidate: { list: 'candidates', def: 'Candidate' },
  accepted: { list: 'accepted', def: 'Candidate.Accepted' },
  rejected: { list: 'rejected', def: 'Candidate.Rejected' },
  'raw-input': { list: 'raw_inputs', def: 'RawInput' },
};
const TARGETS = Object.keys(LISTS);
/** 只有這三份清單是決策；raw_inputs 是作者原話，不進 Decision 視圖。 */
const DECISION_LISTS = ['candidate', 'accepted', 'rejected'];
/** decide 的兩個值：接受或否決。 */
const DECISIONS = ['accept', 'reject'];

/** Usage errors exit 2; anything else is a read, schema or refusal error and exits 1. */
class UsageError extends Error {}

const USAGE = [
  '用法：node review.js create --review <帳本.json> --id <slug> --subject <ref> [--json]',
  '用法：node review.js append --review <帳本.json> --item <item.json> --to candidate|accepted|rejected|raw-input [--reason <text>] [--json]',
  '用法：node review.js list --review <帳本.json> [--json]',
  '用法：node review.js context --review <帳本.json> [--raw-input <id>] [--limit <n>] [--json]',
  '用法：node review.js check --review <帳本.json> [--json]',
  '用法：node review.js decide --review <帳本.json> --candidate <slug> --id <slug> --decision accept|reject [--reason <text>] [--json]',
  '用法：node review.js pool --review <帳本.json> [--target <ref>] [--json]',
  '用法：node review.js project --review <帳本.json> [--base <文件.json>] [--out <檔案.json>] [--json]',
  '用法：node review.js summary --review <帳本.json> [--volume <n>] [--json]',
  '用法：node review.js settle --review <帳本.json> --target <ref> --decision accept|reject [--reason <text>] [--volume <n>] [--id <prefix>] [--json]',
  '用法：node review.js seed --review <帳本.json> --base <文件.json> [--subject <ref>] [--id <帳本 id>] [--at <timestamp>] [--json]',
  '',
  '帳本是獨立主帳，一個帳本一個檔案，位置是 .story/reviews/<kind>/<id>.json；',
  'world／scene-plan／角色文件只在 sections.review_id 放 review:<id> 指向它，這個工具不寫那些文件。',
  'create：寫出一份空帳本（core $defs.Review.Document）。檔案已存在時拒絕，不覆寫既有決定。',
  '  --review    要寫或要讀的帳本檔（必填，檔名必須是 <id>.json）',
  '  --id        帳本的穩定 id（slug，必填）',
  '  --subject   帳本屬於誰，例如 world:w1、character:<x-tag>（必填）',
  'append：把一筆條目追加到帳本的清單之一；只追加，不改寫也不刪除既有條目。',
  '  --item      一筆條目的 JSON 檔（必填）',
  '  --to        candidate（candidates）／accepted（accepted）／rejected（rejected）／raw-input（raw_inputs）（必填）',
  '  --reason    只給 --to rejected 用：沒有時條目自帶 reason，有時以這個值補進條目',
  '  accepted／rejected 條目可用 candidate_slug 指回 candidates 的 id；一個候選最多一個決定，重複或 target 不同都拒絕。',
  '  --json      印出更新後三份清單的計數，而不是文字結果',
  'list：讀帳本，把三份決策清單的每一筆轉成同一種 Decision 視圖，只讀不寫。',
  '  --json      印出 Decision 陣列；文字模式一行一筆 `<outcome> <subject> <reason 或 ->`',
  '              帳本是空的就輸出空陣列（不報錯）',
  'context：生成前的 context，只讀不寫：較早的原話、這次的原話、已接受、已否決（不要重提）。',
  '  --raw-input 指定哪一條是「這次的原話」；省略時取最新一條',
  '  --limit     每份歷史清單最多幾條，預設 20；取最新的一段',
  '  --json      印出結構化 context，而不是 Markdown',
  'check：驗證帳本（schema、四份清單的 id 唯一、候選的原話引用可解析），只讀不寫。',
  'decide：接受或否決一個候選，把決定追加到 accepted 或 rejected；候選本身不動。',
  '  --candidate 要決定的候選 id（candidates 裡的 id，必填）',
  '  --id        這一筆決定的 id（必填，不可與帳本任何條目重複）',
  '  --decision  accept 或 reject（必填）',
  '  --reason    reject 必填；accept 不接受 reason',
  'pool：每個 target 的候選、已接受池與已否決，只讀不寫。',
  '  --target    只看某個 target（完整的 Ref 字串，例如 world:w1#laws）',
  'project：把帳本投影成一份文件，只讀帳本；有 --out 才寫檔。',
  '  --base      選用的基準文件：某個段落還沒有帳本條目時保留它的值（遷移期用）',
  '  --out       投影結果要寫的檔；省略時印到 stdout',
  '  投影規則是帳本順序的最後一條：rejected 不投影，已被決定的候選也不投影。',
  'summary：卷末摘要，只讀不寫：每個 target 的待決候選，加上已接受與已否決的計數。',
  '  --volume    只看條目自己 volume 欄位等於這個卷號的條目；省略時看全部',
  'settle：一次決定同一個 target 的所有待決候選，只追加不搬移。',
  '  --target    要決定的 target（完整 Ref，必填）',
  '  --decision  accept 或 reject（必填）',
  '  --reason    reject 必填；accept 不接受 reason',
  '  --volume    只決定這個卷號的候選',
  '  --id        決定 id 的前綴，預設 acc 或 rej；重複時自動加序號',
  'seed：把一份既有文件的每個段落寫成 baseline accepted 條目，建立它的第一本帳。',
  '  --base      既有文件（必填）；subject 與帳本 id 從它的 kind、id 推出',
  '  --subject   覆寫 subject；省略時是 <kind>:<id>（id 為 null 時用 main）',
  '  --id        覆寫帳本 id；省略時由 subject 鑄出',
  '  --at        baseline 條目的時間；省略時用現在',
  '',
  '同一個 id 已在帳本任何清單裡時拒絕並退出 1，檔案不變；',
  '已接受的條目要改成否決或撤回，是作者編輯那份 accepted，這個工具不做。',
  '結束碼：0 成功，1 讀取、驗證、重複或檔案已存在被拒（不動檔案），2 參數錯誤。',
].join('\n');

const COMMANDS = ['create', 'append', 'list', 'context', 'check', 'decide', 'pool', 'project', 'summary', 'settle', 'seed'];
const VALUE_FLAGS = ['review', 'id', 'subject', 'item', 'to', 'reason', 'raw-input', 'limit', 'candidate', 'decision', 'target', 'base', 'out', 'volume', 'at'];
const REQUIRED_FLAGS = {
  create: ['review', 'id', 'subject'],
  append: ['review', 'item', 'to'],
  list: ['review'],
  context: ['review'],
  check: ['review'],
  decide: ['review', 'candidate', 'id', 'decision'],
  pool: ['review'],
  project: ['review'],
  summary: ['review'],
  settle: ['review', 'target', 'decision'],
  seed: ['review', 'base'],
};
const ALLOWED_FLAGS = {
  create: ['review', 'id', 'subject'],
  append: ['review', 'item', 'to', 'reason'],
  list: ['review'],
  context: ['review', 'raw-input', 'limit'],
  check: ['review'],
  decide: ['review', 'candidate', 'id', 'decision', 'reason'],
  pool: ['review', 'target'],
  project: ['review', 'base', 'out'],
  summary: ['review', 'volume'],
  settle: ['review', 'target', 'decision', 'reason', 'volume', 'id'],
  seed: ['review', 'base', 'subject', 'id', 'at'],
};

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
  const command = options.command;
  if (command !== null && !COMMANDS.includes(command)) {
    problems.push('不認識的子命令：' + command + '，這個工具只有 ' + COMMANDS.join('/'));
    return problems;
  }
  if (command !== null) {
    for (const name of REQUIRED_FLAGS[command]) {
      if (!options[name]) problems.push('必填參數缺失：--' + name);
    }
    for (const name of VALUE_FLAGS) {
      if (options[name] !== undefined && !ALLOWED_FLAGS[command].includes(name)) {
        problems.push('--' + name + ' 不用在 ' + command + '。');
      }
    }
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

/** The three lists of a ledger; a ledger without one yet starts empty. */
function listsOf(ledger) {
  if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)) {
    throw new Error('帳本必須是一個 JSON 物件，收到：' + JSON.stringify(ledger));
  }
  const lists = {};
  for (const { list } of Object.values(LISTS)) {
    lists[list] = Array.isArray(ledger[list]) ? ledger[list] : [];
  }
  return lists;
}

function errorsAgainst(defName, value, label) {
  const document = Object.values(SCHEMA_REFS).find((schema) => schema.$defs?.[defName]);
  const found = validate(document.$defs[defName], value, document, '$', SCHEMA_REFS);
  if (found.length > 0) {
    throw new Error(label + ' 不符合 core $defs.' + defName + '：' + found.join('；'));
  }
}

/** Name the place an id already sits, so the author can find it in the ledger. */
function findEntry(ledger, id) {
  const lists = listsOf(ledger);
  for (const { list } of Object.values(LISTS)) {
    const index = lists[list].findIndex((entry) => entry !== null && typeof entry === 'object' && entry.id === id);
    if (index >= 0) return list + '[' + index + ']';
  }
  return null;
}

/** A fresh ledger: the empty Review.Document `create` writes. */
function createLedger(id, subject) {
  errorsAgainst('Slug', id, '--id');
  errorsAgainst('Ref', subject, '--subject');
  return {
    schema_version: 1,
    kind: 'review',
    id,
    subject,
    raw_inputs: [],
    candidates: [],
    accepted: [],
    rejected: [],
  };
}

/**
 * A decision may settle one candidate: the candidate must exist, carry the same
 * target, and have no other decision yet. An entry without candidate_slug is an
 * author-written decision and is left alone.
 */
function candidateProblems(lists, item) {
  const problems = [];
  if (item.candidate_slug === undefined) return problems;
  const candidate = lists.candidates.find((entry) => entry !== null && entry.id === item.candidate_slug);
  if (!candidate) {
    problems.push('candidate_slug 指不到 candidates 裡的條目：' + item.candidate_slug);
    return problems;
  }
  if (candidate.target !== item.target) {
    problems.push('candidate_slug ' + item.candidate_slug + ' 的 target 是 ' + candidate.target + '，與這一筆的 ' + item.target + ' 不同');
  }
  for (const list of ['accepted', 'rejected']) {
    const at = lists[list].findIndex((entry) => entry !== null && entry.candidate_slug === item.candidate_slug);
    if (at >= 0) problems.push('candidate_slug ' + item.candidate_slug + ' 已經有決定：' + list + '[' + at + ']');
  }
  return problems;
}

/**
 * Return a new ledger with one entry appended to the chosen list.
 * The ledger given is never modified, so a refusal costs nothing.
 */
function appendReview(ledger, item, target) {
  const entry = LISTS[target];
  if (entry === undefined) {
    throw new UsageError('--to 必須是 ' + TARGETS.join('/') + ' 之一，收到：' + JSON.stringify(target));
  }
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error('item 必須是一個 JSON 物件，收到：' + JSON.stringify(item));
  }
  const existing = findEntry(ledger, item.id);
  if (existing !== null) {
    throw new Error('這份帳本已經有 id「' + item.id + '」：它在 ' + existing + '。帳本清單共用一個 id 空間，只追加不重複；要改或撤回請作者自己編輯。');
  }
  errorsAgainst(entry.def, item, 'item');
  const lists = listsOf(ledger);
  if (entry.list === 'accepted' || entry.list === 'rejected') {
    const problems = candidateProblems(lists, item);
    if (problems.length > 0) throw new Error(problems.join('；'));
  }
  const next = { ...ledger, [entry.list]: [...lists[entry.list], item] };
  // Check the ledger that is about to be written, never a half-written file.
  errorsAgainst('Review.Document', next, '追加後的帳本');
  return next;
}

function countsOf(ledger) {
  const lists = listsOf(ledger);
  const counts = {};
  for (const [target, { list }] of Object.entries(LISTS)) counts[target] = lists[list].length;
  return counts;
}

/** Read the two files, apply --reason when asked, append, then write the ledger back. */
function appendFromFiles(options) {
  const ledger = readLedger(options);
  let item = readJsonFile(options.item, 'item 檔');
  if (options.reason !== undefined && options.to === 'rejected') {
    if (item !== null && typeof item === 'object') item = { ...item, reason: options.reason };
  }
  const next = appendReview(ledger, item, options.to);
  writeAtomic(options.review, JSON.stringify(next, null, 2) + '\n');
  return { ledger: next, id: next.id };
}

/** Read the ledger file. Unlike an embedded section, a missing ledger is an error. */
function readLedger(options) {
  return readJsonFile(options.review, '帳本');
}

/** The ledger file must be named after the ledger id: `.story/reviews/<kind>/<id>.json`. */
function checkFileName(reviewFile, id) {
  const base = path.basename(reviewFile);
  if (base !== id + '.json') {
    throw new Error('帳本檔名必須是 <id>.json，也就是 ' + id + '.json；收到：' + base + '。設定文件用 review:' + id + ' 指向它。');
  }
}

/**
 * The decision that settled each candidate, keyed by candidate id. A candidate
 * stays in `candidates` (the ledger is append-only), so read models join it.
 */
function decisionsByCandidate(lists) {
  const decided = new Map();
  for (const [outcome, list] of [['accepted', lists.accepted], ['rejected', lists.rejected]]) {
    for (const entry of list) {
      if (entry !== null && typeof entry === 'object' && typeof entry.candidate_slug === 'string') {
        decided.set(entry.candidate_slug, { id: entry.id, outcome });
      }
    }
  }
  return decided;
}

/**
 * Turn every entry of the decision lists into one Decision view (`decision.js`).
 * The order is fixed: candidates, then accepted, then rejected. An id only ever
 * sits in one list, so this list is that ledger's current answer per decision.
 * A candidate with a decision carries `decided_by` in its extra: the entry stays
 * pending in storage, but the reader sees that it was settled.
 * A malformed entry names its place in the file instead of throwing a bare
 * type error, so the author can find it.
 */
function decisionViews(ledger) {
  const lists = listsOf(ledger);
  const decided = decisionsByCandidate(lists);
  const views = [];
  for (const target of DECISION_LISTS) {
    const { list } = LISTS[target];
    lists[list].forEach((entry, index) => {
      try {
        const view = fromReviewEntry({ list, entry });
        if (list === 'candidates' && decided.has(entry.id)) {
          view.extra = { ...view.extra, decided_by: decided.get(entry.id) };
        }
        views.push(view);
      } catch (error) {
        throw new Error(list + '[' + index + ']：' + (error && error.message ? error.message : String(error)));
      }
    });
  }
  return views;
}

/** The newest N entries: history lists grow forever, and generation needs the latest direction. */
function tail(list, limit) {
  return list.length <= limit ? list : list.slice(list.length - limit);
}

function positiveLimit(value) {
  if (value === undefined) return 20;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new UsageError('--limit 必須是正整數：' + String(value));
  return number;
}

/**
 * The generation context: older author words, the current one, accepted values and
 * the rejection memory. It reads the ledger and writes nothing.
 */
function contextOf(ledger, options = {}) {
  const lists = listsOf(ledger);
  const limit = positiveLimit(options.limit);
  let current = null;
  if (lists.raw_inputs.length > 0) {
    const wanted = options.rawInput;
    current = wanted === undefined
      ? lists.raw_inputs[lists.raw_inputs.length - 1]
      : lists.raw_inputs.find((entry) => entry !== null && entry.id === wanted);
    if (!current) throw new Error('找不到 raw input：' + String(wanted));
  }
  return {
    subject: ledger.subject,
    raw_inputs: { previous: tail(lists.raw_inputs.filter((entry) => entry !== current), limit), current },
    accepted: tail(lists.accepted, limit),
    rejected: tail(lists.rejected, limit),
  };
}

/** One short line for a value that may be a string or a document. */
function oneLine(value) {
  if (typeof value === 'string') return value.replace(/\s+/gu, ' ').trim();
  return JSON.stringify(value);
}

function formatContext(context) {
  const lines = ['## 作者原話（較早）'];
  if (context.raw_inputs.previous.length === 0) lines.push('（無）');
  for (const entry of context.raw_inputs.previous) lines.push('- [' + entry.id + '] ' + oneLine(entry.text));
  lines.push('', '## 這次的原話');
  if (context.raw_inputs.current === null) lines.push('（無）');
  else lines.push('- [' + context.raw_inputs.current.id + '] ' + oneLine(context.raw_inputs.current.text));
  lines.push('', '## 已接受');
  if (context.accepted.length === 0) lines.push('（無）');
  for (const entry of context.accepted) lines.push('- [' + entry.id + '] ' + entry.target + '：' + oneLine(entry.content));
  lines.push('', '## 已否決（不要重提）');
  if (context.rejected.length === 0) lines.push('（無）');
  for (const entry of context.rejected) {
    lines.push('- [' + entry.id + '] ' + entry.target + '：' + oneLine(entry.reason) + '；原文：' + oneLine(entry.content));
  }
  return lines.join('\n') + '\n';
}

/**
 * Validate the ledger and the invariants JSON Schema cannot express: one id space
 * across the four lists, and every candidate's raw-input reference resolves.
 */
function checkLedger(ledger) {
  const errors = [];
  try {
    errorsAgainst('Review.Document', ledger, '帳本');
  } catch (error) {
    errors.push(error.message);
  }
  const lists = listsOf(ledger);
  const seen = new Map();
  for (const { list } of Object.values(LISTS)) {
    lists[list].forEach((entry, index) => {
      if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') return;
      const where = list + '[' + index + ']';
      if (seen.has(entry.id)) errors.push('id 重複：' + entry.id + ' 同時在 ' + seen.get(entry.id) + ' 與 ' + where);
      else seen.set(entry.id, where);
    });
  }
  const rawIds = new Set(lists.raw_inputs.map((entry) => entry?.id));
  lists.candidates.forEach((entry, index) => {
    for (const ref of entry?.from_raw_input_ids ?? []) {
      if (!rawIds.has(ref)) errors.push('candidates[' + index + '].from_raw_input_ids 指向不存在的原話：' + ref);
    }
  });
  const decided = new Map();
  for (const list of ['accepted', 'rejected']) {
    lists[list].forEach((entry, index) => {
      if (entry === null || typeof entry !== 'object' || entry.candidate_slug === undefined) return;
      const where = list + '[' + index + ']';
      const candidate = lists.candidates.find((item) => item !== null && item.id === entry.candidate_slug);
      if (!candidate) errors.push(where + '.candidate_slug 指不到 candidates 裡的條目：' + entry.candidate_slug);
      else if (candidate.target !== entry.target) errors.push(where + '.candidate_slug 的 target 與候選不同：' + candidate.target + ' != ' + entry.target);
      if (decided.has(entry.candidate_slug)) errors.push('candidate_slug ' + entry.candidate_slug + ' 被重複決定：' + decided.get(entry.candidate_slug) + ' 與 ' + where);
      else decided.set(entry.candidate_slug, where);
    });
  }
  return { ok: errors.length === 0, errors, counts: countsOf(ledger) };
}

/**
 * Accept or reject one candidate. The decision gets its own id and points back
 * with candidate_slug; the candidate is left untouched. `at` is injectable so the
 * decision can be tested without the clock.
 */
function decideLedger(ledger, options = {}) {
  if (!DECISIONS.includes(options.decision)) {
    throw new UsageError('--decision 必須是 ' + DECISIONS.join('/') + '：' + String(options.decision));
  }
  const lists = listsOf(ledger);
  const candidate = lists.candidates.find((entry) => entry !== null && entry.id === options.candidate);
  if (!candidate) throw new Error('candidates 裡沒有這個候選：' + String(options.candidate));
  if (typeof options.id !== 'string' || options.id === '') throw new UsageError('缺少 --id');
  const at = options.at === undefined ? new Date().toISOString() : options.at;
  let item;
  if (options.decision === 'accept') {
    if (options.reason !== undefined) throw new UsageError('accept 沒有 reason；理由請寫在候選的 reason');
    item = { id: options.id, target: candidate.target, accepted_at: at, candidate_slug: candidate.id, content: candidate.content };
  } else {
    if (typeof options.reason !== 'string' || options.reason.trim() === '') throw new UsageError('reject 需要 --reason');
    item = { id: options.id, target: candidate.target, rejected_at: at, reason: options.reason.trim(), candidate_slug: candidate.id, content: candidate.content };
  }
  return { ledger: appendReview(ledger, item, options.decision === 'accept' ? 'accepted' : 'rejected'), item };
}

/**
 * The accepted pool per target: candidates, accepted values in order, rejections
 * and the current value (the last accepted one). It is a read model; it writes
 * nothing and does not replace any ledger list.
 */
function poolOf(ledger, options = {}) {
  const lists = listsOf(ledger);
  const targets = {};
  const bucket = (target) => {
    if (!targets[target]) targets[target] = { candidates: [], decided: [], accepted_pool: [], rejected: [], current: null };
    return targets[target];
  };
  // A candidate with a decision is history: it leaves the pending list and is
  // still accounted for under `decided`, so the pool loses nothing.
  const decisionByCandidate = decisionsByCandidate(lists);
  for (const entry of lists.candidates) {
    if (entry === null || typeof entry !== 'object') continue;
    const section = bucket(entry.target);
    const settled = decisionByCandidate.get(entry.id);
    if (settled) section.decided.push({ candidate: entry.id, decision: settled.id, outcome: settled.outcome });
    else section.candidates.push(entry);
  }
  for (const entry of lists.accepted) {
    if (entry !== null && typeof entry === 'object') bucket(entry.target).accepted_pool.push(entry);
  }
  for (const entry of lists.rejected) {
    if (entry !== null && typeof entry === 'object') bucket(entry.target).rejected.push(entry);
  }
  for (const section of Object.values(targets)) section.current = section.accepted_pool.at(-1)?.content ?? null;
  if (options.target !== undefined) {
    return { targets: targets[options.target] === undefined ? {} : { [options.target]: targets[options.target] } };
  }
  return { targets };
}

function formatPool(pool) {
  const targets = Object.entries(pool.targets);
  if (targets.length === 0) return '（沒有條目）\n';
  const lines = [];
  for (const [target, section] of targets) {
    lines.push('## ' + target);
    lines.push('- current: ' + (section.current === null ? '（無）' : oneLine(section.current)));
    lines.push('- accepted: ' + (section.accepted_pool.length === 0
      ? '（無）'
      : section.accepted_pool.map((entry) => '[' + entry.id + '] ' + oneLine(entry.content)).join(' | ')));
    lines.push('- rejected: ' + (section.rejected.length === 0
      ? '（無）'
      : section.rejected.map((entry) => '[' + entry.id + '] ' + oneLine(entry.reason) + '；' + oneLine(entry.content)).join(' | ')));
    lines.push('- candidates: ' + (section.candidates.length === 0
      ? '（無）'
      : section.candidates.map((entry) => '[' + entry.id + ']').join(' | ')));
    lines.push('- decided: ' + (section.decided.length === 0
      ? '（無）'
      : section.decided.map((entry) => '[' + entry.candidate + '] -> [' + entry.decision + '] ' + entry.outcome).join(' | ')));
  }
  return lines.join('\n') + '\n';
}

/**
 * Project one document's sections from its Review ledger. The ledger is read as
 * a sequence: accepted entries in order, then undecided candidates in order. For
 * each section (`#section` of the entry target) the last entry wins, so a pending
 * candidate previews over the accepted value. Rejected entries and candidates
 * that already have a decision never project. A section with no entry keeps the
 * base document's value: that is the migration fallback until every section is
 * seeded, and it is reported in `source`.
 */
function projectDocument(ledger, options = {}) {
  const lists = listsOf(ledger);
  const subject = ledger.subject;
  if (typeof subject !== 'string' || subject.indexOf(':') <= 0) {
    throw new Error('帳本 subject 必須是 <kind>:<id>：' + String(subject));
  }
  const kind = subject.slice(0, subject.indexOf(':'));
  const id = subject.slice(subject.indexOf(':') + 1);
  const base = options.base;
  if (base !== undefined && (base === null || typeof base !== 'object' || Array.isArray(base))) {
    throw new Error('--base 必須是 JSON 物件');
  }
  const sections = { ...(base?.sections ?? {}) };
  const source = {};
  const decided = decisionsByCandidate(lists);
  const entries = [];
  for (const entry of lists.accepted) {
    if (entry !== null && typeof entry === 'object') entries.push({ entry, outcome: 'accepted' });
  }
  for (const entry of lists.candidates) {
    if (entry !== null && typeof entry === 'object' && !decided.has(entry.id)) entries.push({ entry, outcome: 'candidate' });
  }
  for (const { entry, outcome } of entries) {
    if (typeof entry.target !== 'string') continue;
    const hash = entry.target.indexOf('#');
    if (hash < 0) continue;
    const section = entry.target.slice(hash + 1);
    if (section === '') continue;
    sections[section] = entry.content;
    source[section] = outcome;
  }
  return { document: { schema_version: 1, kind, id, sections }, source };
}

/**
 * Turn an existing document into a Review ledger's baseline: one accepted entry
 * per section, at the same target and with the same value. `projectDocument` then
 * rebuilds the document. The document's review_id is not copied: it is the link
 * being created, not content.
 */
function seedLedger(base, options = {}) {
  if (base === null || typeof base !== 'object' || Array.isArray(base)) throw new Error('--base 必須是 JSON 物件');
  const kind = base.kind;
  if (typeof kind !== 'string' || kind === '') throw new Error('base 缺少 kind');
  const identity = base.id === null || base.id === undefined ? 'main' : String(base.id);
  const subject = options.subject ?? kind + ':' + identity;
  const ledgerId = options.id ?? mintLedgerId(kind, identity);
  const at = options.at ?? new Date().toISOString();
  const sections = base.sections !== null && typeof base.sections === 'object' && !Array.isArray(base.sections)
    ? base.sections
    : {};
  const accepted = [];
  for (const [section, value] of Object.entries(sections)) {
    if (section === 'review_id') continue;
    accepted.push({ id: 'base-' + (accepted.length + 1), target: subject + '#' + section, accepted_at: at, content: value });
  }
  return { schema_version: 1, kind: 'review', id: ledgerId, subject, raw_inputs: [], candidates: [], accepted, rejected: [] };
}

/** A volume is a positive integer; the entry carries it, the tool never infers it from a chapter. */
function positiveVolume(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new UsageError('--volume 必須是正整數：' + String(value));
  return number;
}

/**
 * The volume-end digest: pending candidates per target, plus accepted and
 * rejected counts. `--volume` filters on the entry's own volume field.
 */
function summaryOf(ledger, options = {}) {
  const lists = listsOf(ledger);
  const volume = options.volume === undefined ? undefined : positiveVolume(options.volume);
  const inVolume = (entry) => volume === undefined || entry?.volume === volume;
  const decided = decisionsByCandidate(lists);
  const targets = {};
  const bucket = (target) => {
    if (!targets[target]) targets[target] = { pending: [], accepted: 0, rejected: 0 };
    return targets[target];
  };
  for (const entry of lists.candidates) {
    if (entry !== null && typeof entry === 'object' && inVolume(entry) && !decided.has(entry.id)) bucket(entry.target).pending.push(entry);
  }
  for (const entry of lists.accepted) {
    if (entry !== null && typeof entry === 'object' && inVolume(entry)) bucket(entry.target).accepted += 1;
  }
  for (const entry of lists.rejected) {
    if (entry !== null && typeof entry === 'object' && inVolume(entry)) bucket(entry.target).rejected += 1;
  }
  const totals = { pending: 0, accepted: 0, rejected: 0 };
  for (const section of Object.values(targets)) {
    totals.pending += section.pending.length;
    totals.accepted += section.accepted;
    totals.rejected += section.rejected;
  }
  return { volume: volume ?? null, targets, totals };
}

function formatSummary(summary) {
  const lines = [
    '## 卷末摘要' + (summary.volume === null ? '' : '（第 ' + summary.volume + ' 卷）'),
    '待決 ' + summary.totals.pending + '、已接受 ' + summary.totals.accepted + '、已否決 ' + summary.totals.rejected,
  ];
  for (const [target, section] of Object.entries(summary.targets)) {
    lines.push('', '### ' + target, '- 待決 ' + section.pending.length + '、已接受 ' + section.accepted + '、已否決 ' + section.rejected);
    for (const entry of section.pending) lines.push('  - [' + entry.id + '] ' + oneLine(entry.content));
  }
  return lines.join('\n') + '\n';
}

/**
 * Settle every pending candidate on one target in one call. Each decision keeps
 * its own id, points back with candidate_slug and copies the candidate's volume.
 * Rejecting needs a reason; accepting takes none. Nothing is moved or deleted.
 */
function settleCandidates(ledger, options = {}) {
  if (!DECISIONS.includes(options.decision)) {
    throw new UsageError('--decision 必須是 ' + DECISIONS.join('/') + '：' + String(options.decision));
  }
  if (typeof options.target !== 'string' || options.target === '') throw new UsageError('缺少 --target');
  const volume = options.volume === undefined ? undefined : positiveVolume(options.volume);
  const lists = listsOf(ledger);
  const decided = decisionsByCandidate(lists);
  const pending = lists.candidates.filter((entry) => entry !== null && typeof entry === 'object'
    && entry.target === options.target
    && !decided.has(entry.id)
    && (volume === undefined || entry.volume === volume));
  if (pending.length === 0) throw new Error('這個 target 沒有待決候選：' + options.target);
  const accept = options.decision === 'accept';
  if (!accept && (typeof options.reason !== 'string' || options.reason.trim() === '')) throw new UsageError('reject 需要 --reason');
  if (accept && options.reason !== undefined) throw new UsageError('accept 沒有 reason；理由請寫在候選的 reason');
  const prefix = options.idPrefix ?? (accept ? 'acc' : 'rej');
  const at = options.at === undefined ? new Date().toISOString() : options.at;
  let next = ledger;
  const items = [];
  for (const candidate of pending) {
    let id = prefix + '-' + candidate.id;
    for (let n = 2; findEntry(next, id) !== null; n += 1) id = prefix + '-' + candidate.id + '-' + n;
    const common = {
      id,
      target: options.target,
      candidate_slug: candidate.id,
      ...(candidate.volume === undefined ? {} : { volume: candidate.volume }),
      content: candidate.content,
    };
    const item = accept ? { ...common, accepted_at: at } : { ...common, rejected_at: at, reason: options.reason.trim() };
    next = appendReview(next, item, accept ? 'accepted' : 'rejected');
    items.push(item);
  }
  return { ledger: next, items };
}

/** create writes a fresh ledger and never replaces one that already exists. */function createFromFiles(options) {
  checkFileName(options.review, options.id);
  const ledger = createLedger(options.id, options.subject);
  errorsAgainst('Review.Document', ledger, '新建的帳本');
  if (fs.existsSync(options.review)) {
    throw new Error('帳本已存在，不覆寫既有決定：' + options.review + '。要加條目用 append；要改已接受的決定由作者自己編輯。');
  }
  writeAtomic(options.review, JSON.stringify(ledger, null, 2) + '\n');
  return { ledger, id: ledger.id };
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
      const views = decisionViews(readLedger(options));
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

  if (options.command === 'context' || options.command === 'check') {
    try {
      if (options.command === 'context') {
        const context = contextOf(readLedger(options), { rawInput: options['raw-input'], limit: options.limit });
        process.stdout.write(options.json ? JSON.stringify(context) + '\n' : formatContext(context));
        return 0;
      }
      const report = checkLedger(readLedger(options));
      if (options.json) {
        process.stdout.write(JSON.stringify(report) + '\n');
      } else {
        const total = Object.values(report.counts).reduce((sum, count) => sum + count, 0);
        process.stdout.write('review check ' + (report.ok ? 'OK' : 'FAILED') + ' (' + total + ' entries)\n');
        for (const error of report.errors) process.stdout.write('  ' + error + '\n');
      }
      return report.ok ? 0 : 1;
    } catch (error) {
      if (error instanceof UsageError) return usageFailure([error.message]);
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  if (options.command === 'decide') {
    try {
      const { ledger, item } = decideLedger(readLedger(options), {
        candidate: options.candidate,
        id: options.id,
        decision: options.decision,
        reason: options.reason,
      });
      writeAtomic(options.review, JSON.stringify(ledger, null, 2) + '\n');
      if (options.json) {
        process.stdout.write(JSON.stringify({
          file: options.review,
          id: item.id,
          decision: options.decision,
          candidate: item.candidate_slug,
          counts: countsOf(ledger),
        }) + '\n');
      } else {
        process.stdout.write('decided ' + options.decision + ' ' + item.candidate_slug + ' -> ' + item.id + '\n');
      }
      return 0;
    } catch (error) {
      if (error instanceof UsageError) return usageFailure([error.message]);
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  if (options.command === 'pool') {
    try {
      const pool = poolOf(readLedger(options), { target: options.target });
      process.stdout.write(options.json ? JSON.stringify(pool) + '\n' : formatPool(pool));
      return 0;
    } catch (error) {
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  if (options.command === 'project') {
    try {
      const base = options.base === undefined ? undefined : readJsonFile(options.base, 'base 文件');
      const projected = projectDocument(readLedger(options), { base });
      const text = JSON.stringify(projected.document, null, 2) + '\n';
      if (options.out !== undefined) {
        writeAtomic(options.out, text);
        process.stdout.write('projected ' + Object.keys(projected.source).length + ' sections -> ' + options.out + '\n');
      } else if (options.json) {
        process.stdout.write(JSON.stringify(projected) + '\n');
      } else {
        process.stdout.write(text);
      }
      return 0;
    } catch (error) {
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  if (options.command === 'summary') {
    try {
      const summary = summaryOf(readLedger(options), { volume: options.volume });
      process.stdout.write(options.json ? JSON.stringify(summary) + '\n' : formatSummary(summary));
      return 0;
    } catch (error) {
      if (error instanceof UsageError) return usageFailure([error.message]);
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  if (options.command === 'settle') {
    try {
      const { ledger, items } = settleCandidates(readLedger(options), {
        target: options.target,
        decision: options.decision,
        reason: options.reason,
        volume: options.volume,
        idPrefix: options.id,
      });
      writeAtomic(options.review, JSON.stringify(ledger, null, 2) + '\n');
      if (options.json) {
        process.stdout.write(JSON.stringify({
          file: options.review,
          target: options.target,
          decision: options.decision,
          settled: items.length,
          ids: items.map((item) => item.id),
        }) + '\n');
      } else {
        process.stdout.write('settled ' + items.length + ' ' + options.decision + ' ' + options.target + '\n');
      }
      return 0;
    } catch (error) {
      if (error instanceof UsageError) return usageFailure([error.message]);
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  if (options.command === 'seed') {
    try {
      const ledger = seedLedger(readJsonFile(options.base, 'base 文件'), {
        subject: options.subject,
        id: options.id,
        at: options.at,
      });
      checkFileName(options.review, ledger.id);
      if (fs.existsSync(options.review)) throw new Error('帳本已存在，不覆寫既有決定：' + options.review);
      errorsAgainst('Review.Document', ledger, 'baseline 帳本');
      writeAtomic(options.review, JSON.stringify(ledger, null, 2) + '\n');
      if (options.json) {
        process.stdout.write(JSON.stringify({
          file: options.review,
          id: ledger.id,
          subject: ledger.subject,
          counts: countsOf(ledger),
        }) + '\n');
      } else {
        process.stdout.write('seeded ' + options.review + ' (' + ledger.accepted.length + ' baseline entries)\n');
      }
      return 0;
    } catch (error) {
      if (error instanceof UsageError) return usageFailure([error.message]);
      process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
      return 1;
    }
  }

  try {
    if (options.command === 'create') {
      const { ledger } = createFromFiles(options);
      if (options.json) {
        process.stdout.write(JSON.stringify({
          file: options.review,
          id: ledger.id,
          subject: ledger.subject,
          created: true,
          counts: countsOf(ledger),
        }) + '\n');
        return 0;
      }
      process.stdout.write('created ' + options.review + ' (review:' + ledger.id + ')\n');
      return 0;
    }

    const { ledger, id } = appendFromFiles(options);
    const counts = countsOf(ledger);
    if (options.json) {
      process.stdout.write(JSON.stringify({
        file: options.review,
        id,
        to: options.to,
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
  createLedger,
  appendReview,
  findEntry,
  decisionViews,
  contextOf,
  formatContext,
  checkLedger,
  decideLedger,
  poolOf,
  formatPool,
  projectDocument,
  summaryOf,
  formatSummary,
  settleCandidates,
  seedLedger,
  renderDecisionLine,
};
