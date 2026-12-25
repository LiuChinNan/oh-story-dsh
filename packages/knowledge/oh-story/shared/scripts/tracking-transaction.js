'use strict';

/**
 * Tracking transaction: validates one chapter transaction, merges it into the
 * state, applies it under the project lock and drafts/previews the result.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { performance } = require('node:perf_hooks');

const wordcountCore = require('./wordcount_core.js');
const jsonSchema = require('./json-schema.js');
const triggerLog = require('./trigger_log.js');
const { requireCondition, byteSize, charLen, cleanText, safeFileComponent, portableNameKey, jsonPayload, md5Hex, exists, atomicWriteText, writeIfChanged, trackingLayout, trackingRoot, pickIn, charactersDir, statePath, isPlainObject, readJson, _hooks } = require('./tracking-io.js');
const { isXTagId } = require('./x-tag.js');
const { wordcountValue, asMapping, asList, asInt, addSoftWarning, requireKnownKeys, cleanStringList, deepClone, normalizeSnapshots, normalizeFactions, normalizeWorld, normalizeReligions, normalizePersonalSnapshots, requirePersonStateShape, normalizeForeshadowChange, normalizeTimelineChange, validateContextInput, normalizeState, beginSoftWarnings, takeSoftWarnings } = require('./tracking-model.js');
const { ledgerPayload, entryManifest, personalManifestRows, loadState, checkEntryManifest } = require('./tracking-state.js');
const { removeRetiredViews, renderViews } = require('./tracking-views.js');
// 追加 Review 候選只有一處實作：Review 帳本的清單規則在 review-ledger.js。
const reviewLedger = require('./review-ledger.js');
const { INPUT_SCHEMA_VERSION, VIEW_HARD_CAP_BYTES, DELTA_TARGET_BYTES, DELTA_MAX_BYTES, SNAPSHOT_TARGET_BYTES, DRAFT_INLINE_SNAPSHOTS_MAX_BYTES, RETIRED_TRACKING_PATHS, RECOUNT_HINT, RECORD_SECTIONS, VIEW_LEGACY, TrackingError } = require('./tracking-commit-utils.js');


function _normalizeTransaction(project, state, document, { allowGap = false } = {}) {
  const root = asMapping(document, 'transaction');
  requireKnownKeys(
    root,
    new Set([
      'schema_version', 'mode', 'chapter', 'chapter_title', 'expected_state_revision',
      'delta', 'context', 'character_snapshots', 'faction_snapshots', 'world_snapshots', 'religion_snapshots', 'personal_snapshots', 'wordcount',
    ]),
    'transaction'
  );
  requireCondition(root.schema_version === INPUT_SCHEMA_VERSION, `transaction schema_version is unsupported (expected schema_version=${INPUT_SCHEMA_VERSION})`);
  const mode = cleanText(root.mode, 'mode', { maxBytes: 24 });
  requireCondition(mode === 'append' || mode === 'revision', 'mode must be append or revision');
  const chapter = asInt(root.chapter, 'chapter', { minimum: 1 });
  const expectedRevision = asInt(root.expected_state_revision, 'expected_state_revision');
  const wordcountInput = root.wordcount;
  requireCondition(expectedRevision === state.state_revision, 'tracking state changed since this transaction was prepared');
  const last = state.last_committed_chapter;
  const skippedChapters = [];
  if (mode === 'append') {
    if (allowGap) {
      if (chapter > last + 1) {
        for (let gapCh = last + 1; gapCh < chapter; gapCh += 1) {
          skippedChapters.push(gapCh);
        }
        const skippedRange = chapter - 1 > last + 1 ? `第${last + 1}-${chapter - 1}章` : `第${last + 1}章`;
        addSoftWarning(
          `跳章提交：当前最后提交章为第${last}章，本次直接提交第${chapter}章（跳过${skippedRange}，已记入 skipped_chapters）`
        );
      } else if (chapter <= last) {
        const targetDelta = deltaPath(trackingRoot(project), chapter);
        requireCondition(
          chapter > state.imported_through_chapter && !exists(targetDelta),
          `chapter ${chapter} is already committed; use mode=revision`
        );
        addSoftWarning(`补交跳过章节：当前最后提交章为第${last}章，本次补交第${chapter}章`);
      }
    } else {
      requireCondition(
        chapter === last + 1,
        `append chapter must be ${last + 1}, got ${chapter}（如有意跳章提交，请加 --allow-gap）`
      );
    }
  } else {
    requireCondition(chapter <= last, `cannot revise unwritten chapter ${chapter}; last committed chapter is ${last}`);
  }
  const context = validateContextInput(root.context, { includeInitialFields: false });
  const snapshots = normalizeSnapshots(root.character_snapshots ?? {});
  const existingCoreNames = new Set(Object.keys(state.characters));
  const throughChapter = mode === 'append' ? Math.max(chapter, last) : last;
  const factionSnapshots = normalizeFactions(root.faction_snapshots ?? {}, 'transaction.faction_snapshots');
  const worldSnapshots = normalizeWorld(root.world_snapshots ?? {}, 'transaction.world_snapshots');
  const religionSnapshots = normalizeReligions(root.religion_snapshots ?? {}, 'transaction.religion_snapshots');
  // 個人狀態走同一筆交易：結構與身分在這裡驗，CK3 語意仍是 story-sim 的事。
  const personalSnapshots = normalizePersonalSnapshots(root.personal_snapshots ?? {});
  const delta = normalizeDelta(root.delta, {
    throughChapter,
    snapshots,
    existingCoreNames,
  });
  let wordcount = null;
  if (wordcountInput !== undefined && wordcountInput !== null) {
    wordcount = wordcountValue(wordcountCore.validateCurrentWordcountRecord, project, chapter, wordcountInput);
  } else if (mode === 'revision' && Object.prototype.hasOwnProperty.call(state.wordcount_records, String(chapter))) {
    const previous = state.wordcount_records[String(chapter)];
    let drift;
    try {
      drift = wordcountCore.wordcountRecordDrift(project, chapter, previous);
    } catch (err) {
      if (err instanceof wordcountCore.WordcountError) {
        throw new TrackingError(`第${chapter}章的字数记录无法核对（${err.message}）；${RECOUNT_HINT}`);
      }
      throw err;
    }
    if (drift.length) {
      wordcount = recountRevisedChapter(project, chapter, previous, drift);
    }
  }
  return {
    mode,
    chapter,
    title: cleanText(root.chapter_title, 'chapter_title', { maxBytes: 240 }),
    delta,
    context,
    snapshots,
    factionSnapshots,
    worldSnapshots,
    religionSnapshots,
    personalSnapshots,
    wordcount,
    skippedChapters,
  };
}


function applyTransaction(project, document, options = {}) {
  return withProjectWriteLock(project, () => applyTransactionLocked(project, document, options));
}


function applyTransactionLocked(project, document, { allowGap = false, warningsOut = null, prepared = false, expectedStateRevision = null } = {}) {
  const tracking = trackingRoot(project);
  requireNoRetiredTrackingPaths(tracking);
  const state = loadState(project);
  const softWarnings = [];
  if (expectedStateRevision !== null) {
    requireCondition(
      state.state_revision === expectedStateRevision,
      `state_revision 已改變（提案時 ${expectedStateRevision}，現在 ${state.state_revision}）；請重新 propose`
    );
  }
  if (prepared && (document === null || typeof document !== 'object' || Array.isArray(document))) {
    throw new TypeError('prepared transaction 必須是 normalizeTransaction 的輸出');
  }
  const transaction = prepared ? document : normalizeTransaction(project, state, document, { allowGap, warningsOut: softWarnings });
  const nextState = mergeTransaction(state, transaction);
  // 每次提交都把 checkpoint 對準當時凍結的觸發尾端；沒有日誌就是 0/0。
  nextState.trigger_position = triggerLog.tailOf(project);
  const filePath = deltaPath(tracking, transaction.chapter);
  const previousRecord = transaction.mode === 'revision' ? parseChapterRecord(filePath) : null;
  if (previousRecord !== null) {
    const mergedRetired = [...previousRecord.retired];
    for (const item of transaction.delta.retired_context_items) {
      if (!mergedRetired.includes(item)) mergedRetired.push(item);
    }
    transaction.delta.retired_context_items = mergedRetired;
  }
  const coreNames = new Set([
    ...Object.keys(nextState.characters),
    ...transaction.delta.retired_characters,
  ]);
  const deltaPayload = renderDelta(transaction.chapter, transaction.title, transaction.delta, coreNames);
  const views = renderViews(nextState);
  // 個人狀態與本章同一個 checkpoint 提交：條目檔的位元組與 manifest 條目都照
  // personal 車道的寫法產生，所以兩條路徑不會生出兩份不同的 tracking/personal。
  const personalRows = Object.entries(transaction.personalSnapshots ?? {}).map(
    ([xTag, snapshot]) => personalEntryRow(xTag, snapshot)
  );
  const replacedPersonalPaths = new Set(personalRows.map((row) => row.path));
  const personalManifest = personalManifestRows(state.manifest)
    .filter((row) => !replacedPersonalPaths.has(row.path))
    .concat(personalRows.map(({ path: rowPath, kind, id, md5 }) => ({ path: rowPath, kind, id, md5 })))
    .sort((left, right) => left.path.localeCompare(right.path));
  const nextStatePayload = ledgerPayload(nextState, entryManifest(views).concat(personalManifest));
  if (transaction.mode === 'append' && exists(filePath)) {
    requireCondition(
      fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n') === deltaPayload,
      `chapter delta ${transaction.chapter} already exists with different content`
    );
  }
  writeIfChanged(filePath, deltaPayload);
  writeViews(tracking, views);
  for (const row of personalRows) {
    writeIfChanged(path.join(tracking, row.path), row.payload);
  }
  _hooks.atomicWriteText(statePath(project), nextStatePayload);
  for (const msg of softWarnings) emitWarning(msg, warningsOut);
  warnSizes(views, deltaPayload, warningsOut);
  warnEmptiedSnapshots(state.characters, transaction.snapshots, warningsOut);
  if (previousRecord !== null) {
    warnEmptiedRecord(transaction.chapter, previousRecord, transaction.delta, warningsOut);
  }
  return nextState;
}


/**
 * Split a normalized transaction into one chapter header and one fragment per
 * entity, all sharing a transaction id. The header carries the shared envelope;
 * an entity fragment carries only its snapshot. Partial accept is then a matter
 * of which entity fragments survive: the header must survive for anything to
 * apply.
 *
 * A `personal` fragment is named by the person's x-tag and carries that person's
 * state document; unlike the chapter's own state, it lands in
 * tracking/personal/<x-tag>.json plus a manifest row when the transaction is
 * applied, in the same checkpoint.
 */
function splitTransaction(transaction, { transactionId } = {}) {
  requireCondition(typeof transactionId === 'string' && transactionId !== '', 'transaction id is required');
  const header = {
    transaction_id: transactionId,
    part: 'chapter',
    name: null,
    shared: {
      mode: transaction.mode,
      chapter: transaction.chapter,
      title: transaction.title,
      context: transaction.context,
      delta: transaction.delta,
      wordcount: transaction.wordcount,
      skippedChapters: transaction.skippedChapters,
    },
  };
  const fragments = [header];
  for (const [part, table] of [
    ['character', transaction.snapshots],
    ['faction', transaction.factionSnapshots],
    ['world', transaction.worldSnapshots],
    ['religion', transaction.religionSnapshots],
    ['personal', transaction.personalSnapshots],
  ]) {
    for (const [name, snapshot] of Object.entries(table ?? {})) {
      fragments.push({ transaction_id: transactionId, part, name, snapshot });
    }
  }
  return fragments;
}


/**
 * Rebuild a transaction from the fragments that were accepted. The chapter
 * fragment is required and every fragment must agree on the transaction id and
 * the shared envelope. Dropped entity fragments simply do not appear; the delta
 * is shared, so a dropped entity's delta part still applies. That is the known
 * cost of per-entity fragments, not a hidden behavior.
 */
function joinFragments(fragments) {
  requireCondition(Array.isArray(fragments) && fragments.length > 0, 'fragments must be a non-empty array');
  const header = fragments.find((fragment) => fragment !== null && typeof fragment === 'object' && fragment.part === 'chapter');
  requireCondition(header !== undefined, 'the chapter fragment is required to rebuild a transaction');
  const transactionId = header.transaction_id;
  const snapshots = {};
  const factionSnapshots = {};
  const worldSnapshots = {};
  const religionSnapshots = {};
  const personalSnapshots = {};
  for (const fragment of fragments) {
    requireCondition(fragment !== null && typeof fragment === 'object', 'a fragment must be an object');
    requireCondition(fragment.transaction_id === transactionId, 'fragments belong to different transactions');
    if (fragment.part === 'chapter') {
      requireCondition(isDeepStrictEqual(fragment.shared, header.shared), 'chapter fragments disagree on the shared envelope');
      continue;
    }
    const table = fragment.part === 'character' ? snapshots
      : fragment.part === 'faction' ? factionSnapshots
        : fragment.part === 'world' ? worldSnapshots
        : fragment.part === 'religion' ? religionSnapshots
          : fragment.part === 'personal' ? personalSnapshots
            : null;
    requireCondition(table !== null, 'unknown fragment part: ' + String(fragment.part));
    requireCondition(table[fragment.name] === undefined, 'duplicate fragment: ' + fragment.part + ':' + String(fragment.name));
    table[fragment.name] = fragment.snapshot;
  }
  return { ...header.shared, snapshots, factionSnapshots, worldSnapshots, religionSnapshots, personalSnapshots };
}


/**
 * Refuse to project fragments Review has rejected or never saw. `apply` is the
 * only tracking writer, so it must not trust its input: every entity fragment
 * must match its ledger entry, keyed by `<transaction_id>-<part>-<name>`.
 * A rejected entry is refused; an accepted or still-pending one is projected
 * with the entry's content. The header is the caller's record of the shared
 * envelope; it is checked for agreement by joinFragments, not stored.
 *
 * A `personal` fragment is checked by the same rule against that person's own
 * ledger — the one the person document links, or the one minted from the x-tag —
 * not the file named by the fragment. Everything else is identical.
 */
function requireProjectableFragments(project, fragments) {
  const header = fragments.find((fragment) => fragment !== null && typeof fragment === 'object' && fragment.part === 'chapter');
  requireCondition(header !== undefined, 'the chapter fragment is required to rebuild a transaction');
  const transactionId = header.transaction_id;
  const layout = trackingLayout(project);
  for (const fragment of fragments) {
    if (fragment === null || typeof fragment !== 'object' || fragment.part === 'chapter') continue;
    const kind = `tracking-${fragment.part}`;
    let file;
    let ledger;
    if (fragment.part === 'personal') {
      requireCondition(isPlainObject(fragment.snapshot), `personal 片段缺少 snapshot：${String(fragment.name)}`);
      requireCondition(
        fragment.name === fragment.snapshot.character_id,
        `personal 片段的 name 與 snapshot.character_id 不一致：${String(fragment.name)} ≠ ${String(fragment.snapshot.character_id)}`
      );
      const located = resolvePersonalLedger(project, fragment.snapshot);
      file = located.file;
      requireCondition(exists(file), `這個角色狀態沒有 Review 帳本：${layout.rel(file)}（先 propose 再投影）`);
      ledger = loadPersonalLedger(located);
    } else {
      file = reviewLedger.reviewLedgerFile(layout, fragment.name, kind);
      requireCondition(exists(file), `this fragment has no Review ledger：${layout.rel(file)}（先 propose 再投影）`);
      try {
        ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        throw new TrackingError(`review 帳本不是合法 JSON：${layout.rel(file)}`);
      }
      reviewLedger.validateAgainst('Review.Document', ledger, 'review 帳本');
    }
    const candidateId = `${transactionId}-${fragment.part}-${fragment.name}`;
    const decision = reviewLedger.decisionsOf(ledger)[candidateId];
    requireCondition(
      decision === undefined || decision.outcome !== 'reject',
      `fragment ${candidateId} 已被否決：${layout.rel(file)}；被否決的片段不能投影`
    );
    const entry = decision ?? reviewLedger.listsOf(ledger).candidates.find((item) => item?.id === candidateId);
    requireCondition(
      entry !== undefined,
      `fragment ${candidateId} 不在 Review 裡：${layout.rel(file)}；apply 只投影帳本看過的片段`
    );
    requireCondition(
      JSON.stringify(entry.content) === JSON.stringify(fragment),
      `fragment ${candidateId} 與帳本內容不同：${layout.rel(file)}；手改片段不能繞過 Review`
    );
  }
}


// ---------------------------------------------------------------------------
// The personal lane: tracking is the only writer of tracking/personal.
//
// Same Review authority as the chapter flow: propose turns each person state
// into a Review candidate on that person's ledger; apply projects only
// accepted or still-undecided candidates. The ledger is the one the person
// document already links (`review_id`), so one entity keeps exactly one
// ledger; only entities without a link get a fresh tracking-personal ledger.
// Structure and identity are validated by requirePersonStateShape in
// tracking-model.js — the same check the chapter transaction's
// personal_snapshots goes through, so one document cannot be legal on one path
// and refused on another. CK3 semantics stay story-sim's job at propose time
// (story-sim check-state).
// ---------------------------------------------------------------------------

const PERSONAL_LEDGER_KIND = 'tracking-personal';
const PERSONAL_ENTRY_RE = /^[0-9a-f]{16}\.json$/u;

/** Person state list: a bare array or { states: [...] }. */
function personStateList(document) {
  if (Array.isArray(document)) return document;
  if (isPlainObject(document) && Array.isArray(document.states)) return document.states;
  throw new TrackingError('personal 的輸入必須是角色狀態陣列，或帶 states 陣列的 JSON 物件');
}

function personalEntryPath(name) {
  return `personal/${name}.json`;
}

/**
 * The exact bytes and the exact manifest row one person state earns:
 * `tracking/personal/<x-tag>.json` plus its `tracking-personal` row. Both the
 * standalone personal lane and the chapter transaction's apply path use this,
 * so the two lanes cannot write two different trees for one state.
 */
function personalEntryRow(name, snapshot) {
  const payload = `${JSON.stringify(snapshot, null, 2)}\n`;
  return {
    path: personalEntryPath(name),
    kind: PERSONAL_LEDGER_KIND,
    id: name,
    md5: md5Hex(payload),
    payload,
  };
}

/** The candidate id of one person fragment: `<transaction_id>-personal-<x-tag>`. */
function personalCandidateId(transactionId, xTag) {
  return `${transactionId}-personal-${xTag}`;
}

/**
 * Where one person's Review ledger lives: the ledger its `review_id` names
 * when that file exists (the character document's own ledger, so one entity
 * has exactly one ledger), else the deterministic tracking-personal ledger
 * minted from the x-tag. The on-disk person file's link answers when the
 * input state itself does not carry one.
 */
function resolvePersonalLedger(project, stateDocument) {
  const layout = trackingLayout(project);
  const xTag = stateDocument.character_id;
  let reviewRef = typeof stateDocument.review_id === 'string' && stateDocument.review_id.startsWith('review:')
    ? stateDocument.review_id.slice('review:'.length)
    : null;
  if (reviewRef === null) {
    const diskFile = path.join(trackingRoot(project), 'personal', `${xTag}.json`);
    if (exists(diskFile)) {
      try {
        const disk = JSON.parse(fs.readFileSync(diskFile, 'utf8'));
        if (typeof disk?.review_id === 'string' && disk.review_id.startsWith('review:')) {
          reviewRef = disk.review_id.slice('review:'.length);
        }
      } catch {
        // An unreadable file answers nothing; the minted ledger still resolves.
      }
    }
  }
  if (reviewRef !== null) {
    const reviewsRoot = layout.dir('story.reviews');
    let kinds = [];
    try {
      kinds = fs.readdirSync(reviewsRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch {
      kinds = [];
    }
    kinds.sort();
    for (const kind of kinds) {
      const file = path.join(reviewsRoot, kind, `${reviewRef}.json`);
      if (exists(file)) return { file, ledgerId: reviewRef, subject: null };
    }
  }
  const ledgerId = reviewLedger.mintLedgerId(PERSONAL_LEDGER_KIND, xTag);
  return {
    file: reviewLedger.reviewLedgerFile(layout, ledgerId, PERSONAL_LEDGER_KIND),
    ledgerId,
    subject: `${PERSONAL_LEDGER_KIND}:${xTag}`,
  };
}

/** Load and validate a person ledger; a linked ledger must name itself. */
function loadPersonalLedger(located) {
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(located.file, 'utf8'));
  } catch {
    throw new TrackingError(`review 帳本不是合法 JSON：${located.file}`);
  }
  try {
    reviewLedger.validateAgainst('Review.Document', ledger, 'review 帳本');
  } catch (error) {
    throw new TrackingError(`${error.message}：${located.file}`);
  }
  if (ledger.id !== located.ledgerId) {
    throw new TrackingError(`review 帳本與這個角色狀態不符，拒絕繼續：${located.file} 應為 id「${located.ledgerId}」`);
  }
  return ledger;
}

/**
 * Propose person states as Review candidates. Nothing under tracking/ changes
 * and no main-ledger file is written; only Review candidates are appended.
 * Idempotent: when the transaction id is already in one of the touched
 * ledgers, the whole run is refused and no file is written.
 */
function proposePersonal(project, document, { transactionId = null, at = null } = {}) {
  return withProjectWriteLock(project, () => proposePersonalLocked(project, document, { transactionId, at }));
}

function proposePersonalLocked(project, document, { transactionId = null, at = null } = {}) {
  const state = loadState(project);
  const rawStates = personStateList(document);
  requireCondition(rawStates.length > 0, 'personal propose 沒有角色狀態');
  const states = rawStates.map((raw, index) => {
    requirePersonStateShape(raw, `states[${index}]`);
    return raw;
  });
  const seenNames = new Set();
  for (const row of states) {
    requireCondition(!seenNames.has(row.character_id), `同一份輸入裡角色重複：${row.character_id}`);
    seenNames.add(row.character_id);
  }
  const throughChapter = Math.max(...states.map((row) => row.through_chapter));
  const id = transactionId ?? `p${throughChapter}-r${state.state_revision}`;
  try {
    reviewLedger.validateAgainst('Slug', id, 'transaction id');
  } catch (error) {
    throw new TrackingError(`transaction id 不是 Slug，不能做帳本 id：${id}（${error.message}）`);
  }
  const layout = trackingLayout(project);
  const created = new Date().toISOString();
  const targets = [];
  // Resolve, load and check every ledger before appending: a refusal writes nothing.
  for (const row of states) {
    const located = resolvePersonalLedger(project, row);
    let ledger;
    if (exists(located.file)) {
      ledger = loadPersonalLedger(located);
    } else {
      ledger = reviewLedger.createLedger(located.ledgerId, located.subject);
    }
    const target = located.subject ?? ledger.subject;
    const candidateId = personalCandidateId(id, row.character_id);
    const existing = reviewLedger.findEntry(ledger, candidateId);
    requireCondition(
      existing === null,
      `這筆角色狀態提案已經提過了：「${candidateId}」已在 ${layout.rel(located.file)} 的 ${existing ?? ''}；要重新提請請換一個 --transaction-id`
    );
    targets.push({ row, located, ledger, target, candidateId });
  }
  for (const target of targets) {
    target.next = reviewLedger.appendReview(target.ledger, {
      id: target.candidateId,
      target: target.target,
      created_at: at ?? created,
      source: `personal:${id}`,
      content: target.row,
    }, 'candidate');
  }
  for (const target of targets) {
    atomicWriteText(target.located.file, `${JSON.stringify(target.next, null, 2)}\n`);
  }
  return {
    transaction_id: id,
    state_revision: state.state_revision,
    // apply 的輸入：片段就是帳本內容的副本，apply 會再逐字核對。
    fragments: targets.map((target) => ({
      transaction_id: id,
      part: 'personal',
      name: target.row.character_id,
      snapshot: target.row,
    })),
    proposed: targets.map((target) => ({
      file: layout.rel(target.located.file),
      subject: target.target,
      name: target.row.character_id,
      candidate_id: target.candidateId,
      counts: reviewLedger.countsOf(target.next),
    })),
  };
}

/**
 * Verify every personal fragment against its ledger — the same rule as the
 * chapter flow: rejected is refused, unseen is refused, and a fragment whose
 * content differs from the ledger entry (a hand-edited file) is refused.
 */
function requireProjectablePersonalFragments(project, fragments) {
  requireCondition(Array.isArray(fragments) && fragments.length > 0, 'personal apply 的片段必須是非空陣列');
  const layout = trackingLayout(project);
  for (const fragment of fragments) {
    requireCondition(isPlainObject(fragment), 'personal 片段必須是 JSON 物件');
    requireCondition(
      typeof fragment.transaction_id === 'string' && fragment.transaction_id !== '',
      'personal 片段缺少 transaction_id'
    );
    requireCondition(fragment.part === undefined || fragment.part === 'personal', `unknown personal fragment part: ${String(fragment.part)}`);
    requirePersonStateShape(fragment.snapshot, 'personal 片段.snapshot');
    requireCondition(
      fragment.name === fragment.snapshot.character_id,
      `personal 片段的 name 與 snapshot.character_id 不一致：${String(fragment.name)} ≠ ${fragment.snapshot.character_id}`
    );
    const located = resolvePersonalLedger(project, fragment.snapshot);
    requireCondition(
      exists(located.file),
      `這個角色狀態沒有 Review 帳本：${layout.rel(located.file)}（先 propose 再提交）`
    );
    const ledger = loadPersonalLedger(located);
    const candidateId = personalCandidateId(fragment.transaction_id, fragment.name);
    const decision = reviewLedger.decisionsOf(ledger)[candidateId];
    requireCondition(
      decision === undefined || decision.outcome !== 'reject',
      `角色狀態 ${candidateId} 已被否決：${layout.rel(located.file)}；被否決的片段不能提交`
    );
    const entry = decision ?? reviewLedger.listsOf(ledger).candidates.find((item) => item?.id === candidateId);
    requireCondition(
      entry !== undefined,
      `角色狀態 ${candidateId} 不在 Review 裡：${layout.rel(located.file)}；apply 只投影帳本看過的片段`
    );
    requireCondition(
      JSON.stringify(entry.content) === JSON.stringify(fragment.snapshot),
      `角色狀態 ${candidateId} 與帳本內容不同：${layout.rel(located.file)}；手改片段不能繞過 Review`
    );
  }
}

/**
 * Commit personal fragments: each person state is written to
 * tracking/personal/<x-tag>.json and named by a manifest row, in one pass
 * whose checkpoint write is the commit point. No JSON state outside
 * tracking/personal is written, and the main ledger's revision does not move:
 * this lane runs beside the chapter flow and cannot stale its drafts.
 */
function applyPersonalFragments(project, fragments) {
  return withProjectWriteLock(project, () => applyPersonalFragmentsLocked(project, fragments));
}

function applyPersonalFragmentsLocked(project, fragments) {
  requireCondition(exists(statePath(project)), 'tracking state is missing; run init first');
  const document = readJson(statePath(project));
  requireCondition(
    Array.isArray(document.manifest),
    'tracking checkpoint has no manifest; run `tracking_commit.js sync-views --apply` first'
  );
  const tracking = trackingRoot(project);
  const rows = new Map(document.manifest
    .filter((row) => row && typeof row.path === 'string')
    .map((row) => [row.path, row]));
  const committed = [];
  for (const fragment of fragments) {
    const row = personalEntryRow(fragment.name, fragment.snapshot);
    writeIfChanged(path.join(tracking, row.path), row.payload);
    rows.set(row.path, { path: row.path, kind: row.kind, id: row.id, md5: row.md5 });
    committed.push(fragment.name);
  }
  document.manifest = [...rows.values()].sort((left, right) => left.path.localeCompare(right.path));
  _hooks.atomicWriteText(statePath(project), jsonPayload(document));
  return {
    transaction_id: fragments[0].transaction_id,
    state_revision: document.state_revision,
    committed,
  };
}

/**
 * Adopt existing person files into the checkpoint manifest — the documented
 * one-time step for person state written before this contract. Identity is
 * checked like every entry (file stem = character_id x-tag); a file already
 * named by the manifest with the same digest is a no-op, and a file the
 * manifest names with a different digest is drift this command refuses to
 * paper over.
 */
function adoptPersonalFiles(project) {
  return withProjectWriteLock(project, () => adoptPersonalFilesLocked(project));
}

function adoptPersonalFilesLocked(project) {
  requireCondition(exists(statePath(project)), 'tracking state is missing; run init first');
  const document = readJson(statePath(project));
  requireCondition(
    Array.isArray(document.manifest),
    'tracking checkpoint has no manifest; run `tracking_commit.js sync-views --apply` first'
  );
  const tracking = trackingRoot(project);
  const personalDir = path.join(tracking, 'personal');
  const rows = new Map(document.manifest
    .filter((row) => row && typeof row.path === 'string')
    .map((row) => [row.path, row]));
  let names = [];
  try {
    names = fs.readdirSync(personalDir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    names = [];
  }
  const adopted = [];
  for (const name of names) {
    requireCondition(
      PERSONAL_ENTRY_RE.test(name),
      `person state 檔名必須是 <x-tag>.json：${name}`
    );
    const relative = personalEntryPath(path.basename(name, '.json'));
    let raw;
    try {
      raw = fs.readFileSync(path.join(personalDir, name));
    } catch (error) {
      throw new TrackingError(`unable to read person state ${name}: ${error.message}`);
    }
    let stateDocument;
    try {
      stateDocument = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    } catch (error) {
      throw new TrackingError(`person state ${name} is not valid JSON: ${error.message}`);
    }
    requirePersonStateShape(stateDocument, `person state ${name}`);
    requireCondition(
      stateDocument.character_id === path.basename(name, '.json'),
      `person state ${name} 的 character_id 與檔名不一致：${stateDocument.character_id}`
    );
    const digest = md5Hex(raw);
    const existing = rows.get(relative);
    if (existing !== undefined) {
      requireCondition(
        existing.md5 === digest,
        `person state 與 checkpoint manifest 不符：${relative}；這是漂移，請用 personal propose／apply 或還原檔案，採用不覆蓋`
      );
      continue;
    }
    rows.set(relative, { path: relative, kind: PERSONAL_LEDGER_KIND, id: path.basename(name, '.json'), md5: digest });
    adopted.push(path.basename(name, '.json'));
  }
  if (adopted.length > 0) {
    document.manifest = [...rows.values()].sort((left, right) => left.path.localeCompare(right.path));
    _hooks.atomicWriteText(statePath(project), jsonPayload(document));
  }
  return { adopted, checked: names.length };
}


/**
 * Propose a transaction: it becomes Review candidates instead of tracking files.
 *
 * The chapter header does NOT go into Review (the note's ruling: 提案才是交易的
 * 家，Review 只收每實體片段）。這裡不寫任何 proposal 檔，所以 header 由本函式的
 * 結果原樣回傳、由 `propose` 的輸出印出：`apply` 要用它重建共用封套。呼叫端把它
 * 存下來（例如寫成一個片段檔），湊上被接受的實體片段就是 `apply` 的輸入。
 *
 * 每個實體片段進那個實體自己的帳本：subject 是 `tracking-character:<x-tag>`、
 * `tracking-faction:<x-tag>`、`tracking-world:<x-tag>`、`tracking-religion:<x-tag>`，檔名就是 x-tag（交易裡的
 * 快照鍵已經是 x-tag，不再解析顯示名）。條目 id 是 `<transaction_id>-<part>-<x-tag>`，
 * 三段都是 Slug，同一筆交易重複提不會撞自己以外的帳本。
 *
 * personal_snapshots 走同一條路：每個角色狀態是一筆 `tracking-personal` 候選，
 * 但帳本照 personal 車道的規則解析（文件自己連結的 review_id 優先，沒有連結才
 * 由 x-tag 派生），所以一個角色只有一份帳本。內容是整筆片段
 * `{ transaction_id, part, name, snapshot }`，apply 逐字核對。
 *
 * 這個函式不動 tracking 的任何檔案，也不改主帳；只追加 Review 候選。
 * 冪等：同一 transaction_id 已在這些帳本裡時整筆拒絕，一個檔案都不寫。
 */
function proposeTransaction(project, document, { transactionId = null, allowGap = false, warningsOut = null, at = null } = {}) {
  return withProjectWriteLock(project, () => proposeTransactionLocked(project, document, { transactionId, allowGap, warningsOut, at }).public);
}

function proposeTransactionLocked(project, document, { transactionId = null, allowGap = false, warningsOut = null, at = null } = {}) {
  const tracking = trackingRoot(project);
  requireNoRetiredTrackingPaths(tracking);
  const state = loadState(project);
  const softWarnings = [];
  const transaction = normalizeTransaction(project, state, document, { allowGap, warningsOut: softWarnings });
  const id = transactionId ?? `${transaction.chapter}-r${state.state_revision}`;
  try {
    reviewLedger.validateAgainst('Slug', id, 'transaction id');
  } catch (error) {
    throw new TrackingError(`transaction id 不是 Slug，不能做帳本 id：${id}（${error.message}）`);
  }
  const fragments = splitTransaction(transaction, { transactionId: id });
  const header = fragments[0];
  const layout = trackingLayout(project);
  // 先全部算好、全部驗證過，才寫第一個檔：被拒絕的 propose 不留半成品。
  const targets = [];
  for (const fragment of fragments.slice(1)) {
    const kind = `tracking-${fragment.part}`;
    const subject = `${kind}:${fragment.name}`;
    // personal 片段進那個角色自己的帳本：文件連結（review_id）優先，沒有連結才
    // 由 x-tag 派生一份 tracking-personal 帳本，與 personal 車道同一個解析規則。
    const located = fragment.part === 'personal' ? resolvePersonalLedger(project, fragment.snapshot) : null;
    const file = located !== null ? located.file : reviewLedger.reviewLedgerFile(layout, fragment.name, kind);
    let ledger;
    if (located !== null) {
      ledger = exists(file) ? loadPersonalLedger(located) : reviewLedger.createLedger(located.ledgerId, located.subject);
    } else if (exists(file)) {
      try {
        ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        throw new TrackingError(`review 帳本不是合法 JSON：${layout.rel(file)}`);
      }
      try {
        reviewLedger.validateAgainst('Review.Document', ledger, '既有 review 帳本');
      } catch (error) {
        throw new TrackingError(`${error.message}：${layout.rel(file)}`);
      }
      requireCondition(
        ledger.id === fragment.name && ledger.subject === subject,
        `review 帳本與這筆片段不符，拒絕繼續：${layout.rel(file)} 應為 id「${fragment.name}」subject「${subject}」`
      );
    } else {
      ledger = reviewLedger.createLedger(fragment.name, subject);
    }
    const entryTarget = located !== null ? located.subject ?? ledger.subject : subject;
    const candidates = reviewLedger.listsOf(ledger).candidates;
    const alreadyAt = candidates.findIndex(
      (entry) => entry !== null && typeof entry === 'object' && entry.content !== null && typeof entry.content === 'object' && entry.content.transaction_id === id
    );
    requireCondition(
      alreadyAt < 0,
      `這筆交易已經提過了：transaction_id「${id}」已在 ${layout.rel(file)} 的 candidates[${alreadyAt}]；要重新提請請換一個 --transaction-id`
    );
    targets.push({
      fragment,
      file,
      subject: entryTarget,
      kind,
      ledger,
      entry: {
        id: `${id}-${fragment.part}-${fragment.name}`,
        target: entryTarget,
        created_at: at ?? new Date().toISOString(),
        source: `chapter:${transaction.chapter}`,
        content: { transaction_id: id, part: fragment.part, name: fragment.name, snapshot: fragment.snapshot },
      },
    });
  }
  // volume 不帶：主帳只有卷名與卷首章（context.position），沒有卷號可從章號算出；
  // 猜一個卷號會讓卷末摘要錯，所以寧可省略。
  for (const target of targets) {
    target.next = reviewLedger.appendReview(target.ledger, target.entry, 'candidate');
  }
  for (const target of targets) {
    atomicWriteText(target.file, `${JSON.stringify(target.next, null, 2)}\n`);
  }
  for (const msg of softWarnings) emitWarning(msg, warningsOut);
  return {
    public: {
      transaction_id: id,
      chapter: transaction.chapter,
      state_revision: state.state_revision,
      header,
      // The caller must keep these to rebuild the transaction at apply time;
      // the header alone cannot name the entity fragments.
      fragments: targets.map((target) => target.fragment),
      proposed: targets.map((target) => ({
        file: layout.rel(target.file),
        subject: target.subject,
        part: target.fragment.part,
        name: target.fragment.name,
        candidate_id: target.entry.id,
        counts: reviewLedger.countsOf(target.next),
      })),
    },
    targets,
    header,
    id,
  };
}


function chapterRecordName(chapter) {
  return `ch-${padChapter(chapter)}.md`;
}


function chapterWorkDir(project, chapter) {
  const base = path.join(String(project), '.story', 'work');
  const canonical = path.join(base, `ch-${padChapter(chapter)}`);
  const legacy = path.join(base, `第${padChapter(chapter)}章`);
  return exists(legacy) && !exists(canonical) ? legacy : canonical;
}


function checkProject(project, { strict = false, warningsOut = null, driftWarningsOut = null } = {}) {
  const tracking = trackingRoot(project);
  requireNoRetiredTrackingPaths(tracking);
  const state = loadState(project);
  const lastChapter = state.last_committed_chapter;
  const requiredDeltaStart = state.imported_through_chapter + 1;
  const skippedSet = new Set(state.skipped_chapters || []);
  const driftWarnings = driftWarningsOut || [];
  checkEntryManifest(project, state, driftWarnings);
  if (strict && driftWarnings.length > 0) {
    throw new TrackingError(
      `tracking entry files drift from the checkpoint manifest: ${driftWarnings.map((item) => item.file ?? item.type).join(', ')}`
    );
  }
  for (let chapter = requiredDeltaStart; chapter <= lastChapter; chapter += 1) {
    if (skippedSet.has(chapter)) continue;
    if (!exists(deltaPath(tracking, chapter))) {
      if (strict) {
        throw new TrackingError(`chapter delta ${chapter} is missing`);
      }
      const message = `chapter delta ${chapter} is missing（可能为跳章提交或手工删除；请询问作者是否需要补交该章记录）`;
      driftWarnings.push({
        type: 'missing_delta',
        chapter,
        file: `records/${chapterRecordName(chapter)}`,
        message,
        prompt: '请询问作者：该章是否为有意跳章，或需要补交该章记录？',
      });
      emit(`WARNING: ${message}`, { error: true });
    }
  }
  const lastSnapshotUpdateByChar = new Map();
  for (const name of state.context.active_character_names) {
    lastSnapshotUpdateByChar.set(name, state.imported_through_chapter);
  }
  const deltaDir = recordsDir(tracking);
  if (isDir(deltaDir)) {
    for (const name of fs.readdirSync(deltaDir).sort()) {
      if (!/^(?:ch-\d+\.md|第.*章\.md)$/.test(name)) continue;
      const fullPath = path.join(deltaDir, name);
      const match = /^(?:ch-(\d+)\.md|第(\d+)章\.md)$/.exec(name);
      requireCondition(match !== null, `chapter delta has an invalid filename: ${name}`);
      const chapter = asInt(Number(match[1] || match[2]), `chapter delta ${name}`, { minimum: 1 });
      requireCondition(
        path.resolve(fullPath) === path.resolve(deltaPath(tracking, chapter)),
        `chapter delta ${chapter} filename is not canonical`
      );
      requireCondition(chapter <= lastChapter, `chapter delta ${chapter} exceeds last_committed_chapter`);
      const deltaBytes = fs.statSync(fullPath).size;
      requireCondition(
        deltaBytes <= VIEW_HARD_CAP_BYTES,
        `chapter delta ${chapter} (${deltaBytes} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes`
      );
      if (deltaBytes > DELTA_MAX_BYTES) {
        emitWarning(
          `chapter delta ${chapter} is ${deltaBytes} bytes; recommended cap is <= ${DELTA_MAX_BYTES} bytes`,
          warningsOut
        );
      }
      const parsedRecord = parseChapterRecord(fullPath);
      if (parsedRecord && parsedRecord.character_changes.length) {
        for (const changeLine of parsedRecord.character_changes) {
          const idx1 = changeLine.indexOf('｜');
          if (idx1 <= 0) continue;
          const idx2 = changeLine.indexOf('｜', idx1 + 1);
          const charName = changeLine.slice(0, idx1);
          const role = idx2 > idx1 ? changeLine.slice(idx1 + 1, idx2) : '';
          if (role === '核心' && lastSnapshotUpdateByChar.has(charName)) {
            lastSnapshotUpdateByChar.set(charName, Math.max(lastSnapshotUpdateByChar.get(charName), chapter));
          }
        }
      }
    }
  }
  for (const name of state.context.active_character_names) {
    const lastUpdated = lastSnapshotUpdateByChar.get(name) ?? state.imported_through_chapter;
    const staleChapters = new Set();
    for (const ev of Object.values(state.timeline)) {
      if (!ev || !Array.isArray(ev.characters) || !ev.characters.includes(name)) continue;
      if (Number.isInteger(ev.first_recorded_at_chapter) && ev.first_recorded_at_chapter > lastUpdated) {
        staleChapters.add(ev.first_recorded_at_chapter);
      }
      if (Number.isInteger(ev.updated_at_chapter) && ev.updated_at_chapter > lastUpdated) {
        staleChapters.add(ev.updated_at_chapter);
      }
    }
    if (staleChapters.size >= 2) {
      const chaptersList = [...staleChapters].sort((a, b) => a - b).map((c) => `第${c}章`).join('、');
      emitWarning(
        `stale character snapshot: active character ${name} appeared in timeline_events across ${staleChapters.size} chapters (${chaptersList}) without a snapshot update（上次更新：第${lastUpdated}章）`,
        warningsOut
      );
    }
  }
  const expectedViews = renderViews(state);
  for (const [relative, expected] of Object.entries(expectedViews)) {
    const filePath = resolveViewPath(tracking, relative);
    if (!exists(filePath)) {
      if (strict) {
        throw new TrackingError(`derived view is missing: ${relative}`);
      }
      const message = `derived view is missing: ${relative}（请询问作者：是否按 _tracking-state.json 重建派生视图？）`;
      driftWarnings.push({
        type: 'missing_view',
        file: relative,
        message,
        prompt: '请询问作者：按 _tracking-state.json 重建缺失视图，还是补充对应修订事务？',
      });
      emit(`WARNING: ${message}`, { error: true });
      continue;
    }
    if (fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n') !== expected) {
      if (strict) {
        throw new TrackingError(`derived view differs from _tracking-state.json: ${relative}`);
      }
      const message =
        `derived view differs from _tracking-state.json: ${relative}` +
        '（检测到手工修改或未同步视图；请询问作者：要将手工改动吸回 _tracking-state.json，还是按 JSON 重建？）';
      driftWarnings.push({
        type: 'view_drift',
        file: relative,
        message,
        prompt: '请询问作者：将手工改动吸回 _tracking-state.json（提交 mode=revision 事务），还是按 JSON 重建？',
      });
      emit(`WARNING: ${message}`, { error: true });
    }
  }
  const proseDir = trackingLayout(project).dir('chapters');
  if (isDir(proseDir) && isPlainObject(state.wordcount_records)) {
    const recordedChapters = Object.keys(state.wordcount_records)
      .map((k) => Number(k))
      .filter((n) => Number.isInteger(n) && n >= 1)
      .sort((a, b) => a - b);
    for (const chapter of recordedChapters) {
      const record = state.wordcount_records[String(chapter)];
      if (!record || typeof record.body_md5 !== 'string' || !/^[0-9a-f]{32}$/.test(record.body_md5)) {
        continue;
      }
      let bodyPath = null;
      try {
        bodyPath = wordcountCore.findChapterFile(proseDir, chapter, { outline: false });
      } catch {
        bodyPath = null;
      }
      if (!bodyPath || !exists(bodyPath)) continue;
      let currentSha = null;
      try {
        currentSha = crypto.createHash('md5').update(fs.readFileSync(bodyPath)).digest('hex');
      } catch {
        continue;
      }
      if (currentSha !== record.body_md5) {
        const relFile = trackingLayout(project).rel(bodyPath);
        const message =
          `第${chapter}章正文（${path.basename(bodyPath)}）的 body_md5 与已提交追踪记录不一致` +
          `（记录 ${record.body_md5.slice(0, 12)}…，现为 ${currentSha.slice(0, 12)}…；` +
          '提交后正文被修改，请用 storyctl.js chapter commit 以 mode=revision 重新计数并同步追踪）';
        driftWarnings.push({
          type: 'body_md5_drift',
          chapter,
          file: relFile,
          recorded_md5: record.body_md5,
          current_md5: currentSha,
          message,
          prompt: `请核对第${chapter}章正文改动并运行 storyctl.js chapter commit（mode=revision）重新计数并同步追踪。`,
        });
        emit(`WARNING: ${message}`, { error: true });
      }
    }
  }
  return state;
}


function checkpointRecord(change, chapter, previous, { keepFirstChapter = false } = {}) {
  const current = {};
  for (const [k, v] of Object.entries(change)) {
    if (k !== 'action') current[k] = v;
  }
  current.updated_at_chapter = Math.max(previous ? previous.updated_at_chapter : chapter, chapter);
  if (keepFirstChapter) {
    current.first_recorded_at_chapter = previous ? previous.first_recorded_at_chapter : chapter;
  }
  return current;
}


function deltaPath(tracking, chapter) {
  const dir = recordsDir(tracking);
  const legacy = path.join(dir, `第${padChapter(chapter)}章.md`);
  const canonical = path.join(dir, chapterRecordName(chapter));
  return exists(legacy) && !exists(canonical) ? legacy : canonical;
}


function draftTransaction(project, chapter, { state = null, allowGap = false } = {}) {
  const st = state || loadState(project);
  const last = st.last_committed_chapter;
  if (allowGap) {
    requireCondition(chapter >= 1, `draft chapter must be >= 1`);
  } else {
    requireCondition(
      chapter >= 1 && chapter <= last + 1,
      `draft chapter must be between 1 and ${last + 1}（如有意跳章可加 --allow-gap）`
    );
  }
  const mode =
    chapter > last ||
    (allowGap && chapter > st.imported_through_chapter && !exists(deltaPath(trackingRoot(project), chapter)))
      ? 'append'
      : 'revision';
  let title = '';
  const titleRe = new RegExp(`^#{1,4}\\s*第\\s*0*${chapter}\\s*章\\s*[：:]\\s*(.+?)\\s*$`, 'm');
  try {
    const { outline } = wordcountCore.readChapterOutline(project, chapter);
    const match = titleRe.exec(outline);
    if (match) title = match[1].trim();
  } catch {
    const outlineDir = trackingLayout(project).dir('outline');
    if (isDir(outlineDir)) {
      const outlineRe = /^(?:chapter-(\d{3})|[細细][綱纲]_第(\d+)章)/;
      const candidates = fs
        .readdirSync(outlineDir)
        .filter((n) => {
          const m = outlineRe.exec(n);
          return m && Number(m[1] || m[2]) === chapter && n.endsWith('.md');
        })
        .sort();
      for (const name of candidates) {
        const match = titleRe.exec(fs.readFileSync(path.join(outlineDir, name), 'utf8'));
        if (match) {
          title = match[1].trim();
          break;
        }
      }
    }
  }
  const context = deepClone(st.context);
  const previousPosition = { story_time: context.position.story_time, scene: context.position.scene };
  let delta = {
    result: '',
    character_changes: [],
    foreshadow_changes: [],
    timeline_events: [],
    constraints: [],
    next_chapter_commitments: [],
    retired_context_items: [],
  };
  let snapshotsPrefill = {};
  let notes = [];
  let prefilled = false;
  if (mode === 'append') {
    delta.retired_characters = [];
    context.position.story_time = '';
    context.position.scene = '';
  } else {
    const record = parseChapterRecord(deltaPath(trackingRoot(project), chapter));
    if (record !== null) {
      prefilled = true;
      ({ delta, snapshots: snapshotsPrefill, notes } = recordPrefill(st, record));
      title = title || record.title;
      if (chapter === last) {
        delta.next_chapter_commitments = [...st.context.next_chapter_commitments];
      }
    }
  }
  const document = {
    schema_version: INPUT_SCHEMA_VERSION,
    mode,
    chapter,
    chapter_title: title,
    expected_state_revision: st.state_revision,
    delta,
    context: {
      position: context.position,
      long_term_constraints: context.long_term_constraints,
      active_character_names: context.active_character_names,
      continuity_risks: context.continuity_risks,
    },
    character_snapshots: snapshotsPrefill,
  };
  const snapshots = {};
  for (const name of context.active_character_names) {
    if (Object.prototype.hasOwnProperty.call(st.characters, name)) {
      snapshots[name] = st.characters[name];
    }
  }
  const extra = mode === 'revision' ? { notes, prefilled } : previousPosition;
  return { document, snapshots, extra };
}


function emit(text, { error = false } = {}) {
  const stream = error ? process.stderr : process.stdout;
  stream.write(`${text}\n`);
}


function emitWarning(message, warningsOut = null) {
  if (warningsOut && !warningsOut.includes(message)) {
    warningsOut.push(message);
  }
  emit(`WARNING: ${message}`, { error: true });
}


function findRetiredTrackingPaths(tracking) {
  const found = RETIRED_TRACKING_PATHS.filter((rel) => exists(path.join(tracking, rel)));
  if (isDir(tracking)) {
    const baselines = fs
      .readdirSync(tracking)
      .filter((name) => /^基线_截至第.*章\.md$/.test(name))
      .sort();
    found.push(...baselines);
  }
  return found;
}


function isDir(filePath) {
  try {
    return fs.statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}


function mergeTransaction(state, transaction) {
  const nextState = deepClone(state);
  const chapter = transaction.chapter;
  if (transaction.mode === 'append') {
    nextState.last_committed_chapter = Math.max(state.last_committed_chapter, chapter);
  }
  const mergedSkipped = new Set(state.skipped_chapters || []);
  for (const gapCh of transaction.skippedChapters || []) {
    mergedSkipped.add(gapCh);
  }
  mergedSkipped.delete(chapter);
  if (mergedSkipped.size > 0) {
    nextState.skipped_chapters = [...mergedSkipped].sort((a, b) => a - b);
  } else {
    delete nextState.skipped_chapters;
  }
  nextState.state_revision += 1;
  Object.assign(nextState.characters, transaction.snapshots);
  Object.assign(nextState.factions, transaction.factionSnapshots || {});
  Object.assign(nextState.world, transaction.worldSnapshots || {});
  Object.assign(nextState.religions, transaction.religionSnapshots || {});
  // 個人狀態的活內容在 tracking/personal 的條目檔裡；主帳對映只是讓回傳的
  // state 與 loadState 的 overlay 一致，checkpoint 本身不寫它（見 ledgerPayload）。
  const personalSnapshots = transaction.personalSnapshots || {};
  if (Object.keys(personalSnapshots).length > 0) {
    nextState.personal = { ...(nextState.personal || {}), ...personalSnapshots };
  }
  if (transaction.wordcount !== null) {
    nextState.wordcount_records[String(chapter)] = transaction.wordcount;
  }

  const nextContext = transaction.context;
  const isRevision = transaction.mode === 'revision';
  requireCondition(
    !(isRevision && transaction.delta.retired_characters.length > 0),
    'retired_characters must be committed in an append transaction, not a revision'
  );
  for (const name of transaction.delta.retired_characters) {
    requireCondition(
      Object.prototype.hasOwnProperty.call(nextState.characters, name),
      `retired character ${name} has no current snapshot`
    );
    requireCondition(
      !Object.prototype.hasOwnProperty.call(transaction.snapshots, name),
      `character ${name} cannot be retired and updated in the same transaction`
    );
    requireCondition(
      !nextContext.active_character_names.includes(name),
      `retired character ${name} is still listed in context.active_character_names`
    );
    delete nextState.characters[name];
  }

  // A dropped fragment must not leave a delta that claims a core character changed
  // while its snapshot was never accepted. Raw transactions pass normalizeDelta
  // first; a prepared transaction (partial accept) skips it, so the rule is
  // restated here against the joined fragments.
  const retiredCharacters = new Set(transaction.delta.retired_characters);
  const snapshots = transaction.snapshots ?? {};
  const staleCoreChanges = transaction.delta.character_changes
    .map((change) => change.name)
    .filter((name) => Object.prototype.hasOwnProperty.call(state.characters, name) || Object.prototype.hasOwnProperty.call(snapshots, name))
    .filter((name) => !Object.prototype.hasOwnProperty.call(snapshots, name) && !retiredCharacters.has(name));
  requireCondition(
    staleCoreChanges.length === 0,
    'core character changed but has no current snapshot after this transaction: ' +
      staleCoreChanges.join('、') +
      '（部分接受時請連同該角色的片段一起接受，或整筆否決）'
  );

  const previousItems = new Set([
    ...state.context.long_term_constraints,
    ...state.context.continuity_risks,
  ]);
  const kept = new Set([
    ...nextContext.long_term_constraints,
    ...nextContext.continuity_risks,
  ]);
  const dropped = [...previousItems].filter((item) => !kept.has(item)).sort();
  const stillListed = [...new Set(transaction.delta.retired_context_items)].filter((item) => kept.has(item)).sort();
  requireCondition(
    stillListed.length === 0,
    'delta.retired_context_items lists items that are still in context; remove them from context: ' +
      stillListed.join('；')
  );
  const retiredSet = new Set(transaction.delta.retired_context_items);
  const undeclared = dropped.filter((item) => !retiredSet.has(item)).sort();
  requireCondition(
    undeclared.length === 0,
    'context items were dropped without being declared in delta.retired_context_items: ' +
      undeclared.join('；') +
      '（若要删改旧条目，请把原句原样放进 delta.retired_context_items；若无意改动，先跑 draft 继承当前 context）'
  );
  transaction.delta.retired_context_items = dropped;

  for (const change of transaction.delta.foreshadow_changes) {
    if (change.action === 'delete') {
      delete nextState.foreshadow[change.id];
    } else {
      nextState.foreshadow[change.id] = checkpointRecord(change, chapter, nextState.foreshadow[change.id] || null);
    }
  }
  for (const change of transaction.delta.timeline_events) {
    if (change.action === 'delete') {
      delete nextState.timeline[change.id];
    } else {
      nextState.timeline[change.id] = checkpointRecord(change, chapter, nextState.timeline[change.id] || null, {
        keepFirstChapter: true,
      });
    }
  }

  const recentByChapter = new Map(state.context.recent_chapters.map((item) => [item.chapter, item]));
  if (recentByChapter.has(chapter) || transaction.mode === 'append') {
    recentByChapter.set(chapter, { chapter, summary: transaction.delta.result });
  }
  const recent = [...recentByChapter.values()].sort((a, b) => a.chapter - b.chapter).slice(-3);
  const currentLast = nextState.last_committed_chapter;
  const nextCommitments =
    (transaction.mode === 'append' && chapter >= currentLast) || chapter === currentLast
      ? transaction.delta.next_chapter_commitments
      : state.context.next_chapter_commitments;
  nextState.context = {
    ...nextContext,
    recent_chapters: recent,
    next_chapter_commitments: nextCommitments,
  };
  return normalizeState(nextState);
}


let intimacySchemaRefs = null;
/**
 * The adult record is validated against the intimacy module's own fragment, not
 * a second copy of its rules. Only core and intimacy are named; a skill that
 * ships fewer schema files fails loudly instead of validating weakly.
 */
const INTIMACY_SCHEMAS = [
  { file: 'core.schema.json', id: 'oh-story/core/v1' },
  { file: 'intimacy.module.schema.json', id: 'oh-story/module/intimacy/v1' },
];

function intimacyRefs() {
  if (intimacySchemaRefs === null) {
    const dir = path.join(__dirname, '..', 'references', 'data');
    intimacySchemaRefs = {};
    for (const { file, id } of INTIMACY_SCHEMAS) {
      const document = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      requireCondition(document.$id === id, `${file} 的 $id 應為 ${id}，收到：${String(document.$id)}`);
      intimacySchemaRefs[id] = document;
    }
  }
  return intimacySchemaRefs;
}

/** The chapter's adult record, or undefined when the transaction carries none. */
function normalizeIntimate(value) {
  if (value === undefined) return undefined;
  const refs = intimacyRefs();
  const document = refs['oh-story/module/intimacy/v1'];
  const errors = jsonSchema.validate(document.$defs['Intimacy.Record'], value, document, '$', refs);
  requireCondition(errors.length === 0, `delta.intimate 不符 Intimacy.Record：${errors.join('；')}`);
  return deepClone(value);
}


function normalizeDelta(value, { throughChapter, snapshots, existingCoreNames }) {
  const delta = asMapping(value, 'delta');
  requireKnownKeys(
    delta,
    new Set([
      'result', 'character_changes', 'foreshadow_changes', 'timeline_events', 'constraints',
      'next_chapter_commitments', 'retired_context_items', 'retired_characters', 'intimate',
    ]),
    'delta'
  );
  const intimate = normalizeIntimate(delta.intimate);
  const retiredCharacters = asList(delta.retired_characters ?? [], 'delta.retired_characters').map((name, idx) =>
    safeFileComponent(name, `delta.retired_characters[${idx}]`)
  );
  const retiredKeys = retiredCharacters;
  requireCondition(
    retiredKeys.length === new Set(retiredKeys).size,
    'delta.retired_characters contains duplicate characters'
  );
  const retiring = new Set(retiredKeys);
  const characterChanges = [];
  const rawChanges = asList(delta.character_changes ?? [], 'delta.character_changes');
  for (let index = 0; index < rawChanges.length; index += 1) {
    const change = asMapping(rawChanges[index], `delta.character_changes[${index}]`);
    requireKnownKeys(change, new Set(['name', 'change']), `delta.character_changes[${index}]`);
    const name = safeFileComponent(change.name, `delta.character_changes[${index}].name`);
    const existing = existingCoreNames.has(name);
    const isCore = Object.prototype.hasOwnProperty.call(snapshots, name) || existing;
    requireCondition(
      !isCore || Object.prototype.hasOwnProperty.call(snapshots, name) || retiring.has(name),
      `core character ${name} changed but has no current snapshot: 把 draft 输出 current_snapshots` +
        `（或 snapshot_files 里的 ${name}.json）中「${name}」的快照整份改成本章结束时的状态，放进 character_snapshots`
    );
    characterChanges.push({
      name,
      change: cleanText(change.change, `delta.character_changes[${index}].change`, { maxBytes: 360 }),
    });
  }
  const charKeys = characterChanges.map((item) => item.name);
  requireCondition(
    charKeys.length === new Set(charKeys).size,
    'delta.character_changes contains duplicate characters'
  );
  const foreshadowChanges = asList(delta.foreshadow_changes ?? [], 'delta.foreshadow_changes').map((raw, idx) =>
    normalizeForeshadowChange(raw, `delta.foreshadow_changes[${idx}]`, { allowDelete: true, throughChapter })
  );
  const timelineEvents = asList(delta.timeline_events ?? [], 'delta.timeline_events').map((raw, idx) =>
    normalizeTimelineChange(raw, `delta.timeline_events[${idx}]`, { allowDelete: true, throughChapter })
  );
  requireCondition(
    new Set(foreshadowChanges.map((item) => item.id)).size === foreshadowChanges.length,
    'delta.foreshadow_changes contains duplicate IDs'
  );
  requireCondition(
    new Set(timelineEvents.map((item) => item.id)).size === timelineEvents.length,
    'delta.timeline_events contains duplicate IDs'
  );
  const changedNames = new Set(characterChanges.map((item) => item.name));
  requireCondition(
    Object.keys(snapshots).every((name) => changedNames.has(name)),
    'character_snapshots must contain exactly the core characters changed by this transaction'
  );
  return {
    result: cleanText(delta.result, 'delta.result', { maxBytes: 480 }),
    character_changes: characterChanges,
    foreshadow_changes: foreshadowChanges,
    timeline_events: timelineEvents,
    constraints: cleanStringList(delta.constraints ?? [], 'delta.constraints', { maximum: 6 }),
    next_chapter_commitments: cleanStringList(delta.next_chapter_commitments ?? [], 'delta.next_chapter_commitments', {
      maximum: 5,
    }),
    retired_context_items: cleanStringList(delta.retired_context_items ?? [], 'delta.retired_context_items', {
      maximum: 11,
    }),
    retired_characters: retiredCharacters,
    ...(intimate === undefined ? {} : { intimate }),
  };
}


function normalizeTransaction(project, state, document, { allowGap = false, warningsOut = null } = {}) {
  beginSoftWarnings();
  let transaction;
  let warnings;
  try {
    transaction = _normalizeTransaction(project, state, document, { allowGap });
  } finally {
    warnings = takeSoftWarnings();
  }
  if (warningsOut) warningsOut.push(...warnings);
  return transaction;
}


function padChapter(chapter) {
  const s = String(chapter);
  return s.padStart(Math.max(3, s.length), '0');
}

/**
 * The record writer emits Simplified section labels; the author writes Traditional.
 * Both spell the same field, so the reader accepts either instead of dropping the line.
 */
const RECORD_LABEL_VARIANTS = new Map([
  ['結果', '结果'],
  ['下一章承諾', '下一章承诺'],
  ['同意證據', '同意证据'],
  ['事後照護', '事后照顾'],
  ['事後照顧', '事后照顾'],
  ['敘事功能', '叙事功能'],
  ['角色變化', '角色变化'],
  ['伏筆變化', '伏笔变化'],
  ['時間與揭示', '时间与揭示'],
  ['連貫性約束', '连贯性约束'],
  ['親密記錄', '亲密记录'],
  ['本章退役登記', '本章退役登记'],
]);
const canonicalLabel = (text) => RECORD_LABEL_VARIANTS.get(text) ?? text;


function parseChapterRecord(filePath) {
  let text;
  try {
    ({ text } = wordcountCore.readUtf8Strict(filePath));
  } catch {
    return null;
  }
  const record = {
    title: '',
    result: '',
    next_chapter_commitments: [],
    character_changes: [],
    foreshadow_changes: [],
    timeline_events: [],
    constraints: [],
    retired: [],
    intimate: null,
  };
  const intimateLines = [];
  let section = null;
  let inCommitments = false;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^# 第\d+章 · (.+)$/.exec(line);
    if (heading && !record.title) {
      record.title = heading[1].trim();
      continue;
    }
    if (line.startsWith('## ')) {
      section = RECORD_SECTIONS[canonicalLabel(line.slice(3).trim())] || null;
      inCommitments = false;
      continue;
    }
    if (inCommitments && line.startsWith('  - ')) {
      record.next_chapter_commitments.push(line.slice(4));
      continue;
    }
    inCommitments = false;
    if (!line.startsWith('- ')) continue;
    const item = line.slice(2);
    const colon = item.indexOf('：');
    const labelled = colon < 0 ? item : `${canonicalLabel(item.slice(0, colon))}${item.slice(colon)}`;
    if (section === 'intimate') {
      intimateLines.push(labelled);
      continue;
    }
    if (section === null) {
      if (labelled.startsWith('结果：')) {
        record.result = labelled.slice('结果：'.length);
      } else if (labelled.startsWith('下一章承诺：')) {
        const value = labelled.slice('下一章承诺：'.length);
        inCommitments = value === '';
        record.next_chapter_commitments = value === '无' || value === '' ? [] : value.split('；');
      }
      continue;
    }
    if (item === '无' && section !== 'retired') continue;
    record[section].push(item);
  }
  record.intimate = parseIntimateLines(intimateLines);
  return record;
}


/** Reads back the adult record rendered under `## 亲密记录`; null when absent. */
function parseIntimateLines(lines) {
  if (!lines.length) return null;
  const record = {};
  for (const line of lines) {
    const at = line.indexOf('：');
    if (at < 0) continue;
    const label = line.slice(0, at);
    const value = line.slice(at + 1);
    if (label === '同意') record.consent = { ...(record.consent ?? {}), model: value };
    else if (label === '同意证据') record.consent = { ...(record.consent ?? {}), evidence: value };
    else if (label === '警告') record.warnings = value.split('；').filter(Boolean);
    else if (label === '高潮') {
      const [count, ids, ...rest] = value.split('｜');
      record.orgasm = {
        count: Number(count),
        character_ids: ids ? ids.split('、').filter(Boolean) : [],
        aftermath: rest.join('｜'),
      };
    } else if (label === '事后照顾') record.aftercare = value;
    else if (label === '叙事功能') record.narrative_function = value;
    else if (label === '方向') record.direction = value;
  }
  return record.consent?.model ? record : null;
}


function prepareDraftSnapshots(project, chapter, allCharacters, activeNames) {
  const snapshotsDir = path.join(chapterWorkDir(project, chapter), 'snapshots');
  const expectedFiles = new Set(Object.keys(allCharacters).map((name) => `${name}.json`));
  if (isDir(snapshotsDir)) {
    for (const entry of fs.readdirSync(snapshotsDir)) {
      if (entry.endsWith('.json') && !expectedFiles.has(entry)) {
        fs.unlinkSync(path.join(snapshotsDir, entry));
      }
    }
    if (Object.keys(allCharacters).length === 0) {
      try {
        fs.rmdirSync(snapshotsDir);
      } catch {
        // ignore
      }
    }
  }
  const snapshotFiles = {};
  for (const [name, snap] of Object.entries(allCharacters)) {
    const target = path.join(snapshotsDir, `${name}.json`);
    writeIfChanged(target, jsonPayload(snap));
    snapshotFiles[name] = target;
  }
  const inline = {};
  const omitted = [];
  let usedBytes = 2;
  for (const name of [...new Set(activeNames)]) {
    if (!Object.prototype.hasOwnProperty.call(allCharacters, name)) continue;
    const entryBytes = byteSize(JSON.stringify({ [name]: allCharacters[name] }));
    if (usedBytes + entryBytes <= DRAFT_INLINE_SNAPSHOTS_MAX_BYTES) {
      inline[name] = allCharacters[name];
      usedBytes += entryBytes;
    } else {
      omitted.push(name);
    }
  }
  return { inline, snapshotFiles, omitted };
}


function rebuildStaleDraft(document, existing, append, currentCharacters = []) {
  const items = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
  const norm = (item) => item.replace(/\|/g, '｜').trim().replace(/\s+/g, ' ');
  const notes = [
    `修订号已变：context 按当前状态重建，本章已填的 delta${append ? '、新增与退役的约束、结尾位置' : ''}已合并`,
  ];
  for (const key of ['delta', 'character_snapshots', 'faction_snapshots', 'world_snapshots', 'religion_snapshots']) {
    if (isPlainObject(existing[key])) {
      document[key] = existing[key];
    }
  }
  if (existing.chapter_title) {
    document.chapter_title = existing.chapter_title;
  }
  const oldContext = isPlainObject(existing.context) ? existing.context : {};
  const delta = isPlainObject(document.delta) ? document.delta : {};
  const context = document.context;
  const retired = new Set(items(delta.retired_context_items).map(norm));
  const leftOut = [];
  for (const key of ['long_term_constraints', 'continuity_risks']) {
    const current = new Set(context[key].map(norm));
    const extra = [];
    for (const item of items(oldContext[key])) {
      const k = norm(item);
      if (!current.has(k)) {
        current.add(k);
        extra.push(item);
      }
    }
    if (append) {
      context[key] = [...context[key].filter((item) => !retired.has(norm(item))), ...extra];
    } else {
      context[key] = context[key].filter((item) => !retired.has(norm(item)));
      leftOut.push(...extra);
    }
  }
  const snapshots = isPlainObject(document.character_snapshots) ? document.character_snapshots : {};
  let names = context.active_character_names;
  for (const name of items(oldContext.active_character_names)) {
    if (names.includes(name)) continue;
    if (append && Object.prototype.hasOwnProperty.call(snapshots, name)) {
      names.push(name);
    } else {
      leftOut.push(`在场角色 ${name}`);
    }
  }
  const retiredChars = new Set(items(delta.retired_characters));
  names = names.filter((name) => !retiredChars.has(name));
  context.active_character_names = names;
  const known = new Set(currentCharacters);
  for (const name of Object.keys(snapshots)) {
    if (!known.has(name) && !names.includes(name)) {
      delete snapshots[name];
      leftOut.push(`角色快照 ${name}`);
    }
  }
  if (leftOut.length) {
    notes.push(
      '草稿里有、当前状态没有的条目没有自动带回（可能已被别的提交退役），本章确实需要就加回：' + leftOut.join('；')
    );
  }
  const oldPosition = isPlainObject(oldContext.position) ? oldContext.position : {};
  const position = context.position;
  if (append) {
    for (const key of ['story_time', 'scene']) {
      if (typeof oldPosition[key] === 'string' && oldPosition[key].trim()) {
        position[key] = oldPosition[key];
      }
    }
  }
  const differs = [];
  for (const key of ['volume', 'volume_start_chapter']) {
    if (Object.prototype.hasOwnProperty.call(oldPosition, key) && oldPosition[key] !== position[key]) {
      differs.push(`${key}：草稿写的是「${oldPosition[key]}」，当前状态是「${position[key]}」`);
    }
  }
  if (differs.length) {
    notes.push(`卷信息与当前状态不同，已取当前状态，本章确实换卷就改回（${differs.join('；')}）`);
  }
  const snapNames = Object.keys(snapshots);
  if (snapNames.length) {
    notes.push(`带过来的角色快照（${snapNames.join('、')}）可能被中间的提交改过，逐个对照 current_snapshots 或 snapshot_files 重核`);
  }
  return notes.join('；');
}


function recordPrefill(state, record) {
  const notes = [];
  const changes = [];
  for (const line of record.character_changes) {
    const idx1 = line.indexOf('｜');
    if (idx1 < 0) continue;
    const idx2 = line.indexOf('｜', idx1 + 1);
    if (idx2 < 0) continue;
    changes.push({ name: line.slice(0, idx1), change: line.slice(idx2 + 1) });
  }
  const snapshots = {};
  for (const item of changes) {
    if (Object.prototype.hasOwnProperty.call(state.characters, item.name)) {
      snapshots[item.name] = deepClone(state.characters[item.name]);
    }
  }

  const rows = (lines, current, label) => {
    const prefilled = [];
    for (const line of lines) {
      const parts = line.split('｜');
      const identifier = parts[0];
      if (parts.length > 1 && parts[1] === '删除当前登记') {
        if (Object.prototype.hasOwnProperty.call(current, identifier)) {
          notes.push(`${label} ${identifier} 本章删过、后来又登记了，没有预填删除，确需删除自行加回`);
        } else {
          prefilled.push({ action: 'delete', id: identifier });
        }
      } else if (Object.prototype.hasOwnProperty.call(current, identifier)) {
        const entry = { action: 'upsert' };
        for (const [k, v] of Object.entries(current[identifier])) {
          if (k !== 'updated_at_chapter' && k !== 'first_recorded_at_chapter') {
            entry[k] = deepClone(v);
          }
        }
        prefilled.push(entry);
      } else {
        notes.push(`${label} ${identifier} 已在后续章节删除，没有预填`);
      }
    }
    return prefilled;
  };

  const delta = {
    result: record.result,
    character_changes: changes,
    foreshadow_changes: rows(record.foreshadow_changes, state.foreshadow, '伏笔'),
    timeline_events: rows(record.timeline_events, state.timeline, '时间线事件'),
    constraints: [...record.constraints],
    next_chapter_commitments: [...record.next_chapter_commitments],
    retired_context_items: [],
    ...(record.intimate ? { intimate: deepClone(record.intimate) } : {}),
  };
  return { delta, snapshots, notes };
}


function recordsDir(tracking) {
  return pickIn(tracking, ['records', '逐章记录', '逐章記錄']);
}


function recountRevisedChapter(project, chapter, previous, drift) {
  const resolutions = ['within_user_band'];
  if (previous.resolution === 'accepted_current_length') {
    resolutions.push('accepted_current_length');
  }
  for (const resolution of resolutions) {
    try {
      return wordcountCore.buildProjectWordcountRecord(project, chapter, {
        resolution,
        authorRange: previous.author_range ?? null,
      });
    } catch (err) {
      if (err instanceof wordcountCore.WordcountError) continue;
      throw err;
    }
  }
  throw new TrackingError(`第${chapter}章${drift.join('和')}已改，字数出了作者范围；${RECOUNT_HINT}`);
}


function renderCommitments(commitments) {
  if (commitments.some((item) => item.includes('；'))) {
    return ['- 下一章承诺：', ...commitments.map((item) => `  - ${item}`)];
  }
  return [`- 下一章承诺：${commitments.join('；') || '无'}`];
}


function renderDelta(chapter, title, delta, coreNames) {
  const lines = [
    `# 第${padChapter(chapter)}章 · ${title}`,
    `- 结果：${delta.result}`,
    ...renderCommitments(delta.next_chapter_commitments),
    '',
    '## 角色变化',
  ];
  if (delta.character_changes.length) {
    for (const item of delta.character_changes) {
      lines.push(`- ${item.name}｜${coreNames.has(item.name) ? '核心' : '临时'}｜${item.change}`);
    }
  } else {
    lines.push('- 无');
  }
  lines.push('', '## 伏笔变化');
  if (delta.foreshadow_changes.length) {
    for (const item of delta.foreshadow_changes) {
      if (item.action === 'delete') {
        lines.push(`- ${item.id}｜删除当前登记`);
      } else {
        const planned = item.planned_at_chapter ? `第${item.planned_at_chapter}章` : '未定';
        lines.push(`- ${item.id}｜${item.status}｜${item.summary}｜回收${planned}`);
      }
    }
  } else {
    lines.push('- 无');
  }
  lines.push('', '## 时间与揭示');
  if (delta.timeline_events.length) {
    for (const item of delta.timeline_events) {
      if (item.action === 'delete') {
        lines.push(`- ${item.id}｜删除当前登记`);
      } else {
        lines.push(
          `- ${item.id}｜${item.story_time}｜事实：${item.objective_fact}｜` +
            `读者：${item.reader_note ?? ''}｜${item.reveal_status}`
        );
      }
    }
  } else {
    lines.push('- 无');
  }
  lines.push('', '## 连贯性约束');
  if (delta.constraints.length) {
    for (const item of delta.constraints) lines.push(`- ${item}`);
  } else {
    lines.push('- 无');
  }
  if (delta.intimate) {
    const record = delta.intimate;
    lines.push('', '## 亲密记录');
    lines.push(`- 同意：${record.consent.model}`);
    if (record.consent.evidence) lines.push(`- 同意证据：${record.consent.evidence}`);
    if (record.warnings?.length) lines.push(`- 警告：${record.warnings.join('；')}`);
    if (record.orgasm) {
      lines.push(
        `- 高潮：${record.orgasm.count}｜${(record.orgasm.character_ids ?? []).join('、')}｜${record.orgasm.aftermath ?? ''}`
      );
    }
    if (record.aftercare) lines.push(`- 事后照顾：${record.aftercare}`);
    if (record.narrative_function) lines.push(`- 叙事功能：${record.narrative_function}`);
    if (record.direction) lines.push(`- 方向：${record.direction}`);
  }
  const retired = [
    ...(delta.retired_context_items || []),
    ...(delta.retired_characters || []).map((name) => `角色状态：${name}`),
  ];
  if (retired.length) {
    lines.push('', '## 本章退役登记');
    for (const item of retired) lines.push(`- ${item}`);
  }
  const payload = `${lines.join('\n')}\n`;
  const size = byteSize(payload);
  if (size > VIEW_HARD_CAP_BYTES) {
    const longest = lines
      .filter((line) => line.startsWith('- '))
      .sort((a, b) => charLen(b) - charLen(a))
      .slice(0, 3);
    const chars = charLen(payload);
    const allowed = Math.floor((VIEW_HARD_CAP_BYTES * chars) / size);
    const summary = longest
      .map((line) => `${Array.from(line).slice(2, 18).join('')}…（${charLen(line) - 2} 字）`)
      .join('；');
    throw new TrackingError(
      `chapter delta (${size} bytes) exceeds hard cap of ${VIEW_HARD_CAP_BYTES} bytes（逐章记录现 ${chars} 字，` +
        `安全上限约 ${allowed} 字，至少压缩 ${chars - allowed} 字；最长几项：${summary}）`
    );
  }
  return payload;
}


function requireNoRetiredTrackingPaths(tracking) {
  const found = findRetiredTrackingPaths(tracking);
  requireCondition(found.length === 0, `retired tracking files are not supported: ${found.join(', ')}`);
}


function resolveViewPath(tracking, relative) {
  const direct = path.join(tracking, relative);
  if (exists(direct)) return direct;
  for (const legacy of VIEW_LEGACY[relative] || []) {
    const candidate = path.join(tracking, legacy);
    if (exists(candidate)) return candidate;
  }
  if (relative.startsWith('characters/')) {
    const legacy = path.join(tracking, '角色状态', path.basename(relative));
    if (exists(legacy)) return legacy;
  }
  return direct;
}

function sleepMs(ms) {
  Atomics.wait(_SLEEP_ARR, 0, 0, ms);
}


function warnEmptiedRecord(chapter, previous, delta, warningsOut = null) {
  const labels = {
    character_changes: '角色变化',
    foreshadow_changes: '伏笔变化',
    timeline_events: '时间与揭示',
    constraints: '连贯性约束',
    next_chapter_commitments: '下一章承诺',
  };
  const emptied = [];
  for (const [key, label] of Object.entries(labels)) {
    if (previous[key] && previous[key].length && (!delta[key] || !delta[key].length)) {
      emptied.push(`${label}（原有 ${previous[key].length} 项）`);
    }
  }
  if (emptied.length) {
    emitWarning(
      `第${chapter}章修订把逐章记录的 ${emptied.join('、')}` +
        ' 清空了；修订的 delta 是本章完整记录，不是只写改动。不是有意删除就用 draft 重新预填后再提交。',
      warningsOut
    );
  }
}


function warnEmptiedSnapshots(previousCharacters, updatedSnapshots, warningsOut = null) {
  const labels = {
    abilities_resources: '能力与资源',
    relationships: '关键关系',
  };
  for (const [name, updated] of Object.entries(updatedSnapshots)) {
    const previous = previousCharacters[name];
    if (!previous) continue;
    const emptied = [];
    for (const [key, label] of Object.entries(labels)) {
      if (previous[key] && previous[key].length && (!updated[key] || !updated[key].length)) {
        emptied.push(`${label}（原有 ${previous[key].length} 项）`);
      }
    }
    if (emptied.length) {
      emitWarning(
        `角色快照「${name}」把 ${emptied.join('、')}` +
          ' 清空成了空列表；character_snapshots 提交的是角色完整当前状态，不是只写本章新增。' +
          '若非有意清空，请从 draft 的 snapshot_files 读回完整快照修改后重提。',
        warningsOut
      );
    }
  }
}


function warnSizes(views, deltaPayload = null, warningsOut = null) {
  if (deltaPayload !== null) {
    const deltaSize = byteSize(deltaPayload);
    if (deltaSize > DELTA_MAX_BYTES) {
      emitWarning(
        `chapter delta is ${deltaSize} bytes; target is <= ${DELTA_TARGET_BYTES} bytes（约 682 字），recommended cap is <= ${DELTA_MAX_BYTES} bytes（约 1194 字，不影响本次提交，建议后续精简；多角色高潮章压缩顺序：先压已退场配角与已结算伏笔，保留在场核心变化）`,
        warningsOut
      );
    } else if (deltaSize > DELTA_TARGET_BYTES) {
      emitWarning(
        `chapter delta is ${deltaSize} bytes; target is <= ${DELTA_TARGET_BYTES} bytes（约 682 字，软上限 ${DELTA_MAX_BYTES} 字节 / 约 1194 字；多角色高潮章压缩顺序：先压已退场配角与已结算伏笔，保留在场核心变化）`,
        warningsOut
      );
    }
  }
  for (const [relative, payload] of Object.entries(views)) {
    if (!relative.startsWith('characters/')) continue;
    const size = byteSize(payload);
    if (size > SNAPSHOT_TARGET_BYTES) {
      const chars = charLen(payload);
      const targetChars = Math.max(1, Math.floor((SNAPSHOT_TARGET_BYTES * chars) / size));
      const stem = path.basename(relative, '.json');
      emitWarning(
        `character snapshot ${stem} is ${size} bytes; target is <= ${SNAPSHOT_TARGET_BYTES}` +
          `（现 ${chars} 字，建议目标约 ${targetChars} 字；不影响本次提交，` +
          '后续更新时可将已了结事项或已被新状态取代的旧阶段归并为当前值）',
        warningsOut
      );
    }
  }
}


function withProjectWriteLock(project, fn, { timeoutSeconds = 10.0 } = {}) {
  const tracking = trackingRoot(project);
  fs.mkdirSync(tracking, { recursive: true });
  const lockPath = path.join(tracking, '.tracking-commit.lock');
  const deadline = performance.now() + timeoutSeconds * 1000;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(lockPath, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, 0o644);
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        if (performance.now() >= deadline) {
          throw new TrackingError(
            'tracking commit lock is busy or stale; retry, or remove tracking/.tracking-commit.lock after confirming no commit is running'
          );
        }
        sleepMs(50);
        continue;
      }
      throw err;
    }
  }
  try {
    fs.writeSync(fd, Buffer.from(`pid=${process.pid}\n`, 'ascii'));
    fs.fsyncSync(fd);
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(lockPath);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        // ignore
      }
    }
  }
}


function writeViews(tracking, views) {
  for (const relative of Object.keys(views).sort()) {
    writeIfChanged(path.join(tracking, relative), views[relative]);
  }
  removeRetiredViews(tracking);
  const expectedCharFiles = new Set(
    Object.keys(views)
      .filter((rel) => rel.startsWith('characters/'))
      .map((rel) => path.basename(rel))
  );
  const charDir = charactersDir(tracking);
  fs.mkdirSync(charDir, { recursive: true });
  for (const name of fs.readdirSync(charDir)) {
    // Retired .md character views are removed; only committed entry files stay.
    if ((name.endsWith('.md') || name.endsWith('.json')) && !expectedCharFiles.has(name)) {
      fs.unlinkSync(path.join(charDir, name));
    }
  }
  for (const sub of ['foreshadow', 'timeline', 'factions', 'world']) {
    const dirPath = path.join(tracking, sub);
    fs.mkdirSync(dirPath, { recursive: true });
    const expected = new Set(Object.keys(views)
      .filter((relative) => relative.startsWith(`${sub}/`))
      .map((relative) => path.basename(relative)));
    for (const name of fs.readdirSync(dirPath)) {
      if (name.endsWith('.json') && !expected.has(name)) fs.unlinkSync(path.join(dirPath, name));
    }
  }
}

module.exports = { _normalizeTransaction, adoptPersonalFiles, applyPersonalFragments, applyTransaction, applyTransactionLocked, chapterRecordName, chapterWorkDir, checkProject, checkpointRecord, deltaPath, draftTransaction, emit, emitWarning, findRetiredTrackingPaths, isDir, joinFragments, requireProjectableFragments, requireProjectablePersonalFragments, mergeTransaction, normalizeDelta, normalizeTransaction, padChapter, parseChapterRecord, personStateList, prepareDraftSnapshots, proposePersonal, proposeTransaction, rebuildStaleDraft, recordPrefill, recordsDir, recountRevisedChapter, renderCommitments, renderDelta, requireNoRetiredTrackingPaths, requirePersonStateShape, resolvePersonalLedger, resolveViewPath, sleepMs, splitTransaction, warnEmptiedRecord, warnEmptiedSnapshots, warnSizes, withProjectWriteLock, writeViews };
