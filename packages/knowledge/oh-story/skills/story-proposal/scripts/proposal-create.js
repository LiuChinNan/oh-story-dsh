'use strict';

/**
 * Creating and rejecting a proposal: validate the input against its schema,
 * resolve targets, refuse a duplicate of rejected memory, and write the record.
 */

const fs = require('node:fs');
const path = require('node:path');

const { assertSchema, loadSchema, sectionsFor } = require('./proposal-schema.js');
const { ITEM_ID_RE, RECORD_SCHEMA, contentHash, findProposal, listProposals, md5, newProposalId, rejectedMemory, requireBook, writeProposal } = require('./proposal-ledger.js');
const { ProposalError, isObject } = require('./support.js');
const { SIMILARITY_THRESHOLD, jaccard, shinglesOf } = require('./similarity.js');
const { OPS, formatTarget, parseTarget, resolveTarget } = require('./targets.js');
const { normalizeDocument, loadStyleWhitelist } = require('./normalize-punctuation-core.js');

const SCHEMA_VERSION = 2;
const INPUT_SCHEMA = loadSchema('proposal-input.schema.json');
const NODES = {
  'opening.book-create': ['book', 'rules.project'],
  'opening.core': ['premise', 'synopsis'],
  'opening.book-outline': ['book-outline'],
  'opening.volume-outline': ['volume-outline', 'volume-plan'],
  'opening.chapter-outlines': ['sequence', 'chapter-cuts'],
  'opening.settings': ['character', 'faction', 'world', 'prose-style', 'relationship-map', 'visual-setting', 'image-prompt-set'],
  'opening.rules': ['rules.project'],
  'volume.chapter-outlines': ['sequence', 'chapter-cuts'],
  'volume.sequence-plan': ['sequence'],
  'volume.chapter.write': ['chapter'],
  'volume.chapter.deslop': ['chapter'],
  'volume.chapter.review': ['chapter'],
  'volume.chapter.revise': ['chapter'],
  'volume.chapter.adopt': ['chapter'],
  'volume.autopilot': ['chapter'],
  'volume.checkup': ['volume-outline', 'tracking.state'],
  'volume.settings-backfill': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread', 'tracking-faction', 'tracking-world'],
  'volume.next': ['volume-outline', 'volume-plan'],
  'closing.checkup': ['volume-outline', 'tracking.state'],
  'closing.settings-final': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread', 'tracking-faction', 'tracking-world'],
  'closing.illustrate': ['illustration'],
  'closing.export': ['export.epub'],
  'closing.cover': ['cover'],
};


function createProposal(book, input = {}) {
  const root = requireBook(book);
  if (!isObject(input)) throw new ProposalError('提案必須是 JSON 物件');
  assertSchema(INPUT_SCHEMA, input, '提案輸入');
  if (input.schema_version !== undefined && input.schema_version !== SCHEMA_VERSION) {
    throw new ProposalError('提案輸入 schema_version 必須是 ' + SCHEMA_VERSION);
  }
  const node = input.node;
  if (typeof node !== 'string' || !NODES[node]) throw new ProposalError('未知的 node：' + node);
  if (!Array.isArray(input.items) || input.items.length === 0) throw new ProposalError('提案至少要有一個 item');

  const seen = new Set();
  const rejected = rejectedMemory(root);
  const rejectedShingles = new Map(rejected.map(({ item }) => [item, shinglesOf(item.after)]));
  const items = input.items.map((raw, index) => {
    if (!isObject(raw)) throw new ProposalError('item 必須是 JSON 物件：#' + index);
    const itemId = raw.item_id;
    if (typeof itemId !== 'string' || !ITEM_ID_RE.test(itemId)) throw new ProposalError('item_id 不合法：' + itemId);
    if (seen.has(itemId)) throw new ProposalError('item_id 重複：' + itemId);
    if (raw.parent_item_id !== undefined && raw.parent_item_id !== null && !seen.has(raw.parent_item_id)) {
      throw new ProposalError('parent_item_id 必須指向同提案中較早的 item：' + raw.parent_item_id);
    }
    const target = parseTarget(raw.target);
    if (!NODES[node].includes(target.kind)) {
      throw new ProposalError('target ' + formatTarget(target) + ' 不屬於 node ' + node);
    }
    const sections = sectionsFor(target.kind);
    // Chapter prose is Markdown with no declared sections. `p<N>` addresses one
    // paragraph; `b<beat>` groups the paragraphs of one beat, which is the unit
    // the author actually decides.
    const chapterSection = target.kind === 'chapter' && typeof raw.section === 'string'
      && (/^p\d+$/u.test(raw.section) || /^b[A-Za-z0-9._-]+$/u.test(raw.section));
    if (raw.section !== undefined && raw.section !== null && !chapterSection) {
      if (!sections) throw new ProposalError('target ' + formatTarget(target) + ' 沒有宣告 section');
      if (!sections.includes(raw.section)) {
        throw new ProposalError('未知的 section：' + raw.section + '（可用：' + sections.join('、') + '）');
      }
    }
    if (!OPS.includes(raw.op)) throw new ProposalError('未知的 op：' + raw.op);
    if (raw.after === undefined) throw new ProposalError('item ' + itemId + ' 缺少 after');
    if (raw.item_type !== undefined && !['change', 'finding'].includes(raw.item_type)) {
      throw new ProposalError('未知的 item_type：' + raw.item_type);
    }
    let override = null;
    if (raw.override_reason !== undefined) {
      const reason = typeof raw.override_reason === 'string' ? raw.override_reason.trim() : '';
      if (!reason) throw new ProposalError('override 需要理由：' + itemId);
      override = { reason, at: new Date().toISOString() };
    }
    const resolved = resolveTarget(root, target);
    if (typeof raw.after === 'string' && raw.after && resolved.path !== null
      && resolved.apply === 'file' && resolved.path.toLowerCase().endsWith('.json') && raw.op !== 'delete') {
      try {
        JSON.parse(raw.after);
      } catch (error) {
        throw new ProposalError('item ' + itemId + ' 的 after 不是合法 JSON：' + error.message);
      }
    }
    const before = resolved.writePath !== null && fs.existsSync(resolved.writePath)
      ? md5(fs.readFileSync(resolved.writePath, 'utf8'))
      : null;
    // 正文候選在形成時就正規化：規則只有一個家（normalize-punctuation-core.js），
    // 候選即是將來會落盤的字，apply 不必再改寫它。
    let after = raw.after;
    if (target.kind === 'chapter' && typeof after === 'string' && after && raw.op !== 'delete') {
      const whitelist = loadStyleWhitelist(resolved.writePath ?? path.join(root, 'chapters', 'probe.md'));
      after = normalizeDocument(after, 'keep', whitelist).output;
    }
    const afterSha = contentHash(after);
    const duplicate = rejected.find(({ item }) => formatTarget(item.target) === formatTarget(target)
      && item.after_md5 === afterSha);
    if (duplicate) {
      throw new ProposalError('已否決的提案不要重提：' + formatTarget(target)
        + '（' + duplicate.record.id + '：' + (duplicate.item.rejection?.reason || '') + '）');
    }
    const afterShingles = shinglesOf(after);
    let similar = null;
    for (const { record, item } of rejected) {
      if (formatTarget(item.target) !== formatTarget(target)) continue;
      const score = jaccard(afterShingles, rejectedShingles.get(item));
      if (score > SIMILARITY_THRESHOLD && (similar === null || score > similar.score)) {
        similar = { record, item, score };
      }
    }
    if (similar !== null && override === null) {
      throw new ProposalError('近似已否決的提案：' + formatTarget(target)
        + '（' + similar.record.id + '：' + (similar.item.rejection?.reason || '')
        + '；相似度 ' + similar.score.toFixed(2) + '。如仍要提案，附 override_reason）');
    }
    seen.add(itemId);
    return {
      item_id: itemId,
      target,
      section: raw.section === undefined ? null : raw.section,
      op: raw.op,
      item_type: raw.item_type || 'change',
      parent_item_id: raw.parent_item_id === undefined ? null : raw.parent_item_id,
      path_hint: resolved.writeRelative,
      before_md5: before,
      after,
      after_md5: afterSha,
      item_status: 'pending',
      rejection: null,
      override,
    };
  });

  const record = {
    schema_version: SCHEMA_VERSION,
    kind: 'proposal',
    id: newProposalId(),
    node,
    attempt: listProposals(root).filter((entry) => entry.node === node)
      .reduce((max, entry) => Math.max(max, entry.attempt || 0), 0) + 1,
    origin: isObject(input.origin) ? input.origin : null,
    created_at: new Date().toISOString(),
    proposal_status: 'pending',
    items,
    rejection: null,
    supersedes: typeof input.supersedes === 'string' ? input.supersedes : null,
  };
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, 'pending');
  return record;
}


function rejectProposal(book, id, options = {}) {
  const root = requireBook(book);
  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  if (!reason) throw new ProposalError('否決必須附理由');
  const { record, file, location } = findProposal(root, id);
  if (location === 'accepted') throw new ProposalError('已接受的提案不能再否決：' + id);
  const at = new Date().toISOString();
  for (const item of record.items) {
    if (item.item_status !== 'pending') continue;
    item.item_status = 'rejected';
    item.rejection = { reason, at };
  }
  const anyPending = record.items.some((item) => item.item_status === 'pending');
  const anyAccepted = record.items.some((item) => item.item_status === 'accepted');
  record.proposal_status = anyPending || anyAccepted ? 'partial' : 'rejected';
  if (record.proposal_status === 'rejected') record.rejection = { reason, at };
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, record.proposal_status === 'rejected' ? 'rejected' : 'pending');
  return record;
}

module.exports = { createProposal, rejectProposal, SCHEMA_VERSION, INPUT_SCHEMA, NODES };
