'use strict';

/**
 * Tracking model: normalizes the state, delta, foreshadow, timeline and
 * snapshot documents. Pure data shaping; filesystem work lives in tracking-io.
 */

const wordcountCore = require('./wordcount_core.js');
const { isXTagId } = require('./x-tag.js');
const { portableNameKey, safeFileComponent, byteSize, charLen, cleanText, requireCondition, isPlainObject } = require('./tracking-io.js');
const { TRACKING_SCHEMA_VERSION, SNAPSHOT_ITEM_MAX_BYTES, ACTIVE_CHARACTER_MAX, FORESHADOW_STATUSES, FORESHADOW_IMPORTANCE, REVEAL_STATUSES, ACTION_ALIASES, FORESHADOW_ACTION_STATUS, FORESHADOW_KEY_ALIASES, TIMELINE_KEY_ALIASES, FORESHADOW_ID, SNAPSHOT_TEXT_FIELDS, SNAPSHOT_LIST_FIELDS, EVENT_ID, TrackingError, FACTION_SECTION_KEYS, WORLD_SECTION_KEYS, RELIGION_SECTION_KEYS, FACT_KEYS, NOTES_KEYS } = require('./tracking-commit-utils.js');

const FAITH_STANCE_VALUES = new Set(['unaware', 'astray', 'hostile', 'evil']);
const RELIGION_STANCE_PAIR = /^([0-9a-f]{16}):([0-9a-f]{16})$/u;


function wordcountValue(fn, ...args) {
  try {
    return fn(...args);
  } catch (err) {
    if (err instanceof wordcountCore.WordcountError) {
      throw new TrackingError(err.message);
    }
    throw err;
  }
}




function asMapping(value, label) {
  requireCondition(isPlainObject(value), `${label} must be a JSON object`);
  return value;
}


function asList(value, label) {
  requireCondition(Array.isArray(value), `${label} must be a JSON array`);
  return value;
}


function asInt(value, label, { minimum = 0 } = {}) {
  requireCondition(Number.isInteger(value), `${label} must be an integer`);
  requireCondition(value >= minimum, `${label} must be >= ${minimum}`);
  return value;
}


function asChapter(value, label, { minimum = 1 } = {}) {
  let candidate = value;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (/^[0-9０-９]+$/.test(trimmed)) {
      const ascii = trimmed.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
      candidate = Number(ascii);
    }
  }
  return asInt(candidate, label, { minimum });
}


function withAliases(row, aliases) {
  const out = { ...row };
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (Object.prototype.hasOwnProperty.call(out, alias) && !Object.prototype.hasOwnProperty.call(out, canonical)) {
      out[canonical] = out[alias];
      delete out[alias];
    }
  }
  return out;
}


let _softWarnings = null;

/** Start a validation pass; warnings are collected until takeSoftWarnings(). */
function beginSoftWarnings() {
  _softWarnings = [];
}

/** End the pass and hand the collected warnings to the caller. */
function takeSoftWarnings() {
  const warnings = _softWarnings;
  _softWarnings = null;
  return warnings;
}

function addSoftWarning(message) {
  if (_softWarnings !== null && !_softWarnings.includes(message)) {
    _softWarnings.push(message);
  }
}


function lengthHint(label, text, maxBytes) {
  const size = byteSize(text);
  const chars = charLen(text);
  const allowed = Math.max(1, Math.floor((maxBytes * chars) / size));
  return `${label} exceeds ${maxBytes} bytes（现 ${chars} 字，建议上限约 ${allowed} 字，不影响本次提交）`;
}


function normalizeAction(value, label, { allowDelete }) {
  let action = cleanText(value, label, { maxBytes: 24 });
  const lowered = action.toLowerCase();
  action = ACTION_ALIASES[lowered] || lowered;
  const allowed = allowDelete ? ['upsert', 'delete'] : ['upsert'];
  requireCondition(allowed.includes(action), `${label} is invalid: use ${allowed.join(' or ')}`);
  return action;
}


function requireKnownKeys(mapping, allowed, label) {
  const unknown = Object.keys(mapping).filter((k) => !allowed.has(k)).sort();
  requireCondition(
    unknown.length === 0,
    `${label} contains unsupported fields: ${unknown.join(', ')}（只收 ${[...allowed].sort().join(', ')}）`
  );
}


function cleanStringList(value, label, { maximum = null, itemMaxBytes = 384 } = {}) {
  const values = asList(value, label);
  if (maximum !== null && values.length > maximum) {
    addSoftWarning(`${label} has ${values.length} items（建议最多 ${maximum} 项，不影响本次提交）`);
  }
  return values.map((item, index) => cleanText(item, `${label}[${index}]`, { maxBytes: itemMaxBytes }));
}


function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}


function bothBlank(position) {
  return ['story_time', 'scene'].every(
    (key) => typeof position[key] === 'string' && position[key].trim() === ''
  );
}


function validatePosition(value, label = 'context.position') {
  const position = asMapping(value, label);
  requireKnownKeys(position, new Set(['volume', 'volume_start_chapter', 'story_time', 'scene']), label);
  requireCondition(
    !bothBlank(position),
    `${label}.story_time and ${label}.scene must not be empty: fill where this chapter ends`
  );
  return {
    volume: safeFileComponent(position.volume, `${label}.volume`),
    volume_start_chapter: asInt(position.volume_start_chapter, `${label}.volume_start_chapter`, { minimum: 1 }),
    story_time: cleanText(position.story_time, `${label}.story_time`, { maxBytes: 240 }),
    scene: cleanText(position.scene, `${label}.scene`, { maxBytes: 240 }),
  };
}


function joinedText(value) {
  if (Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string')) {
    return value.join('；');
  }
  return value;
}


function asTextList(value) {
  return typeof value === 'string' && value.trim() ? [value] : value;
}


function normalizeSnapshot(value, label) {
  const raw = asMapping(value, label);
  const snapshot = {};
  for (const [key, item] of Object.entries(raw)) {
    if (SNAPSHOT_TEXT_FIELDS.includes(key)) {
      snapshot[key] = joinedText(item);
    } else if (SNAPSHOT_LIST_FIELDS.includes(key)) {
      snapshot[key] = asTextList(item);
    } else {
      snapshot[key] = item;
    }
  }
  requireKnownKeys(
    snapshot,
    new Set(['identity', 'location', 'goal', 'state', 'abilities_resources', 'relationships', 'open_threads']),
    label
  );
  return {
    identity: cleanText(snapshot.identity, `${label}.identity`, { maxBytes: 240 }),
    location: cleanText(snapshot.location, `${label}.location`, { maxBytes: 240 }),
    goal: cleanText(snapshot.goal, `${label}.goal`, { maxBytes: 300 }),
    state: cleanText(snapshot.state, `${label}.state`, { maxBytes: 300 }),
    abilities_resources: cleanStringList(snapshot.abilities_resources ?? [], `${label}.abilities_resources`, {
      itemMaxBytes: SNAPSHOT_ITEM_MAX_BYTES,
    }),
    relationships: cleanStringList(snapshot.relationships ?? [], `${label}.relationships`, {
      itemMaxBytes: SNAPSHOT_ITEM_MAX_BYTES,
    }),
    open_threads: cleanStringList(snapshot.open_threads ?? [], `${label}.open_threads`, {
      itemMaxBytes: SNAPSHOT_ITEM_MAX_BYTES,
    }),
  };
}


function normalizeSnapshots(value, label = 'character_snapshots') {
  const snapshots = asMapping(value, label);
  const normalized = {};
  for (const [name, rawSnapshot] of Object.entries(snapshots)) {
    requireCondition(isXTagId(name), `${label} key must be an x-tag: ${name}`);
    normalized[name] = normalizeSnapshot(rawSnapshot, `${label}.${name}`);
  }
  return normalized;
}


/** 條目 id 即檔名：主體一律以 x-tag 識別，顯示名只留在內容裡。 */
function normalizeSubjectMap(value, label, normalizeRow) {
  const rows = asMapping(value, label);
  const normalized = {};
  for (const [identifier, rawRow] of Object.entries(rows)) {
    requireCondition(isXTagId(identifier), `${label} key must be an x-tag: ${identifier}`);
    normalized[identifier] = normalizeRow(rawRow, `${label}.${identifier}`);
  }
  return normalized;
}


function normalizeFactions(value, label) {
  return normalizeSubjectMap(value, label, normalizeFactionRow);
}


function normalizeWorld(value, label) {
  return normalizeSubjectMap(value, label, normalizeWorldRow);
}


function normalizeReligions(value, label) {
  return normalizeSubjectMap(value, label, normalizeReligionRow);
}


function normalizeForeshadowChange(value, label, { allowDelete, throughChapter }) {
  const row = withAliases(asMapping(value, label), FORESHADOW_KEY_ALIASES);
  requireKnownKeys(
    row,
    new Set(['action', 'id', 'summary', 'opened_at_chapter', 'planned_at_chapter', 'status', 'importance']),
    label
  );
  const rawAction = row.action !== undefined ? row.action : 'upsert';
  const action = normalizeAction(rawAction, `${label}.action`, { allowDelete });
  const identifier = cleanText(row.id, `${label}.id`, { maxBytes: 24 });
  requireCondition(FORESHADOW_ID.test(identifier), `${label}.id must look like F001`);
  if (action === 'delete') {
    return { action, id: identifier };
  }
  const impliedKey = String(rawAction).trim().replace(/\s+/g, ' ').toLowerCase();
  const implied = FORESHADOW_ACTION_STATUS[impliedKey];
  if (implied !== undefined) {
    if (row.status === undefined || row.status === null || row.status === '') {
      row.status = implied;
    }
    const right = implied === '已回收' ? '回收了就写 status=已回收' : '只是推进、还没回收就写 status=已埋';
    requireCondition(
      row.status === implied,
      `${label}.action=${rawAction} 与 status=${row.status} 矛盾：${right}；` +
        '不是这个意思就把 action 改成 upsert 并写实际状态'
    );
  }
  const plantedChapter = asChapter(row.opened_at_chapter, `${label}.opened_at_chapter`);
  requireCondition(plantedChapter <= throughChapter, `${label}.opened_at_chapter cannot be in the future`);
  const plannedRaw = row.planned_at_chapter;
  const plannedChapter =
    plannedRaw === undefined || plannedRaw === null || plannedRaw === ''
      ? null
      : asChapter(plannedRaw, `${label}.planned_at_chapter`);
  requireCondition(
    plannedChapter === null || plannedChapter >= plantedChapter,
    `${label}.planned_at_chapter cannot precede opened_at_chapter`
  );
  const status = cleanText(row.status, `${label}.status`, { maxBytes: 24 });
  const importance = cleanText(row.importance, `${label}.importance`, { maxBytes: 12 });
  requireCondition(
    FORESHADOW_STATUSES.includes(status),
    `${label}.status must be one of (${FORESHADOW_STATUSES.map((s) => `'${s}'`).join(', ')})`
  );
  requireCondition(
    FORESHADOW_IMPORTANCE.includes(importance),
    `${label}.importance must be one of (${FORESHADOW_IMPORTANCE.map((s) => `'${s}'`).join(', ')})`
  );
  return {
    action,
    id: identifier,
    summary: cleanText(row.summary, `${label}.summary`, { maxBytes: 360 }),
    opened_at_chapter: plantedChapter,
    planned_at_chapter: plannedChapter,
    status,
    importance,
  };
}


function normalizeForeshadowState(value, lastChapter) {
  const rows = asMapping(value, 'tracking state.foreshadow');
  const normalized = {};
  for (const [rawId, rawRow] of Object.entries(rows)) {
    const identifier = cleanText(rawId, 'tracking state.foreshadow ID', { maxBytes: 24 });
    const row = asMapping(rawRow, `tracking state.foreshadow.${identifier}`);
    requireKnownKeys(
      row,
      new Set(['id', 'summary', 'opened_at_chapter', 'planned_at_chapter', 'status', 'importance', 'updated_at_chapter']),
      `tracking state.foreshadow.${identifier}`
    );
    requireCondition(row.id === identifier, `tracking state.foreshadow.${identifier}.id does not match its key`);
    const payload = { action: 'upsert' };
    for (const [k, v] of Object.entries(row)) {
      if (k !== 'updated_at_chapter') payload[k] = v;
    }
    const change = normalizeForeshadowChange(payload, `tracking state.foreshadow.${identifier}`, {
      allowDelete: false,
      throughChapter: lastChapter,
    });
    delete change.action;
    const updated = asInt(row.updated_at_chapter, `tracking state.foreshadow.${identifier}.updated_at_chapter`, { minimum: 1 });
    requireCondition(updated <= lastChapter, `foreshadow ${identifier} updates after current chapter`);
    change.updated_at_chapter = updated;
    normalized[identifier] = change;
  }
  return normalized;
}


function normalizeReveals(value, label) {
  if (value === undefined) return [];
  const list = asList(value, label);
  requireCondition(list.length <= 12, `${label} has more than 12 items`);
  return list.map((raw, index) => {
    const item = asMapping(raw, `${label}[${index}]`);
    requireKnownKeys(
      item,
      new Set(['fact_id', 'audience', 'holder_id', 'method', 'reveal_state', 'reveal_chapter']),
      `${label}[${index}]`
    );
    const factId = cleanText(item.fact_id, `${label}[${index}].fact_id`, { maxBytes: 120 });
    const audience = item.audience === undefined
      ? undefined
      : cleanText(item.audience, `${label}[${index}].audience`, { maxBytes: 24 });
    if (audience !== undefined) {
      requireCondition(
        ['reader', 'characters', 'public'].includes(audience),
        `${label}[${index}].audience must be one of reader, characters, public`
      );
    }
    const holderId = item.holder_id === undefined
      ? undefined
      : cleanText(item.holder_id, `${label}[${index}].holder_id`, { maxBytes: 120 });
    const method = item.method === undefined
      ? undefined
      : cleanText(item.method, `${label}[${index}].method`, { maxBytes: 120 });
    const revealState = item.reveal_state === undefined
      ? undefined
      : cleanText(item.reveal_state, `${label}[${index}].reveal_state`, { maxBytes: 24 });
    if (revealState !== undefined) {
      requireCondition(
        ['hidden', 'partial', 'revealed'].includes(revealState),
        `${label}[${index}].reveal_state must be one of hidden, partial, revealed`
      );
    }
    const revealChapter = item.reveal_chapter === undefined || item.reveal_chapter === null
      ? undefined
      : asChapter(item.reveal_chapter, `${label}[${index}].reveal_chapter`);
    return {
      fact_id: factId,
      ...(audience === undefined ? {} : { audience }),
      ...(holderId === undefined ? {} : { holder_id: holderId }),
      ...(method === undefined ? {} : { method }),
      ...(revealState === undefined ? {} : { reveal_state: revealState }),
      ...(revealChapter === undefined ? {} : { reveal_chapter: revealChapter }),
    };
  });
}


function normalizeTimelineChange(value, label, { allowDelete, throughChapter }) {
  const event = withAliases(asMapping(value, label), TIMELINE_KEY_ALIASES);
  requireKnownKeys(
    event,
    new Set(['action', 'id', 'story_time', 'objective_fact', 'reader_belief', 'reader_note', 'reveals', 'reveal_status', 'reveal_chapter', 'characters']),
    label
  );
  const action = normalizeAction(event.action !== undefined ? event.action : 'upsert', `${label}.action`, { allowDelete });
  const identifier = cleanText(event.id, `${label}.id`, { maxBytes: 24 });
  requireCondition(EVENT_ID.test(identifier), `${label}.id must look like E001`);
  if (action === 'delete') {
    return { action, id: identifier };
  }
  const revealStatus = cleanText(event.reveal_status, `${label}.reveal_status`, { maxBytes: 24 });
  requireCondition(
    REVEAL_STATUSES.includes(revealStatus),
    `${label}.reveal_status must be one of (${REVEAL_STATUSES.map((s) => `'${s}'`).join(', ')})`
  );
  const revealRaw = event.reveal_chapter;
  const revealChapter =
    revealRaw === undefined || revealRaw === null || revealRaw === ''
      ? null
      : asChapter(revealRaw, `${label}.reveal_chapter`);
  if (revealStatus === '未揭示') {
    requireCondition(
      revealChapter === null,
      `${label} must not put a future reveal chapter in established timeline facts`
    );
  } else {
    requireCondition(revealChapter !== null, `${label}.reveal_chapter is required once revealed`);
    requireCondition(revealChapter <= throughChapter, `${label}.reveal_chapter cannot be in the future`);
  }
  return {
    action,
    id: identifier,
    story_time: cleanText(event.story_time, `${label}.story_time`, { maxBytes: 240 }),
    objective_fact: cleanText(event.objective_fact, `${label}.objective_fact`, { maxBytes: 480 }),
    // reader_belief is a projection of tracking-fact plus reader state; only the
    // loaded state carries it. Authors write reader_note, a note about what the
    // reader currently thinks, not the state itself.
    ...(event.reader_belief === undefined
      ? {}
      : { reader_belief: cleanText(event.reader_belief, `${label}.reader_belief`, { maxBytes: 480 }) }),
    ...(event.reader_note === undefined
      ? {}
      : { reader_note: cleanText(event.reader_note, `${label}.reader_note`, { allowEmpty: true, maxBytes: 480 }) }),
    reveals: normalizeReveals(event.reveals, `${label}.reveals`),
    reveal_status: revealStatus,
    reveal_chapter: revealChapter,
    characters: cleanStringList(event.characters ?? [], `${label}.characters`, { maximum: 12, itemMaxBytes: 120 }),
  };
}


function normalizeTimelineState(value, lastChapter) {
  const events = asMapping(value, 'tracking state.timeline');
  const normalized = {};
  for (const [rawId, rawEvent] of Object.entries(events)) {
    const identifier = cleanText(rawId, 'tracking state.timeline ID', { maxBytes: 24 });
    const event = asMapping(rawEvent, `tracking state.timeline.${identifier}`);
    requireKnownKeys(
      event,
      new Set([
        'id', 'story_time', 'objective_fact', 'reader_belief', 'reader_note', 'reveals', 'reveal_status', 'reveal_chapter',
        'characters', 'first_recorded_at_chapter', 'updated_at_chapter',
      ]),
      `tracking state.timeline.${identifier}`
    );
    requireCondition(event.id === identifier, `tracking state.timeline.${identifier}.id does not match its key`);
    const payload = { action: 'upsert' };
    for (const [k, v] of Object.entries(event)) {
      if (k !== 'first_recorded_at_chapter' && k !== 'updated_at_chapter') payload[k] = v;
    }
    const change = normalizeTimelineChange(payload, `tracking state.timeline.${identifier}`, {
      allowDelete: false,
      throughChapter: lastChapter,
    });
    delete change.action;
    const first = asInt(event.first_recorded_at_chapter, `tracking state.timeline.${identifier}.first_recorded_at_chapter`, { minimum: 1 });
    const updated = asInt(event.updated_at_chapter, `tracking state.timeline.${identifier}.updated_at_chapter`, { minimum: 1 });
    requireCondition(first <= lastChapter, `timeline event ${identifier} starts after current chapter`);
    requireCondition(updated <= lastChapter, `timeline event ${identifier} updates after current chapter`);
    change.first_recorded_at_chapter = first;
    change.updated_at_chapter = updated;
    normalized[identifier] = change;
  }
  return normalized;
}


function validateContextInput(value, { includeInitialFields }) {
  const context = asMapping(value, 'context');
  const allowed = new Set(['position', 'long_term_constraints', 'active_character_names', 'continuity_risks']);
  if (includeInitialFields) {
    allowed.add('recent_chapters');
    allowed.add('next_chapter_commitments');
  }
  requireKnownKeys(context, allowed, 'context');
  const activeNames = asList(context.active_character_names ?? [], 'context.active_character_names').map(
    (name, idx) => safeFileComponent(name, `context.active_character_names[${idx}]`)
  );
  const normalized = {
    position: validatePosition(context.position),
    long_term_constraints: cleanStringList(context.long_term_constraints ?? [], 'context.long_term_constraints', {
      maximum: 6,
    }),
    active_character_names: activeNames,
    continuity_risks: cleanStringList(context.continuity_risks ?? [], 'context.continuity_risks', { maximum: 5 }),
  };
  if (normalized.active_character_names.length > ACTIVE_CHARACTER_MAX) {
    addSoftWarning(
      `context.active_character_names has ${normalized.active_character_names.length} names` +
        `（建议最多 ${ACTIVE_CHARACTER_MAX} 人，不影响本次提交）`
    );
  }
  const keySet = new Set(normalized.active_character_names);
  requireCondition(
    keySet.size === normalized.active_character_names.length,
    'context.active_character_names contains cross-platform duplicates'
  );
  if (includeInitialFields) {
    const recent = asList(context.recent_chapters ?? [], 'context.recent_chapters').map((rawItem, idx) => {
      const item = asMapping(rawItem, `context.recent_chapters[${idx}]`);
      requireKnownKeys(item, new Set(['chapter', 'summary']), `context.recent_chapters[${idx}]`);
      return {
        chapter: asInt(item.chapter, `context.recent_chapters[${idx}].chapter`, { minimum: 1 }),
        summary: cleanText(item.summary, `context.recent_chapters[${idx}].summary`, { maxBytes: 360 }),
      };
    });
    if (recent.length > 3) {
      addSoftWarning(`context.recent_chapters has ${recent.length} items（建议最多 3 项，不影响本次提交）`);
    }
    normalized.recent_chapters = recent;
    normalized.next_chapter_commitments = cleanStringList(
      context.next_chapter_commitments ?? [],
      'context.next_chapter_commitments',
      { maximum: 5 }
    );
  }
  return normalized;
}


function normalizeWordcountRecords(value, lastChapter) {
  const records = asMapping(value, 'tracking state.wordcount_records');
  const normalized = {};
  for (const [rawChapter, rawRecord] of Object.entries(records)) {
    requireCondition(/^[1-9]\d*$/.test(rawChapter), 'wordcount record chapter key is invalid');
    const chapter = Number(rawChapter);
    requireCondition(chapter <= lastChapter, 'wordcount record exceeds last committed chapter');
    normalized[rawChapter] = wordcountValue(wordcountCore.normalizeWordcountRecord, rawRecord);
  }
  return normalized;
}


function normalizeManifest(value) {
  if (value === undefined) return undefined;
  requireCondition(Array.isArray(value), 'tracking state.manifest must be an array');
  const seen = new Set();
  return value.map((raw, index) => {
    const where = `tracking state.manifest[${index}]`;
    const item = asMapping(raw, where);
    requireKnownKeys(item, new Set(['path', 'kind', 'id', 'md5']), where);
    const relative = cleanText(item.path, `${where}.path`, { maxBytes: 240 });
    requireCondition(
      !relative.startsWith('/') && !relative.split('/').includes('..'),
      `${where}.path must stay inside the tracking directory`
    );
    requireCondition(!seen.has(relative), `${where}.path is duplicated: ${relative}`);
    seen.add(relative);
    const digest = cleanText(item.md5, `${where}.md5`, { maxBytes: 64 });
    requireCondition(/^[0-9a-f]{32}$/.test(digest), `${where}.md5 must be a md5 hex digest`);
    return {
      path: relative,
      kind: cleanText(item.kind, `${where}.kind`, { maxBytes: 64 }),
      id: cleanText(item.id, `${where}.id`, { maxBytes: 120 }),
      md5: digest,
    };
  }).sort((left, right) => left.path.localeCompare(right.path));
}


/**
 * 觸發位置：這份 checkpoint 代表觸發日誌的哪一個尾端點。兩個座標都是 >= 0
 * 的整數；寫入端一律用 triggerLog.tailOf 取得，讀取端（sim-core frameAt）
 * 用它拒絕回放不同的歷史。
 */
function normalizeTriggerPosition(value, label = 'tracking state.trigger_position') {
  const row = asMapping(value, label);
  requireKnownKeys(row, new Set(['chapter', 'ordinal']), label);
  return { chapter: asInt(row.chapter, `${label}.chapter`), ordinal: asInt(row.ordinal, `${label}.ordinal`) };
}


function normalizeState(document) {
  const root = asMapping(document, 'tracking state');
  requireKnownKeys(
    root,
    new Set([
      'schema_version', 'book_title', 'last_committed_chapter', 'imported_through_chapter',
      'state_revision', 'context', 'characters', 'foreshadow', 'timeline', 'factions', 'world', 'religions', 'wordcount_records',
      'skipped_chapters', 'trigger_position', 'manifest', 'personal',
    ]),
    'tracking state'
  );
  requireCondition(root.schema_version === TRACKING_SCHEMA_VERSION, `tracking state schema is unsupported (expected schema_version=${TRACKING_SCHEMA_VERSION})`);
  const lastChapter = asInt(root.last_committed_chapter, 'tracking state.last_committed_chapter');
  const importedThrough = asInt(root.imported_through_chapter, 'tracking state.imported_through_chapter');
  requireCondition(importedThrough <= lastChapter, 'imported chapter cutoff exceeds current chapter');
  let skippedChapters = [];
  if (root.skipped_chapters !== undefined) {
    requireCondition(Array.isArray(root.skipped_chapters), 'tracking state.skipped_chapters must be an array');
    const seen = new Set();
    for (const item of root.skipped_chapters) {
      const ch = asInt(item, 'tracking state.skipped_chapters[]', { minimum: 1 });
      if (ch > importedThrough && ch < lastChapter) seen.add(ch);
    }
    skippedChapters = [...seen].sort((a, b) => a - b);
  }
  const context = validateContextInput(root.context, { includeInitialFields: true });
  requireCondition(
    context.position.volume_start_chapter <= Math.max(1, lastChapter),
    'context.position.volume_start_chapter is after the current writing position'
  );
  const recentNumbers = context.recent_chapters.map((item) => item.chapter);
  const sortedRecent = [...recentNumbers].sort((a, b) => a - b);
  requireCondition(
    recentNumbers.every((n, i) => n === sortedRecent[i]),
    'context.recent_chapters must be ordered'
  );
  requireCondition(new Set(recentNumbers).size === recentNumbers.length, 'context.recent_chapters contains duplicates');
  requireCondition(
    recentNumbers.every((ch) => ch <= lastChapter),
    'context.recent_chapters cannot include future chapters'
  );
  const characters = normalizeSnapshots(root.characters ?? {}, 'tracking state.characters');
  for (const name of context.active_character_names) {
    requireCondition(
      Object.prototype.hasOwnProperty.call(characters, name),
      `active core character ${name} has no current snapshot`
    );
  }
  const foreshadow = normalizeForeshadowState(root.foreshadow ?? {}, lastChapter);
  const timeline = normalizeTimelineState(root.timeline ?? {}, lastChapter);
  const factions = normalizeFactions(root.factions ?? {}, 'tracking state.factions');
  const world = normalizeWorld(root.world ?? {}, 'tracking state.world');
  const religions = normalizeReligions(root.religions ?? {}, 'tracking state.religions');
  // 個人狀態的欄位不由主帳正規化：CK3 語義归 story-sim，條目檔本身就是狀態；
  // 這裡只保證對映的形狀不破。
  const personal = normalizePersonalState(root.personal ?? {}, 'tracking state.personal');
  if (lastChapter === 0) {
    requireCondition(Object.keys(foreshadow).length === 0, 'a chapter-0 project cannot have planted foreshadow facts');
    requireCondition(Object.keys(timeline).length === 0, 'a chapter-0 project cannot have established timeline facts');
  }
  const stateRevision = asInt(root.state_revision, 'tracking state.state_revision');
  const wordcountRecords = normalizeWordcountRecords(root.wordcount_records ?? {}, lastChapter);
  const normalized = {
    schema_version: TRACKING_SCHEMA_VERSION,
    book_title: cleanText(root.book_title, 'tracking state.book_title', { maxBytes: 240 }),
    last_committed_chapter: lastChapter,
    imported_through_chapter: importedThrough,
    state_revision: stateRevision,
    context,
    characters,
    foreshadow,
    timeline,
    factions,
    world,
    religions,
    wordcount_records: wordcountRecords,
  };
  if (skippedChapters.length) {
    normalized.skipped_chapters = skippedChapters;
  }
  const manifest = normalizeManifest(root.manifest);
  if (manifest !== undefined) normalized.manifest = manifest;
  if (Object.keys(personal).length > 0) normalized.personal = personal;
  if (root.trigger_position !== undefined) normalized.trigger_position = normalizeTriggerPosition(root.trigger_position);
  return normalized;
}


/**
 * Person state passes through unnormalized: the entry file itself is the
 * state and its CK3 semantics belong to story-sim. This only keeps the shape
 * a mapping of character_id x-tags to JSON objects, so a broken file earns a
 * clear error instead of a downstream crash.
 */
function normalizePersonalState(value, label) {
  const mapping = asMapping(value, label);
  const normalized = {};
  for (const [key, row] of Object.entries(mapping)) {
    requireCondition(isXTagId(key), `${label}.${key} 的鍵必須是 16 位小寫 x-tag id`);
    requireCondition(isPlainObject(row), `${label}.${key} 必須是 JSON 物件`);
    normalized[key] = deepClone(row);
  }
  return normalized;
}


/**
 * Structural + identity checks for one person state (story-sim Character.State);
 * not the CK3 model. This is the single implementation: the standalone personal
 * lane, a chapter transaction's personal_snapshots and the migration tools all
 * go through it, so the same document cannot be legal on one path and refused
 * on another.
 */
function requirePersonStateShape(value, label) {
  requireCondition(isPlainObject(value), `${label} 必須是 JSON 物件`);
  requireCondition(
    isXTagId(value.character_id),
    `${label}.character_id 必須是 16 位小寫 x-tag id：${String(value.character_id)}`
  );
  requireCondition(
    typeof value.character_slug === 'string' && value.character_slug !== '',
    `${label}.character_slug 必須是非空字串`
  );
  requireCondition(
    value.schema_version === undefined || value.schema_version === 1,
    `${label}.schema_version 只能是 1`
  );
  requireCondition(
    Number.isInteger(value.through_chapter) && value.through_chapter >= 0,
    `${label}.through_chapter 必須是 >= 0 的整數`
  );
  requireCondition(Array.isArray(value.history), `${label}.history 必須是陣列`);
  if (value.review_id !== undefined) {
    requireCondition(
      typeof value.review_id === 'string' && /^review:[a-z0-9][a-z0-9-]*$/u.test(value.review_id),
      `${label}.review_id 必須是 review:<帳本 id>`
    );
  }
}

/**
 * A transaction's personal_snapshots: person state keyed by the same x-tag that
 * names the entry file. The map key is the identity, so the document's
 * character_id must agree with it. Content is passed through unnormalized, like
 * normalizePersonalState: the entry file itself is the state.
 */
function normalizePersonalSnapshots(value, label = 'transaction.personal_snapshots') {
  const snapshots = asMapping(value, label);
  const normalized = {};
  for (const [xTag, rawSnapshot] of Object.entries(snapshots)) {
    requireCondition(isXTagId(xTag), `${label} key must be an x-tag: ${xTag}`);
    requirePersonStateShape(rawSnapshot, `${label}.${xTag}`);
    requireCondition(
      rawSnapshot.character_id === xTag,
      `${label}.${xTag} 的鍵與 character_id 不一致：${String(rawSnapshot.character_id)}`
    );
    normalized[xTag] = deepClone(rawSnapshot);
  }
  return normalized;
}


function normalizeFactionRow(value, label) {
  const row = asMapping(value, label);
  requireKnownKeys(row, FACTION_SECTION_KEYS, label);
  if (row.stance !== undefined) requireStringArray(row.stance, `${label}.stance`);
  if (row.influence !== undefined) {
    requireCondition(Number.isInteger(row.influence), `${label}.influence 必須是整數`);
    requireCondition(row.influence >= 0 && row.influence <= 100, `${label}.influence 必須在 0 到 100 之間`);
  }
  for (const key of ['resources', 'claims', 'members', 'relations', 'open_threads', 'secrets']) {
    if (row[key] !== undefined) requireStringArray(row[key], `${label}.${key}`);
  }
  if (row.header !== undefined) asMapping(row.header, `${label}.header`);
  if (row.notes !== undefined) normalizeNotes(row.notes, `${label}.notes`);
  return row;
}


function normalizeWorldRow(value, label) {
  const row = asMapping(value, label);
  requireKnownKeys(row, WORLD_SECTION_KEYS, label);
  for (const key of ['institutions', 'places', 'costs', 'open_threads']) {
    if (row[key] !== undefined) requireStringArray(row[key], `${label}.${key}`);
  }
  if (row.facts !== undefined) {
    asList(row.facts, `${label}.facts`).forEach((item, index) => normalizeFact(item, `${label}.facts[${index}]`));
  }
  if (row.header !== undefined) asMapping(row.header, `${label}.header`);
  if (row.notes !== undefined) normalizeNotes(row.notes, `${label}.notes`);
  return row;
}


function normalizeReligionRow(value, label) {
  const row = asMapping(value, label);
  requireKnownKeys(row, RELIGION_SECTION_KEYS, label);
  const faiths = row.faiths !== undefined ? requireStringArray(row.faiths, `${label}.faiths`) : [];
  const faithIds = new Set();
  for (const [index, faithId] of faiths.entries()) {
    requireCondition(isXTagId(faithId), `${label}.faiths[${index}] must be an x-tag: ${faithId}`);
    faithIds.add(faithId);
  }
  if (row.stance !== undefined) {
    const stance = asMapping(row.stance, `${label}.stance`);
    for (const [pair, stanceValue] of Object.entries(stance)) {
      const match = RELIGION_STANCE_PAIR.exec(pair);
      requireCondition(match !== null, `${label}.stance key must be a faith id pair: ${pair}`);
      requireCondition(
        faithIds.has(match[1]) && faithIds.has(match[2]) && match[1] !== match[2],
        `${label}.stance key must point to two faith ids of this religion: ${pair}`
      );
      requireCondition(
        FAITH_STANCE_VALUES.has(stanceValue),
        `${label}.stance[${pair}] must be unaware, astray, hostile or evil: ${String(stanceValue)}`
      );
    }
  }
  if (row.converted_place_ids !== undefined) {
    requireStringArray(row.converted_place_ids, `${label}.converted_place_ids`).forEach((placeId, index) => {
      requireCondition(isXTagId(placeId), `${label}.converted_place_ids[${index}] must be an x-tag: ${placeId}`);
    });
  }
  if (row.offices !== undefined) {
    const offices = asMapping(row.offices, `${label}.offices`);
    for (const [office, holder] of Object.entries(offices)) {
      requireCondition(isXTagId(holder), `${label}.offices.${office} must be an x-tag: ${String(holder)}`);
    }
  }
  if (row.excommunications !== undefined) {
    requireStringArray(row.excommunications, `${label}.excommunications`).forEach((characterId, index) => {
      requireCondition(isXTagId(characterId), `${label}.excommunications[${index}] must be an x-tag: ${characterId}`);
    });
  }
  if (row.header !== undefined) asMapping(row.header, `${label}.header`);
  if (row.notes !== undefined) normalizeNotes(row.notes, `${label}.notes`);
  return row;
}


function normalizeFact(value, label) {
  const fact = asMapping(value, label);
  requireKnownKeys(fact, FACT_KEYS, label);
  cleanText(fact.id, `${label}.id`, { maxBytes: 120 });
  cleanText(fact.fact_id, `${label}.fact_id`, { maxBytes: 120 });
  if (fact.statement !== undefined) {
    requireCondition(
      typeof fact.statement === 'string' && fact.statement.trim() !== '',
      `${label}.statement 必須是非空字串`
    );
  }
  return fact;
}


function normalizeNotes(value, label) {
  const notes = asMapping(value, label);
  requireKnownKeys(notes, NOTES_KEYS, label);
  if (notes.text !== undefined) {
    requireCondition(typeof notes.text === 'string', `${label}.text 必須是字串`);
  }
  return notes;
}


function requireStringArray(value, label) {
  const values = asList(value, label);
  values.forEach((item, index) => {
    requireCondition(typeof item === 'string', `${label}[${index}] 必須是字串`);
  });
  return values;
}

module.exports = { wordcountValue, asMapping, asList, asInt, asChapter, withAliases, addSoftWarning, lengthHint, normalizeAction, requireKnownKeys, cleanStringList, deepClone, bothBlank, validatePosition, joinedText, asTextList, normalizeSnapshot, normalizeSnapshots, normalizeSubjectMap, normalizeFactions, normalizeWorld, normalizeReligions, normalizeReligionRow, normalizeForeshadowChange, normalizeForeshadowState, normalizeTimelineChange, normalizeTimelineState, validateContextInput, normalizeWordcountRecords, normalizeManifest, normalizeTriggerPosition, normalizeState, normalizeFactionRow, normalizeWorldRow, normalizeFact, normalizeNotes, requireStringArray, requirePersonStateShape, normalizePersonalSnapshots, beginSoftWarnings, takeSoftWarnings };
