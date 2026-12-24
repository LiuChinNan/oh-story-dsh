'use strict';

/**
 * Accepting a proposal: merge each item into its target document, keep a
 * readable slug, aggregate the item statuses and write the accepted record.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const { mintXTag } = require('./x-tag.js');
const { beatsOfChapter, continuityOf } = require('./beat-continuity.js');
const layoutModule = require('./layout.js');
const reviewLib = require('./review.js');
const reviewLedger = require('./review-ledger.js');
const { assertSchema, documentKind } = require('./proposal-schema.js');
const { RECORD_SCHEMA, findProposal, listProposals, md5, requireBook, writeProposal } = require('./proposal-ledger.js');
const { ProposalError, UsageError, isFile, isObject } = require('./support.js');
const { formatTarget, resolveTarget } = require('./targets.js');
const { normalizeDocument, loadStyleWhitelist } = require('./normalize-punctuation-core.js');

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const BACKUP_DIR = path.join('.story', 'work', 'proposal-backup');


function normalizedContent(target, op, after, exists) {
  if (op === 'delete') return '';
  if (typeof after !== 'string') return JSON.stringify(after, null, 2) + '\n';
  if (op === 'append' && exists) return fs.readFileSync(target, 'utf8') + after;
  if (target.toLowerCase().endsWith('.json')) return JSON.stringify(JSON.parse(after), null, 2) + '\n';
  return after;
}


/** 角色文件的 id 一律是 x-tag；可讀 slug 由 identity.slug 或檔名承擔。 */
function documentId(kind, slug) {
  if (kind === 'character') return mintXTag('characters.id', slug);
  if (kind === 'faction') return mintXTag('factions.id', slug);
  if (kind === 'world') return mintXTag('world.id', slug);
  return slug;
}


/** 已有 identity 段落卻沒有 slug 時，把可讀 slug 補回去；不是合法 slug 就交給檔名。 */
function keepReadableSlug(document, slug) {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return;
  const identity = document.sections !== null && typeof document.sections === 'object' ? document.sections.identity : undefined;
  if (identity !== null && typeof identity === 'object' && identity.slug === undefined) identity.slug = slug;
}


/** Nested world entries are x-tag addressed; mint a missing id from its position. */function ensureWorldEntryIds(document) {
  const sections = document.sections ?? {};
  const mint = (key, prefix, list) => {
    if (!Array.isArray(list)) return;
    list.forEach((entry, index) => {
      if (entry && typeof entry === 'object' && entry.id === undefined) {
        entry.id = mintXTag(key, document.id + ':' + prefix + '-' + (index + 1));
      }
    });
  };
  mint('world.laws.id', 'law', sections.laws);
  mint('world.mechanics.id', 'mechanic', sections.mechanics);
  mint('world.adult_places.id', 'adult-place', sections.adult_places);
  mint('world.adult_institutions.id', 'adult-institution', sections.adult_institutions);
}

/**
 * Apply a document item through the Review ledger: append the accepted entry,
 * then project the document from it. The ledger is the decision record; the
 * document is the projection. Sections not in the ledger keep the base value
 * until they are seeded.
 */
function mergeDocumentThroughReview(root, resolved, item, recordId, at) {
  const file = resolved.documentPath;
  let document;
  if (isFile(file)) {
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new ProposalError('文件不是合法 JSON：' + resolved.documentRelative + '（' + error.message + '）');
    }
  } else {
    const kind = documentKind(item.target.kind);
    document = { schema_version: 1, kind, id: documentId(kind, item.target.id) };
  }
  if (!isObject(document)) throw new ProposalError('文件必須是 JSON 物件：' + resolved.documentRelative);
  if (item.section === null) throw new ProposalError('提案必須指定段落，不能只改正文：' + resolved.documentRelative);
  if (!isObject(document.sections)) document.sections = {};

  const layout = layoutModule.resolveBookLayout(root);
  const subject = document.kind + ':' + document.id;
  const ref = document.sections.review_id;
  const ledgerId = typeof ref === 'string' && ref.startsWith('review:')
    ? ref.slice('review:'.length)
    : reviewLedger.mintLedgerId(document.kind, document.id);
  const ledgerFile = reviewLedger.reviewLedgerFile(layout, ledgerId, document.kind);

  let ledger;
  if (isFile(ledgerFile)) {
    try {
      ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    } catch (error) {
      throw new ProposalError('review 帳本不是合法 JSON：' + layout.rel(ledgerFile) + '（' + error.message + '）');
    }
  } else {
    ledger = { schema_version: 1, kind: 'review', id: ledgerId, subject, raw_inputs: [], candidates: [], decisions: {} };
  }
  if (ledger.id !== ledgerId || ledger.subject !== subject) {
    throw new ProposalError('review 帳本與文件不符：' + layout.rel(ledgerFile)
      + ' 應為 id「' + ledgerId + '」subject「' + subject + '」');
  }

  const nextLedger = reviewLib.appendReview(ledger, {
    id: recordId + '-' + item.item_id,
    target: subject + '#' + item.section,
    accepted_at: at,
    content: item.after,
  }, 'accepted');
  const projected = reviewLib.projectDocument(nextLedger, { base: document }).document;
  projected.schema_version = document.schema_version ?? 1;
  projected.kind = document.kind;
  projected.id = document.id;
  projected.sections.review_id = 'review:' + ledgerId;
  if (projected.kind === 'character') keepReadableSlug(projected, item.target.id);
  if (projected.kind === 'world') ensureWorldEntryIds(projected);

  // Decision first: a failed document write leaves a record that can be reprojected.
  fsSafe.writeAtomic(ledgerFile, JSON.stringify(nextLedger, null, 2) + '\n');
  return JSON.stringify(projected, null, 2) + '\n';
}


/** A chapter paragraph item is addressed as p<N>, the 1-based index in the base text. */
const PARAGRAPH_SECTION = /^p(\d+)$/u;

function isParagraphSection(section) {
  return typeof section === 'string' && PARAGRAPH_SECTION.test(section);
}


/**
 * The unit the author decides in chapter prose is a beat, addressed as `b<beat>`:
 * it is a top-level item (no parent) whose children are the `p<N>` items of that
 * beat. The beat itself carries no text — the paragraphs are its layout — so a
 * beat writes nothing and only its children reach the paragraph merge.
 */
const BEAT_SECTION = /^b[A-Za-z0-9._-]+$/u;

function isBeatSection(section) {
  return typeof section === 'string' && BEAT_SECTION.test(section);
}

function isBeatParent(item) {
  return (item.parent_item_id === undefined || item.parent_item_id === null) && isBeatSection(item.section);
}

/** The beat a paragraph item belongs to, or null when the item stands alone. */
function beatOf(record, item) {
  if (item.parent_item_id === undefined || item.parent_item_id === null) return null;
  const parent = record.items.find((entry) => entry.item_id === item.parent_item_id);
  if (parent === undefined) {
    throw new ProposalError('item ' + item.item_id + ' 的 parent_item_id 指不到同提案的 item：' + item.parent_item_id);
  }
  return parent;
}

/** Name a beat by the section the author decides; fall back to its item id. */
function beatName(beat) {
  return isBeatSection(beat.section) ? beat.section + '（item ' + beat.item_id + '）' : 'item ' + beat.item_id;
}

/**
 * Beats of one chapter accepted by any proposal, this one included. The proposal
 * record is the durable memory (accepted items are frozen, rejected ones keep
 * their reason), so continuity spans proposals without a second store.
 */
function acceptedBeatsOfChapter(book, chapter) {
  const ids = new Set();
  for (const record of listProposals(book)) {
    for (const item of record.items ?? []) {
      if (item === null || typeof item !== 'object' || item.item_status !== 'accepted') continue;
      if (!isBeatParent(item)) continue;
      if (item.target === null || typeof item.target !== 'object' || Number(item.target.id) !== chapter) continue;
      ids.add(item.section.slice(1));
    }
  }
  return ids;
}


/**
 * The paragraph model of one chapter file. Every edit of one accept is planned
 * against the base text read once, then the chapter is written once.
 *
 * A chapter is split into blocks: a block is a paragraph (it keeps the hard line
 * breaks inside it, never a blank line) and it carries the separator that follows
 * it, i.e. the blank lines before the next paragraph, taken verbatim. The bytes
 * after the last paragraph — normally its closing line break — are the file's
 * ending: they belong to the file, not to a paragraph, and they go back at the
 * end. So joining every block and the ending reproduces the base byte for byte.
 *
 * Paragraphs are addressed as p<N>, the 1-based index in the base text, so
 * accepting a subset never renumbers the rest and every item names a place in the
 * same base. Three ops share one plan:
 *   replace  puts new text at paragraph N            (1 <= N <= count)
 *   delete   removes paragraph N                    (1 <= N <= count)
 *   append   inserts one new paragraph after N      (0 <= N <= count; p0 is the
 *            very start) and `after` is the new paragraph's text
 * No two items may claim the same N, whatever their ops: one place, one edit.
 *
 * A separator only exists between two paragraphs, so it is preserved byte for
 * byte wherever both of its paragraphs survive. Removing a paragraph therefore
 * removes one adjacent separator with it: the one that followed it, or the one
 * before it when it was the last paragraph. An inserted paragraph reuses the
 * separator it lands next to — the one after the paragraph it follows, or the one
 * before it when it lands at the end, or "\n\n" when the chapter has a single
 * paragraph. The rendered result is the same text however the items were ordered
 * in the proposal, because the walk is over the base, not over the items.
 *
 * Every rejection happens before anything is rendered, so the file on disk stays
 * byte for byte what the base was.
 */
function splitParagraphs(text) {
  const blocks = [];
  let body = '';
  let pending = '';
  let prefix = '';
  const closeBlock = () => {
    const breakOfBody = body.endsWith("\n") ? body.slice(-1) : '';
    blocks.push({ text: breakOfBody ? body.slice(0, -1) : body, separator: breakOfBody + pending });
    body = '';
    pending = '';
  };
  let offset = 0;
  while (offset < text.length) {
    const next = text.indexOf("\n", offset);
    const last = next === -1;
    const line = last ? text.slice(offset) : text.slice(offset, next);
    if (line.trim() === '') pending += line + (last ? '' : "\n");
    else {
      if (pending !== '') {
        if (body !== '') closeBlock();
        else { prefix = pending; pending = ''; }
      }
      body += line + (last ? '' : "\n");
    }
    if (last) break;
    offset = next + 1;
  }
  if (body !== '') {
    const breakOfBody = body.endsWith("\n") ? body.slice(-1) : '';
    blocks.push({ text: breakOfBody ? body.slice(0, -1) : body, separator: '' });
    return { blocks, ending: breakOfBody + pending, prefix };
  }
  return { blocks, ending: pending, prefix };
}

/** The largest index an item may name: p<count> is the last paragraph. */
function paragraphIndexLimit({ blocks }) {
  return blocks.length;
}

/** One edit per claimed address, keyed by the p<N> index it names. */
function planParagraphEdits(doc, items) {
  const claims = new Map();
  for (const item of items) {
    const index = Number(PARAGRAPH_SECTION.exec(item.section)[1]);
    const limit = paragraphIndexLimit(doc);
    if (index === 0 && item.op !== 'append') {
      throw new ProposalError('p0 只在追加時表示最前面，不能取代或刪除第 0 段：' + item.section);
    }
    if (index < 0 || index > limit) {
      throw new ProposalError('段落索引超出範圍：' + item.section + '（共 ' + limit + ' 段）');
    }
    if (claims.has(index)) {
      throw new ProposalError('同一個段落位置有兩個提案項目：p' + index);
    }
    claims.set(index, item);
    if (item.op === 'delete') continue;
    if (item.op !== 'replace' && item.op !== 'append') {
      throw new ProposalError('章節段落不支援的 op：' + item.section + ' ' + item.op);
    }
    if (typeof item.after !== 'string') throw new ProposalError('章節段落的 after 必須是字串：' + item.section);
  }
  return claims;
}

/** The separator a new paragraph takes: the one it lands next to, else "\n\n". */
function separatorFor(blocks, offset) {
  return blocks[offset]?.separator || blocks[offset - 1]?.separator || '\n\n';
}

/** Render the planned edits over the base; the order of the items is irrelevant. */
function renderParagraphs({ blocks, ending, prefix }, claims) {
  const pieces = blocks.map((block) => ({ text: block.text, separator: block.separator }));
  const kept = [];
  // p0 是「第一段之前」：它不對應任何基準段落，所以先放在最前面。
  const first = claims.get(0);
  if (first !== undefined) kept.push({ text: first.after, separator: separatorFor(blocks, 0) });
  for (let offset = 0; offset < pieces.length; offset += 1) {
    const item = claims.get(offset + 1);
    if (item === undefined) {
      kept.push(pieces[offset]);
      continue;
    }
    if (item.op === 'append') {
      const previous = pieces[offset];
      if (previous.separator) {
        // 它後面本來就有分隔：新段落沿用同一個，兩邊各留一個。
        kept.push(previous);
        kept.push({ text: item.after, separator: previous.separator });
      } else {
        // 它排在章尾（後面只有檔案的結尾）：把分隔放在它與新段落之間，新段落排在最後。
        previous.separator = separatorFor(blocks, offset - 1);
        kept.push(previous);
        kept.push({ text: item.after, separator: '' });
      }
      continue;
    }
    if (item.op === 'replace') {
      kept.push({ text: item.after, separator: pieces[offset].separator });
      continue;
    }
    // 刪除：段落與它後面的分隔一起消失；它是最後一段時，失去的是它前面那個分隔。
  }
  // 分隔只存在於兩段正文之間：排在最後的那一段不再接任何東西，它後面的分隔去掉。
  const last = kept.at(-1);
  if (last !== undefined) last.separator = '';
  if (kept.length === 0) return prefix;
  return prefix + kept.map((piece) => piece.text + piece.separator).join('') + ending;
}

function aggregateStatus(items) {
  const statuses = new Set(items.map((item) => item.item_status));
  if (statuses.has('pending')) return statuses.has('accepted') ? 'partial' : 'pending';
  if (statuses.size === 1) return statuses.has('accepted') ? 'accepted' : 'rejected';
  return 'partial';
}


function acceptProposal(book, id, options = {}) {
  const root = requireBook(book);
  const { record, file } = findProposal(root, id);
  if (record.proposal_status === 'accepted') throw new ProposalError('提案已接受：' + id);
  const all = options.all === true;
  const selected = Array.isArray(options.items) ? options.items : null;
  if (all ? selected !== null : selected === null) throw new UsageError('accept 需要 --all 或 --items 其中一個');
  const pending = record.items.filter((item) => item.item_status === 'pending');
  // chosen 會被拍展開改寫，所以要一份自己的副本，不與 pending 同一個陣列。
  const chosen = all ? [...pending] : pending.filter((item) => selected.includes(item.item_id));
  if (!all && chosen.length !== selected.length) throw new ProposalError('--items 含不存在或已決定的 item');
  if (chosen.length === 0) throw new ProposalError('沒有可接受的 item：' + id);

  // 作者決定的是拍，不是它的段落：--items 點名段落時要他改點名那個拍。
  if (selected !== null) {
    for (const item of chosen) {
      const beat = beatOf(record, item);
      if (beat !== null) {
        throw new ProposalError('段落由拍決定：' + item.item_id + ' 屬於 ' + beatName(beat) + '，請對該拍表態');
      }
    }
  }
  // 一個拍沒有段落就不是決定，只是一次沒有產出的表態：在任何寫入前先拒掉。
  // 接受一個拍，就是把它還沒決定的段落全部帶進來，不必逐段點名。
  for (const beat of chosen.filter(isBeatParent)) {
    if (!record.items.some((item) => item.parent_item_id === beat.item_id)) {
      throw new ProposalError('拍沒有段落可以決定：' + beatName(beat));
    }
    for (const item of pending) {
      if (item.parent_item_id === beat.item_id && !chosen.includes(item)) chosen.push(item);
    }
  }
  // 大綱提供每一拍的狀態意圖；AI 不能改它，只能在衝突時由作者裁決。
  // 已接受的拍取自提案紀錄，所以前一份提案收下的拍也算數。
  const beatsByChapter = new Map();
  for (const item of chosen.filter(isBeatParent)) {
    const chapter = Number(item.target.id);
    if (!beatsByChapter.has(chapter)) beatsByChapter.set(chapter, []);
    beatsByChapter.get(chapter).push(item);
  }
  for (const [chapter, items] of beatsByChapter) {
    const beats = beatsOfChapter(book, chapter);
    if (beats !== null) {
      const acceptedIds = acceptedBeatsOfChapter(book, chapter);
      for (const item of items) acceptedIds.add(item.section.slice(1));
      const continuity = continuityOf(beats, acceptedIds);
      if (!continuity.ok) {
        const lines = continuity.conflicts.map((entry) => entry.beat + ' 的 ' + entry.kind + '（' + entry.path + '）：' + entry.reason);
        const override = typeof options.override === 'string' ? options.override.trim() : '';
        if (!override) {
          throw new ProposalError('拍的狀態接不上，請補拍或給 --override <理由> 由作者裁決：\n' + lines.join('\n'));
        }
        for (const item of items) item.override = { reason: override, at: new Date().toISOString() };
      }
    }
  }
  // 沒被接受的拍連同它的所有段落一起被否決，用的是同一個理由。
  const rest = pending.filter((item) => !chosen.includes(item));
  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  if (rest.length > 0 && !reason) throw new ProposalError('部分接受時，未選的 item 需要 --reason');

  // Validate every chosen item before writing anything.
  const plans = chosen.map((item) => {
    const resolved = resolveTarget(root, item.target);
    if (resolved.apply === 'tracking') {
      throw new ProposalError('tracking target 只能由交易投影入口寫入（tracking_commit propose 之後的 apply）：' + formatTarget(item.target));
    }
    if (resolved.apply === 'external') return { item, external: true };
    const target = resolved.writePath;
    const exists = fs.existsSync(target);
    if (exists && !isFile(target)) throw new ProposalError('目標不是檔案：' + resolved.writeRelative);
    const current = exists ? md5(fs.readFileSync(target, 'utf8')) : null;
    if (current !== item.before_md5) {
      throw new ProposalError('目標已被修改，提案衝突：' + resolved.writeRelative + '（請重新建立提案）');
    }
    // apply 前唯讀守門：候選形成時已正規化，手改過的候選在此被擋下，
    // 沒有任何改寫，候選仍是唯一權威。
    if (resolved.target?.kind === 'chapter' && item.op !== 'delete' && typeof item.after === 'string' && item.after) {
      const result = normalizeDocument(item.after, 'keep', loadStyleWhitelist(target));
      if (result.findings.length > 0) {
        throw new ProposalError(
          `正文候選未正規化（${result.findings.length} 處）：${resolved.writeRelative}；`
          + '先跑 node {shared/scripts 根}/normalize-punctuation-json.js --input <提案.json> --field after 再 accept'
        );
      }
    }
    return { item, external: false, resolved, target, exists };
  });

  // A chapter cannot be written whole and by paragraph in the same accept: the
  // whole-file write would clobber the paragraph merge. A beat parent is not a
  // whole-file item: it writes nothing and only groups its paragraphs.
  const prosePlans = new Map();
  for (const plan of plans) {
    if (plan.external || isBeatParent(plan.item)) continue;
    if (plan.resolved.target.kind === 'chapter' && isParagraphSection(plan.item.section)) {
      if (!prosePlans.has(plan.target)) prosePlans.set(plan.target, []);
      prosePlans.get(plan.target).push(plan.item);
    }
  }
  for (const target of prosePlans.keys()) {
    if (plans.some((plan) => !plan.external && plan.target === target && !isParagraphSection(plan.item.section) && !isBeatParent(plan.item))) {
      throw new ProposalError('同一章不能同時有整檔與段落項目：' + target);
    }
  }
  // Read each chapter once and plan every paragraph edit before anything is written:
  // a refused plan leaves every file, not just that chapter, untouched.
  const paragraphPlans = new Map();
  for (const [target, items] of prosePlans) {
    const doc = splitParagraphs(fs.readFileSync(target, 'utf8'));
    paragraphPlans.set(target, { doc, claims: planParagraphEdits(doc, items) });
  }

  const at = new Date().toISOString();
  const backup = plans.some((plan) => !plan.external && plan.exists) ? fsSafe.backupDir(root, BACKUP_DIR) : null;
  for (const plan of plans) {
    if (plan.external) {
      plan.item.item_status = 'accepted';
      plan.item.accepted_at = at;
      continue;
    }
    if (isBeatParent(plan.item)) {
      // 拍是決定本身，正文由它的段落承擔：標成已決定，不寫任何檔案。
      plan.item.item_status = 'accepted';
      plan.item.accepted_at = at;
      continue;
    }
    const { item, resolved, target, exists } = plan;
    if (prosePlans.has(target)) continue;
    if (exists) fsSafe.backupTarget(backup, resolved.writeRelative, target);
    if (item.op === 'delete') {
      if (exists) fs.unlinkSync(target);
    } else if (resolved.documentPath !== null) {
      fsSafe.writeAtomic(target, mergeDocumentThroughReview(root, resolved, item, record.id, at));
    } else {
      fsSafe.writeAtomic(target, normalizedContent(target, item.op, item.after, exists));
    }
    item.item_status = 'accepted';
    item.accepted_at = at;
  }
  for (const [target, items] of prosePlans) {
    const plan = plans.find((entry) => entry.target === target);
    if (plan.exists) fsSafe.backupTarget(backup, plan.resolved.writeRelative, target);
    // 基準正文在檢查前讀一次，寫入時不再重讀：該章的所有段落編輯都算在同一份 base 上。
    const planned = paragraphPlans.get(target);
    fsSafe.writeAtomic(target, renderParagraphs(planned.doc, planned.claims));
    for (const item of items) {
      item.item_status = 'accepted';
      item.accepted_at = at;
    }
  }
  for (const item of rest) {
    item.item_status = 'rejected';
    item.rejection = { reason, at };
  }

  record.proposal_status = aggregateStatus(record.items);
  const location = record.proposal_status === 'accepted' ? 'accepted' : record.proposal_status === 'rejected' ? 'rejected' : 'pending';
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, location);
  return record;
}

module.exports = { normalizedContent, documentId, keepReadableSlug, mergeDocumentThroughReview, aggregateStatus, acceptProposal, SLUG_RE, BACKUP_DIR };
