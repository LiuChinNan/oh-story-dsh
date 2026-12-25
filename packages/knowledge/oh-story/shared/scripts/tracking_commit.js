#!/usr/bin/env node
'use strict';
/**
 * Maintain one structured story state and its deterministic Markdown views.
 *
 * The language model supplies compact semantic JSON. This tool validates and
 * merges that input in memory, renders every derived view, then atomically writes
 * `_tracking-state.json` last as the single commit point. Per-project locking
 * serializes concurrent writers before revision and wordcount checks.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const wordcountCore = require('./wordcount_core.js');
const layoutCore = require('./layout.js');
const triggerLog = require('./trigger_log.js');
const { INPUT_SCHEMA_VERSION, TRACKING_SCHEMA_VERSION, VIEW_HARD_CAP_BYTES, DELTA_TARGET_BYTES, DELTA_MAX_BYTES, SNAPSHOT_TARGET_BYTES, SNAPSHOT_MAX_BYTES, SNAPSHOT_ITEM_MAX_BYTES, DRAFT_INLINE_SNAPSHOTS_MAX_BYTES, ACTIVE_CHARACTER_MAX, FORESHADOW_STATUSES, FORESHADOW_IMPORTANCE, REVEAL_STATUSES, ACTION_ALIASES, FORESHADOW_ACTION_STATUS, FORESHADOW_KEY_ALIASES, TIMELINE_KEY_ALIASES, INVALID_FILE_CHARS, FORESHADOW_ID, SNAPSHOT_TEXT_FIELDS, SNAPSHOT_LIST_FIELDS, FACTION_SECTION_KEYS, WORLD_SECTION_KEYS, FACT_KEYS, NOTES_KEYS, EVENT_ID, WINDOWS_RESERVED_NAMES, RETIRED_TRACKING_PATHS, RETIRED_ARCHIVE_DIRS, RETIRED_ARCHIVE_DIR, RECOUNT_HINT, DRAFT_LIMITS, RECORD_SECTIONS, VIEW_LEGACY, MANAGED_EMPTY_SUBDIRS, PROMISE_STATUS, PROMISE_STATUS_BACK, TrackingError } = require('./tracking-commit-utils.js');
const { requireCondition, cleanText, readJson, exists, atomicWriteText, trackingLayout, trackingRoot, pickIn, statePath, isPlainObject, _hooks } = require('./tracking-io.js');
const { asMapping, asList, asInt, normalizeSnapshot, normalizeSnapshots, normalizeForeshadowChange, normalizeTimelineChange, validateContextInput, normalizeState, beginSoftWarnings, takeSoftWarnings } = require('./tracking-model.js');
const { ledgerPayload, entryManifest, overlayEntryFiles, loadState, entryShapes } = require('./tracking-state.js');
const { planViews, renderSnapshotDocument, renderViews, syncViews } = require('./tracking-views.js');
const { applyTransaction, chapterWorkDir, checkProject, draftTransaction, emit, emitWarning, isDir, joinFragments, requireProjectableFragments, padChapter, prepareDraftSnapshots, proposeTransaction, adoptPersonalFiles, applyPersonalFragments, proposePersonal, requireProjectablePersonalFragments, rebuildStaleDraft, warnSizes, withProjectWriteLock, writeViews } = require('./tracking-transaction.js');



// 派系與世界條目的段落白名單；契約在 tracking-faction / tracking-world schema，
// 這裡用手寫校驗（與 normalizeSnapshot 同風格），不載入 JSON Schema 檔。




const _SLEEP_ARR = new Int32Array(new SharedArrayBuffer(4));





function timelineDirName(tracking) {
  return pickIn(tracking, ['timeline', '时间线', '時間線']);
}


function findPreexistingTrackingEntries(tracking) {
  if (!isDir(tracking)) return [];
  return fs
    .readdirSync(tracking)
    .filter((name) => {
      if (RETIRED_ARCHIVE_DIRS.includes(name) || name === '.tracking-commit.lock' || name.endsWith('.lock')) {
        return false;
      }
      if (MANAGED_EMPTY_SUBDIRS.has(name)) {
        const full = path.join(tracking, name);
        if (isDir(full) && fs.readdirSync(full).length === 0) {
          return false;
        }
      }
      return true;
    })
    .sort();
}

function archiveRetiredTrackingPaths(tracking) {
  const preexisting = findPreexistingTrackingEntries(tracking);
  if (!preexisting.length) return [];
  const archive = path.join(tracking, RETIRED_ARCHIVE_DIR);
  for (const relative of preexisting) {
    requireCondition(
      !exists(path.join(archive, relative)),
      `tracking/${RETIRED_ARCHIVE_DIR}/${relative} already exists; move it away before initializing`
    );
  }
  for (const relative of preexisting) {
    const target = path.join(archive, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(path.join(tracking, relative), target);
  }
  return preexisting;
}

function normalizeInitialDocument(document, warningsOut = null) {
  beginSoftWarnings();
  let stateDoc;
  let warnings;
  try {
    stateDoc = _normalizeInitialDocument(document);
  } finally {
    warnings = takeSoftWarnings();
  }
  if (warningsOut) warningsOut.push(...warnings);
  return normalizeState(stateDoc);
}

function buildInitTemplate(project = null) {
  let bookTitle = '请填书名';
  if (project) {
    try {
      const profile = trackingLayout(project).path('premise');
      if (exists(profile)) {
        const raw = fs.readFileSync(profile, 'utf8');
        const match = /^[ \t]*[-*+]?[ \t]*\**书名\**[ \t]*[：:][ \t]*(.+)$/m.exec(raw);
        if (match && !match[1].includes('{') && !match[1].includes('｛')) {
          const cleaned = match[1].replace(/[（(][^）)]*[）)]/g, '').trim().replace(/^《+|》+$/g, '');
          if (cleaned) bookTitle = cleaned;
        }
      }
    } catch {
      // ignore unreadable profile and fall back to directory name
    }
    if (bookTitle === '请填书名') {
      const base = path.basename(path.resolve(String(project)));
      if (base && base !== '.' && base !== '..') bookTitle = base;
    }
  }
  return {
    schema_version: INPUT_SCHEMA_VERSION,
    book_title: bookTitle,
    last_chapter: 0,
    context: {
      position: {
        volume: '第一卷',
        volume_start_chapter: 1,
        story_time: '开篇时间',
        scene: '开篇场景',
      },
      long_term_constraints: [],
      active_character_names: [],
      continuity_risks: [],
      recent_chapters: [],
      next_chapter_commitments: [],
    },
    character_snapshots: {},
    foreshadow: [],
    timeline_events: [],
  };
}

function collectInitSchemaIssues(root) {
  const issues = [];
  const allowedRoot = new Set([
    'schema_version', 'book_title', 'last_chapter', 'context', 'character_snapshots', 'foreshadow', 'timeline_events',
  ]);
  const unknownRoot = Object.keys(root).filter((k) => !allowedRoot.has(k)).sort();
  if (unknownRoot.length) {
    issues.push(`init input contains unsupported fields: ${unknownRoot.join(', ')}（只收 ${[...allowedRoot].sort().join(', ')}）`);
  }
  if (!Object.prototype.hasOwnProperty.call(root, 'schema_version') || root.schema_version === undefined) {
    issues.push(`missing required field schema_version (expected ${INPUT_SCHEMA_VERSION})`);
  } else if (root.schema_version !== INPUT_SCHEMA_VERSION) {
    issues.push(`init input schema_version is unsupported (expected schema_version=${INPUT_SCHEMA_VERSION})`);
  }
  if (!Object.prototype.hasOwnProperty.call(root, 'book_title') || root.book_title === undefined) {
    issues.push('missing required field book_title');
  } else if (typeof root.book_title !== 'string' || !root.book_title.trim()) {
    issues.push('book_title must be a non-empty string');
  }
  if (!Object.prototype.hasOwnProperty.call(root, 'last_chapter') || root.last_chapter === undefined) {
    issues.push('missing required field last_chapter (expected integer >= 0)');
  } else if (!Number.isInteger(root.last_chapter)) {
    issues.push('last_chapter must be an integer');
  } else if (root.last_chapter < 0) {
    issues.push('last_chapter must be >= 0');
  }
  if (!Object.prototype.hasOwnProperty.call(root, 'context') || root.context === undefined) {
    issues.push('missing required field context');
  } else if (!isPlainObject(root.context)) {
    issues.push('context must be a JSON object');
  } else {
    const allowedContext = new Set([
      'position', 'long_term_constraints', 'active_character_names', 'continuity_risks',
      'recent_chapters', 'next_chapter_commitments',
    ]);
    const unknownContext = Object.keys(root.context).filter((k) => !allowedContext.has(k)).sort();
    if (unknownContext.length) {
      issues.push(`context contains unsupported fields: ${unknownContext.join(', ')}（只收 ${[...allowedContext].sort().join(', ')}）`);
    }
    if (!Object.prototype.hasOwnProperty.call(root.context, 'position') || root.context.position === undefined) {
      issues.push('missing required field context.position');
    } else if (!isPlainObject(root.context.position)) {
      issues.push('context.position must be a JSON object');
    } else {
      const pos = root.context.position;
      const allowedPos = new Set(['volume', 'volume_start_chapter', 'story_time', 'scene']);
      const unknownPos = Object.keys(pos).filter((k) => !allowedPos.has(k)).sort();
      if (unknownPos.length) {
        issues.push(`context.position contains unsupported fields: ${unknownPos.join(', ')}（只收 ${[...allowedPos].sort().join(', ')}）`);
      }
      if (!Object.prototype.hasOwnProperty.call(pos, 'volume') || pos.volume === undefined) {
        issues.push('missing required field context.position.volume');
      } else if (typeof pos.volume !== 'string' || !pos.volume.trim()) {
        issues.push('context.position.volume must be a non-empty string');
      }
      if (!Object.prototype.hasOwnProperty.call(pos, 'volume_start_chapter') || pos.volume_start_chapter === undefined) {
        issues.push('missing required field context.position.volume_start_chapter (expected integer >= 1)');
      } else if (!Number.isInteger(pos.volume_start_chapter) || pos.volume_start_chapter < 1) {
        issues.push('context.position.volume_start_chapter must be an integer >= 1');
      }
      const timeMissing = !Object.prototype.hasOwnProperty.call(pos, 'story_time') || pos.story_time === undefined;
      const sceneMissing = !Object.prototype.hasOwnProperty.call(pos, 'scene') || pos.scene === undefined;
      if (timeMissing) {
        issues.push('missing required field context.position.story_time');
      } else if (typeof pos.story_time !== 'string' || !pos.story_time.trim()) {
        issues.push('context.position.story_time must be a non-empty string');
      }
      if (sceneMissing) {
        issues.push('missing required field context.position.scene');
      } else if (typeof pos.scene !== 'string' || !pos.scene.trim()) {
        issues.push('context.position.scene must be a non-empty string');
      }
    }
  }
  return issues;
}

function _normalizeInitialDocument(document) {
  const root = asMapping(document, 'init input');
  const schemaIssues = collectInitSchemaIssues(root);
  if (schemaIssues.length) {
    throw new TrackingError(`${schemaIssues.join('；')}（可用 init-draft 或 init --init-example 查看最小合法初始化模板）`);
  }
  const lastChapter = asInt(root.last_chapter, 'last_chapter');
  const bookTitle = cleanText(root.book_title, 'book_title', { maxBytes: 240 });
  const context = validateContextInput(root.context, { includeInitialFields: true });
  const snapshots = normalizeSnapshots(root.character_snapshots ?? {});
  const foreshadow = {};
  const rawForeshadow = asList(root.foreshadow ?? [], 'foreshadow');
  for (let index = 0; index < rawForeshadow.length; index += 1) {
    const row = normalizeForeshadowChange(rawForeshadow[index], `foreshadow[${index}]`, {
      allowDelete: false,
      throughChapter: lastChapter,
    });
    requireCondition(!Object.prototype.hasOwnProperty.call(foreshadow, row.id), `duplicate foreshadow ID ${row.id}`);
    delete row.action;
    row.updated_at_chapter = Math.max(1, lastChapter);
    foreshadow[row.id] = row;
  }
  const timeline = {};
  const rawTimeline = asList(root.timeline_events ?? [], 'timeline_events');
  for (let index = 0; index < rawTimeline.length; index += 1) {
    const event = normalizeTimelineChange(rawTimeline[index], `timeline_events[${index}]`, {
      allowDelete: false,
      throughChapter: lastChapter,
    });
    requireCondition(!Object.prototype.hasOwnProperty.call(timeline, event.id), `duplicate timeline event ID ${event.id}`);
    delete event.action;
    event.first_recorded_at_chapter = Math.max(1, lastChapter);
    event.updated_at_chapter = Math.max(1, lastChapter);
    timeline[event.id] = event;
  }
  return {
    schema_version: TRACKING_SCHEMA_VERSION,
    book_title: bookTitle,
    last_committed_chapter: lastChapter,
    imported_through_chapter: lastChapter,
    state_revision: 0,
    context,
    characters: snapshots,
    foreshadow,
    timeline,
    wordcount_records: {},
  };
}


function initializeLocked(project, document, { warningsOut = null } = {}) {
  const tracking = trackingRoot(project);
  requireCondition(!exists(statePath(project)), 'tracking state already exists; init never overwrites project state');
  const softWarnings = [];
  const state = normalizeInitialDocument(document, softWarnings);
  // checkpoint 代表此刻冻结的觸發尾端；init 還沒有日誌，就是 0/0。
  state.trigger_position = triggerLog.tailOf(project);
  const views = renderViews(state);
  const statePayload = ledgerPayload(state, entryManifest(views));
  const archived = archiveRetiredTrackingPaths(tracking);
  for (const sub of ['records', 'characters', 'factions', 'world', 'religions', 'timeline']) {
    fs.mkdirSync(path.join(tracking, sub), { recursive: true });
  }
  writeViews(tracking, views);
  _hooks.atomicWriteText(statePath(project), statePayload);
  for (const msg of softWarnings) emitWarning(msg, warningsOut);
  warnSizes(views, null, warningsOut);
  if (archived.length) {
    emit(
      `NOTE: 旧追踪结构已原样移入 tracking/${RETIRED_ARCHIVE_DIR}/：${archived.join(', ')}；` +
        '当前状态以本次 init 输入为准，旧文件不参与解析。',
      { error: true }
    );
  }
  return state;
}

function initialize(project, document, options = {}) {
  return withProjectWriteLock(project, () => initializeLocked(project, document, options));
}

function parseCliArgs(argv) {
  if (!argv.length || argv[0] === '-h' || argv[0] === '--help') {
    return { help: argv.length > 0, error: argv.length === 0 ? 'command is required' : null };
  }
  if (argv[0] === '--init-example') {
    return { command: 'init-draft', project: null, input: null, chapter: null, out: null, force: false, strict: false, allowGap: false, initExample: true };
  }
  const command = argv[0];
  if (!['init', 'init-draft', 'propose', 'apply', 'check', 'draft', 'sync-views', 'personal'].includes(command)) {
    return { error: `invalid command: ${command}` };
  }
  let sub = null;
  let firstFlag = 1;
  if (command === 'personal') {
    sub = argv[1];
    if (!['propose', 'apply', 'adopt'].includes(sub)) {
      return { error: `personal 需要 propose／apply／adopt 子命令，收到：${String(sub)}` };
    }
    firstFlag = 2;
  }
  const args = {
    command,
    sub,
    project: null,
    input: null,
    chapter: null,
    out: null,
    transactionId: null,
    json: false,
    force: false,
    strict: false,
    allowGap: false,
    apply: false,
    initExample: false,
  };
  for (let i = firstFlag; i < argv.length; i += 1) {
    const token = argv[i];
    const readVal = (flag) => {
      if (token.includes('=')) return token.slice(token.indexOf('=') + 1);
      if (i + 1 >= argv.length) throw new Error(`${flag} requires a value`);
      return argv[++i];
    };
    try {
      if (token === '-h' || token === '--help') {
        return { help: true, command, error: null };
      } else if (command === 'init' && token === '--init-example') {
        args.initExample = true;
      } else if (token === '--project' || token.startsWith('--project=')) {
        args.project = readVal('--project');
      } else if (
        (command === 'init' || command === 'propose' || command === 'apply'
          || (command === 'personal' && (sub === 'propose' || sub === 'apply')))
        && (token === '--input' || token.startsWith('--input='))
      ) {
        args.input = readVal('--input');
      } else if (
        (command === 'propose' || (command === 'personal' && sub === 'propose'))
        && (token === '--transaction-id' || token.startsWith('--transaction-id='))
      ) {
        args.transactionId = readVal('--transaction-id');
      } else if (command === 'draft' && (token === '--chapter' || token.startsWith('--chapter='))) {
        const raw = readVal('--chapter');
        if (!/^-?\d+$/.test(raw)) return { error: `invalid --chapter: ${raw}` };
        args.chapter = Number(raw);
      } else if ((command === 'draft' || command === 'init-draft') && (token === '--out' || token.startsWith('--out='))) {
        args.out = readVal('--out');
      } else if (command === 'draft' && token === '--force') {
        args.force = true;
      } else if (command === 'init' && token === '--force') {
        return { error: '--force is only supported by draft; init never overwrites existing tracking state' };
      } else if (command === 'check' && token === '--strict') {
        args.strict = true;
      } else if (command === 'sync-views' && token === '--apply') {
        args.apply = true;
      } else if ((command === 'draft' || command === 'propose') && token === '--allow-gap') {
        args.allowGap = true;
      } else if (command === 'propose' && token === '--json') {
        args.json = true;
      } else {
        return { error: `unrecognized argument: ${token}` };
      }
    } catch (err) {
      return { error: err.message };
    }
  }
  if (command === 'init-draft' || (command === 'init' && args.initExample)) {
    return args;
  }
  if (!args.project) return { error: 'missing required --project' };
  if ((command === 'init' || command === 'propose' || command === 'apply'
    || (command === 'personal' && (sub === 'propose' || sub === 'apply'))) && !args.input) {
    return { error: 'missing required --input' };
  }
  if (command === 'draft' && args.chapter === null) {
    return { error: 'missing required --chapter' };
  }
  return args;
}

function main(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  if (args.help) {
    process.stdout.write(
      'usage: node tracking_commit.js <command> --project DIR [options]\n' +
        '  init   --project DIR --input FILE | --init-example\n' +
        '  init-draft [--project DIR] [--out FILE]\n' +
        '  propose --project DIR --input FILE [--transaction-id ID] [--allow-gap] [--json]\n' +
        '  apply  --project DIR --input FRAGMENTS.json|CHAPTER_PROPOSAL.json\n' +
        '  draft  --project DIR --chapter N [--out FILE] [--force] [--allow-gap]\n' +
        '  check  --project DIR [--strict]\n' +
        '  sync-views --project DIR [--apply]\n' +
        '  personal propose --project DIR --input STATES.json [--transaction-id ID]\n' +
        '  personal apply   --project DIR --input FRAGMENTS.json\n' +
        '  personal adopt   --project DIR\n' +
        'propose：把一筆交易變成每個實體一筆 Review 候選（.story/reviews/tracking-<part>/<x-tag>.json）。' +
        '它不寫 tracking 的任何檔案，也不動主帳；transaction id 未給時是 <chapter>-r<state_revision>，重複提會被拒。' +
        '輸出的 header 是交易的共用封套，不進 Review，要留給 apply。\n' +
        'personal：角色個人狀態（tracking/personal/<x-tag>.json）。propose 把它們變成該角色帳本的候選，' +
        'apply 只投影 Review 看過且未被否決的片段，adopt 把既有檔案登記進 checkpoint manifest（一次性遷移）。' +
        '章交易的 personal_snapshots 走同一條路：每份角色狀態是一筆 tracking-personal 候選，' +
        'apply 時與本章同一個 checkpoint 寫入 tracking/personal 與其 manifest 條目。' +
        'CK3 語意由 story-sim 在 propose 前驗證。\n'
    );
    return 0;
  }
  if (args.error) {
    emit(`ERROR: ${args.error}`, { error: true });
    return 2;
  }
  if (args.command === 'init-draft' || (args.command === 'init' && args.initExample)) {
    let resolvedProject = null;
    if (args.project) {
      try {
        resolvedProject = wordcountCore.resolveBookDir(args.project);
      } catch {
        resolvedProject = path.resolve(String(args.project));
      }
    }
    const template = buildInitTemplate(resolvedProject);
    if (args.out) {
      atomicWriteText(args.out, `${JSON.stringify(template, null, 2)}\n`);
      emit(JSON.stringify({ draft: args.out, template }));
    } else {
      process.stdout.write(`${JSON.stringify(template, null, 2)}\n`);
    }
    return 0;
  }
  let result;
  const warnings = [];
  const driftWarnings = [];
  try {
    let project;
    try {
      project = wordcountCore.resolveBookDir(args.project);
    } catch (err) {
      if (err instanceof wordcountCore.WordcountError) throw new TrackingError(err.message);
      throw err;
    }
    if (args.command === 'draft') {
      const state = loadState(project);
      let { document, extra } = draftTransaction(project, args.chapter, { state, allowGap: args.allowGap });
      const allCharacters = state.characters;
      const previousPosition = document.mode === 'append' ? extra : {};
      const prefillNotes = document.mode === 'revision' ? extra.notes || [] : [];
      const recordPrefilled = document.mode === 'revision' ? Boolean(extra.prefilled) : false;
      const out = args.out || path.join(chapterWorkDir(project, args.chapter), 'tracking.json');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      let refreshed = '';
      if (exists(out) && !args.force) {
        const existing = readJson(out);
        requireCondition(
          isPlainObject(existing) && existing.chapter === document.chapter && existing.mode === document.mode,
          `${out} already holds a draft for a different chapter or mode; pass --force to replace it`
        );
        if (existing.expected_state_revision === document.expected_state_revision) {
          document = existing;
          refreshed = '已有草稿且修订号未变，原样保留（如需覆盖重建请加 --force）';
          emit(`NOTE: ${out} 已存在且修订号未变，原样保留；如需覆盖重建请加 --force`, { error: true });
        } else {
          refreshed = rebuildStaleDraft(
            document,
            existing,
            Object.keys(previousPosition).length > 0,
            Object.keys(allCharacters)
          );
        }
      }
      atomicWriteText(out, `${JSON.stringify(document, null, 1)}\n`);
      const rawActive = isPlainObject(document.context) ? document.context.active_character_names : [];
      const activeNames = Array.isArray(rawActive) ? rawActive.filter((n) => typeof n === 'string') : [];
      const { inline: snapshots, snapshotFiles, omitted: omittedSnapshots } = prepareDraftSnapshots(
        project,
        args.chapter,
        allCharacters,
        activeNames
      );
      let fill;
      if (document.mode === 'revision' && !recordPrefilled) {
        fill =
          `这是修订，但本章逐章记录缺失或读不了（tracking/records/ch-${padChapter(args.chapter)}.md），delta 没有预填：` +
          '按修订后正文把本章完整记录整份写上（结果、承诺、角色变化、伏笔、时间线、约束），没写的项不会进记录。' +
          '角色快照、伏笔、时间线写截至最新已写章的当前值（已有核心角色的当前快照见 snapshot_files）；已兑现的长期约束/连贯性风险可从 context 删掉并把原文放进 delta.retired_context_items（角色退役仍仅限 append）。' +
          '正文改过就用 story-long-write 的 storyctl.js chapter commit 提交（重新计数并清理本章工作目录）。' +
          '不要从脚本源码或 state 文件里另找格式。';
      } else if (document.mode === 'revision') {
        fill =
          '这是修订：delta 是修订后本章的完整记录，已按本章现有逐章记录预填（伏笔与时间线取当前值，' +
          '记录里的核心角色快照已放进 character_snapshots，其他核心角色当前快照见 snapshot_files）。对照修订后正文逐项改：仍成立的原样保留，' +
          '被推翻的删掉或改写，新增的补上；不要清空后只写改动，没写的项会从本章记录里消失。' +
          '角色快照、伏笔、时间线改成截至最新已写章的当前值；已兑现的长期约束/连贯性风险可从 context 删掉并把原文放进 delta.retired_context_items（角色退役仍仅限 append）。' +
          '正文改过就用 story-long-write 的 storyctl.js chapter commit 提交（重新计数并清理本章工作目录）。' +
          '不要从脚本源码或 state 文件里另找格式。';
        if (prefillNotes.length) {
          fill += `没能预填：${prefillNotes.join('；')}。`;
        }
      } else {
        fill =
          '只填 delta 里本章的变化；context 其余字段已是当前值，要撤下的长期约束或连贯性风险从 context 删掉并把原文放进 ' +
          'delta.retired_context_items；本章有变化的核心角色从 current_snapshots（未内联的大快照或久别回归角色读 snapshot_files 对应 JSON）' +
          '取当前快照整份改好放进 character_snapshots，并在 character_changes 写一句变化。' +
          '多角色高潮章若逐章记录接近或超 2048 字节，先压已退场配角与已结算伏笔，保留在场核心变化。' +
          '每类条目照 shapes 的形状写，不要从脚本源码或 state 文件里另找格式。';
      }
      if (omittedSnapshots.length) {
        fill =
          `在场角色（${omittedSnapshots.join('、')}）快照较大未内联到 stdout，本章若有变化先读取 snapshot_files 对应 JSON 在其基础上修改，勿凭空重写以免丢失既有条目。` +
          fill;
      }
      const blank = !(document.context.position.story_time || document.context.position.scene);
      if (Object.keys(previousPosition).length > 0 && blank) {
        fill =
          'context.position 的 story_time 与 scene 留空，填本章结束时的故事时间与场景（上一章结束时见 ' +
          'previous_position；换卷时连同 volume 与 volume_start_chapter 一起改）。' +
          fill;
      }
      const payload = {
        draft: out,
        mode: document.mode,
        expected_state_revision: document.expected_state_revision,
        fill: `${refreshed ? `${refreshed}；要从头生成加 --force。` : ''}${fill}`,
        limits_chars: DRAFT_LIMITS,
        shapes: entryShapes(args.chapter),
        current_snapshots: snapshots,
        snapshot_files: snapshotFiles,
      };
      if (omittedSnapshots.length) {
        payload.omitted_active_snapshots = omittedSnapshots;
      }
      if (Object.keys(previousPosition).length > 0) {
        payload.previous_position = previousPosition;
      }
      emit(JSON.stringify(payload));
      return 0;
    }
    if (args.command === 'init') {
      result = initialize(project, readJson(args.input), { warningsOut: warnings });
    } else if (args.command === 'sync-views') {
      emit(JSON.stringify(syncViews(project, { apply: args.apply })));
      return 0;
    } else if (args.command === 'propose') {
      result = proposeTransaction(project, readJson(args.input), {
        transactionId: args.transactionId,
        allowGap: args.allowGap,
        warningsOut: warnings,
      });
    } else if (args.command === 'apply') {
      // The fragments must be backed by accepted decisions; joining them rebuilds
      // the transaction and the prepared path skips a second normalization.
      // A chapter proposal record (the object storyctl writes) carries the
      // state_revision it was built on, so applying it checks that revision
      // inside the write lock; a bare fragment array has no such guard.
      const input = readJson(args.input);
      const fragments = Array.isArray(input)
        ? input
        : input !== null && typeof input === 'object' && Array.isArray(input.fragments)
          ? input.fragments
          : null;
      requireCondition(fragments !== null, 'apply 的輸入必須是片段陣列，或帶 fragments 與 state_revision 的章節提案記錄');
      const expectedStateRevision = Array.isArray(input) || !Number.isInteger(input.state_revision)
        ? null
        : input.state_revision;
      requireProjectableFragments(project, fragments);
      result = applyTransaction(project, joinFragments(fragments), {
        prepared: true,
        expectedStateRevision,
        warningsOut: warnings,
      });
    } else if (args.command === 'personal') {
      if (args.sub === 'propose') {
        const proposed = proposePersonal(project, readJson(args.input), { transactionId: args.transactionId });
        emit(JSON.stringify({ ...proposed, warnings }));
        return 0;
      }
      if (args.sub === 'apply') {
        const input = readJson(args.input);
        const fragments = Array.isArray(input)
          ? input
          : input !== null && typeof input === 'object' && Array.isArray(input.fragments)
            ? input.fragments
            : null;
        requireCondition(fragments !== null, 'personal apply 的輸入必須是片段陣列，或帶 fragments 的 propose 輸出');
        requireProjectablePersonalFragments(project, fragments);
        emit(JSON.stringify({ ...applyPersonalFragments(project, fragments), warnings }));
        return 0;
      }
      emit(JSON.stringify({ ...adoptPersonalFiles(project), warnings }));
      return 0;
    } else {
      result = checkProject(project, {
        strict: args.strict,
        warningsOut: warnings,
        driftWarningsOut: driftWarnings,
      });
    }
  } catch (err) {
    if (err instanceof TrackingError || (err && typeof err.code === 'string')) {
      emit(`ERROR: ${err.message}`, { error: true });
      return 2;
    }
    throw err;
  }
  if (args.command === 'propose') {
    if (args.json) {
      emit(JSON.stringify({ ...result, warnings }));
      return 0;
    }
    emit(`proposed ${result.transaction_id}（第${result.chapter}章，state_revision=${result.state_revision}）`);
    for (const row of result.proposed) {
      emit(`  candidate ${row.file} ← ${row.candidate_id}（subject ${row.subject}）`);
    }
    // Header 不進 Review：它是交易的共用封套，由這個輸出交回呼叫端。
    emit(`  header（apply 要用，本指令不寫任何檔）：${JSON.stringify(result.header)}`);
    emit('  下一步：用 --json 取得 header 與 fragments，存成 FRAGMENTS.json（可先否決片段），再用 apply 提交主帳。');
    return 0;
  }
  const output = {
    last_committed_chapter: result.last_committed_chapter,
    state_revision: result.state_revision,
    warnings,
  };
  if (args.command === 'check') {
    output.drift_warnings = driftWarnings;
  }
  emit(JSON.stringify(output));
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = {
  FORESHADOW_STATUSES,
  FORESHADOW_IMPORTANCE,
  REVEAL_STATUSES,
 
  TrackingError,
  _hooks,
  loadState,
  initialize,
  applyTransaction,
  requireProjectableFragments,
  proposePersonal,
  requireProjectablePersonalFragments,
  applyPersonalFragments,
  adoptPersonalFiles,
  checkProject,
  draftTransaction,
  entryManifest,
  ledgerPayload,
  main,
  overlayEntryFiles,
  planViews,
  renderSnapshotDocument,
  renderViews,
  syncViews,
};
