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
const { createProposal, rejectProposal, SCHEMA_VERSION, NODES } = require('./proposal-create.js');
const layoutModule = require('./layout.js');
const {
  ProposalError, UsageError, canonical, isDir, isFile, isObject, parseArgs, requiredOption
} = require('./support.js');
const { SIMILARITY_THRESHOLD, jaccard, shinglesOf } = require('./similarity.js');
const { OPS, TARGETS, TARGET_KINDS, formatTarget, parseTarget, resolveTarget } = require('./targets.js');
const { mintXTag } = require('./x-tag.js');

// 與 core.schema.json 的 Slug 一致：只有這樣才配得上 identity.slug，否則可讀代稱留在檔名。

const PROPOSAL_SCHEMA = 'story-proposal/v1';

const DOCUMENT_SCHEMA = loadSchema('document.schema.json');

/** Flow nodes and the target kinds each node may propose. */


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

// ---------------------------------------------------------------------------
// Reject and rejected memory.
// ---------------------------------------------------------------------------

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
