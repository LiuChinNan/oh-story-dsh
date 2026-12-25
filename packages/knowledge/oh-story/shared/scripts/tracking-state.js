'use strict';

/**
 * Tracking state: the main ledger, its entry-file overlay, the manifest that
 * names committed entries, and the read path that rebuilds one state.
 */

const fs = require('node:fs');
const path = require('node:path');

const { requireCondition, readJson, jsonPayload, md5Hex, exists, trackingLayout, trackingRoot, charactersDir, statePath } = require('./tracking-io.js');
const { asMapping, normalizeState } = require('./tracking-model.js');
const { FORESHADOW_STATUSES, FORESHADOW_IMPORTANCE, REVEAL_STATUSES, SNAPSHOT_TEXT_FIELDS, SNAPSHOT_LIST_FIELDS, PROMISE_STATUS_BACK, TrackingError } = require('./tracking-commit-utils.js');


/**
 * The ledger keeps position and bookkeeping; living state lives in the
 * per-entry files written by writeViews. Omitting the content keys here is
 * what makes those files authoritative. `manifest` names the exact entry
 * files this checkpoint committed, with their digests.
 */
function ledgerPayload(state, manifest) {
  const { characters, foreshadow, timeline, factions, world, religions, personal, ...rest } = state;
  if (manifest !== undefined) rest.manifest = manifest;
  return jsonPayload(rest);
}


const PERSONAL_PREFIX = 'personal/';

/**
 * The manifest rows naming person-state entry files. Person state is not
 * rendered from the ledger — it is committed only by `personal apply` and
 * adopted by `personal adopt` — so every writer that rebuilds the manifest
 * from views must carry these rows unchanged.
 */
function personalManifestRows(manifest) {
  if (!Array.isArray(manifest)) return [];
  return manifest.filter((row) => row !== null && typeof row === 'object'
    && typeof row.path === 'string' && row.path.startsWith(PERSONAL_PREFIX));
}


/**
 * The entry files a checkpoint commits: one row per living-state JSON view,
 * with the digest of the exact bytes on disk.
 */
function entryManifest(views) {
  const rows = [];
  for (const relative of Object.keys(views).sort()) {
    if (!/^(?:characters|foreshadow|timeline|factions|world|religions)\/[^/]+\.json$/.test(relative)) continue;
    const document = JSON.parse(views[relative]);
    rows.push({
      path: relative,
      kind: String(document.kind),
      id: String(document.id),
      md5: md5Hex(views[relative]),
    });
  }
  return rows;
}


function entryNames(dir) {
  if (!exists(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
}


/**
 * The fact catalog: statement plus reader state per fact id. tracking-fact
 * owns both; a timeline row only projects them. Facts are not part of the
 * checkpoint manifest, so a broken file is skipped rather than failing the
 * whole book.
 */
function loadFactCatalog(tracking) {
  const catalog = new Map();
  for (const name of entryNames(path.join(tracking, 'facts'))) {
    let document;
    try {
      document = JSON.parse(fs.readFileSync(path.join(tracking, 'facts', name), 'utf8'));
    } catch {
      continue;
    }
    const sections = document?.sections ?? {};
    const factId = typeof sections.fact_id === 'string' && sections.fact_id !== ''
      ? sections.fact_id
      : document?.id;
    if (typeof factId !== 'string' || factId === '') continue;
    catalog.set(factId, {
      statement: typeof sections.statement === 'string' ? sections.statement.trim() : '',
      truth: typeof sections.truth === 'string' ? sections.truth : 'unknown',
      subject_id: typeof sections.subject_id === 'string' ? sections.subject_id : null,
      secret: sections.secret === true,
      reader: sections.reader ?? null,
    });
  }
  return catalog;
}


/**
 * Belief edges on disk: the typed cognitive layer. Facts and edges are not
 * part of the checkpoint manifest, so a broken file is skipped rather than
 * failing the whole book.
 */
function loadBeliefs(tracking) {
  const beliefs = [];
  for (const name of entryNames(path.join(tracking, 'knowledge'))) {
    let document;
    try {
      document = JSON.parse(fs.readFileSync(path.join(tracking, 'knowledge', name), 'utf8'));
    } catch {
      continue;
    }
    const sections = document?.sections ?? {};
    if (typeof sections.fact_id !== 'string' || sections.fact_id === '') continue;
    beliefs.push({
      id: typeof document?.id === 'string' && document.id !== '' ? document.id : name.replace(/\.json$/, ''),
      holder_id: typeof sections.holder_id === 'string' ? sections.holder_id : null,
      fact_id: sections.fact_id,
      belief_state: typeof sections.belief_state === 'string' ? sections.belief_state : null,
      learned_from: typeof sections.learned_from === 'string' ? sections.learned_from : null,
      learned_at_chapter: Number.isInteger(sections.learned_at?.chapter) ? sections.learned_at.chapter : null,
      confidence: Number.isInteger(sections.confidence) ? sections.confidence : null,
    });
  }
  return beliefs;
}


/** Strip the kind prefix from a logical reference such as fact:E001. */
function refId(value) {
  const text = String(value ?? '');
  const at = text.indexOf(':');
  return at === -1 ? text : text.slice(at + 1);
}


/**
 * One reader summary per event for the author views. The per-fact state stays
 * in tracking-fact; this only answers "what does the reader know about the
 * facts this event touched".
 */
function summarizeReveals(reveals) {
  const scoped = reveals.filter((item) => item.audience === 'reader');
  const pool = scoped.length > 0 ? scoped : reveals;
  const known = pool.filter((item) => Number.isInteger(item.reveal_chapter));
  const revealed = known.filter((item) => item.reveal_state === 'revealed');
  if (revealed.length > 0) {
    return { status: '已揭示', chapter: Math.max(...revealed.map((item) => item.reveal_chapter)) };
  }
  const partial = known.filter((item) => item.reveal_state === 'partial');
  if (partial.length > 0) {
    return { status: '部分揭示', chapter: Math.min(...partial.map((item) => item.reveal_chapter)) };
  }
  return { status: '未揭示', chapter: null };
}


/**
 * The reader-facing sentence for one event. It is never stored by hand: a
 * revealed fact projects its statement, a hidden one projects the author's
 * reader_note (or the objective fact when no note exists). The reader-known
 * view filters on reveal state, so a hidden fact is not shown as known.
 */
function projectReaderBelief({ reveals, factCatalog, objectiveFact, readerNote }) {
  const summary = summarizeReveals(reveals);
  if (summary.status === '已揭示') {
    for (const reveal of reveals) {
      const statement = factCatalog.get(reveal.fact_id)?.statement;
      if (statement) return statement;
    }
  }
  return readerNote || objectiveFact || '';
}


/**
 * Trusted entry file, or null. With a manifest digest the exact bytes must
 * match; without one, only the commit writer's origin marker is trusted.
 */
function readTrustedEntry(dir, name, expectedMd5) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(dir, name));
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw new TrackingError(`unable to read entry ${name}: ${error.message}`);
  }
  if (expectedMd5 !== undefined && md5Hex(raw) !== expectedMd5) return null;
  let entry;
  try {
    entry = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch (error) {
    throw new TrackingError(`entry ${name} is not valid JSON: ${error.message}`);
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  if (expectedMd5 === undefined && entry.origin !== 'tracking-commit') return null;
  if (typeof entry.sections !== 'object' || entry.sections === null) {
    throw new TrackingError(`entry ${name} must carry a sections object`);
  }
  return entry;
}


/**
 * A person-state file (story-sim Character.State) is the state itself, not a
 * sections envelope: its identity is the x-tag it is named by. It is trusted
 * only through the checkpoint manifest — no manifest row, or a digest that
 * does not match, means not trusted. `personal apply` and `personal adopt`
 * are the only writers that register these rows.
 */
function readTrustedPersonal(dir, name, expectedMd5) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(dir, name));
  } catch (error) {
    if (error && error.code === 'ENOENT') return null;
    throw new TrackingError(`unable to read person state ${name}: ${error.message}`);
  }
  if (expectedMd5 === undefined || md5Hex(raw) !== expectedMd5) return null;
  let document;
  try {
    document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch (error) {
    throw new TrackingError(`person state ${name} is not valid JSON: ${error.message}`);
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new TrackingError(`person state ${name} 必須是 JSON 物件`);
  }
  if (document.kind !== undefined && document.kind !== 'tracking-personal') {
    throw new TrackingError(`person state ${name} 的 kind 不是 tracking-personal：${String(document.kind)}`);
  }
  const stem = path.basename(name, '.json');
  if (typeof document.character_id !== 'string' || document.character_id === '') {
    throw new TrackingError(`person state ${name} 缺少 character_id`);
  }
  if (document.character_id !== stem) {
    throw new TrackingError(`person state ${name} 的 character_id 與檔名不一致：${document.character_id}`);
  }
  return document;
}


/**
 * Trusted entry files win over the ledger. A checkpoint manifest names the
 * exact files and digests it committed; without one, only files carrying
 * origin "tracking-commit" are trusted and legacy migration output is not.
 */
function overlayEntryFiles(project, document, { allowLegacy = false } = {}) {
  const tracking = trackingRoot(project);
  const manifest = Array.isArray(document.manifest)
    ? new Map(document.manifest
      .filter((item) => item && typeof item.path === 'string')
      .map((item) => [item.path, item.md5]))
    : null;
  if (manifest === null && !allowLegacy) {
    throw new TrackingError(
      'tracking checkpoint has no manifest; run `tracking_commit.js sync-views --apply` to migrate the legacy ledger'
    );
  }
  const trusted = (dir, name, relative) => {
    if (manifest !== null && !manifest.has(relative)) return null;
    return readTrustedEntry(dir, name, manifest === null ? undefined : manifest.get(relative));
  };

  const characterDir = charactersDir(tracking);
  const characters = asMapping(document.characters ?? {}, 'tracking state.characters');
  for (const name of entryNames(characterDir)) {
    const entry = trusted(characterDir, name, 'characters/' + name);
    if (entry === null) continue;
    const sections = { ...entry.sections };
    delete sections.header;
    const stem = path.basename(name, '.json');
    if (typeof entry.id !== 'string' || entry.id === '') {
      throw new TrackingError(`characters entry ${name} 缺少 id`);
    }
    if (entry.id !== stem) {
      throw new TrackingError(`characters entry ${name} 的 id 與檔名不一致：${entry.id}`);
    }
    characters[entry.id] = sections;
  }
  document.characters = characters;

  const promiseDir = path.join(tracking, 'foreshadow');
  const foreshadow = asMapping(document.foreshadow ?? {}, 'tracking state.foreshadow');
  for (const name of entryNames(promiseDir)) {
    const entry = trusted(promiseDir, name, 'foreshadow/' + name);
    if (entry === null) continue;
    const sections = entry.sections;
    const stem = path.basename(name, '.json');
    const identifier = typeof entry.slug === 'string' && entry.slug !== '' ? entry.slug : stem;
    if (typeof entry.slug === 'string' && entry.slug !== '' && entry.id !== stem) {
      throw new TrackingError(`foreshadow entry ${name} 的 id 與檔名不一致：${String(entry.id)}`);
    }
    foreshadow[identifier] = {
      id: identifier,
      summary: sections.summary,
      opened_at_chapter: sections.opened_at?.chapter,
      planned_at_chapter: sections.due?.chapter ?? null,
      status: sections.ledger_status ?? PROMISE_STATUS_BACK[sections.status] ?? '已埋',
      importance: sections.importance ?? '中',
      updated_at_chapter: sections.updated_at?.chapter ?? sections.opened_at?.chapter,
    };
  }
  document.foreshadow = foreshadow;

  const timelineDir = path.join(tracking, 'timeline');
  const timeline = asMapping(document.timeline ?? {}, 'tracking state.timeline');
  const factCatalog = loadFactCatalog(tracking);
  const seenTimelineIds = new Set();
  for (const name of entryNames(timelineDir)) {
    const entry = trusted(timelineDir, name, 'timeline/' + name);
    if (entry === null) continue;
    if (entry.kind !== 'tracking-event') {
      throw new TrackingError(`timeline entry ${name} 的 kind 不是 tracking-event：${String(entry.kind)}`);
    }
    const sections = entry.sections;
    const stem = path.basename(name, '.json');
    const identifier = typeof entry.slug === 'string' && entry.slug !== '' ? entry.slug : stem;
    if (typeof entry.slug === 'string' && entry.slug !== '' && entry.id !== stem) {
      throw new TrackingError(`timeline entry ${name} 的 id 與檔名不一致：${String(entry.id)}`);
    }
    if (seenTimelineIds.has(identifier)) {
      throw new TrackingError(`timeline entry ${name} 的 slug 重複：${identifier}`);
    }
    seenTimelineIds.add(identifier);
    const reveals = (Array.isArray(sections.reveals) ? sections.reveals : []).map((item) => {
      const factId = refId(item.fact_id);
      const reader = factCatalog.get(factId)?.reader ?? null;
      return {
        fact_id: factId,
        ...(item.audience ? { audience: item.audience } : {}),
        ...(item.holder_id ? { holder_id: item.holder_id } : {}),
        ...(item.method ? { method: item.method } : {}),
        reveal_state: reader?.reveal_state ?? null,
        reveal_chapter: Number.isInteger(reader?.reveal_chapter) ? reader.reveal_chapter : null,
      };
    });
    const summary = summarizeReveals(reveals);
    const objectiveFact = sections.fact ?? '';
    const readerNote = sections.reader_note ?? '';
    timeline[identifier] = {
      id: identifier,
      story_time: sections.at?.story_time ?? '',
      objective_fact: objectiveFact,
      reader_note: readerNote,
      reader_belief: projectReaderBelief({ reveals, factCatalog, objectiveFact, readerNote }),
      reveals,
      reveal_status: summary.status,
      reveal_chapter: summary.chapter,
      characters: (sections.participants ?? []).map((ref) => String(ref).slice(String(ref).indexOf(':') + 1)),
      first_recorded_at_chapter: sections.at?.chapter,
      updated_at_chapter: sections.updated_at?.chapter ?? sections.at?.chapter,
    };
  }
  document.timeline = timeline;

  // 派系與世界的活狀態條目：受信任條目的 sections（去掉 header）整體取代該 id 的列。
  const overlaySubjectDir = (dir, prefix, target, label) => {
    for (const name of entryNames(dir)) {
      const entry = trusted(dir, name, `${prefix}/${name}`);
      if (entry === null) continue;
      const sections = { ...entry.sections };
      delete sections.header;
      const stem = path.basename(name, '.json');
      if (typeof entry.id !== 'string' || entry.id === '') {
        throw new TrackingError(`${prefix} entry ${name} 缺少 id`);
      }
      if (entry.id !== stem) {
        throw new TrackingError(`${prefix} entry ${name} 的 id 與檔名不一致：${entry.id}`);
      }
      target[entry.id] = sections;
    }
    document[label] = target;
  };
  const factionDir = trackingLayout(project).dir('tracking.factions');
  overlaySubjectDir(factionDir, 'factions', asMapping(document.factions ?? {}, 'tracking state.factions'), 'factions');
  const worldDir = trackingLayout(project).dir('tracking.world');
  overlaySubjectDir(worldDir, 'world', asMapping(document.world ?? {}, 'tracking state.world'), 'world');
  const religionsDir = trackingLayout(project).dir('tracking.religions');
  overlaySubjectDir(religionsDir, 'religions', asMapping(document.religions ?? {}, 'tracking state.religions'), 'religions');

  // 角色個人狀態（story-sim Character.State）：檔案本身就是狀態，按 x-tag 鍵入
  // personal 對映。它只經 checkpoint manifest 受信任：沒有 manifest（含 legacy）
  // 或摘要不符都不載入；身份規則與其他條目同樣是 id 等於檔名莖、kind（若有）
  // 必須是 tracking-personal。
  const personal = asMapping(document.personal ?? {}, 'tracking state.personal');
  const personalDir = trackingLayout(project).dir('tracking.personal');
  for (const name of entryNames(personalDir)) {
    const relative = PERSONAL_PREFIX + name;
    if (manifest === null || !manifest.has(relative)) continue;
    const entry = readTrustedPersonal(personalDir, name, manifest.get(relative));
    if (entry === null) continue;
    personal[entry.character_id] = entry;
  }
  document.personal = personal;
}


function loadState(project, { allowLegacy = false } = {}) {
  const filePath = statePath(project);
  requireCondition(exists(filePath), 'tracking state is missing; run init first');
  const document = readJson(filePath);
  if (!Array.isArray(document.manifest) && !allowLegacy) {
    throw new TrackingError(
      'tracking checkpoint has no manifest; run `tracking_commit.js sync-views --apply` to migrate the legacy ledger'
    );
  }
  overlayEntryFiles(project, document, { allowLegacy });
  return normalizeState(document);
}


/**
 * Entry files on disk versus the checkpoint manifest: an uncommitted file, a
 * changed digest or a missing committed file is drift, never silence.
 */
function checkEntryManifest(project, state, driftWarnings) {
  if (!Array.isArray(state.manifest)) return;
  const tracking = trackingRoot(project);
  const layout = trackingLayout(project);
  const expected = new Map(state.manifest.map((row) => [row.path, row.md5]));
  const seen = new Set();
  const groups = [
    [charactersDir(tracking), 'characters/'],
    [path.join(tracking, 'foreshadow'), 'foreshadow/'],
    [path.join(tracking, 'timeline'), 'timeline/'],
    [layout.dir('tracking.factions'), 'factions/'],
    [layout.dir('tracking.world'), 'world/'],
    [layout.dir('tracking.religions'), 'religions/'],
    [layout.dir('tracking.personal'), PERSONAL_PREFIX],
  ];
  for (const [dir, prefix] of groups) {
    if (!dir) continue;
    for (const name of entryNames(dir)) {
      const relative = prefix + name;
      seen.add(relative);
      if (!expected.has(relative)) {
        driftWarnings.push({
          type: 'uncommitted_entry',
          file: relative,
          message: `條目檔不在 checkpoint manifest：${relative}`,
          prompt: '請詢問作者：要提交這個條目，還是刪掉它？',
        });
        continue;
      }
      let digest;
      try {
        digest = md5Hex(fs.readFileSync(path.join(tracking, relative)));
      } catch {
        continue;
      }
      if (digest !== expected.get(relative)) {
        driftWarnings.push({
          type: 'entry_digest_mismatch',
          file: relative,
          message: `條目檔與 checkpoint manifest 不符：${relative}`,
          prompt: '請詢問作者：要重跑提交，還是還原這個檔案？',
        });
      }
    }
  }
  for (const relative of expected.keys()) {
    if (!seen.has(relative)) {
      driftWarnings.push({
        type: 'missing_entry',
        file: relative,
        message: `checkpoint manifest 登記的條目檔不存在：${relative}`,
        prompt: '請詢問作者：要重建視圖，還是還原這個檔案？',
      });
    }
  }
}


function entryShapes(chapter) {
  const snapshotShape = {};
  for (const k of SNAPSHOT_TEXT_FIELDS) snapshotShape[k] = '一句话';
  for (const k of SNAPSHOT_LIST_FIELDS) snapshotShape[k] = ['一条一句'];
  return {
    'delta.character_changes[]': { name: '角色名', change: '一句话：本章起了什么变化' },
    'delta.foreshadow_changes[]': {
      action: 'upsert（撤掉整条写 delete，只带 id）',
      id: 'F007',
      summary: '伏笔一句话',
      opened_at_chapter: chapter,
      planned_at_chapter: '计划回收章的整数，未定写 null',
      status: FORESHADOW_STATUSES.join('|'),
      importance: FORESHADOW_IMPORTANCE.join('|'),
    },
    'delta.timeline_events[]': {
      action: 'upsert（撤掉整条写 delete，只带 id）',
      id: 'E012',
      story_time: '故事内时间',
      objective_fact: '客观发生了什么',
      reader_note: '读者此刻知道/以为什么（註记，不是状态；状态由 fact 的 reader 投影）',
      reveal_status: REVEAL_STATUSES.join('|'),
      reveal_chapter: `已揭示或部分揭示时写揭示章的整数（不晚于 ${chapter}），未揭示写 null`,
      characters: ['角色名'],
    },
    'delta.retired_characters': ['退场角色名（字符串数组；仅 append，且不可与本章 character_snapshots 同时更新同一角色）'],
    'delta.retired_context_items': ['从 context 移除或改写的旧长期约束/旧连贯性风险原句（字符串数组）'],
    'character_snapshots.{角色名}': snapshotShape,
  };
}

module.exports = { ledgerPayload, entryManifest, personalManifestRows, entryNames, readTrustedEntry, readTrustedPersonal, overlayEntryFiles, loadState, checkEntryManifest, entryShapes, loadFactCatalog, loadBeliefs };
