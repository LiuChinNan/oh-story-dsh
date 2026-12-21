'use strict';

/**
 * beat-continuity.js - check accepted beats against the outline's declared intents.
 *
 * 拍的進場／出場狀態由大綱提供（`Beat.declared`，path 對齊 tracking 正規化狀態的
 * 鍵）。AI 只能補充，不能改大綱的宣告；作者在衝突時裁決。這個模組只做兩件事：
 * 從 `outline/chapter-cuts.json` 與 `outline/sequence-*.json` 取出某一章的拍，
 * 以及在一組被接受的拍之間找出「後面的拍要求前面的拍先建立」的斷點。
 *
 * 目前只把 `knowledge-reveal` 當成有前提的意圖：它要揭示的認知，必須由更早被
 * 接受的 `knowledge-create` 或 `state-set` 建立。其他 kind 在這一版沒有前提，
 * 也不憑空生規則。
 *
 * Export:
 *   beatsOfChapter(book, chapter) -> [{ id, declared }] | null（沒有大綱就不是錯誤）
 *   continuityOf(beats, acceptedIds) -> { ok, conflicts }
 */

const fs = require('node:fs');
const path = require('node:path');

const PRODUCING = new Set(['knowledge-create', 'state-set']);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * The beats of one chapter, in outline order, from the cut table. Returns null
 * when the book has no outline for that chapter: no outline is not a conflict.
 */
function beatsOfChapter(book, chapter) {
  const outline = path.join(String(book), 'outline');
  const cutsFile = path.join(outline, 'chapter-cuts.json');
  if (!isFile(cutsFile)) return null;
  const cuts = readJson(cutsFile).cuts;
  if (!Array.isArray(cuts)) return null;
  const cut = cuts.find((entry) => entry !== null && typeof entry === 'object' && entry.chapter === chapter);
  if (cut === undefined || !Array.isArray(cut.beat_ids) || cut.beat_ids.length === 0) return null;
  const wanted = new Set(cut.beat_ids);
  const found = new Map();
  for (const name of fs.readdirSync(outline).sort()) {
    if (!/^sequence-.*\.json$/u.test(name)) continue;
    const document = readJson(path.join(outline, name));
    for (const beat of document.beats ?? []) {
      if (beat !== null && typeof beat === 'object' && wanted.has(beat.serial_id) && !found.has(beat.serial_id)) {
        found.set(beat.serial_id, { id: beat.serial_id, declared: Array.isArray(beat.declared) ? beat.declared : [] });
      }
    }
  }
  return cut.beat_ids.map((id) => found.get(id)).filter((beat) => beat !== undefined);
}

/**
 * Conflicts among the accepted beats, in outline order. A rejected beat
 * contributes nothing, so a later accepted beat that depends on it is named
 * here instead of failing silently.
 */
function continuityOf(beats, acceptedIds) {
  // What this proposal could establish at all. A reveal whose path nobody in
  // this proposal produces may come from an earlier chapter, so absence alone
  // is not a conflict; only a path offered here but not accepted is.
  const offered = new Set();
  for (const beat of beats) {
    for (const intent of beat.declared) {
      if (intent !== null && typeof intent === 'object' && PRODUCING.has(intent.kind)) offered.add(intent.path);
    }
  }
  const produced = new Set();
  const conflicts = [];
  for (const beat of beats) {
    if (!acceptedIds.has(beat.id)) continue;
    for (const intent of beat.declared) {
      if (intent === null || typeof intent !== 'object') continue;
      if (intent.kind === 'knowledge-reveal' && !produced.has(intent.path) && offered.has(intent.path)) {
        conflicts.push({
          beat: beat.id,
          intent: intent.id,
          kind: intent.kind,
          path: intent.path,
          reason: '這一拍要揭示的認知，由本提案更早的拍建立，但那些拍沒有被接受',
        });
        continue;
      }
      if (PRODUCING.has(intent.kind)) produced.add(intent.path);
    }
  }
  return { ok: conflicts.length === 0, conflicts };
}

module.exports = { beatsOfChapter, continuityOf };
