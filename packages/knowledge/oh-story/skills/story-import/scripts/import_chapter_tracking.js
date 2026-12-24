#!/usr/bin/env node
'use strict';
/**
 * Import per-chapter tracking evidence as sequential chapter transactions.
 *
 * 匯入的書沒有日更交易；本工具把「逐章追蹤證據檔」變成第 1..N 章的合法 chapter
 * transaction（mode: append、expected_state_revision: k-1），逐章走與 storyctl
 * chapter propose／apply 完全相同的預設閘門：proposeTransaction 產生每實體的
 * Review 候選，requireProjectableFragments 確認片段都在帳本裡且未被否決，
 * applyTransaction 以 prepared 片段提交主帳。一筆失敗即停在該章；已提交的前章
 * 完整、失敗章零寫入，不出現半章。
 *
 * 證據只來自這個輸入檔（拆文摘要→逐章證據的抽取是作者/代理前一步的事）；
 * 本工具不重讀正文、不捏造快照或佔位。缺必需證據（本章結果、章節結束位置，
 * 或声明的角色快照缺少必填欄位）的章節以點名理由被拒，該章不寫任何檔案。
 *
 * 預干跑（不給 --apply 或給 --check）：先逐章檢查證據，再用 mergeTransaction
 * 在記憶體裡串起整條狀態鏈做契約驗證，一位元組都不寫，輸出逐章 ok／缺什麼。
 */

const wordcountCore = require('./wordcount_core.js');
const { TrackingError } = require('./tracking-commit-utils.js');
const { readJson, exists, statePath, isPlainObject } = require('./tracking-io.js');
const { deepClone, requirePersonStateShape } = require('./tracking-model.js');
const { isXTagId } = require('./x-tag.js');
const trackingCommit = require('./tracking_commit.js');
const trackingTransaction = require('./tracking-transaction.js');

const EVIDENCE_SCHEMA_VERSION = 1;
const SNAPSHOT_REQUIRED_TEXT_FIELDS = ['identity', 'location', 'goal', 'state'];
const SNAPSHOT_ALLOWED_FIELDS = new Set([
  'identity', 'location', 'goal', 'state', 'abilities_resources', 'relationships', 'open_threads',
]);
const CHAPTER_ROW_KEYS = new Set([
  'chapter', 'chapter_title', 'result', 'character_changes', 'character_snapshots',
  'personal_snapshots', 'foreshadow_changes', 'timeline_events', 'constraints',
  'next_chapter_commitments', 'retired_context_items', 'retired_characters',
  'context_position', 'long_term_constraints', 'active_character_names', 'continuity_risks',
]);


function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * A chapter transaction needs a chapter title (the delta header names it). The
 * evidence row may carry one; otherwise fall back to the same outline lookup
 * trackingCommit.draftTransaction uses. Nothing is invented: no title in the
 * evidence and none in outline/ refuses the chapter by name.
 */
function resolveChapterTitle(project, row) {
  if (nonEmptyString(row.chapter_title)) return row.chapter_title;
  try {
    const { document } = trackingTransaction.draftTransaction(project, row.chapter, { allowGap: true });
    return nonEmptyString(document.chapter_title) ? document.chapter_title : '';
  } catch {
    return '';
  }
}


function loadEvidence(inputPath) {
  const root = readJson(inputPath);
  if (!isPlainObject(root)) throw new TrackingError('證據輸入必須是 JSON 物件');
  if (root.schema_version !== undefined && root.schema_version !== EVIDENCE_SCHEMA_VERSION) {
    throw new TrackingError(`證據 schema_version 不支援（期望 ${EVIDENCE_SCHEMA_VERSION}）：${String(root.schema_version)}`);
  }
  if (!nonEmptyString(root.book_title)) {
    throw new TrackingError('missing_evidence: book_title（證據必須标明這是哪本書，會與 tracking 狀態核對）');
  }
  if (!Array.isArray(root.chapters) || root.chapters.length === 0) {
    throw new TrackingError('missing_evidence: chapters（至少一章逐章證據）');
  }
  const orderIssues = chapterOrderIssues(root.chapters);
  if (orderIssues.length) {
    throw new TrackingError(`invalid_evidence: ${orderIssues.join('；')}`);
  }
  return { bookTitle: root.book_title.trim(), chapters: root.chapters };
}

/** Chapters must be a consecutive 1..N run: no gaps, no duplicates, no offsets. */
function chapterOrderIssues(rows) {
  const issues = [];
  rows.forEach((row, index) => {
    if (!isPlainObject(row)) {
      issues.push(`chapters[${index}] 必須是 JSON 物件`);
      return;
    }
    const expected = index + 1;
    if (!Number.isInteger(row.chapter)) {
      issues.push(`chapters[${index}].chapter 必須是整數 ${expected}`);
    } else if (row.chapter !== expected) {
      issues.push(`章節必須連續且從 1 起：chapters[${index}] 是第 ${row.chapter} 章，期望第 ${expected} 章`);
    }
  });
  return issues;
}

/**
 * Evidence gate for one chapter row: name exactly what this chapter's evidence
 * is missing. The transaction contract checks the rest later; this gate is the
 * 「缺證據就點名、绝不猜」layer and never rewrites or completes evidence itself.
 */
function evidenceIssues(row, state, project = null) {
  const issues = [];
  for (const key of Object.keys(row)) {
    if (!CHAPTER_ROW_KEYS.has(key)) {
      issues.push(`invalid_evidence: 不認識的欄位 ${key}（可用欄位：${[...CHAPTER_ROW_KEYS].sort().join(', ')}）`);
    }
  }
  if (!nonEmptyString(row.result)) issues.push('missing_evidence: result（本章結果：這一章敘事上完成了什麼）');
  if (!nonEmptyString(row.chapter_title) && project !== null && resolveChapterTitle(project, row) === '') {
    issues.push('missing_evidence: chapter_title（證據檔沒寫本章章名，outline/ 也找不到第 ' + row.chapter + ' 章的章名）');
  }

  const position = row.context_position;
  if (!isPlainObject(position)) {
    issues.push('missing_evidence: context_position（本章結束時的故事時間與場景）');
  } else {
    if (!nonEmptyString(position.story_time)) issues.push('missing_evidence: context_position.story_time');
    if (!nonEmptyString(position.scene)) issues.push('missing_evidence: context_position.scene');
    if (position.volume !== undefined && !nonEmptyString(position.volume)) {
      issues.push('invalid_evidence: context_position.volume（要嘛省略繼承上一章，要嘛是非空字串）');
    }
    if (position.volume_start_chapter !== undefined && !(Number.isInteger(position.volume_start_chapter) && position.volume_start_chapter >= 1)) {
      issues.push('invalid_evidence: context_position.volume_start_chapter（要嘛省略繼承上一章，要嘛是 >= 1 的整數）');
    }
  }

  const snapshots = row.character_snapshots ?? {};
  if (!isPlainObject(snapshots)) {
    issues.push('invalid_evidence: character_snapshots 必須是 JSON 物件');
  } else {
    for (const [name, snapshot] of Object.entries(snapshots)) {
      if (!isXTagId(name)) {
        issues.push(`invalid_evidence: character_snapshots.${name} 的鍵必須是 x-tag id`);
        continue;
      }
      if (!isPlainObject(snapshot)) {
        issues.push(`missing_evidence: character_snapshots.${name}（角色快照必須是 JSON 物件）`);
        continue;
      }
      const missing = SNAPSHOT_REQUIRED_TEXT_FIELDS.filter((field) => !nonEmptyString(snapshot[field]));
      if (missing.length) {
        issues.push(`missing_evidence: character_snapshots.${name} 缺必填快照欄位（${missing.join('、')}）`);
      }
      const unknown = Object.keys(snapshot).filter((key) => !SNAPSHOT_ALLOWED_FIELDS.has(key));
      if (unknown.length) {
        issues.push(`invalid_evidence: character_snapshots.${name} 含不屬於角色快照的欄位（${unknown.join('、')}）`);
      }
    }
  }

  const retired = new Set(Array.isArray(row.retired_characters) ? row.retired_characters : []);
  const rawChanges = row.character_changes ?? [];
  if (!Array.isArray(rawChanges)) {
    issues.push('invalid_evidence: character_changes 必須是陣列');
  } else {
    for (let index = 0; index < rawChanges.length; index += 1) {
      const change = rawChanges[index];
      if (!isPlainObject(change) || !nonEmptyString(change.name) || !nonEmptyString(change.change)) {
        issues.push(`missing_evidence: character_changes[${index}]（要點名角色與本章的變化）`);
        continue;
      }
      const isCore =
        Object.prototype.hasOwnProperty.call(snapshots, change.name) ||
        Boolean(state && Object.prototype.hasOwnProperty.call(state.characters, change.name));
      if (isCore && !Object.prototype.hasOwnProperty.call(snapshots, change.name) && !retired.has(change.name)) {
        issues.push(
          `missing_evidence: character_snapshots.${change.name}` +
            '（核心角色本章有變化，必須附本章結束時的完整快照，或把它放進 retired_characters）'
        );
      }
    }
  }

  const personal = row.personal_snapshots ?? {};
  if (!isPlainObject(personal)) {
    issues.push('invalid_evidence: personal_snapshots 必須是 JSON 物件');
  } else {
    for (const [xTag, snapshot] of Object.entries(personal)) {
      if (!isXTagId(xTag)) {
        issues.push(`invalid_evidence: personal_snapshots.${xTag} 的鍵必須是 x-tag id`);
        continue;
      }
      try {
        requirePersonStateShape(snapshot, `personal_snapshots.${xTag}`);
      } catch (err) {
        issues.push(`missing_evidence: personal_snapshots.${xTag}（${err.message}）`);
        continue;
      }
      if (snapshot.character_id !== xTag) {
        issues.push(`invalid_evidence: personal_snapshots.${xTag} 的鍵與 character_id 不一致`);
      }
      if (Number.isInteger(row.chapter) && Number.isInteger(snapshot.through_chapter) && snapshot.through_chapter > row.chapter) {
        issues.push(
          `invalid_evidence: personal_snapshots.${xTag}.through_chapter 是第 ${snapshot.through_chapter} 章，` +
            `超過本章第 ${row.chapter} 章（個人狀態不能寫到本章之後）`
        );
      }
    }
  }
  return issues;
}

/**
 * Wordcount follows the same rule as trackingCommit.draftTransaction: a chapter
 * transaction carries a wordcount record only when the book's current chapter
 * record is available and matches the prose on disk; otherwise the field is
 * omitted and no record is invented.
 */
function currentWordcount(project, state, chapter, warningsOut) {
  const record = state.wordcount_records ? state.wordcount_records[String(chapter)] : undefined;
  if (record === undefined) return undefined;
  let drift;
  try {
    drift = wordcountCore.wordcountRecordDrift(project, chapter, record);
  } catch {
    return undefined;
  }
  if (drift.length === 0) return deepClone(record);
  warningsOut.push(
    `第${chapter}章的既有字數記錄與正文不符（${drift.join('、')}）；本次不帶 wordcount 提交，正文定稿後請用 storyctl.js chapter commit 重新計數`
  );
  return undefined;
}

/** Build one legal chapter transaction from one evidence row plus current state. */
function buildTransaction(project, state, row, { warningsOut = null } = {}) {
  const warnings = warningsOut || [];
  const position = row.context_position;
  const inheritedPosition = state.context.position;
  const document = {
    schema_version: 1,
    mode: 'append',
    chapter: row.chapter,
    chapter_title: resolveChapterTitle(project, row),
    expected_state_revision: state.state_revision,
    delta: {
      result: row.result,
      character_changes: deepClone(row.character_changes ?? []),
      foreshadow_changes: deepClone(row.foreshadow_changes ?? []),
      timeline_events: deepClone(row.timeline_events ?? []),
      constraints: deepClone(row.constraints ?? []),
      next_chapter_commitments: deepClone(row.next_chapter_commitments ?? []),
      retired_context_items: deepClone(row.retired_context_items ?? []),
      retired_characters: deepClone(row.retired_characters ?? []),
    },
    context: {
      position: {
        volume: position.volume ?? inheritedPosition.volume,
        volume_start_chapter: position.volume_start_chapter ?? inheritedPosition.volume_start_chapter,
        story_time: position.story_time,
        scene: position.scene,
      },
      long_term_constraints: row.long_term_constraints !== undefined ? deepClone(row.long_term_constraints) : deepClone(state.context.long_term_constraints),
      active_character_names: row.active_character_names !== undefined ? deepClone(row.active_character_names) : deepClone(state.context.active_character_names),
      continuity_risks: row.continuity_risks !== undefined ? deepClone(row.continuity_risks) : deepClone(state.context.continuity_risks),
    },
    character_snapshots: deepClone(row.character_snapshots ?? {}),
    personal_snapshots: deepClone(row.personal_snapshots ?? {}),
  };
  const wordcount = currentWordcount(project, state, row.chapter, warnings);
  if (wordcount !== undefined) document.wordcount = wordcount;
  return document;
}

function requireBookState(project, evidence) {
  if (!exists(statePath(project))) {
    throw new TrackingError(
      'missing_tracking_state: 書沒有 tracking 狀態，逐章交易無從接上。' +
        '先跑 tracking_commit.js init 以 last_chapter: 0 開出第 0 章狀態（context 從開頭證據填，開頭位置未知就寫「時間未明」），' +
        '再跑本工具；只有合併後終態證據時，才走 init 的 last_chapter: N 降級路徑。'
    );
  }
  const state = trackingCommit.loadState(project);
  if (state.last_committed_chapter !== 0) {
    throw new TrackingError(
      `already_committed: 書已提交到第 ${state.last_committed_chapter} 章；逐章匯入只從第 1 章開始填空主帳，` +
        '續寫請走 story-long-write 的 storyctl.js chapter propose／apply。'
    );
  }
  if (state.book_title !== evidence.bookTitle) {
    throw new TrackingError(
      `book_title 不符：證據寫的是「${evidence.bookTitle}」，這本書的 tracking 狀態是「${state.book_title}」；` +
        '先確認證據檔與書目錄是同一本書。'
    );
  }
  return state;
}

/**
 * Dry-run one evidence file against the transaction contract, chaining states in
 * memory (normalizeTransaction + mergeTransaction). Writes nothing.
 */
function runCheck(project, evidence, startState) {
  const chapters = [];
  const warnings = [];
  let state = startState;
  let chainOk = true;
  let failedChapter = null;
  for (const row of evidence.chapters) {
    const chapterNumber = Number.isInteger(row.chapter) ? row.chapter : null;
    const report = { chapter: chapterNumber, status: 'ok', missing: [] };
    chapters.push(report);
    const evidenceProblems = evidenceIssues(row, chainOk ? state : startState, project);
    if (evidenceProblems.length) {
      report.status = 'refused';
      report.missing = evidenceProblems;
      chainOk = false;
      if (failedChapter === null) failedChapter = chapterNumber;
      continue;
    }
    if (!chainOk) {
      report.status = 'not_checked';
      report.reason = `第 ${failedChapter} 章被拒，後續章無法串接驗證（證據層已單獨查過）`;
      continue;
    }
    try {
      const document = buildTransaction(project, state, row, { warningsOut: warnings });
      const transaction = trackingTransaction.normalizeTransaction(project, state, document);
      state = trackingTransaction.mergeTransaction(state, transaction);
    } catch (err) {
      report.status = 'refused';
      report.missing = [String(err instanceof TrackingError ? err.message : `交易契約錯誤：${err && err.message}`)];
      chainOk = false;
      if (failedChapter === null) failedChapter = chapterNumber;
    }
  }
  return { chapters, warnings, failedChapter, endState: chainOk ? state : null };
}

/**
 * Apply: verify everything first (zero-cost dry-run), then commit chapter by
 * chapter through propose → requireProjectableFragments → apply, the same
 * default gate as storyctl chapter apply. Stop at the first failing chapter.
 */
function runApply(project, evidence, startState, check) {
  const committed = [];
  const candidates = [];
  if (check.failedChapter !== null) {
    return { committed, candidates, failedChapter: check.failedChapter, failedStage: 'check' };
  }
  let state = startState;
  for (const row of evidence.chapters) {
    const expectedStateRevision = state.state_revision;
    let proposed;
    try {
      const document = buildTransaction(project, state, row);
      proposed = trackingTransaction.proposeTransaction(project, document);
      const fragments = [proposed.header, ...proposed.fragments];
      trackingCommit.requireProjectableFragments(project, fragments);
      state = trackingCommit.applyTransaction(project, trackingTransaction.joinFragments(fragments), {
        prepared: true,
        expectedStateRevision,
      });
    } catch (err) {
      return {
        committed,
        candidates,
        failedChapter: Number.isInteger(row.chapter) ? row.chapter : null,
        failedStage: 'apply',
        reason: String(err instanceof TrackingError ? err.message : err && err.message),
      };
    }
    committed.push({
      chapter: row.chapter,
      transaction_id: proposed.transaction_id,
      state_revision: state.state_revision,
    });
    for (const entry of proposed.proposed) {
      candidates.push({ chapter: row.chapter, ...entry });
    }
  }
  return { committed, candidates, failedChapter: null, finalState: state };
}

function parseCliArgs(argv) {
  if (!argv.length || argv[0] === '-h' || argv[0] === '--help') {
    return { help: argv.length > 0, error: argv.length === 0 ? 'command options are required' : null };
  }
  const args = { project: null, input: null, apply: false, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const readVal = (flag) => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      if (i + 1 >= argv.length) throw new Error(`${flag} 需要一個值`);
      return argv[++i];
    };
    try {
      if (token === '-h' || token === '--help') {
        return { help: true, error: null };
      } else if (token === '--project' || token.startsWith('--project=')) {
        args.project = readVal('--project');
      } else if (token === '--input' || token.startsWith('--input=')) {
        args.input = readVal('--input');
      } else if (token === '--apply') {
        args.apply = true;
      } else if (token === '--check') {
        args.apply = false;
      } else if (token === '--json') {
        args.json = true;
      } else {
        return { error: `unrecognized argument: ${token}` };
      }
    } catch (err) {
      return { error: err.message };
    }
  }
  if (!args.project) return { error: 'missing required --project' };
  if (!args.input) return { error: 'missing required --input' };
  return args;
}

function emit(text, { error = false } = {}) {
  const stream = error ? process.stderr : process.stdout;
  stream.write(`${text}\n`);
}

function usage() {
  return (
    'usage: node import_chapter_tracking.js --project BOOK --input EVIDENCE.json [--check | --apply] [--json]\n' +
    '逐章證據檔（拆文摘要→逐章證據的抽取由作者/代理完成，本工具不重讀正文）：\n' +
    '  { "book_title": "…", "chapters": [ { "chapter": 1, "chapter_title": "…", "result": "…", "context_position": {"story_time":"…","scene":"…"},\n' +
    '      "character_changes": [...], "character_snapshots": {...}, "personal_snapshots": {...},\n' +
    '      "foreshadow_changes": [...], "timeline_events": [...], "constraints": [...], "next_chapter_commitments": [...] } ] }\n' +
    '章號必須是 1..N 連續不跳章；章名取證據列的 chapter_title，沒有則照 draft 規則從 outline/ 找，兩處都沒有就點名拒絕；\n' +
    '書必須已有第 0 章的 tracking 狀態（tracking_commit.js init, last_chapter: 0）。\n' +
    '預設干跑：逐章驗證證據與交易契約，不寫任何檔案，輸出逐章 ok／缺什麼。\n' +
    '--apply：逐章 propose→Review→apply 提交（與 storyctl chapter apply 同一政策）；一章失敗即停在該章並點名，\n' +
    '已提交的前章完整、失敗章零寫入。wordcount 只在書上有現行章節字數記錄時帶上一筆，否則照 draft 規則省略。\n' +
    '只有合併後終態證據、沒有逐章快照時，改用 tracking_commit.js init 的 last_chapter: N 降級路徑。'
  );
}

function reportLines(payload) {
  const lines = [];
  for (const chapter of payload.chapters) {
    if (chapter.status === 'ok') {
      lines.push(`  第${chapter.chapter}章 ok（證據齊全，契約通過）`);
    } else if (chapter.status === 'refused') {
      lines.push(`  第${chapter.chapter}章 refused：`);
      for (const missing of chapter.missing) lines.push(`    - ${missing}`);
    } else {
      lines.push(`  第${chapter.chapter}章 not_checked：${chapter.reason}`);
    }
  }
  for (const warning of payload.warnings) lines.push(`  WARNING: ${warning}`);
  return lines;
}

function main(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return 0;
  }
  if (args.error) {
    emit(`ERROR: ${args.error}`, { error: true });
    return 2;
  }
  let project;
  try {
    project = wordcountCore.resolveBookDir(args.project);
  } catch (err) {
    if (err instanceof wordcountCore.WordcountError) {
      emit(`ERROR: ${err.message}`, { error: true });
      return 2;
    }
    throw err;
  }
  let evidence;
  let startState;
  try {
    evidence = loadEvidence(args.input);
    startState = requireBookState(project, evidence);
  } catch (err) {
    if (err instanceof TrackingError || (err && typeof err.code === 'string')) {
      emit(`ERROR: ${err.message}`, { error: true });
      return 2;
    }
    throw err;
  }
  const mode = args.apply ? 'apply' : 'check';
  const check = runCheck(project, evidence, startState);
  try {
    if (args.apply) {
      const applied = runApply(project, evidence, startState, check);
      if (args.json) {
        if (applied.failedChapter !== null) {
          emit(
            `FAILED：停在第 ${applied.failedChapter} 章（${applied.failedStage === "check" ? "證據或契約驗證未全過，沒有任何一章被提交" : `apply 失敗：${applied.reason ?? ""}，該章零寫入`}）`,
            { error: true }
          );
        }
        emit(JSON.stringify({
          mode,
          chapters_total: evidence.chapters.length,
          chapters: check.chapters,
          warnings: check.warnings,
          committed: applied.committed,
          review_candidates: applied.candidates,
          failed_chapter: applied.failedChapter,
          failed_stage: applied.failedStage ?? null,
          reason: applied.reason ?? null,
          last_committed_chapter: applied.finalState ? applied.finalState.last_committed_chapter : startState.last_committed_chapter,
          state_revision: applied.finalState ? applied.finalState.state_revision : startState.state_revision,
        }));
      } else {
        emit(`逐章驗證（先全部查過才落盤）：第 1–${evidence.chapters.length} 章`);
        process.stdout.write(`${reportLines(check).join('\n')}\n`);
        if (applied.failedChapter !== null) {
          const stageNote = applied.failedStage === 'check'
            ? '證據或契約驗證未全過，沒有任何一章被提交。'
            : `apply 在第 ${applied.failedChapter} 章停止：${applied.reason ?? ''}（該章零寫入）`;
          emit(`FAILED：停在第 ${applied.failedChapter} 章。${stageNote}`, { error: true });
          for (const row of applied.committed) {
            emit(`  已完整提交：第${row.chapter}章（state_revision=${row.state_revision}）`);
          }
          return 2;
        }
        for (const row of applied.committed) {
          emit(`  committed 第${row.chapter}章 transaction ${row.transaction_id}（state_revision=${row.state_revision}）`);
        }
        emit(`已逐章提交第 1–${evidence.chapters.length} 章：last_committed_chapter=${applied.finalState.last_committed_chapter}，state_revision=${applied.finalState.state_revision}`);
        emit('  候選都在 .story/reviews/ 的各實體帳本裡（pending 照樣投影，事後可否決的是後續交易）。');
        emit('  下一步：tracking_commit.js check --project … --strict');
      }
      return applied.failedChapter === null ? 0 : 2;
    }
    if (args.json) {
      emit(JSON.stringify({
        mode,
        chapters_total: evidence.chapters.length,
        chapters: check.chapters,
        warnings: check.warnings,
        wrote: false,
        would_commit: check.failedChapter === null ? evidence.chapters.length : 0,
      }));
    } else {
      emit(`干跑（不寫任何檔案）：第 1–${evidence.chapters.length} 章`);
      process.stdout.write(`${reportLines(check).join('\n')}\n`);
      if (check.failedChapter !== null) {
        emit(`REFUSED：第 ${check.failedChapter} 章起證據不足或契約不通；照上面逐項補證據後重跑，绝不代猜。`, { error: true });
        return 2;
      }
      emit('全部章節證據與契約通過；要落盤請加 --apply。');
    }
    return check.failedChapter === null ? 0 : 2;
  } catch (err) {
    if (err instanceof TrackingError || (err && typeof err.code === 'string')) {
      emit(`ERROR: ${err.message}`, { error: true });
      return 2;
    }
    throw err;
  }
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  main,
  parseCliArgs,
  loadEvidence,
  chapterOrderIssues,
  evidenceIssues,
  buildTransaction,
  runCheck,
  runApply,
};
