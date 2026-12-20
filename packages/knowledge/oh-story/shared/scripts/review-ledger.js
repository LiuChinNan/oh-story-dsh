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
 * Export:
 *   ReviewLedgerError
 *   mintLedgerId(kind, documentId)
 *   reviewLedgerFile(layout, ledgerId)
 *   attachReviewRef(document, {kinds, identity})
 *   assertReviewLedger(ledger, rel, schemaRefs, ErrorClass?)
 *   verifyReviewLedger(layout, linked, schemaRefs, ErrorClass?)
 *   writeReviewLedger(layout, linked, schemaRefs, ErrorClass?)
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

/** 缺的帳本先驗證再寫入，內容是空的 Review.Document；已存在的從不改寫。冪等。 */
function writeReviewLedger(layout, linked, schemaRefs, ErrorClass = ReviewLedgerError) {
  const file = reviewLedgerFile(layout, linked.id, kindOfSubject(linked.subject));
  if (isFile(file)) return;
  const ledger = {
    schema_version: 1,
    kind: 'review',
    id: linked.id,
    subject: linked.subject,
    raw_inputs: [],
    candidates: [],
    accepted: [],
    rejected: [],
  };
  assertReviewLedger(ledger, layout.rel(file), schemaRefs, ErrorClass);
  fsSafe.writeAtomic(file, JSON.stringify(ledger, null, 2) + '\n');
}

module.exports = {
  ReviewLedgerError,
  mintLedgerId,
  reviewLedgerFile,
  kindOfSubject,
  attachReviewRef,
  assertReviewLedger,
  verifyReviewLedger,
  writeReviewLedger,
};
