#!/usr/bin/env node
'use strict';
/**
 * trigger_log.js - Persist the resolved trigger ordinals of one chapter.
 *
 * 章、場景與 beat 的觸發清單是會繼續編輯的大綱資產；一旦本章的觸發順序解析
 * 定案，就要落盤成 tracking/records/ch-NNN.triggers.json 的記錄檔，之後的
 * 大綱編輯不得重排歷史：既有記錄按記錄鍵原樣保留（含 ordinal），新觸發在
 * append 模式下只能排在歷史之後，要插入歷史中間必須走 revision 重排並留理由。
 *
 * 記錄列的契約見 oh-story/trigger-record/v1。本模組不做 CLI，只做讀寫與定案。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const layoutCore = require('./layout.js');
const sim = require('./sim-core.js');

const TRIGGER_LOG_SCHEMA_VERSION = 1;
const TRIGGER_LOG_KIND = 'trigger-log';
const TRIGGER_RECORD_KIND = 'trigger-record';

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

function requirePositiveInt(value, label) {
  requireCondition(Number.isInteger(value) && value >= 1, `${label} 必須是從 1 起算的整數`);
}

function requireNonEmptyString(value, label) {
  requireCondition(typeof value === 'string' && value.trim() !== '', `${label} 必須是非空字串`);
}

function padChapter(chapter) {
  const s = String(chapter);
  return s.padStart(Math.max(3, s.length), '0');
}

function bookLayout(project) {
  return layoutCore.resolveBookLayout(path.resolve(String(project)));
}

/** 本章觸發記錄檔的路徑：tracking/records/ch-NNN.triggers.json。 */
function logPath(project, chapter) {
  requirePositiveInt(chapter, 'chapter');
  return path.join(bookLayout(project).dir('tracking.records'), `ch-${padChapter(chapter)}.triggers.json`);
}

/**
 * 讀本章的觸發記錄列。檔案不存在回傳 []（還沒有定案）；
 * kind 或 chapter 對不上時丟出明確錯誤，寧可停下來修檔案也不可誤讀別章的歷史。
 */
function readTriggerLog(project, chapter) {
  const file = logPath(project, chapter);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return [];
    throw new Error(`無法讀取觸發記錄 ${file}: ${err.message}`);
  }
  let document;
  try {
    document = JSON.parse(raw);
  } catch (err) {
    throw new Error(`觸發記錄 ${file} 不是合法 JSON: ${err.message}`);
  }
  requireCondition(isObject(document), `觸發記錄 ${file} 頂層必須是物件`);
  requireCondition(
    document.kind === TRIGGER_LOG_KIND,
    `觸發記錄 ${file} 的 kind 是 ${JSON.stringify(document.kind)}，不是 ${TRIGGER_LOG_KIND}`
  );
  requireCondition(
    document.chapter === chapter,
    `觸發記錄 ${file} 的 chapter 是 ${JSON.stringify(document.chapter)}，與要求的 ${chapter} 不符`
  );
  requireCondition(Array.isArray(document.records), `觸發記錄 ${file} 的 records 必須是陣列`);
  return document.records;
}

/** 寫本章的觸發記錄：先寫同目錄的暫存檔再 rename，讀取端永遠只看到完整檔案。 */
function writeTriggerLog(project, chapter, records) {
  const file = logPath(project, chapter);
  requireCondition(Array.isArray(records), 'records 必須是陣列');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const envelope = {
    schema_version: TRIGGER_LOG_SCHEMA_VERSION,
    kind: TRIGGER_LOG_KIND,
    chapter,
    records,
  };
  const payload = `${JSON.stringify(envelope, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // 忽略清理失敗，原錯誤更重要
    }
    throw err;
  }
  return file;
}

/**
 * 全書觸發日誌的尾端：所有 ch-NNN.triggers.json 裡最高的 (chapter, ordinal)，
 * 沒有記錄時回傳 { chapter: 0, ordinal: 0 }。記錄列自带 chapter 時以列為準，
 * 手寫日誌沒有列 chapter 时用檔案信封的 chapter。
 * checkpoint 用它記錄自己代表哪一個觸發位置；尾端對不上就不是同一份歷史。
 */
function tailOf(project) {
  const dir = bookLayout(project).dir('tracking.records');
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { chapter: 0, ordinal: 0 };
    throw new Error(`無法讀取觸發記錄目錄 ${dir}: ${err.message}`);
  }
  let tail = { chapter: 0, ordinal: 0 };
  for (const name of names.filter((file) => file.endsWith('.triggers.json')).sort()) {
    const file = path.join(dir, name);
    let document;
    try {
      document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      throw new Error(`觸發記錄 ${file} 不是合法 JSON: ${err.message}`);
    }
    requireCondition(isObject(document), `觸發記錄 ${file} 頂層必須是物件`);
    requireCondition(
      document.kind === TRIGGER_LOG_KIND,
      `觸發記錄 ${file} 的 kind 是 ${JSON.stringify(document.kind)}，不是 ${TRIGGER_LOG_KIND}`
    );
    requireCondition(
      Number.isInteger(document.chapter) && document.chapter >= 1,
      `觸發記錄 ${file} 的 chapter 必須是從 1 起算的整數`
    );
    requireCondition(Array.isArray(document.records), `觸發記錄 ${file} 的 records 必須是陣列`);
    for (let index = 0; index < document.records.length; index += 1) {
      const record = document.records[index];
      requireCondition(isObject(record), `觸發記錄 ${file} 的 records[${index}] 必須是物件`);
      requireCondition(
        Number.isInteger(record.ordinal) && record.ordinal >= 0,
        `觸發記錄 ${file} 的 records[${index}] 的 ordinal 必須是 >= 0 的整數`
      );
      const chapter = Number.isInteger(record.chapter) ? record.chapter : document.chapter;
      if (chapter > tail.chapter || (chapter === tail.chapter && record.ordinal > tail.ordinal)) {
        tail = { chapter, ordinal: record.ordinal };
      }
    }
  }
  return tail;
}

/** 記錄鍵：觸發點座標加容器內 id。同一鍵就是同一筆歷史。 */
function recordKey(point, id, where) {
  requireNonEmptyString(id, `${where} 的 id`);
  try {
    return `${sim.pointKey(point)}:${id}`;
  } catch (err) {
    throw new Error(`${where} 的 point 不完整：${err.message}`);
  }
}

/** 從解析列構造新的一筆記錄；resolved 與選用欄位照觸發複製，resolved 缺省為空清單。 */
function recordFromRow(row, chapter, ordinal) {
  const { point, trigger } = row;
  requireNonEmptyString(trigger.event_slug, `觸發 ${trigger.id} 的 event_slug`);
  const record = {
    schema_version: TRIGGER_LOG_SCHEMA_VERSION,
    kind: TRIGGER_RECORD_KIND,
    id: trigger.id,
    chapter,
    ordinal,
    point: cloneJson(point),
    event_slug: trigger.event_slug,
  };
  for (const optional of ['option_slug', 'cast_slugs', 'seed', 'recorded_at']) {
    if (trigger[optional] !== undefined) record[optional] = cloneJson(trigger[optional]);
  }
  record.resolved = Array.isArray(trigger.resolved) ? cloneJson(trigger.resolved) : [];
  return record;
}

/**
 * 定案本章的觸發順序，回傳完整的記錄陣列（含既有歷史），不落盤；
 * 要保存請把結果交給 writeTriggerLog。
 * - append（預設）：既有記錄按鍵原樣保留（ordinal 不動），新觸發只能排在
 *   既有記錄之後，序號接在最大既有序號之後；插到歷史中間是錯誤，那屬修訂。
 * - revision：按當前時間線從 1 重排全部序號，必須附非空 reason。
 */
function freezeTriggerOrder({ chapter, chapterTriggers, scenes, beats, existing = [], mode = 'append', reason = null } = {}) {
  requirePositiveInt(chapter, 'chapter');
  requireCondition(mode === 'append' || mode === 'revision', `mode 只能是 append 或 revision，收到 ${JSON.stringify(mode)}`);
  requireCondition(Array.isArray(existing), 'existing 必須是陣列');
  if (mode === 'revision') {
    requireCondition(
      typeof reason === 'string' && reason.trim() !== '',
      'mode=revision 會重排既有記錄的序號，必須附非空的 reason 說明為什麼要改歷史'
    );
  }

  const ordered = sim.resolveTriggerOrder({ chapter: chapterTriggers, scenes, beats });

  const existingByKey = new Map();
  existing.forEach((record, index) => {
    requireCondition(isObject(record), `existing[${index}] 必須是物件`);
    const key = recordKey(record.point, record.id, `existing[${index}]`);
    requireCondition(!existingByKey.has(key), `existing 有重複的記錄鍵：${key}`);
    existingByKey.set(key, record);
  });

  const orderedKeys = ordered.map((row) => recordKey(row.point, row.trigger.id, `resolved[${row.ordinal}]`));
  requireCondition(
    new Set(orderedKeys).size === orderedKeys.length,
    '解析出的時間線有重複的記錄鍵；同一個觸發點不能掛同 id 兩次'
  );
  const indexByKey = new Map(orderedKeys.map((key, index) => [key, index]));

  if (mode === 'append') {
    let lastExistingIndex = -1;
    for (const key of existingByKey.keys()) {
      const index = indexByKey.get(key);
      if (index !== undefined && index > lastExistingIndex) lastExistingIndex = index;
    }
    ordered.forEach((row, index) => {
      const key = orderedKeys[index];
      if (existingByKey.has(key)) return;
      requireCondition(
        index > lastExistingIndex,
        `新觸發 ${key} 排在既有記錄之前（時間線位置 ${index + 1}，最後一筆歷史在 ${lastExistingIndex + 1}）；` +
          '在歷史中間插入要用 mode="revision" 並附 reason'
      );
    });
  }

  const out = [];
  const seenKeys = new Set();
  let revisionOrdinal = 0;
  let nextOrdinal = 0;
  if (mode === 'append') {
    for (const record of existingByKey.values()) {
      if (Number.isInteger(record.ordinal) && record.ordinal > nextOrdinal) nextOrdinal = record.ordinal;
    }
  }
  ordered.forEach((row, index) => {
    const key = orderedKeys[index];
    const prior = existingByKey.get(key);
    if (prior !== undefined) {
      const kept = cloneJson(prior);
      if (mode === 'revision') {
        revisionOrdinal += 1;
        kept.ordinal = revisionOrdinal;
      }
      out.push(kept);
    } else if (mode === 'append') {
      nextOrdinal += 1;
      out.push(recordFromRow(row, chapter, nextOrdinal));
    } else {
      revisionOrdinal += 1;
      out.push(recordFromRow(row, chapter, revisionOrdinal));
    }
    seenKeys.add(key);
  });

  // 已從大綱移除的觸發仍是歷史：append 原樣保留；revision 排到時間線尾續號。
  const dropped = [...existingByKey.values()].filter((record) => !seenKeys.has(recordKey(record.point, record.id, 'dropped')));
  if (mode === 'append') {
    dropped.sort((a, b) => (Number.isInteger(a.ordinal) ? a.ordinal : 0) - (Number.isInteger(b.ordinal) ? b.ordinal : 0));
    out.push(...dropped.map((record) => cloneJson(record)));
  } else {
    for (const record of dropped) {
      revisionOrdinal += 1;
      const kept = cloneJson(record);
      kept.ordinal = revisionOrdinal;
      out.push(kept);
    }
  }
  return out;
}

module.exports = {
  freezeTriggerOrder,
  logPath,
  readTriggerLog,
  tailOf,
  writeTriggerLog,
};
