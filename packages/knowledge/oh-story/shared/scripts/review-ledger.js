'use strict';

/**
 * review-ledger.js - link a document to its Review ledger and keep that file.
 *
 * 一個採用者文件（設定、大綱…）只在 `sections.review_id` 放 `review:<id>`；
 * 帳本本身是獨立文件 `.story/reviews/<kind>/<id>.json`。這支程式是唯一的鑄 id／建帳／
 * 核對路徑，bible 與 outline 都走它，不各自實作一套。
 *
 * 兩條規矩：
 *   - 帳本 id 一律另鑄 x-tag，不沿用文件 id（文件 id 可能是中文或 null）。
 *   - 已存在的帳本只核對 id 與 subject，不改寫三份清單；缺的才寫入空帳。
 *
 * 追加也是這裡一處：條目結構、id 唯一規則與追加後的整帳驗證只實作一次，
 * `story-proposal` 的 `review.js` 與 `tracking_commit.js` 的 `propose` 都用它，
 * 不再各寫一套。追加本身不讀也不寫檔案，只回傳一份新的帳本；要落盤由呼叫端決定，
 * 所以被拒絕的追加不會動到任何檔案。條目的 schema 由本檔載入所在 skill 的
 * `references/data`（core 與 review 兩份片段），不叫呼叫端再傳一份。
 *
 * 決定只存一份：`decisions` 是以候選 slug 為鍵的映射，accepted 與 rejected 是它的視圖。
 * 同一份物件裡鍵必然唯一，所以「一個候選最多一個決定」不是檢查出來的，是寫不出第二個。
 *
 * Export:
 *   ReviewLedgerError
 *   LISTS, TARGETS
 *   mintLedgerId(kind, documentId)
 *   reviewLedgerFile(layout, ledgerId, kind)
 *   kindOfSubject(subject)
 *   attachReviewRef(document, {kinds, identity})
 *   assertReviewLedger(ledger, rel, schemaRefs, ErrorClass?)
 *   verifyReviewLedger(layout, linked, schemaRefs, ErrorClass?)
 *   writeReviewLedger(layout, linked, schemaRefs, ErrorClass?)
 *   listsOf(ledger)                     -> 四份邏輯清單（accepted／rejected 由 decisions 投影）
 *   decisionsOf(ledger)                 -> decisions 映射（缺的先當空）
 *   decisionEntries(ledger)             -> [key, decision]，按 seq 排序
 *   validateAgainst(defName, value, label) -> 不符 $defs 時丟錯
 *   createLedger(id, subject)           -> 一份空 Review.Document
 *   findEntry(ledger, id)               -> "<list>[<index>]"，找不到回 null
 *   appendReview(ledger, item, target)  -> 一份追加後的帳本，原帳本不動
 *   countsOf(ledger)                    -> 四份清單的筆數
 */

const fs = require('node:fs');
const path = require('node:path');
const jsonSchema = require('./json-schema.js');
const fsSafe = require('./fs-safe.js');
const { mintXTag } = require('./x-tag.js');

class ReviewLedgerError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReviewLedgerError';
  }
}

function isFile(target) {
  try {
    return fs.statSync(target).isFile();
  } catch {
    return false;
  }
}

/** 帳本 id 用 x-tag，輸出是 16 位小寫十六進位，必然合於 Slug。 */
function mintLedgerId(kind, documentId) {
  return mintXTag('reviews.id', kind + ':' + documentId);
}

/** 文件的審核帳本：按 kind 分層，位置是 .story/reviews/<kind>/<id>.json。 */
function reviewLedgerFile(layout, ledgerId, kind) {
  if (typeof kind !== 'string' || kind === '') throw new ReviewLedgerError('缺少帳本 kind');
  return path.join(layout.dir('story.reviews'), kind, ledgerId + '.json');
}

/** A subject Ref names the kind before the first colon. */
function kindOfSubject(subject) {
  const at = typeof subject === 'string' ? subject.indexOf(':') : -1;
  if (at <= 0) throw new ReviewLedgerError('subject 必須是 <kind>:<id>：' + String(subject));
  return subject.slice(0, at);
}

/**
 * 在文件上放 sections.review_id = review:<帳本 id>。
 * `kinds` 是採用者的白名單，不在裡面或沒有身分時回傳 null。
 */
function attachReviewRef(document, options = {}) {
  const kinds = options.kinds ?? [];
  if (!kinds.includes(document.kind)) return null;
  const identity = options.identity ?? document.id;
  if (typeof identity !== 'string' || identity === '') return null;
  const linked = { id: mintLedgerId(document.kind, identity), subject: document.kind + ':' + identity };
  document.sections = { ...(document.sections ?? {}), review_id: 'review:' + linked.id };
  return linked;
}

/** 帳本必須是 Review.Document；不合格的檔只報錯，絕不改寫。 */
function assertReviewLedger(ledger, rel, schemaRefs, ErrorClass = ReviewLedgerError) {
  const schema = schemaRefs['oh-story/module/review/v1'];
  try {
    jsonSchema.assertValid(schema.$defs['Review.Document'], ledger, 'review 帳本 ' + rel, schema, schemaRefs);
  } catch (error) {
    throw new ErrorClass('review 帳本不符合 Review.Document：' + rel + '（' + error.message + '）');
  }
}

/** 已存在的帳本先驗證、再核對它指向同一份文件；清單是作者的決定，只核對、不改寫。 */
function verifyReviewLedger(layout, linked, schemaRefs, ErrorClass = ReviewLedgerError) {
  const file = reviewLedgerFile(layout, linked.id, kindOfSubject(linked.subject));
  if (!isFile(file)) return;
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new ErrorClass('review 帳本不是合法 JSON：' + layout.rel(file));
  }
  const rel = layout.rel(file);
  assertReviewLedger(ledger, rel, schemaRefs, ErrorClass);
  if (ledger.id !== linked.id || ledger.subject !== linked.subject) {
    throw new ErrorClass('review 帳本與文件不符，拒絕繼續：' + rel
      + ' 應為 id「' + linked.id + '」subject「' + linked.subject + '」');
  }
}

/** 一份空帳本的形狀只定義在這裡：`createLedger` 與 `writeReviewLedger` 都用它。 */
function emptyLedger(id, subject) {
  return {
    schema_version: 1,
    kind: 'review',
    id,
    subject,
    raw_inputs: [],
    candidates: [],
    decisions: {},
  };
}

/** 缺的帳本先驗證再寫入，內容是空的 Review.Document；已存在的從不改寫。冪等。 */
function writeReviewLedger(layout, linked, schemaRefs, ErrorClass = ReviewLedgerError) {
  const file = reviewLedgerFile(layout, linked.id, kindOfSubject(linked.subject));
  if (isFile(file)) return;
  const ledger = emptyLedger(linked.id, linked.subject);
  assertReviewLedger(ledger, layout.rel(file), schemaRefs, ErrorClass);
  fsSafe.writeAtomic(file, JSON.stringify(ledger, null, 2) + '\n');
}

/* ---------------------------------------------------------------------------
 * 追加：四份清單的結構、id 唯一規則與整帳驗證只這一處。
 * review.js（作者用的 CLI）與 tracking_commit propose（工具寫的候選）共用它。
 * ------------------------------------------------------------------------- */

/** --to 的值 → 它追加到哪份清單、那一筆照哪個 $defs 驗。 */
const LISTS = {
  candidate: { list: 'candidates', def: 'Candidate' },
  accepted: { list: 'accepted', def: 'Candidate.Accepted' },
  rejected: { list: 'rejected', def: 'Candidate.Rejected' },
  'raw-input': { list: 'raw_inputs', def: 'RawInput' },
};
const TARGETS = Object.keys(LISTS);

let schemaRefs = null;
/**
 * 條目與整帳只照這兩份片段驗：core 的 Slug／Ref，和 review 模組的四份清單。
 * 點名檔名與 $id，不掃描整個 `references/data`：驗證的強度不取決於那個 skill
 * 剛好還帶了哪些 schema，而被拒絕的代價（少一份片段就無法驗證）在这里是明說的。
 * 延遲載入：不需要追加的呼叫端不會去讀檔。
 */
const ENTRY_SCHEMAS = [
  { file: 'core.schema.json', id: 'oh-story/core/v1' },
  { file: 'review.module.schema.json', id: 'oh-story/module/review/v1' },
];

function entrySchemaRefs() {
  if (schemaRefs === null) {
    const dir = path.join(__dirname, '..', 'references', 'data');
    schemaRefs = {};
    for (const { file, id } of ENTRY_SCHEMAS) {
      const document = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      if (document.$id !== id) {
        throw new ReviewLedgerError(`${file} 的 $id 應為 ${id}，收到：${String(document.$id)}`);
      }
      schemaRefs[id] = document;
    }
  }
  return schemaRefs;
}

function validateAgainst(defName, value, label, ErrorClass = ReviewLedgerError) {
  const refs = entrySchemaRefs();
  const document = Object.values(refs).find((schema) => schema.$defs?.[defName]);
  const found = jsonSchema.validate(document.$defs[defName], value, document, '$', refs);
  if (found.length > 0) {
    throw new ErrorClass(label + ' 不符合 core $defs.' + defName + '：' + found.join('；'));
  }
}

/** The decision map; a ledger without one yet starts empty. */
function decisionsOf(ledger) {
  if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)) {
    throw new ReviewLedgerError('帳本必須是一個 JSON 物件，收到：' + JSON.stringify(ledger));
  }
  const decisions = ledger.decisions;
  if (decisions === undefined) return {};
  if (decisions === null || typeof decisions !== 'object' || Array.isArray(decisions)) {
    throw new ReviewLedgerError('decisions 必須是一個以 slug 為鍵的 JSON 物件');
  }
  return decisions;
}

/** [key, decision] in decision order: `seq` first, never the JSON key order. */
function decisionEntries(ledger) {
  return Object.entries(decisionsOf(ledger))
    .sort((left, right) => (left[1]?.seq ?? 0) - (right[1]?.seq ?? 0));
}

/**
 * The four logical lists. `raw_inputs` and `candidates` are stored; `accepted` and
 * `rejected` are views over `decisions`, rebuilt in `seq` order. The view keeps the
 * entry shape its readers already know, so the storage change does not reach them.
 */
function listsOf(ledger) {
  if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)) {
    throw new ReviewLedgerError('帳本必須是一個 JSON 物件，收到：' + JSON.stringify(ledger));
  }
  const raw_inputs = Array.isArray(ledger.raw_inputs) ? ledger.raw_inputs : [];
  const candidates = Array.isArray(ledger.candidates) ? ledger.candidates : [];
  const candidateIds = new Set(candidates.map((entry) => entry?.id));
  const accepted = [];
  const rejected = [];
  for (const [key, decision] of decisionEntries(ledger)) {
    if (decision === null || typeof decision !== 'object') continue;
    const view = { id: decision.id, target: decision.target, content: decision.content };
    if (candidateIds.has(key)) view.candidate_slug = key;
    if (decision.volume !== undefined) view.volume = decision.volume;
    if (decision.outcome === 'accept') accepted.push({ ...view, accepted_at: decision.decided_at });
    else rejected.push({ ...view, rejected_at: decision.decided_at, reason: decision.reason });
  }
  return { raw_inputs, candidates, accepted, rejected };
}

/** Name the place an id already sits, so the author can find it in the ledger. */
function findEntry(ledger, id) {
  const lists = listsOf(ledger);
  for (const list of ['raw_inputs', 'candidates']) {
    const index = lists[list].findIndex((entry) => entry !== null && typeof entry === 'object' && entry.id === id);
    if (index >= 0) return list + '[' + index + ']';
  }
  for (const [key, decision] of decisionEntries(ledger)) {
    if (decision !== null && typeof decision === 'object' && decision.id === id) return 'decisions[' + key + ']';
  }
  return null;
}

/** A fresh ledger: the empty Review.Document `create` writes. */
function createLedger(id, subject) {
  validateAgainst('Slug', id, '--id');
  validateAgainst('Ref', subject, '--subject');
  return emptyLedger(id, subject);
}

/** A decision that names a candidate must name one that exists, with the same target. */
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
  return problems;
}

/** The next decision order number: one past the largest `seq` already stored. */
function nextSeq(ledger) {
  let max = 0;
  for (const decision of Object.values(decisionsOf(ledger))) {
    if (Number.isInteger(decision?.seq) && decision.seq > max) max = decision.seq;
  }
  return max + 1;
}

/**
 * Return a new ledger with one entry appended.
 * A raw input or a candidate is appended to its array. An accept or reject is
 * written into `decisions` under the candidate's slug (or the entry id when the
 * author wrote it without a candidate); the map key makes a second decision for
 * the same candidate impossible. The ledger given is never modified, so a
 * refusal costs nothing.
 */
function appendReview(ledger, item, target) {
  const entry = LISTS[target];
  if (entry === undefined) {
    throw new ReviewLedgerError('--to 必須是 ' + TARGETS.join('/') + ' 之一，收到：' + JSON.stringify(target));
  }
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    throw new ReviewLedgerError('item 必須是一個 JSON 物件，收到：' + JSON.stringify(item));
  }
  const existing = findEntry(ledger, item.id);
  if (existing !== null) {
    throw new ReviewLedgerError('這份帳本已經有 id「' + item.id + '」：它在 ' + existing + '。帳本條目共用一個 id 空間，只追加不重複；要改或撤回請作者自己編輯。');
  }
  validateAgainst(entry.def, item, 'item');
  if (entry.list === 'accepted' || entry.list === 'rejected') {
    const lists = listsOf(ledger);
    const problems = candidateProblems(lists, item);
    if (problems.length > 0) throw new ReviewLedgerError(problems.join('；'));
    const key = typeof item.candidate_slug === 'string' && item.candidate_slug !== '' ? item.candidate_slug : item.id;
    const decisions = decisionsOf(ledger);
    if (decisions[key] !== undefined) {
      throw new ReviewLedgerError('這個候選已經有決定：decisions[' + key + ']。一個候選最多一個決定，重複決定是錯誤，不是覆寫。');
    }
    const accept = entry.list === 'accepted';
    const decision = {
      id: item.id,
      outcome: accept ? 'accept' : 'reject',
      decided_at: accept ? item.accepted_at : item.rejected_at,
      target: item.target,
      content: item.content,
      seq: nextSeq(ledger),
    };
    if (item.volume !== undefined) decision.volume = item.volume;
    if (!accept) decision.reason = item.reason;
    validateAgainst('Review.Decision', decision, 'decision');
    const next = { ...ledger, decisions: { ...decisions, [key]: decision } };
    // Check the ledger that is about to be written, never a half-written file.
    validateAgainst('Review.Document', next, '追加後的帳本');
    return next;
  }
  const lists = listsOf(ledger);
  const next = { ...ledger, [entry.list]: [...lists[entry.list], item] };
  validateAgainst('Review.Document', next, '追加後的帳本');
  return next;
}

function countsOf(ledger) {
  const lists = listsOf(ledger);
  const counts = {};
  for (const [target, { list }] of Object.entries(LISTS)) counts[target] = lists[list].length;
  return counts;
}

module.exports = {
  ReviewLedgerError,
  LISTS,
  TARGETS,
  mintLedgerId,
  reviewLedgerFile,
  kindOfSubject,
  attachReviewRef,
  assertReviewLedger,
  verifyReviewLedger,
  writeReviewLedger,
  listsOf,
  decisionsOf,
  decisionEntries,
  validateAgainst,
  createLedger,
  findEntry,
  candidateProblems,
  appendReview,
  countsOf,
};
