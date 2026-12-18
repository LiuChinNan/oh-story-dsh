#!/usr/bin/env node
'use strict';
/**
 * sim-core.js - pure state-frame math for the tracking simulation.
 *
 * Three jobs, all deterministic and side-effect free:
 *   - order the triggers of one chapter into a single timeline,
 *   - fold that timeline over a checkpoint into state frames,
 *   - diff two frames and match the diff against declared intents.
 *
 * It reads no file and prints nothing. Callers own persistence, catalogs and
 * the concrete effect application.
 */

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

/** Stable identity of one trigger point, e.g. "beat:B2" or "chapter-enter". */
function pointKey(point) {
  if (!isObject(point) || typeof point.where !== 'string' || point.where === '') {
    throw new TypeError('point.where 必須是非空字串');
  }
  return point.id === undefined || point.id === null ? point.where : point.where + ':' + point.id;
}

function listOf(value, where) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new TypeError(where + ' 必須是陣列');
  return value;
}

/** Triggers that participate in the timeline; a disabled one stays on disk. */
function activeTriggers(value, where) {
  return listOf(value, where).filter((trigger) => !(isObject(trigger) && trigger.enabled === false));
}

/**
 * One ordered timeline for a chapter. Chapter triggers wrap the scene
 * sequence; scenes order by their explicit `order`; beats run inside the
 * scene that names them in `beat_ids`, in beat-list order.
 *
 * Every returned row carries the resolved ordinal, which callers persist:
 * later outline edits must not reorder history.
 */
function resolveTriggerOrder({ chapter = {}, scenes = [], beats = [] } = {}) {
  if (!isObject(chapter)) throw new TypeError('chapter 必須是物件');
  if (!Array.isArray(scenes)) throw new TypeError('scenes 必須是陣列');
  if (!Array.isArray(beats)) throw new TypeError('beats 必須是陣列');

  const beatById = new Map();
  for (const beat of beats) {
    if (!isObject(beat) || typeof beat.serial_id !== 'string' || beat.serial_id === '') {
      throw new TypeError('每個 beat 都要有非空 id');
    }
    if (beatById.has(beat.serial_id)) throw new TypeError('beat serial_id 重複：' + beat.serial_id);
    beatById.set(beat.serial_id, beat);
  }
  const seenScenes = new Set();
  for (const scene of scenes) {
    if (!isObject(scene) || typeof scene.id !== 'string' || scene.id === '') {
      throw new TypeError('每個 scene 都要有非空 id');
    }
    if (seenScenes.has(scene.id)) throw new TypeError('scene id 重複：' + scene.id);
    seenScenes.add(scene.id);
    if (!Number.isInteger(scene.order) || scene.order < 1) {
      throw new TypeError('scene.order 必須是從 1 起算的整數：' + scene.id);
    }
  }

  const rows = [];
  let ordinal = 0;
  const push = (point, trigger) => {
    ordinal += 1;
    rows.push({ ordinal, point, trigger });
  };

  for (const trigger of activeTriggers(chapter.triggers_before, 'chapter.triggers_before')) {
    push({ where: 'chapter-enter' }, trigger);
  }

  const usedBeats = new Set();
  const orderedScenes = [...scenes].sort((left, right) => left.order - right.order);
  for (const scene of orderedScenes) {
    for (const trigger of activeTriggers(scene.triggers_before, 'scene.triggers_before')) {
      push({ where: 'scene-enter', id: scene.id }, trigger);
    }
    for (const beatId of listOf(scene.beat_ids, 'scene.beat_ids')) {
      const beat = beatById.get(beatId);
      if (!beat) throw new TypeError('scene ' + scene.id + ' 引用不存在的 beat：' + String(beatId));
      if (usedBeats.has(beatId)) throw new TypeError('beat 被多個 scene 引用：' + beatId);
      usedBeats.add(beatId);
      for (const trigger of activeTriggers(beat.triggers_after, 'beat.triggers_after')) {
        push({ where: 'beat', id: beatId }, trigger);
      }
    }
    for (const trigger of activeTriggers(scene.triggers_after, 'scene.triggers_after')) {
      push({ where: 'scene-leave', id: scene.id }, trigger);
    }
  }
  // Beats no scene names still belong to the chapter; keep their list order.
  for (const beat of beats) {
    if (usedBeats.has(beat.serial_id)) continue;
    for (const trigger of activeTriggers(beat.triggers_after, 'beat.triggers_after')) {
      push({ where: 'beat', id: beat.serial_id }, trigger);
    }
  }

  for (const trigger of activeTriggers(chapter.triggers_after, 'chapter.triggers_after')) {
    push({ where: 'chapter-leave' }, trigger);
  }
  return rows;
}

/** One frame of a subject's state at one point in the timeline. */
function createFrame({ subject, chapter, point = null, values = {} } = {}) {
  if (typeof subject !== 'string' || subject === '') throw new TypeError('subject 必須是非空字串');
  if (!Number.isInteger(chapter) || chapter < 0) throw new TypeError('chapter 必須是 >= 0 的整數');
  return { subject, chapter, point, values: clone(values) };
}

/**
 * Fold an ordered trigger list over a checkpoint. `apply(frame, row)` returns
 * the next frame; this function only enforces order and records what ran.
 */
function foldFrame(checkpoint, ordered, apply) {
  if (!isObject(checkpoint) || !isObject(checkpoint.values)) {
    throw new TypeError('checkpoint 必須是 createFrame 產生的框架');
  }
  if (typeof apply !== 'function') throw new TypeError('apply 必須是函式');
  let frame = { ...checkpoint, values: clone(checkpoint.values) };
  const applied = [];
  for (const row of [...listOf(ordered, 'ordered')].sort((left, right) => left.ordinal - right.ordinal)) {
    const next = apply(frame, row);
    if (!isObject(next) || !isObject(next.values)) {
      throw new TypeError('apply 必須回傳一個帶 values 的框架（ordinal ' + row.ordinal + '）');
    }
    frame = next;
    applied.push({ ordinal: row.ordinal, point: row.point });
  }
  return { frame, applied };
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (isObject(value)) {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

function same(left, right) {
  return stable(left) === stable(right);
}

function walkDiff(before, after, path, out) {
  if (same(before, after)) return;
  if (isObject(before) && isObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of [...keys].sort()) {
      walkDiff(before[key], after[key], path === '' ? key : path + '.' + key, out);
    }
    return;
  }
  out.push({ path, before, after });
}

/** Field-level differences between two frames' values, deepest common path first. */
function diffFrames(before, after) {
  if (!isObject(before) || !isObject(after)) throw new TypeError('diffFrames 需要兩個框架');
  const out = [];
  walkDiff(before.values ?? {}, after.values ?? {}, '', out);
  return out;
}

function setPath(root, path, value) {
  const parts = path.split('.');
  let holder = root;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index];
    if (!isObject(holder[key])) holder[key] = {};
    holder = holder[key];
  }
  const leaf = parts[parts.length - 1];
  if (value === undefined) delete holder[leaf];
  else holder[leaf] = clone(value);
}

/** Apply one resolved diff to a copy of a values object; a missing `after` deletes. */
function applyDiff(values, diff) {
  if (!isObject(values)) throw new TypeError('values 必須是物件');
  if (!Array.isArray(diff)) throw new TypeError('diff 必須是陣列');
  const next = clone(values);
  for (const row of diff) {
    if (!isObject(row) || typeof row.path !== 'string' || row.path === '') {
      throw new TypeError('每一列 diff 都要有非空 path');
    }
    setPath(next, row.path, row.after);
  }
  return next;
}

function comparePointOrder(left, right) {
  return left.chapter !== right.chapter ? left.chapter - right.chapter : left.ordinal - right.ordinal;
}

function requireTargetPoint(target) {
  if (!isObject(target) || !Number.isInteger(target.chapter) || target.chapter < 0
    || !Number.isInteger(target.ordinal) || target.ordinal < 0) {
    throw new TypeError('target 必須是 { chapter, ordinal }，兩者都是 >= 0 的整數，收到：' + JSON.stringify(target));
  }
  return { chapter: target.chapter, ordinal: target.ordinal };
}

function orderedRecords(records, where = 'records') {
  return listOf(records, where)
    .map((record, index) => {
      if (!isObject(record) || !Number.isInteger(record.chapter) || !Number.isInteger(record.ordinal)) {
        throw new TypeError(where + '[' + index + '] 需要整數 chapter 與 ordinal');
      }
      return record;
    })
    .sort((left, right) => comparePointOrder(left, right));
}

/**
 * Rewind a values object to just after `target` by replaying the frozen
 * trigger records backwards: every record after (chapter, ordinal) = target
 * sets its resolved paths back to the row's `before` (a missing `before`
 * deletes the path). Returns a new object; nothing is mutated.
 */
function rewindFrame(values, records, target) {
  if (!isObject(values)) throw new TypeError('values 必須是物件');
  const point = requireTargetPoint(target);
  const ordered = orderedRecords(records);
  const next = clone(values);
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    if (comparePointOrder(ordered[index], point) <= 0) break;
    for (const row of [...listOf(ordered[index].resolved, 'record.resolved')].reverse()) {
      if (!isObject(row) || typeof row.path !== 'string' || row.path === '') {
        throw new TypeError('每一列 resolved 都要有非空 path');
      }
      setPath(next, row.path, row.before);
    }
  }
  return next;
}

/**
 * The exact values at one (chapter, ordinal) point. `checkpoint` is
 * `{ values, chapter, trigger_position }` holding the final state of the
 * last committed chapter plus the trigger position it represents (written
 * by tracking_commit from triggerLog.tailOf). A target before or inside the
 * checkpoint rewinds records after it; a target beyond the checkpoint
 * chapter folds forward with applyDiff. The frozen log must end exactly at
 * the checkpoint's trigger_position: a different tail is a different
 * history, and replaying it would silently return wrong frames.
 */
function frameAt(checkpoint, records, target) {
  if (!isObject(checkpoint) || !isObject(checkpoint.values) || !Number.isInteger(checkpoint.chapter)) {
    throw new TypeError('checkpoint 必須是 { values, chapter, trigger_position }，chapter 是整數');
  }
  if (!isObject(checkpoint.trigger_position)
    || !Number.isInteger(checkpoint.trigger_position.chapter) || checkpoint.trigger_position.chapter < 0
    || !Number.isInteger(checkpoint.trigger_position.ordinal) || checkpoint.trigger_position.ordinal < 0) {
    throw new TypeError('checkpoint 必須帶 trigger_position { chapter, ordinal }（由 tracking_commit 隨觸發日誌寫入），收到：'
      + JSON.stringify(checkpoint.trigger_position));
  }
  const point = requireTargetPoint(target);
  const ordered = orderedRecords(records);
  const tail = ordered.length === 0
    ? { chapter: 0, ordinal: 0 }
    : { chapter: ordered[ordered.length - 1].chapter, ordinal: ordered[ordered.length - 1].ordinal };
  if (tail.chapter !== checkpoint.trigger_position.chapter || tail.ordinal !== checkpoint.trigger_position.ordinal) {
    throw new Error('觸發日誌與 checkpoint 記錄的位置不一致：checkpoint 的 trigger_position 是第'
      + checkpoint.trigger_position.chapter + '章 ordinal ' + checkpoint.trigger_position.ordinal
      + '，日誌尾端是第' + tail.chapter + '章 ordinal ' + tail.ordinal
      + '；請先提交缺少的觸發日誌，或還原日誌／重新提交 checkpoint，再回放這段歷史。');
  }
  if (comparePointOrder(point, { chapter: checkpoint.chapter, ordinal: Number.MAX_SAFE_INTEGER }) <= 0) {
    return rewindFrame(checkpoint.values, ordered, point);
  }
  let values = clone(checkpoint.values);
  for (const record of ordered) {
    if (record.chapter <= checkpoint.chapter) continue; // 已折進 checkpoint
    if (comparePointOrder(record, point) > 0) break;
    values = applyDiff(values, listOf(record.resolved, 'record.resolved'));
  }
  return values;
}

function covers(intentPath, diffPath) {  return diffPath === intentPath || diffPath.startsWith(intentPath + '.') || intentPath.startsWith(diffPath + '.');
}

/**
 * Compare a diff with the intents a proposal declared. `intent` is
 * `{ path }`; a prefix match in either direction counts, because an intent may
 * name a whole section while the diff reports one leaf.
 */
function matchIntent(diff, intents) {
  if (!Array.isArray(diff)) throw new TypeError('diff 必須是陣列');
  if (!Array.isArray(intents)) throw new TypeError('intents 必須是陣列');
  for (const intent of intents) {
    if (!isObject(intent) || typeof intent.path !== 'string' || intent.path === '') {
      throw new TypeError('每個 intent 都要有非空 path');
    }
  }
  const matched = [];
  const missing = [];
  for (const intent of intents) {
    if (diff.some((row) => covers(intent.path, row.path))) matched.push(intent);
    else missing.push(intent);
  }
  const extra = diff.filter((row) => !intents.some((intent) => covers(intent.path, row.path)));
  return { matched, missing, extra };
}

module.exports = {
  applyDiff,
  createFrame,
  diffFrames,
  foldFrame,
  frameAt,
  matchIntent,
  pointKey,
  resolveTriggerOrder,
  rewindFrame,
};
