'use strict';

/**
 * decision.js - one Decision view over the three decision ledgers.
 *
 * 同一個「候選／接受／否決」的概念在本 repo 有三種落盤形狀：
 *   - 概念檔（oh-story/concept/v1）：accepted_items／current_proposal／rejected_items，
 *     元素是 `Concept.Phase`。
 *   - 文件內的審核帳本（core `$defs.Review`）：candidates／accepted／rejected，
 *     元素是 `Candidate.Metadata`／`Candidate.Accepted`／`Candidate.Rejected`。
 *   - 提案檔（oh-story/proposal/v1）：items，每一筆自帶 target、item_status、
 *     rejection、after。
 *
 * 這個模組只做一件事：把三種條目投影成同一個六欄形狀，讓「這一筆是准了、否了、
 * 還是還沒表態」在三個帳本之間可比。它不讀寫檔案、不做 schema 驗證，也不取代任何
 * 一種落盤格式；三種帳本照舊各自落盤，這裡只是讀取時的共同視圖。
 *
 * 這是共用資產：來源是 `shared/scripts/decision.js`，`shared/manifest.json` 的
 * consumer（story-proposal 與 story-concept）各自帶一份副本，副本只由
 * `node scripts/sync-shared-assets.mjs --apply` 寫。兩個消費端都用它實作自己的
 * `list` 子命令：`review.js list` 讀 Review 主帳（`Review.Document`），`concept.js list` 讀
 * 概念檔的三個 phase 清單，兩邊輸出同一種 list。
 *
 * 三條規則決定這個視圖的邊界：
 *   1. outcome 只有 accepted／rejected／pending 三個值。來源寫了三個之外的值，照映射
 *      規則落到 pending，原值逐字留在 extra，不自作主張翻譯。
 *   2. at 只抄來源真正寫下的時刻，沒有就是 null，不編一個。概念階段的
 *      active_from／active_until 是故事時間的範圍，不是作者表態的時刻，所以它們留在
 *      extra，at 一律是 null。
 *   3. 放不進六欄的來源欄位一律逐欄留在 extra。視圖可以不漂亮，但不能丟資料。
 *      例外的判斷：一個來源欄位只有在它的值完整出現在 view 裡時才算已表達；
 *      只表達了一半（例如 `Rejection` 的 reason 進 view.reason、它的 at 卻進不了
 *      view.at）就整份留在 extra。
 *
 * Export:
 *   fromConceptPhase({ concept_id, list, phase })  -> view   概念檔的一條 phase
 *   fromReviewEntry({ list, entry })               -> view   審核帳本的一條條目
 *   fromProposalItem({ proposal, item })           -> view   提案檔的一個 item
 *   DECISION_FIELDS                                -> view 的六欄欄名
 *   OUTCOMES                                       -> 三個 outcome 值
 *   renderDecisionLine(view)                       -> 文字模式的一行，兩個 list 子命令共用它
 *
 * 不合法的輸入一律丟 TypeError，不回傳半筆視圖。
 */

const DECISION_FIELDS = ['subject', 'outcome', 'reason', 'at', 'content', 'extra'];
const OUTCOMES = ['accepted', 'rejected', 'pending'];

/** 概念檔的清單名 → outcome。三個清單都只准這三種值，一一對應，所以清單名本身不丟。 */
const CONCEPT_LISTS = { accepted: 'accepted', current_proposal: 'pending', rejected: 'rejected' };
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
 * 放在這裡而不是各工具自己寫，是因為兩個決策工具要用同一種 list；
 * 沒有理由時用 `-` 佔位，行內的欄位數永遠是三個。
 */
function renderDecisionLine(decision) {
  const reason = decision.reason === null || decision.reason === undefined ? '-' : decision.reason;
  return [decision.outcome, decision.subject, reason].join(' ');
}

/**
 * 概念檔的一條 phase → 共同視圖。
 *
 * @param input {concept_id: 概念的 x-tag, list: accepted|current_proposal|rejected, phase: Concept.Phase}
 * subject 寫成 `concept:<概念 id>#<active_from>..<active_until>`：同一個概念的不同階段
 * 在視圖裡當不同的決定，被取代的階段不會被覆蓋掉。
 */
function fromConceptPhase(input) {
  const box = requireObject(input, 'fromConceptPhase 的 input');
  const conceptId = requireText(box.concept_id, 'input.concept_id');
  const outcome = knownList(box.list, CONCEPT_LISTS, 'input.list');
  const phase = requireObject(box.phase, 'input.phase');
  const activeFrom = requireText(phase.active_from, 'phase.active_from');
  const activeUntil = requireText(phase.active_until, 'phase.active_until');
  const reason = readOptionalText(phase.reason, 'phase.reason');
  // effects 是內容本體；active_from／active_until 表達不了，留在 extra。
  const consumed = new Set(['effects', 'reason']);
  return view(
    'concept:' + conceptId + '#' + activeFrom + '..' + activeUntil,
    outcome,
    reason,
    null,
    phase.effects === undefined ? null : phase.effects,
    leftover(phase, consumed)
  );
}

/**
 * 文件內審核帳本的一條條目 → 共同視圖。
 *
 * @param input {list: candidates|accepted|rejected, entry: Candidate.Metadata|Candidate.Accepted|Candidate.Rejected}
 * subject 直接用條目的 target（core 的 Identifier，本來就是字串）。候選檔的內容本體不在
 * 帳本裡，所以 candidates 那一側 content 是 null，這是來源的形狀，不是映射丟了東西。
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

/**
 * 提案檔的一個 item → 共同視圖。
 *
 * @param input {proposal: 提案文件（至少要 id 與 created_at）, item: Proposal.ProposalItem}
 * subject 寫成 `<target.kind>:<target.id>`；提案可以指向整份文件，這時 target.id 是
 * null，subject 就只剩 kind。
 * 注意欄名：schema 寫的是 `item_status`，不是 `status`。
 */
function fromProposalItem(input) {
  const box = requireObject(input, 'fromProposalItem 的 input');
  const proposal = requireObject(box.proposal, 'input.proposal');
  const item = requireObject(box.item, 'input.item');
  const proposalId = requireText(proposal.id, 'proposal.id');
  const at = readOptionalText(proposal.created_at, 'proposal.created_at');
  const itemId = requireText(item.item_id, 'item.item_id');
  const target = requireObject(item.target, 'item.target');
  const kind = requireText(target.kind, 'item.target.kind');
  const targetId = readOptionalText(target.id, 'item.target.id');
  // rejection 的 reason 進 view.reason，但它的 at 進不了 view.at（那是提案的建立時刻），
  // 所以整份否決紀錄留在 extra，不拆成一半在 view、一半丟掉。
  const rejection = item.rejection === undefined || item.rejection === null
    ? null
    : requireObject(item.rejection, 'item.rejection');
  const status = item.item_status;
  if (status !== undefined && typeof status !== 'string') {
    throw new TypeError('item.item_status 必須是字串');
  }
  // 只有「准了且沒有否決紀錄」才算 accepted；有否決紀錄就是 rejected；其餘都還沒表態。
  const outcome = rejection !== null ? 'rejected' : (status === 'accepted' ? 'accepted' : 'pending');
  const reason = rejection === null ? null : readOptionalText(rejection.reason, 'item.rejection.reason');
  // 只有 outcome 真的表達了 item_status 才算已表達：例如 item_status 寫 rejected
  // 但沒有否決紀錄時，映射結果是 pending，那個 rejected 就必須留在 extra。
  const consumed = new Set(['target', 'item_id', 'after']);
  if (status === outcome) consumed.add('item_status');
  return view(
    targetId === null ? kind : kind + ':' + targetId,
    outcome,
    reason,
    at,
    item.after === undefined ? null : item.after,
    { proposal_id: proposalId, item_id: itemId, ...leftover(item, consumed) }
  );
}

module.exports = {
  DECISION_FIELDS,
  OUTCOMES,
  fromConceptPhase,
  fromReviewEntry,
  fromProposalItem,
  renderDecisionLine,
};
