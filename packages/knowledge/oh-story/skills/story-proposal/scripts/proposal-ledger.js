'use strict';

/**
 * Proposal ledger storage: one JSON file per proposal under the book's
 * .story/proposals tree, its read/write/list path and the rejected memory.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const { assertSchema, loadSchema } = require('./proposal-schema.js');
const { ProposalError, UsageError, canonical, isDir, isObject } = require('./support.js');
const { formatTarget, parseTarget } = require('./targets.js');

const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const PROPOSALS_DIR = path.join('.story', 'proposals');
const RECORD_SCHEMA = loadSchema('proposal.schema.json');
const STATUSES = ['pending', 'accepted', 'rejected'];


function md5(text) {
  return crypto.createHash('md5').update(text, 'utf8').digest('hex');
}


/** A string hashes as its own text; any other JSON value hashes canonically. */
function contentHash(value) {
  return md5(typeof value === 'string' ? value : canonical(value));
}


function requireBook(book) {
  if (typeof book !== 'string' || !book.trim()) throw new UsageError('缺少 --book');
  const root = path.resolve(book);
  if (!isDir(root)) throw new ProposalError('書目錄不存在：' + root);
  return root;
}


function proposalsRoot(book) {
  return path.join(path.resolve(book), PROPOSALS_DIR);
}


function proposalDir(book, status) {
  if (!STATUSES.includes(status)) throw new ProposalError('未知的提案狀態：' + status);
  return path.join(proposalsRoot(book), status);
}


function newProposalId() {
  return 'prop-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
}


function readProposalFile(file) {
  const record = fsSafe.readJsonFile(file, '提案', { ErrorClass: ProposalError });
  if (!isObject(record)) throw new ProposalError('提案必須是 JSON 物件：' + file);
  for (const field of ['id', 'node', 'proposal_status']) {
    if (typeof record[field] !== 'string') throw new ProposalError('提案缺少字串欄位 ' + field + '：' + file);
  }
  if (!Array.isArray(record.items)) throw new ProposalError('提案缺少 items：' + file);
  // Legacy records called the item kind `role`; normalize on read, write only `item_type`.
  for (const item of record.items) {
    if (isObject(item) && item.item_type === undefined && item.role !== undefined) {
      item.item_type = item.role;
      delete item.role;
    }
  }
  if (path.basename(file) !== record.id + '.json') throw new ProposalError('提案檔名與 id 不一致：' + file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  return record;
}


function listProposalFiles(book, status) {
  const dir = proposalDir(book, status);
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => path.join(dir, name));
}


function writeProposal(book, record, status) {
  const file = path.join(proposalDir(book, status), record.id + '.json');
  fsSafe.writeAtomic(file, JSON.stringify(record, null, 2) + '\n');
  return file;
}


function findProposal(book, id) {
  requireBook(book);
  if (typeof id !== 'string' || !ITEM_ID_RE.test(id)) throw new ProposalError('提案 id 不合法：' + id);
  for (const status of STATUSES) {
    const file = path.join(proposalDir(book, status), id + '.json');
    if (fs.existsSync(file)) return { record: readProposalFile(file), file, location: status };
  }
  throw new ProposalError('找不到提案：' + id);
}


function showProposal(book, id) {
  const { record, location } = findProposal(book, id);
  return { ...record, location };
}


function listProposals(book, filter = {}) {
  const root = requireBook(book);
  const records = [];
  for (const status of STATUSES) {
    for (const file of listProposalFiles(root, status)) {
      records.push({ ...readProposalFile(file), location: status });
    }
  }
  records.sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
  return records.filter((record) => {
    if (filter.proposal_status !== undefined && record.proposal_status !== filter.proposal_status) return false;
    if (filter.node !== undefined && record.node !== filter.node) return false;
    if (filter.target !== undefined) {
      const wanted = formatTarget(parseTarget(filter.target));
      if (!record.items.some((item) => formatTarget(item.target) === wanted)) return false;
    }
    return true;
  });
}


function rejectedMemory(book) {
  return [...rejectedEntries(book)];
}


/** One line of a candidate value, for prompt blocks and briefs. */
function excerptOf(value, limit = 80) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.split('\n')[0].trim().slice(0, limit);
}


/** Every rejected item, from pending partial proposals and fully rejected ones. */
function* rejectedEntries(book) {
  for (const status of ['pending', 'rejected']) {
    for (const file of listProposalFiles(book, status)) {
      const record = readProposalFile(file);
      for (const item of record.items) {
        if (item.item_status === 'rejected') yield { record, item };
      }
    }
  }
}

module.exports = { md5, contentHash, requireBook, proposalsRoot, proposalDir, newProposalId, readProposalFile, listProposalFiles, writeProposal, findProposal, showProposal, listProposals, rejectedMemory, excerptOf, ITEM_ID_RE, PROPOSALS_DIR, RECORD_SCHEMA, STATUSES, rejectedEntries };
