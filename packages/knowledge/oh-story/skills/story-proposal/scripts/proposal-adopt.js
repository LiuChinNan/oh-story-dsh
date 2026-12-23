'use strict';

/**
 * Adopting a proposal: read the adopt journal, plan which items are adoptable,
 * merge a tracking patch and write the adopted record.
 */

const fs = require('node:fs');
const path = require('node:path');

const fsSafe = require('./fs-safe.js');
const layoutModule = require('./layout.js');
const { assertSchema } = require('./proposal-schema.js');
const { RECORD_SCHEMA, findProposal, md5, requireBook, writeProposal } = require('./proposal-ledger.js');
const { BACKUP_DIR, aggregateStatus } = require('./proposal-accept.js');
const { readJsonObject } = require('./proposal-tracking-views.js');
const { ProposalError, UsageError, canonical, isFile, isObject } = require('./support.js');
const { formatTarget, resolveTarget } = require('./targets.js');


function adoptJournalPath(root, id) {
  return path.join(root, '.story', 'work', 'adopt', id + '.json');
}


function readAdoptJournal(file) {
  return isFile(file) ? readJsonObject(file, 'adopt journal') : null;
}


function writeAdoptJournal(file, journal) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fsSafe.writeAtomic(file, JSON.stringify(journal, null, 2) + '\n');
}


/** One chapter item checked and resolved, without touching disk. */
function planAdoptable(root, item) {
  if (item.target.kind !== 'chapter') throw new ProposalError('adopt 只接受 chapter target：' + formatTarget(item.target));
  if (item.op === 'delete') throw new ProposalError('adopt 不接受刪除正文：' + formatTarget(item.target));
  if (typeof item.after !== 'string' || item.after === '') {
    throw new ProposalError('adopt 需要 after 是正文文字：' + item.item_id);
  }
  const resolved = resolveTarget(root, item.target);
  if (resolved.apply !== 'file') throw new ProposalError('adopt 只寫檔案型 target：' + formatTarget(item.target));
  return { item, resolved, target: resolved.writePath };
}


/**
 * Merge a tracking patch (from story-sim plan apply) into a transaction.
 * Same id with different content is a conflict, never a silent overwrite.
 */
function mergeTrackingPatch(transaction, patch) {
  if (patch === undefined || patch === null) return transaction;
  if (!isObject(patch)) throw new UsageError('tracking patch 必須是物件');
  const allowed = ['faction_snapshots', 'world_snapshots'];
  for (const key of Object.keys(patch)) {
    if (!allowed.includes(key)) throw new ProposalError('tracking patch 有不支援的鍵：' + key);
  }
  const next = { ...transaction };
  for (const key of allowed) {
    if (patch[key] === undefined) continue;
    if (!isObject(patch[key])) throw new ProposalError('tracking patch.' + key + ' 必須是物件');
    const merged = { ...(isObject(next[key]) ? next[key] : {}) };
    for (const [id, value] of Object.entries(patch[key])) {
      if (merged[id] !== undefined && canonical(merged[id]) !== canonical(value)) {
        throw new ProposalError('tracking patch 與交易衝突：' + key + '.' + id);
      }
      merged[id] = value;
    }
    next[key] = merged;
  }
  return next;
}


/**
 * Apply one chapter proposal and commit its tracking transaction.
 *
 * Order: check the beat sheet (the 正本's beats against the prose's spans and the
 * transaction), write prose, commit tracking, mark the proposal last. A
 * journal under .story/work/adopt/ records each finished step with its hash or
 * state revision, so an interrupted run resumes instead of repeating.
 */
function adoptProposal(book, id, { items, transaction: rawTransaction, deviation, patch } = {}) {
  const root = requireBook(book);
  const { record, file } = findProposal(root, id);
  if (record.proposal_status === 'accepted') return record;
  if (!isObject(rawTransaction)) throw new UsageError('adopt 需要一份追蹤交易（--input）');
  const transaction = mergeTrackingPatch(rawTransaction, patch);

  const pending = record.items.filter((item) => item.item_status === 'pending');
  const chosen = Array.isArray(items)
    ? pending.filter((item) => items.includes(item.item_id))
    : pending.filter((item) => item.target.kind === 'chapter');
  if (chosen.length !== 1) throw new ProposalError('adopt 一次只接受一個 chapter item（找到 ' + chosen.length + ' 個）');
  const plan = planAdoptable(root, chosen[0]);
  const chapter = Number(plan.item.target.id);
  if (transaction.chapter !== chapter) {
    throw new ProposalError('追蹤交易章號 ' + String(transaction.chapter) + ' 與提案 ' + chapter + ' 不同');
  }

  const triggerLog = siblingScript('story-long-write', 'trigger_log.js');
  const records = triggerLog.readTriggerLog(root, chapter);
  // The beat sheet is not a file: the beats and their declarations are the 正本's `beats`, and the
  // prose's `<span x-beat>` says which paragraph serves which beat (beat_contract.js,
  // span_contract.js). A 正本 without beats has no sheet to compare, exactly as a chapter that has
  // never been laid out to beats.
  const layout = layoutModule.resolveBookLayout(root);
  const sequencePath = layout.sequenceFile(chapter);
  const sequence = sequencePath === null ? null : readJsonObject(sequencePath, '正本');
  const hasBeats = sequence !== null && Array.isArray(sequence.beats) && sequence.beats.length > 0;
  const beatContract = !hasBeats && records.length === 0
    ? null
    : siblingScript('story-long-write', 'beat_contract.js');
  const preflight = beatContract === null || !hasBeats ? null : beatContract.preflightBeatSheet({
    sequence,
    prose: plan.item.after,
    transaction,
    deviation,
  });
  if (preflight !== null && preflight.errors.length) {
    throw new ProposalError('節拍表未通過：' + preflight.errors.join('；'));
  }
  const triggerPreflight = beatContract === null || records.length === 0
    ? null
    : beatContract.preflightTriggerCommit({ transaction, records, deviation });
  if (triggerPreflight !== null && triggerPreflight.errors.length) {
    throw new ProposalError(triggerPreflight.errors.join('；'));
  }

  const journalFile = adoptJournalPath(root, id);
  const journal = readAdoptJournal(journalFile) ?? {
    schema_version: 1,
    kind: 'adopt-journal',
    proposal_id: id,
    chapter,
    beat_sheet: sequencePath === null ? null : layout.rel(sequencePath),
    deviation: preflight !== null ? preflight.deviation : (triggerPreflight === null ? null : triggerPreflight.deviation),
    patch: patch === undefined || patch === null ? null : {
      faction_ids: Object.keys(isObject(patch.faction_snapshots) ? patch.faction_snapshots : {}),
      world_ids: Object.keys(isObject(patch.world_snapshots) ? patch.world_snapshots : {}),
    },
    prose: null,
    tracking: null,
    status: 'running',
    updated_at: new Date().toISOString(),
  };
  if (journal.status === 'done') return record;
  if (journal.chapter !== chapter) throw new ProposalError('adopt journal 的章號與提案不同：' + journalFile);

  // 1. Prose. A journal entry with the same hash means a previous run wrote it.
  const current = isFile(plan.target) ? md5(fs.readFileSync(plan.target, 'utf8')) : null;
  const proseSha = md5(plan.item.after);
  const proseDone = isObject(journal.prose) && current === journal.prose.md5;
  if (!proseDone) {
    if (current !== plan.item.before_md5) {
      throw new ProposalError('正文已被修改，adopt 衝突：' + plan.resolved.writeRelative + '（請重新建立提案）');
    }
    journal.prose = { path: plan.resolved.writeRelative, md5: proseSha, at: new Date().toISOString() };
    writeAdoptJournal(journalFile, journal);
    const backup = current === null ? null : fsSafe.backupDir(root, BACKUP_DIR);
    if (backup !== null) fsSafe.backupTarget(backup, plan.resolved.writeRelative, plan.target);
    fsSafe.writeAtomic(plan.target, plan.item.after);
  }

  // 2. Tracking, in two steps: propose the per-entity fragments, keep them in
  // the journal, then project them. The expected revision is checked inside
  // apply's lock, so the pair is safe against another writer even though the
  // two steps take separate locks.
  const trackingCommit = siblingScript('story-long-write', 'tracking_commit.js');
  const trackingTransaction = siblingScript('story-long-write', 'tracking-transaction.js');
  const state = trackingCommit.loadState(root);
  const alreadyApplied = isObject(journal.tracking) && state.state_revision >= journal.tracking.state_revision;
  const recovered = journal.tracking === null
    && Number.isInteger(transaction.expected_state_revision)
    && state.state_revision > transaction.expected_state_revision
    && state.last_committed_chapter >= chapter;
  if (!alreadyApplied && !recovered) {
    let proposal = isObject(journal.tracking_proposal) ? journal.tracking_proposal : null;
    if (proposal === null) {
      const proposed = trackingTransaction.proposeTransaction(root, transaction);
      proposal = {
        transaction_id: proposed.transaction_id,
        state_revision: proposed.state_revision,
        header: proposed.header,
        fragments: proposed.fragments,
        at: new Date().toISOString(),
      };
      journal.tracking_proposal = proposal;
      writeAdoptJournal(journalFile, journal);
    }
    const fragments = [proposal.header, ...proposal.fragments];
    trackingTransaction.requireProjectableFragments(root, fragments);
    const next = trackingTransaction.applyTransaction(root, trackingTransaction.joinFragments(fragments), {
      prepared: true,
      expectedStateRevision: proposal.state_revision,
    });
    journal.tracking = { state_revision: next.state_revision, transaction_id: proposal.transaction_id, at: new Date().toISOString() };
    writeAdoptJournal(journalFile, journal);
  } else if (recovered) {
    journal.tracking = { state_revision: state.state_revision, at: new Date().toISOString(), recovered: true };
    writeAdoptJournal(journalFile, journal);
  }

  // 3. The proposal decision is last: it records the work, it is not the work.
  const at = new Date().toISOString();
  plan.item.item_status = 'accepted';
  plan.item.accepted_at = at;
  record.proposal_status = aggregateStatus(record.items);
  const location = record.proposal_status === 'accepted' ? 'accepted' : record.proposal_status === 'rejected' ? 'rejected' : 'pending';
  fs.unlinkSync(file);
  assertSchema(RECORD_SCHEMA, record, '提案');
  writeProposal(root, record, location);

  journal.status = 'done';
  journal.updated_at = at;
  writeAdoptJournal(journalFile, journal);
  return record;
}


/** A script from the sibling story skill; both ship in the same Oh Story bundle. */
function siblingScript(skill, name) {
  const file = path.resolve(__dirname, '..', '..', skill, 'scripts', name);
  if (!isFile(file)) {
    throw new ProposalError('找不到 ' + skill + '/scripts/' + name + '：' + file + '（這些技能必須一起部署）');
  }
  return require(file);
}

module.exports = { adoptJournalPath, readAdoptJournal, writeAdoptJournal, planAdoptable, mergeTrackingPatch, adoptProposal, siblingScript };
