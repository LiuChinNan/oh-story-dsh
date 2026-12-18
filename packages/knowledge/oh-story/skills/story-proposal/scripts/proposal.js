#!/usr/bin/env node
'use strict';
/**
 * proposal.js - typed proposal ledger for Oh Story drafts.
 *
 * The AI drafts into a proposal, never straight into the book. The author
 * accepts all, accepts part, or rejects. Rejected proposals stay on disk and
 * are fed back into the next draft so the same idea is not proposed again.
 *
 * Storage, per book:
 *   {book}/.story/proposals/pending/<id>.json
 *   {book}/.story/proposals/accepted/<id>.json
 *   {book}/.story/proposals/rejected/<id>.json
 *
 * A target is a logical identity, not a file path: { kind, id } (written
 * "kind:id"). The registry below resolves it through layout.js, so the same
 * target survives legacy directory names and spec_file_names changes.
 *
 * Exit codes: 0 ok, 1 invalid/conflict, 2 usage error.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const jsonSchema = require('./json-schema.js');
const { KIND_SCHEMAS, KIND_SCHEMA_FILES, loadSchema, assertSchema, documentKind, sectionsFor } = require('./proposal-schema.js');
const { md5, contentHash, requireBook, newProposalId, readProposalFile, listProposalFiles, writeProposal, findProposal, showProposal, listProposals, rejectedMemory, excerptOf, ITEM_ID_RE, PROPOSALS_DIR, RECORD_SCHEMA, rejectedEntries } = require('./proposal-ledger.js');
const { documentId, keepReadableSlug, aggregateStatus, acceptProposal, BACKUP_DIR } = require('./proposal-accept.js');
const { readJsonObject, trackingViews } = require('./proposal-tracking-views.js');
const { mergeTrackingPatch, adoptProposal } = require('./proposal-adopt.js');
const layoutModule = require('./layout.js');
const {
  ProposalError, UsageError, canonical, isDir, isFile, isObject, parseArgs, requiredOption
} = require('./support.js');
const { SIMILARITY_THRESHOLD, jaccard, shinglesOf } = require('./similarity.js');
const { OPS, TARGETS, TARGET_KINDS, formatTarget, parseTarget, resolveTarget } = require('./targets.js');
const { mintXTag } = require('./x-tag.js');

// 與 core.schema.json 的 Slug 一致：只有這樣才配得上 identity.slug，否則可讀代稱留在檔名。

const SCHEMA_VERSION = 2;
const PROPOSAL_SCHEMA = 'story-proposal/v1';

const INPUT_SCHEMA = loadSchema('proposal-input.schema.json');
const DOCUMENT_SCHEMA = loadSchema('document.schema.json');

/** Flow nodes and the target kinds each node may propose. */
const NODES = {
  'opening.book-create': ['book', 'rules.project'],
  'opening.core': ['premise', 'synopsis'],
  'opening.book-outline': ['book-outline'],
  'opening.volume-outline': ['volume-outline'],
  'opening.chapter-outlines': ['chapter-card'],
  'opening.settings': ['character', 'faction', 'world'],
  'opening.rules': ['rules.project'],
  'volume.chapter-outlines': ['chapter-card'],
  'volume.chapter.write': ['chapter'],
  'volume.chapter.deslop': ['chapter'],
  'volume.chapter.review': ['chapter'],
  'volume.chapter.revise': ['chapter'],
  'volume.chapter.adopt': ['chapter'],
  'volume.autopilot': ['chapter'],
  'volume.checkup': ['volume-outline', 'tracking.state'],
  'volume.settings-backfill': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread', 'tracking-faction', 'tracking-world'],
  'volume.next': ['volume-outline'],
  'closing.checkup': ['volume-outline', 'tracking.state'],
  'closing.settings-final': ['character', 'faction', 'world', 'tracking.character', 'tracking.state', 'tracking-event', 'tracking-knowledge', 'tracking-secret', 'tracking-promise', 'tracking-relation', 'tracking-character-state', 'tracking-open-thread', 'tracking-faction', 'tracking-world'],
  'closing.illustrate': ['illustration'],
  'closing.export': ['export.epub'],
  'closing.cover': ['cover'],
};


/** Kinds with a typed document schema; the schema is the single source of sections. */


/** Document kinds that are not the mechanical projection of the target kind. */

const KIND_SECTIONS = Object.fromEntries(Object.keys(TARGETS)
  .map((kind) => [kind, sectionsFor(kind)])
  .filter(([, sections]) => sections !== undefined));

// ---------------------------------------------------------------------------
// Ledger storage.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Create.
// ---------------------------------------------------------------------------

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
    if (raw.section !== undefined && raw.section !== null) {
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
    const afterSha = contentHash(raw.after);
    const duplicate = rejected.find(({ item }) => formatTarget(item.target) === formatTarget(target)
      && item.after_md5 === afterSha);
    if (duplicate) {
      throw new ProposalError('已否決的提案不要重提：' + formatTarget(target)
        + '（' + duplicate.record.id + '：' + (duplicate.item.rejection?.reason || '') + '）');
    }
    const afterShingles = shinglesOf(raw.after);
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
      after: raw.after,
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

// ---------------------------------------------------------------------------
// Reject and rejected memory.
// ---------------------------------------------------------------------------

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

/** A compact prompt block of rejected items, filtered by target or node. */
function contextFor(book, options = {}) {
  const root = requireBook(book);
  const target = options.target === undefined ? null : formatTarget(parseTarget(options.target));
  const node = options.node;
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 20;
  const entries = [];
  for (const { record, item } of rejectedEntries(root)) {
    if (target !== null && formatTarget(item.target) !== target) continue;
    if (node !== undefined && record.node !== node) continue;
    entries.push({ record, item, at: item.rejection?.at || record.created_at });
  }
  entries.sort((left, right) => right.at.localeCompare(left.at) || left.record.id.localeCompare(right.record.id));
  const lines = ['## 已否決提案（不要重提）'];
  if (entries.length === 0) lines.push('（無）');
  for (const { record, item } of entries.slice(0, limit)) {
    lines.push('- [' + formatTarget(item.target) + '｜' + record.id + '] '
      + (item.rejection?.reason || '') + '：' + excerptOf(item.after));
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Accept.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Node decisions.
// ---------------------------------------------------------------------------

/** The latest attempt per flow node: the overview's accept/reject state. */
function nodeDecisions(book) {
  const root = requireBook(book);
  const latest = new Map();
  for (const record of listProposals(root)) {
    const current = latest.get(record.node);
    if (!current || (record.attempt || 0) >= (current.attempt || 0)) latest.set(record.node, record);
  }
  return [...latest.values()]
    .sort((left, right) => left.node.localeCompare(right.node))
    .map((record) => ({
      node: record.node,
      attempt: record.attempt || 1,
      proposal_status: record.proposal_status,
      proposal_id: record.id,
      targets: [...new Set(record.items.map((item) => formatTarget(item.target)))],
    }));
}

/**
 * A retry brief: the rejected items of the node's latest attempt plus the
 * author's new direction. It writes nothing; the next create records the new
 * attempt, so the rejection memory stays intact.
 */
function retryBrief(book, options = {}) {
  const root = requireBook(book);
  const node = options.node;
  if (typeof node !== 'string' || !NODES[node]) throw new ProposalError('未知的 node：' + node);
  const reason = typeof options.reason === 'string' ? options.reason.trim() : '';
  if (!reason) throw new ProposalError('重試需要新方向：--reason');
  const latest = nodeDecisions(root).find((entry) => entry.node === node);
  if (!latest) throw new ProposalError('這個節點還沒有提案：' + node);
  if (latest.proposal_status === 'accepted') throw new ProposalError('這個節點已接受，不需要重試：' + node);
  if (latest.proposal_status === 'pending') throw new ProposalError('這個節點仍有待決提案，先接受或否決：' + node);
  const { record } = findProposal(root, latest.proposal_id);
  const rejected = record.items
    .filter((item) => item.item_status === 'rejected')
    .map((item) => {
      return {
        target: formatTarget(item.target),
        section: item.section,
        reason: item.rejection?.reason || '',
        excerpt: excerptOf(item.after),
      };
    });
  return {
    node,
    attempt: latest.attempt,
    proposal_id: latest.proposal_id,
    proposal_status: latest.proposal_status,
    direction: reason,
    rejected,
  };
}

function formatRetryBrief(brief) {
  const lines = [
    '## 重試：' + brief.node + '（第 ' + (brief.attempt + 1) + ' 次）',
    '新方向：' + brief.direction,
    '',
    '## 上次被否決（不要重提）',
  ];
  if (brief.rejected.length === 0) lines.push('（無）');
  for (const entry of brief.rejected) {
    lines.push('- [' + entry.target + (entry.section === null ? '' : '#' + entry.section) + '] '
      + entry.reason + '：' + entry.excerpt);
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Section pool.
// ---------------------------------------------------------------------------
/** Per-section candidates and the accepted pool for one target. */
function poolFor(book, target) {
  const root = requireBook(book);
  const wanted = formatTarget(target);
  const records = listProposals(root);
  const sections = {};
  for (const record of records) {
    for (const item of record.items) {
      if (formatTarget(item.target) !== wanted) continue;
      const key = item.section || '';
      if (!sections[key]) sections[key] = { accepted_pool: [], candidates: [] };
      const candidate = {
        proposal_id: record.id,
        item_id: item.item_id,
        value: item.after,
        status: item.item_status,
        reason: item.rejection?.reason ?? null,
        at: item.accepted_at || item.rejection?.at || record.created_at,
      };
      sections[key].candidates.push(candidate);
      if (item.item_status === 'accepted') sections[key].accepted_pool.push(candidate);
    }
  }
  for (const section of Object.values(sections)) {
    section.current = section.accepted_pool.at(-1)?.value ?? null;
  }
  return { target: { kind: target.kind, id: target.id }, sections };
}

/**
 * Read an old boolean belief as the state enum, and write only the new name.
 * True means the holder accepts the fact; false means they accept a wrong version.
 */
function normalizeBelief(sections) {
  if (sections.belief === undefined) return sections;
  const { belief, ...rest } = sections;
  if (rest.belief_state === undefined) rest.belief_state = belief === true ? 'believes_true' : 'believes_false';
  return rest;
}

/**
 * Project the accepted pool into the kind's JSON document. Reads the pool,
 * writes the document only with { apply: true }, and never deletes the legacy
 * Markdown entry.
 */
function materialize(book, target, options = {}) {
  const root = requireBook(book);
  const resolved = resolveTarget(root, target);
  if (resolved.documentPath === null) throw new ProposalError('這個 kind 尚未支援物化：' + formatTarget(target));
  const pool = poolFor(root, target);
  const kind = documentKind(target.kind);
  const document = { schema_version: 1, kind, id: documentId(kind, target.id) };
  const whole = pool.sections['']?.current;
  if (whole !== null && whole !== undefined) throw new ProposalError('提案必須指定段落，不能只改正文：' + formatTarget(target));
  document.sections = {};
  for (const [name, section] of Object.entries(pool.sections)) {
    if (name !== '' && section.current !== null) document.sections[name] = section.current;
  }
  if (kind === 'tracking-knowledge') document.sections = normalizeBelief(document.sections);
  if (kind === 'character') keepReadableSlug(document, target.id);
  assertSchema(KIND_SCHEMAS[kind] ?? DOCUMENT_SCHEMA, document, '文件');
  const text = JSON.stringify(document, null, 2) + '\n';
  const before = isFile(resolved.documentPath) ? fs.readFileSync(resolved.documentPath, 'utf8') : null;
  if (options.apply === true) fsSafe.writeAtomic(resolved.documentPath, text);
  return { path: resolved.documentRelative, changed: before !== text, document };
}

// ---------------------------------------------------------------------------
// Tracking views.
// ---------------------------------------------------------------------------

/** List sections of a tracking-character entry file. */


// ---------------------------------------------------------------------------
// Adopt: prose, tracking and the proposal decision in one journaled step.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// CLI.
// ---------------------------------------------------------------------------

function jsonLine(payload) {
  assertSchema({ $ref: '#/$defs/Proposal.ProposalEnvelope' }, payload, 'proposal 輸出', RECORD_SCHEMA);
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
}

const USAGE = [
  '用法：',
  '  node proposal.js create  --book <dir> --input <提案.json>',
  '  node proposal.js list    --book <dir> [--node <node>] [--target <kind:id>] [--status <status>] [--json]',
  '  node proposal.js show    --book <dir> --id <id> [--json]',
  '  node proposal.js accept  --book <dir> --id <id> [--all | --items i1,i2 --reason <text>]',
  '  node proposal.js adopt   --book <dir> --id <id> --input <追蹤交易.json> [--beat-map <file>] [--patch <file>] [--deviation <text>] [--items i1]',
  '  node proposal.js reject  --book <dir> --id <id> --reason <text>',
  '  node proposal.js context --book <dir> [--node <node>] [--target <kind:id>] [--limit N]',
  '  node proposal.js pool    --book <dir> --target <kind:id> [--json]',
  '  node proposal.js views   --book <dir> [--type <tracking-kind>] [--json]',
  '  node proposal.js materialize --book <dir> --target <kind:id> [--apply] [--json]',
  '  node proposal.js nodes   --book <dir> [--json]',
  '  node proposal.js retry   --book <dir> --node <node> --reason <text> [--json]',
].join('\n');

function main(argv) {
  const options = parseArgs(argv);
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  const command = options.positional[0];
  if (!command) {
    process.stderr.write(USAGE + '\n');
    return 2;
  }
  try {
    if (command === 'create') {
      const input = fsSafe.readJsonFile(path.resolve(requiredOption(options, 'input')), '提案輸入', { ErrorClass: ProposalError });
      const record = createProposal(requiredOption(options, 'book'), input);
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write(record.id + '\n');
      return 0;
    }
    if (command === 'list') {
      const records = listProposals(requiredOption(options, 'book'), {
        node: options.values.node,
        target: options.values.target,
        proposal_status: options.values.status,
      });
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, proposals: records });
      } else if (!records.length) {
        process.stdout.write('（沒有提案）\n');
      } else {
        for (const record of records) {
          process.stdout.write(record.id + '  ' + record.node + '  ' + record.proposal_status + '  '
            + record.items.map((item) => formatTarget(item.target)).join(',') + '\n');
        }
      }
      return 0;
    }
    if (command === 'show') {
      const record = showProposal(requiredOption(options, 'book'), requiredOption(options, 'id'));
      jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      return 0;
    }
    if (command === 'accept') {
      const items = typeof options.values.items === 'string'
        ? options.values.items.split(',').map((item) => item.trim()).filter(Boolean)
        : undefined;
      const record = acceptProposal(requiredOption(options, 'book'), requiredOption(options, 'id'), {
        all: options.values.all === true,
        items,
        reason: options.values.reason,
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write('已決定：' + record.id + '（' + record.proposal_status + '）\n');
      return 0;
    }
    if (command === 'adopt') {
      const items = typeof options.values.items === 'string'
        ? options.values.items.split(',').map((item) => item.trim()).filter(Boolean)
        : undefined;
      const transaction = fsSafe.readJsonFile(path.resolve(requiredOption(options, 'input')), '追蹤交易', { ErrorClass: ProposalError });
      const beatMap = options.values['beat-map'] === undefined
        ? undefined
        : fsSafe.readJsonFile(path.resolve(options.values['beat-map']), 'beat map', { ErrorClass: ProposalError });
      const patch = options.values.patch === undefined
        ? undefined
        : fsSafe.readJsonFile(path.resolve(options.values.patch), 'tracking patch', { ErrorClass: ProposalError });
      const record = adoptProposal(requiredOption(options, 'book'), requiredOption(options, 'id'), {
        items,
        transaction,
        beatMap,
        deviation: options.values.deviation,
        patch,
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write('已採用：' + record.id + '（' + record.proposal_status + '）\n');
      return 0;
    }
    if (command === 'reject') {
      const record = rejectProposal(requiredOption(options, 'book'), requiredOption(options, 'id'), {
        reason: requiredOption(options, 'reason'),
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, proposal: record });
      else process.stdout.write('已否決：' + record.id + '\n');
      return 0;
    }
    if (command === 'context') {
      const text = contextFor(requiredOption(options, 'book'), {
        node: options.values.node,
        target: options.values.target,
        limit: options.values.limit === undefined ? undefined : Number(options.values.limit),
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, context: text });
      else process.stdout.write(text);
      return 0;
    }
    if (command === 'pool') {
      const pool = poolFor(requiredOption(options, 'book'), parseTarget(requiredOption(options, 'target')));
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, pool });
      } else if (Object.keys(pool.sections).length === 0) {
        process.stdout.write('（沒有候選）\n');
      } else {
        for (const [name, section] of Object.entries(pool.sections)) {
          process.stdout.write((name || '（整份文件）') + '  accepted=' + section.accepted_pool.length + '  candidates=' + section.candidates.length + '\n');
        }
      }
      return 0;
    }
    if (command === 'materialize') {
      const result = materialize(requiredOption(options, 'book'), parseTarget(requiredOption(options, 'target')), {
        apply: options.values.apply === true,
      });
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, materialized: result });
      } else {
        process.stdout.write((result.changed ? '將寫入：' : '無變更：') + result.path
          + '（' + Object.keys(result.document.sections).length + ' 個段落）\n');
      }
      return 0;
    }
    if (command === 'views') {
      const views = trackingViews(requiredOption(options, 'book'), { type: options.values.type });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, views });
      else if (!views.length) process.stdout.write('（沒有追蹤視圖）\n');
      else for (const entry of views) process.stdout.write(formatTarget(entry.target) + '  ' + entry.source + '\n');
      return 0;
    }
    if (command === 'nodes') {
      const decisions = nodeDecisions(requiredOption(options, 'book'));
      if (options.json) {
        jsonLine({ schema: PROPOSAL_SCHEMA, nodes: decisions });
      } else if (!decisions.length) {
        process.stdout.write('（沒有節點決策）\n');
      } else {
        for (const entry of decisions) {
          process.stdout.write(entry.node + '  #' + entry.attempt + '  ' + entry.proposal_status + '  ' + entry.proposal_id + '\n');
        }
      }
      return 0;
    }
    if (command === 'retry') {
      const brief = retryBrief(requiredOption(options, 'book'), {
        node: requiredOption(options, 'node'),
        reason: requiredOption(options, 'reason'),
      });
      if (options.json) jsonLine({ schema: PROPOSAL_SCHEMA, retry: brief });
      else process.stdout.write(formatRetryBrief(brief));
      return 0;
    }
    process.stderr.write('未知指令：' + command + '\n' + USAGE + '\n');
    return 2;
  } catch (error) {
    process.stderr.write((error && error.message ? error.message : String(error)) + '\n');
    return error instanceof UsageError ? 2 : 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  BACKUP_DIR,
  NODES,
  OPS,
  PROPOSALS_DIR,
  PROPOSAL_SCHEMA,
  ProposalError,
  SCHEMA_VERSION,
  TARGETS,
  TARGET_KINDS,
  KIND_SECTIONS,
  KIND_SCHEMA_FILES,
  KIND_SCHEMAS,
  UsageError,
  acceptProposal,
  adoptProposal,
  contextFor,
  createProposal,
  documentKind,
  findProposal,
  formatRetryBrief,
  formatTarget,
  listProposals,
  main,
  materialize,
  mergeTrackingPatch,
  nodeDecisions,
  parseTarget,
  poolFor,
  rejectProposal,
  resolveTarget,
  retryBrief,
  sectionsFor,
  showProposal,
  trackingViews,
};
