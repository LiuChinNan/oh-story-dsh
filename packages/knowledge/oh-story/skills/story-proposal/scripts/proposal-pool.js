'use strict';

/**
 * Proposal pool and node decisions: the accepted-pool projection for one
 * target, the latest decision per node and the retry brief built from them.
 */

const { excerptOf, findProposal, listProposals, requireBook } = require('./proposal-ledger.js');
const { NODES } = require('./proposal-create.js');
const { ProposalError } = require('./support.js');
const { formatTarget } = require('./targets.js');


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
 * A retry brief: the decided items of the node's latest attempt plus the
 * author's new direction. Accepted items are frozen (do not propose them
 * again), rejected items keep their reason (do not repeat them), and pending
 * items are the only open range. It writes nothing; the next create records the
 * new attempt, so the decision memory stays intact.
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
  const view = (item) => ({
    target: formatTarget(item.target),
    section: item.section,
    excerpt: excerptOf(item.after),
  });
  return {
    node,
    attempt: latest.attempt,
    proposal_id: latest.proposal_id,
    proposal_status: latest.proposal_status,
    direction: reason,
    accepted: record.items.filter((item) => item.item_status === 'accepted').map(view),
    rejected: record.items
      .filter((item) => item.item_status === 'rejected')
      .map((item) => ({ ...view(item), reason: item.rejection?.reason || '' })),
  };
}


function formatRetryBrief(brief) {
  const lines = [
    '## 重試：' + brief.node + '（第 ' + (brief.attempt + 1) + ' 次）',
    '新方向：' + brief.direction,
    '',
    '## 上次已接受（已定案，不要重提）',
  ];
  if (brief.accepted.length === 0) lines.push('（無）');
  for (const entry of brief.accepted) {
    lines.push('- [' + entry.target + (entry.section === null ? '' : '#' + entry.section) + '] ' + entry.excerpt);
  }
  lines.push('', '## 上次被否決（不要重提）');
  if (brief.rejected.length === 0) lines.push('（無）');
  for (const entry of brief.rejected) {
    lines.push('- [' + entry.target + (entry.section === null ? '' : '#' + entry.section) + '] '
      + entry.reason + '：' + entry.excerpt);
  }
  return lines.join('\n') + '\n';
}

module.exports = { poolFor, nodeDecisions, retryBrief, formatRetryBrief };
