#!/usr/bin/env node
'use strict';
/**
 * volume-plan-gate.js — the proposal gate for the volume plan (卷綱的 12 格事件表).
 *
 * A volume plan is a canonical outline artifact, not a derived cache, so a write
 * that would change its bytes needs a decision behind it: an accepted proposal
 * item covering that logical target. The gate reuses story-proposal's own
 * readers, the established sibling-skill pattern (project_layers.js):
 * proposal-ledger.js listProposalFiles/readProposalFile plus targets.js
 * parseTarget/formatTarget. The require is lazy: a plan write outside a book
 * never loads the ledger module.
 *
 * The target identity, not the path, is what is gated. A plan file is the
 * canonical volume-plan file when its name is `volume-{0,}N.events.json`
 * (the name story-sim.md recommends); the digits normalise to the volume id, so
 * `volume-01.events.json` and `volume-1.events.json` are `volume-plan:1`. The
 * volume is the number in the plan's own `volume` field, not the position of the
 * file. Any other plan name (a scratch plan the author named themselves) is not
 * a canonical artifact and is not gated.
 *
 * Match rule, same as project_layers.js: the canonical target strings agree,
 * `item_status` is 'accepted', and the op writes the target
 * (create/replace/append; a delete op does not open the gate).
 *
 * Not gated: a write whose bytes equal the file that is already on disk
 * (idempotent rewrite), and any plan file that does not sit in a book.
 *
 * Usage:
 *   node volume-plan-gate.js --file <plan.json> [--book <dir>] [--volume N]
 * Prints the refusal and the exact next commands, or that the gate is open.
 * Exit: 0 = the write may go ahead, 1 = the gate refused, 2 = usage.
 */

const fs = require('node:fs');
const path = require('node:path');

const USAGE = '用法: node volume-plan-gate.js --file <卷綱檔> [--book <書目錄>] [--volume N]\n';

const WRITING_OPS = ['create', 'replace', 'append'];

const VOLUME_PLAN_NAME_RE = /^volume-(0*\d+)\.events\.json$/iu;

/** The story-proposal scripts ship in the same bundle; reach them by sibling path. */
function siblingScript(name) {
  const file = path.resolve(__dirname, '..', '..', 'story-proposal', 'scripts', name);
  if (!fs.existsSync(file)) {
    throw new Error(`找不到 story-proposal/scripts/${name}：${file}（這些技能必須一起部署）`);
  }
  return require(file);
}

/** Canonical "kind:id" (or kind) for a target object, or null when malformed. */
function canonicalTarget(registry, target) {
  try {
    return registry.formatTarget(registry.parseTarget(registry.formatTarget(target)));
  } catch {
    return null // an unparseable item target can match nothing
  }
}

/** Canonical target strings covered by accepted, writing proposal items. */
function acceptedWriteTargets(book) {
  const covered = new Set();
  const ledger = siblingScript('proposal-ledger.js');
  const registry = siblingScript('targets.js');
  for (const file of ledger.listProposalFiles(book, 'accepted')) {
    let record;
    try {
      record = ledger.readProposalFile(file);
    } catch {
      continue // a record the ledger's own reader rejects is not a decision
    }
    for (const item of record.items) {
      if (item === null || typeof item !== 'object') continue;
      if (item.item_status !== 'accepted' || !WRITING_OPS.includes(item.op)) continue;
      const canonical = canonicalTarget(registry, item.target);
      if (canonical !== null) covered.add(canonical);
    }
  }
  return covered;
}

/**
 * The logical target a plan file belongs to, per the canonical name in
 * story-sim.md. An id of 0 is not a parseable target and matches nothing.
 */
function targetOfPlanFile(file) {
  const name = path.basename(file);
  const digits = VOLUME_PLAN_NAME_RE.exec(name);
  if (digits === null) return null;
  const id = Number(digits[1]);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return { kind: 'volume-plan', id: String(id) };
}

/** The book a plan file belongs to, or null when it is outside any book. */
function bookOfPlanFile(file, explicitBook) {
  if (explicitBook) return path.resolve(explicitBook);
  return require('./layout.js').findBookRoot(path.dirname(path.resolve(file)));
}

/** True when an accepted, writing proposal item covers this logical target. */
function hasAcceptedProposal(book, target) {
  const registry = siblingScript('targets.js');
  const canonical = canonicalTarget(registry, target);
  if (canonical === null) return false;
  return acceptedWriteTargets(book).has(canonical);
}

/** The exact next steps, named in the refusal so the flow can continue without guessing. */
function proposalGateMessage(book, target, planFile) {
  const bookRoot = path.resolve(book);
  const targetText = target.kind + ':' + target.id;
  const proposal = path.join(bookRoot, '.story', 'proposals');
  return `未寫入卷綱：缺少已接受的提案：${targetText}（${planFile}）。`
    + `下一步：把這個 target 寫成提案 item（node 用 volume.next 或 opening.volume-outline，op replace）→ `
    + 'node {story-proposal 根}/scripts/proposal.js create --book ' + bookRoot + ' --input {提案.json}'
    + '（提案在 ' + proposal + '/）→ '
    + 'node {story-proposal 根}/scripts/proposal.js accept --book ' + bookRoot + ' --id {id} --all'
    + ' → 重跑原本的 plan 指令。';
}

/**
 * The gate for one planned write of a volume plan.
 * Returns `{ gated: false, reason }` when nothing is required — reason is one of
 * `not-a-volume-plan`, `outside-a-book`, `no-byte-change` (the caller may skip
 * the write itself) or `accepted-proposal` — and `{ gated: true, target, book,
 * message }` when the caller must write nothing; `message` names the next steps.
 */
function checkPlanWrite({ file, plannedContent, book }) {
  const target = targetOfPlanFile(file);
  if (target === null) return { gated: false, reason: 'not-a-volume-plan' };
  const resolvedBook = bookOfPlanFile(file, book);
  if (resolvedBook === null) return { gated: false, reason: 'outside-a-book' };
  if (typeof plannedContent === 'string') {
    let current = null;
    try {
      current = fs.readFileSync(path.resolve(file), 'utf8');
    } catch {
      current = null;
    }
    if (current === plannedContent) return { gated: false, reason: 'no-byte-change' };
  }
  if (hasAcceptedProposal(resolvedBook, target)) {
    return { gated: false, reason: 'accepted-proposal', target, book: resolvedBook };
  }
  return {
    gated: true,
    target,
    book: resolvedBook,
    message: proposalGateMessage(resolvedBook, target, path.resolve(file)),
  };
}

/** Throw `makeError(message)` when the gate refuses; return the check otherwise. */
function requirePlanWrite(options, makeError) {
  const result = checkPlanWrite(options);
  if (result.gated) throw makeError(result.message);
  return result;
}

/**
 * Fail fast before any side effect: a canonical volume plan that has no file on
 * disk yet can never pass the byte comparison, so a missing proposal means the
 * whole command must stop before it touches people or trigger logs.
 */
function requireAcceptedProposal(options, makeError) {
  const result = checkPlanWrite({ ...options, plannedContent: undefined });
  if (result.gated) throw makeError(result.message);
  return result;
}

function main(argv) {
  const args = argv.slice(2);
  const flag = (name) => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const file = flag('--file');
  if (!file || args.includes('--help')) {
    process.stderr.write(USAGE);
    return args.includes('--help') ? 0 : 2;
  }
  const volume = flag('--volume');
  if (volume !== undefined && !/^\d+$/u.test(volume)) {
    process.stderr.write('--volume 需要正整數：' + volume + '\n' + USAGE);
    return 2;
  }
  const target = targetOfPlanFile(file);
  const book = bookOfPlanFile(file, flag('--book'));
  if (target === null || book === null) {
    process.stdout.write('這個卷綱檔不是已歸屬 target 的卷綱（或未落在書目錄內），不受提案門管。\n');
    return 0;
  }
  const wanted = volume === undefined ? target : { kind: 'volume-plan', id: String(Number(volume)) };
  if (hasAcceptedProposal(book, wanted)) {
    process.stdout.write(`已接受提案覆蓋 ${wanted.kind}:${wanted.id}，可以寫入。\n`);
    return 0;
  }
  process.stderr.write(proposalGateMessage(book, wanted, path.resolve(file)) + '\n');
  return 1;
}

if (require.main === module) process.exitCode = main(process.argv);

module.exports = {
  VOLUME_PLAN_NAME_RE,
  acceptedWriteTargets,
  checkPlanWrite,
  hasAcceptedProposal,
  main,
  proposalGateMessage,
  requireAcceptedProposal,
  requirePlanWrite,
  targetOfPlanFile,
};
