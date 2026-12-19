'use strict';

/**
 * decision.js - one Decision view over the review ledger's entries.
 *
 * 審核帳本（core `$defs.Review`）的形狀是 candidates／accepted／rejected，元素是
 * `Candidate.Metadata`／`Candidate.Accepted`／`Candidate.Rejected`。這個模組只做一件事：
 * 把條目投影成同一個六欄形狀，讓「這一筆是准了、否了、還是還沒表態」在帳本裡有一致的讀法。
 * 它不讀寫檔案、不做 schema 驗證，也不取代落盤格式。
 *
 * 這是共用資產：來源是 `shared/scripts/decision.js`，`shared/manifest.json` 的 consumer
 * （story-proposal）帶一份副本，副本只由 `node scripts/sync-shared-assets.mjs --apply` 寫。
 * `review.js list` 用它輸出 Decision 視圖。
 *
 * 三條規則決定這個視圖的邊界：
 *   1. outcome 只有 accepted／rejected／pending 三個值。來源寫了三個之外的值，照映射
 *      規則落到 pending，原值逐字留在 extra，不自作主張翻譯。
 *   2. at 只抄來源真正寫下的時刻，沒有就是 null，不編一個。
 *   3. 放不進六欄的來源欄位一律逐欄留在 extra。視圖可以不漂亮，但不能丟資料。
 *      例外的判斷：一個來源欄位只有在它的值完整出現在 view 裡時才算已表達；
 *      只表達了一半（例如 `Rejection` 的 reason 進 view.reason、它的 at 卻進不了
 *      view.at）就整份留在 extra。
 *
 * Export:
 *   fromReviewEntry({ list, entry })  -> view   審核帳本的一條條目
 *   DECISION_FIELDS                   -> view 的六欄欄名
 *   OUTCOMES                          -> 三個 outcome 值
 *   renderDecisionLine(view)          -> 文字模式的一行
 *
 * 不合法的輸入一律丟 TypeError，不回傳半筆視圖。
 */

const DECISION_FIELDS = ['subject', 'outcome', 'reason', 'at', 'content', 'extra'];
const OUTCOMES = ['accepted', 'rejected', 'pending'];

/** 審核帳本的清單名 → outcome。 */
const REVIEW_LISTS = { candidates: 'pending', accepted: 'accepted', rejected: 'rejected' };
/** 時刻欄位的取值順序：作者表態的時刻優先，沒有才退回建立時刻。 */
const REVIEW_TIME_KEYS = ['accepted_at', 'rejected_at', 'created_at'];

function requireObject(value, label) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(label + ' 必須是物件');
  }
  return value;
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(label + ' 必須是非空字串');
  }
  return value;
}

/** 來源沒寫就是 null；寫了但不是非空字串，照樣拒絕，不把壞值當成「沒有時間」。 */
function readOptionalText(value, label) {
  if (value === undefined || value === null) return null;
  return requireText(value, label);
}

function knownList(list, table, label) {
  requireText(list, label);
  if (!Object.prototype.hasOwnProperty.call(table, list)) {
    throw new TypeError('未知 list：' + list + '（只認 ' + Object.keys(table).join('／') + '）');
  }
  return table[list];
}

/**
 * 把沒放進共同欄位的來源欄位逐欄複製進 extra。
 * `consumed` 只准放「它的值已經完整出現在 view 裡」的欄位名。
 */
function leftover(source, consumed) {
  const extra = {};
  for (const [key, value] of Object.entries(source)) {
    if (consumed.has(key)) continue;
    extra[key] = value;
  }
  return extra;
}

function view(subject, outcome, reason, at, content, extra) {
  return { subject, outcome, reason, at, content, extra };
}

/**
 * 文字模式的一行：`<outcome> <subject> <reason 或 ->`。
 * 沒有理由時用 `-` 佔位，行內的欄位數永遠是三個。
 */
function renderDecisionLine(decision) {
  const reason = decision.reason === null || decision.reason === undefined ? '-' : decision.reason;
  return [decision.outcome, decision.subject, reason].join(' ');
}

/**
 * 審核帳本的一條條目 → 共同視圖。
 *
 * @param input {list: candidates|accepted|rejected, entry: Candidate.Metadata|Candidate.Accepted|Candidate.Rejected}
 * subject 直接用條目的 target（core 的 Ref，本來就是字串）。
 */
function fromReviewEntry(input) {
  const box = requireObject(input, 'fromReviewEntry 的 input');
  const outcome = knownList(box.list, REVIEW_LISTS, 'input.list');
  const entry = requireObject(box.entry, 'input.entry');
  const subject = requireText(entry.target, 'entry.target');
  const reason = readOptionalText(entry.reason, 'entry.reason');
  const consumed = new Set(['target']);
  if (entry.reason !== undefined) consumed.add('reason');
  let at = null;
  for (const key of REVIEW_TIME_KEYS) {
    const value = readOptionalText(entry[key], 'entry.' + key);
    if (value === null) continue;
    if (at === null) {
      at = value;
      consumed.add(key);
    }
  }
  if (entry.content !== undefined) consumed.add('content');
  return view(subject, outcome, reason, at, entry.content === undefined ? null : entry.content, leftover(entry, consumed));
}

module.exports = {
  DECISION_FIELDS,
  OUTCOMES,
  fromReviewEntry,
  renderDecisionLine,
};
