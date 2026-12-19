#!/usr/bin/env node
'use strict';
/**
 * beat_contract.js - the beat sheet: what a beat declares it changes.
 *
 * A beat sheet is not a document. The beats and their declarations live in the 正本 (Sequence):
 * `beats[].declared` and `beats[].forbidden` are fields of the shared Beat fragment
 * (oh-story/module/narrative/v1). Which paragraph serves which beat is the prose markup: each
 * paragraph's `<span x-beat="…">`, read by span_contract.js. There are no paragraph ranges here and
 * no beat-map file; the two halves are the Sequence and the spans, and this module only checks that
 * they agree.
 *
 * Validation is mechanical. Comparing a declaration with the simulated frame is sim-core's diff plus
 * matchIntent, in preflightBeatSheet.
 *
 * It reads no file and prints nothing.
 */

const { parseSpans } = require('./span_contract.js');
const { applyDiff, diffFrames, matchIntent, pointKey, resolveTriggerOrder } = require('./sim-core.js');

const INTENT_KINDS = [
  'knowledge-create',
  'knowledge-reveal',
  'relation-change',
  'rank-change',
  'title-change',
  'event-trigger',
  'state-set',
];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function listOf(value, where) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new TypeError(where + ' 必須是陣列');
  return value;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * A beat's identity in a 正本: `serial_id`, the field the shared Beat fragment uses. `id` is
 * accepted too, so a caller that already renamed it keeps working with one rule, not two.
 */
function beatIdOf(beat) {
  if (!isObject(beat)) return text(beat);
  return text(beat.serial_id) !== '' ? text(beat.serial_id) : text(beat.id);
}

/**
 * Validate one chapter's beat sheet: the prose's `<span x-beat>` markup against the beats the 正本
 * declares. Returns { errors, warnings } and never throws on document shape; every rule here is
 * blocking, so `warnings` stays empty for now. A 正本 that declares no beats has no sheet to check,
 * and the prose markup is then not this contract's business (span_contract.js owns it on its own).
 */
function validateBeatSheet({ sequence, prose } = {}) {
  const errors = [];
  const warnings = [];
  if (!isObject(sequence)) return { errors: ['正本（Sequence）必須是物件'], warnings };
  if (sequence.beats !== undefined && !Array.isArray(sequence.beats)) {
    return { errors: ['sequence.beats 必須是陣列'], warnings };
  }

  const known = new Set();
  const seenIntents = new Set();
  sequence.beats.forEach((beat, index) => {
    const where = `beats[${index}]`;
    if (!isObject(beat)) {
      errors.push(`${where} 必須是物件`);
      return;
    }
    const beatId = beatIdOf(beat);
    if (!beatId) errors.push(`${where}.serial_id 必須是非空字串`);
    else if (known.has(beatId)) errors.push(`${where}.serial_id 重複：${beatId}`);
    else known.add(beatId);

    const declared = beat.declared ?? [];
    if (!Array.isArray(declared)) {
      errors.push(`${where}.declared 必須是陣列`);
    } else {
      declared.forEach((intent, intentIndex) => {
        const at = `${where}.declared[${intentIndex}]`;
        if (!isObject(intent)) {
          errors.push(`${at} 必須是物件`);
          return;
        }
        const id = text(intent.id);
        if (!id) errors.push(`${at}.id 必須是非空字串`);
        else if (seenIntents.has(id)) errors.push(`${at}.id 重複：${id}`);
        else seenIntents.add(id);
        if (!INTENT_KINDS.includes(intent.kind)) {
          errors.push(`${at}.kind 不是已知的意圖種類：${String(intent.kind)}（可用：${INTENT_KINDS.join('、')}）`);
        }
        if (!text(intent.path)) errors.push(`${at}.path 必須是非空字串`);
      });
    }

    const forbidden = beat.forbidden ?? [];
    if (!Array.isArray(forbidden) || forbidden.some((item) => !text(item))) {
      errors.push(`${where}.forbidden 必須是非空字串的陣列`);
    }
  });

  if (known.size === 0) return { errors, warnings };
  for (const row of parseSpans(prose)) {
    const at = `第 ${String(row.index)} 段`;
    if (row.error !== null) {
      errors.push(`${at}：${row.error}`);
      continue;
    }
    const beatId = row.span.beat;
    if (beatId === null) {
      errors.push(`${at}：x-beat 必填（段落要標明它寫的是哪一拍）`);
      continue;
    }
    if (!known.has(beatId)) {
      errors.push(`${at}：x-beat「${beatId}」不在正本的 beats：先把它寫進細綱，或改掉段落上的標記`);
    }
  }
  return { errors, warnings };
}

/**
 * Every declared intent of a 正本, flattened with the beat that declares it. Accepts the Sequence
 * document or its beats array, so a caller that already holds the beats does not rebuild one.
 */
function intentsOf(sequence) {
  const beats = Array.isArray(sequence)
    ? sequence
    : isObject(sequence) && Array.isArray(sequence.beats) ? sequence.beats : [];
  const rows = [];
  for (const entry of beats) {
    if (!isObject(entry) || !Array.isArray(entry.declared)) continue;
    for (const intent of entry.declared) {
      if (isObject(intent)) rows.push({ beat_id: beatIdOf(entry), ...intent });
    }
  }
  return rows;
}

/**
 * The state paths one tracking transaction will touch, so declared intents can
 * be checked before anything is written. Coarse on purpose: a section, not a
 * leaf. Paths match the keys of tracking_commit's normalized state.
 */
function transactionDiffPaths(document) {
  if (!isObject(document)) throw new TypeError('transaction 必須是物件');
  const paths = new Set();
  for (const name of Object.keys(isObject(document.character_snapshots) ? document.character_snapshots : {})) {
    paths.add('characters.' + name);
  }
  for (const name of Array.isArray(document.retired_characters) ? document.retired_characters : []) {
    paths.add('characters.' + String(name));
  }
  for (const row of Array.isArray(document.foreshadow_changes) ? document.foreshadow_changes : []) {
    if (isObject(row) && text(row.id)) paths.add('foreshadow.' + text(row.id));
  }
  for (const row of Array.isArray(document.timeline_events) ? document.timeline_events : []) {
    if (isObject(row) && text(row.id)) paths.add('timeline.' + text(row.id));
  }
  if (isObject(document.context)) paths.add('context');
  if (Array.isArray(document.retired_context_items) && document.retired_context_items.length) paths.add('context');
  return [...paths].sort().map((path) => ({ path }));
}

function flatten(value, prefix, out) {
  if (isObject(value)) {
    for (const key of Object.keys(value).sort()) {
      flatten(value[key], prefix === '' ? key : prefix + '.' + key, out);
    }
    return;
  }
  out.push([prefix, value]);
}

function show(value) {
  if (value === undefined) return '（缺）';
  if (typeof value === 'string') return value;
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/**
 * Render the writer-facing beat sheet from the same frames the verifier uses.
 * Each row: { beat_id, title?, before, after, intent, forbidden }.
 */
function formatBeatSheet(rows) {
  if (!Array.isArray(rows)) throw new TypeError('rows 必須是陣列');
  const blocks = [];
  for (const row of rows) {
    if (!isObject(row) || !text(row.beat_id)) throw new TypeError('每一列都要有 beat_id');
    const title = text(row.title);
    const lines = [title ? `【${row.beat_id}】${title}` : `【${row.beat_id}】`];
    if (isObject(row.before) && isObject(row.before.values)) {
      const flat = [];
      flatten(row.before.values, '', flat);
      if (flat.length) lines.push('  進場：' + flat.map(([path, value]) => `${path}=${show(value)}`).join('；'));
    }
    const intents = Array.isArray(row.intent) ? row.intent.filter(isObject) : [];
    if (intents.length) {
      lines.push('  這段要發生：');
      for (const intent of intents) {
        const subject = text(intent.subject) || text(intent.path);
        lines.push(`    - ${intent.kind}：${subject}（${intent.path}）`);
      }
    }
    if (isObject(row.before) && isObject(row.after)) {
      const diff = diffFrames(row.before, row.after);
      if (diff.length) {
        lines.push('  出場：' + diff.map((item) => `${item.path} ${show(item.before)} → ${show(item.after)}`).join('；'));
      }
    }
    const forbidden = Array.isArray(row.forbidden) ? row.forbidden.filter((item) => text(item)) : [];
    if (forbidden.length) lines.push('  禁區：' + forbidden.join('；'));
    blocks.push(lines.join('\n'));
  }
  return blocks.join('\n');
}

/**
 * The adopt preflight: validate the beat sheet, then compare the beats' declared
 * intents with the paths the transaction will touch. A deviation reason is the only
 * way to accept a mismatch, and it is returned with the report.
 */
function preflightBeatSheet({ sequence, prose, transaction, deviation = null }) {
  const { errors, warnings } = validateBeatSheet({ sequence, prose });
  let intent = null;
  if (errors.length === 0) {
    intent = matchIntent(transactionDiffPaths(transaction), intentsOf(sequence));
    const mismatched = intent.missing.length > 0 || intent.extra.length > 0;
    if (mismatched && !text(deviation)) {
      const parts = [];
      if (intent.missing.length) parts.push('宣告了但交易沒有：' + intent.missing.map((row) => row.path).join('、'));
      if (intent.extra.length) parts.push('交易有但沒有宣告：' + intent.extra.map((row) => row.path).join('、'));
      errors.push('beat 意圖與交易不符（' + parts.join('；') + '）；要接受請填 deviation 理由');
    }
  }
  return { errors, warnings, intent, deviation: text(deviation) || null };
}

/**
 * Replay resolved trigger diffs over a checkpoint and return one
 * before/after frame pair per trigger point. Several triggers at the same
 * point keep the first `before` and the last `after`.
 */
function framesOfTriggers(checkpointValues, rows) {
  if (!isObject(checkpointValues)) throw new TypeError('checkpointValues 必須是物件');
  if (!Array.isArray(rows)) throw new TypeError('rows 必須是陣列');
  let values = structuredClone(checkpointValues);
  const frames = {};
  for (const row of [...rows].sort((left, right) => left.ordinal - right.ordinal)) {
    if (!isObject(row) || !isObject(row.point) || !Number.isInteger(row.ordinal)) {
      throw new TypeError('每一列都要有 ordinal 與 point');
    }
    const key = pointKey(row.point);
    const before = structuredClone(values);
    values = applyDiff(values, Array.isArray(row.resolved) ? row.resolved : []);
    const after = structuredClone(values);
    if (frames[key] === undefined) frames[key] = { before, after };
    else frames[key].after = after;
  }
  return frames;
}

/**
 * One before/after frame per beat, from the resolved trigger records. Rows are
 * read in the current outline order; records whose key the outline no longer
 * names are returned as `stale` instead of being silently applied.
 */
function beatFrames({ checkpointValues, records = [], chapterTriggers = {}, scenes = [], beats = [] } = {}) {
  if (!isObject(checkpointValues)) throw new TypeError('checkpointValues 必須是物件');
  if (!Array.isArray(records)) throw new TypeError('records 必須是陣列');
  const rows = resolveTriggerOrder({ chapter: chapterTriggers, scenes, beats });
  const byKey = new Map();
  for (const record of records) {
    if (!isObject(record) || !isObject(record.point) || typeof record.id !== 'string') {
      throw new TypeError('每一筆 trigger record 都要有 point 與 id');
    }
    byKey.set(pointKey(record.point) + ':' + record.id, record);
  }

  let values = structuredClone(checkpointValues);
  const used = new Set();
  const applyRows = (selected) => {
    for (const row of selected) {
      const key = pointKey(row.point) + ':' + row.trigger.id;
      const record = byKey.get(key);
      if (record === undefined) continue;
      used.add(key);
      values = applyDiff(values, Array.isArray(record.resolved) ? record.resolved : []);
    }
  };

  applyRows(rows.filter((row) => row.point.where === 'chapter-enter'));
  const frames = {};
  for (const scene of [...scenes].sort((left, right) => left.order - right.order)) {
    applyRows(rows.filter((row) => row.point.where === 'scene-enter' && row.point.id === scene.id));
    for (const beatId of listOf(scene.beat_ids, 'scene.beat_ids')) {
      const before = structuredClone(values);
      applyRows(rows.filter((row) => row.point.where === 'beat' && row.point.id === beatId));
      frames[beatId] = { before, after: structuredClone(values) };
    }
    applyRows(rows.filter((row) => row.point.where === 'scene-leave' && row.point.id === scene.id));
  }
  const inScene = new Set(scenes.flatMap((scene) => listOf(scene.beat_ids, 'scene.beat_ids')));
  for (const beat of beats) {
    if (inScene.has(beat.serial_id)) continue;
    const before = structuredClone(values);
    applyRows(rows.filter((row) => row.point.where === 'beat' && row.point.id === beat.serial_id));
    frames[beat.serial_id] = { before, after: structuredClone(values) };
  }
  applyRows(rows.filter((row) => row.point.where === 'chapter-leave'));
  return { frames, stale: [...byKey.keys()].filter((key) => !used.has(key)).sort() };
}

/** Keep only the named paths (and their ancestors) from a values object. */
function pickPaths(values, paths) {
  if (!isObject(values)) throw new TypeError('values 必須是物件');
  if (!Array.isArray(paths)) throw new TypeError('paths 必須是陣列');
  const out = {};
  for (const raw of paths) {
    if (typeof raw !== 'string' || raw === '') continue;
    const parts = raw.split('.').filter(Boolean);
    let source = values;
    let target = out;
    for (let index = 0; index < parts.length; index += 1) {
      const key = parts[index];
      if (!isObject(source) || !Object.prototype.hasOwnProperty.call(source, key)) break;
      if (index === parts.length - 1) {
        target[key] = structuredClone(source[key]);
      } else {
        if (!isObject(target[key])) target[key] = {};
        target = target[key];
        source = source[key];
      }
    }
  }
  return out;
}

/** Every state path the resolved trigger records touched, sorted. */
function triggerPaths(records) {
  if (!Array.isArray(records)) throw new TypeError('records 必須是陣列');
  const paths = new Set();
  for (const record of records) {
    if (!isObject(record)) continue;
    for (const row of Array.isArray(record.resolved) ? record.resolved : []) {
      if (isObject(row) && typeof row.path === 'string' && row.path !== '') paths.add(row.path);
    }
  }
  return [...paths].sort();
}

/**
 * Compare what the trigger log recorded with what the transaction will commit.
 * They must agree, otherwise the committed effects are a re-roll or a silent
 * edit rather than the simulation the author saw.
 */
function preflightTriggerCommit({ transaction, records, deviation = null }) {
  const recorded = triggerPaths(records).map((path) => ({ path }));
  const result = matchIntent(transactionDiffPaths(transaction), recorded);
  const missing = result.missing;
  const extra = result.extra;
  const errors = [];
  if ((missing.length > 0 || extra.length > 0) && !text(deviation)) {
    const parts = [];
    if (missing.length) parts.push('觸發紀錄有但交易沒有：' + missing.map((row) => row.path).join('、'));
    if (extra.length) parts.push('交易有但觸發紀錄沒有：' + extra.map((row) => row.path).join('、'));
    errors.push('觸發效果與交易不符（' + parts.join('；') + '）；要接受請填 deviation 理由');
  }
  return { errors, missing, extra, deviation: text(deviation) || null };
}

/**
 * Normalize a 正本's beats into beat-sheet rows: the identity, the beat line as its title, the
 * declared intents and the forbidden facts, in the 正本's own order. There are no paragraph ranges
 * to draft: which paragraph serves which beat is the prose markup (span_contract.js).
 */
function draftBeatSheet({ beats = [] } = {}) {
  if (!Array.isArray(beats)) throw new TypeError('beats 必須是陣列');
  const rows = beats.map((beat) => {
    const id = beatIdOf(beat);
    if (id === '') throw new TypeError('每個 beat 都要有 serial_id');
    return {
      beat_id: id,
      title: isObject(beat) ? text(beat.beat) : '',
      declared: isObject(beat) && Array.isArray(beat.declared) ? beat.declared.filter(isObject) : [],
      forbidden: isObject(beat) && Array.isArray(beat.forbidden)
        ? beat.forbidden.filter((item) => text(item) !== '')
        : [],
    };
  });
  return { beats: rows };
}

module.exports = {
  INTENT_KINDS,
  beatFrames,
  beatIdOf,
  draftBeatSheet,
  formatBeatSheet,
  framesOfTriggers,
  intentsOf,
  pickPaths,
  preflightBeatSheet,
  preflightTriggerCommit,
  transactionDiffPaths,
  triggerPaths,
  validateBeatSheet,
};
