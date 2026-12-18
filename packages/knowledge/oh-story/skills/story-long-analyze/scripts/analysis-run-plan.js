#!/usr/bin/env node
'use strict';

/**
 * Planning one analysis pass: chapter window, batch cache discovery and the
 * plan command that prints the next batches as JSON.
 */

const fs = require("fs");
const path = require("path");
const { isFile, existsPath, decodeUtf8Strict } = require("./build_chapter_index.js");
const { inspect, listMdFiles, resolveReal, toPosix } = require("./inspect_existing_assets.js");
const { RunError, countOccurrences, loadState, normalized, rangeMd5, readIndex } = require("./analysis-run-state.js");
const { CACHE_END, MODEL_START, MODEL_END, minPlotPoints, parseBatchId, parseCache, parseModelOutput } = require("./analysis-run-parse.js");

const MAX_CHAPTERS = 3;
const MAX_CHARS = 25000;


function addRecoverableCaches(root, state, rows) {
  const recoverable = [];
  const covered = new Set();
  const charMap = charsByChapter(rows);
  for (const filePath of listBatchCaches(root)) {
    try {
      const metadata = parseCache(filePath);
      const batchId = metadata.batch_id;
      const [inputKind, start, end] = parseBatchId(batchId);
      if (metadata.input_kind !== inputKind) continue;
      const currentHash = metadata.range_md5;
      if (inputKind === "raw-original") {
        if (!rows || currentHash !== rangeMd5(rows, start, end)) continue;
      }
      const records = parseModelOutput(metadata.model_output, start, end, inputKind, charMap);
      const missing = [];
      for (let ch = start; ch <= end; ch += 1) {
        if (!isFile(summaryPath(root, ch))) missing.push(ch);
      }
      if (missing.length && !missing.every((ch) => Object.prototype.hasOwnProperty.call(records, ch))) {
        continue;
      }
      for (let ch = start; ch <= end; ch += 1) covered.add(ch);
      const current = state.batches[batchId];
      const needsStateRepair = !current || !completedBatch(root, current, rows);
      if (missing.length || needsStateRepair) {
        recoverable.push({
          batch_id: batchId,
          cache: relPosix(root, filePath),
          missing_summary_chapters: missing,
          state_repair_required: needsStateRepair,
        });
        if (missing.length) continue;
      }
      const recovered = {
        batch_id: batchId,
        start,
        end,
        input_kind: inputKind,
        range_md5: currentHash,
        status: "completed",
        parent: "",
        cache: relPosix(root, filePath),
      };
      if (!current || !completedBatch(root, current, rows)) {
        state.batches[batchId] = recovered;
      }
    } catch {
      continue;
    }
  }
  return [recoverable, covered];
}


function cacheComplete(filePath) {
  let text;
  try {
    text = normalized(decodeUtf8Strict(fs.readFileSync(filePath)));
  } catch {
    return false;
  }
  return (
    text.trimEnd().endsWith(CACHE_END) &&
    countOccurrences(text, MODEL_START) === 1 &&
    countOccurrences(text, MODEL_END) === 1
  );
}


function cachePath(root, batchId) {
  return path.join(root, "_analysis_cache", `批次-${batchId}.md`);
}


function charsByChapter(rows) {
  const map = {};
  for (const row of rows || []) {
    map[row.chapter] = row.char_count;
  }
  return map;
}


function chunkRange(start, end, indexByChapter) {
  const result = [];
  let currentStart = start;
  let count = 0;
  let chars = 0;
  let previous = start - 1;
  for (let chapter = start; chapter <= end; chapter += 1) {
    const chapterChars = indexByChapter ? indexByChapter[chapter].char_count : 0;
    if (count && (count + 1 > MAX_CHAPTERS || chars + chapterChars > MAX_CHARS)) {
      result.push([currentStart, previous]);
      currentStart = chapter;
      count = 0;
      chars = 0;
    }
    count += 1;
    chars += chapterChars;
    previous = chapter;
  }
  result.push([currentStart, previous]);
  return result;
}


function compactRangesPairs(chapters) {
  const values = Array.from(new Set(chapters)).sort((a, b) => a - b);
  if (!values.length) return [];
  const result = [];
  let start = values[0];
  let previous = values[0];
  for (let i = 1; i < values.length; i += 1) {
    const value = values[i];
    if (value === previous + 1) {
      previous = value;
    } else {
      result.push([start, previous]);
      start = previous = value;
    }
  }
  result.push([start, previous]);
  return result;
}


function completedBatch(root, row, rows) {
  if (row.status !== "completed" && row.status !== "success") {
    return false;
  }
  for (let ch = row.start; ch <= row.end; ch += 1) {
    if (!isFile(summaryPath(root, ch))) return false;
  }
  const targetCache = row.cache ? path.join(root, row.cache) : cachePath(root, row.batch_id);
  if (!cacheComplete(targetCache)) {
    return false;
  }
  let metadata;
  try {
    metadata = parseCache(targetCache);
  } catch {
    return false;
  }
  if (metadata.batch_id !== row.batch_id || metadata.start !== row.start || metadata.end !== row.end) {
    return false;
  }
  if (metadata.range_md5 !== row.range_md5) {
    return false;
  }
  if (row.input_kind === "raw-original") {
    if (!rows) return false;
    try {
      return row.range_md5 === rangeMd5(rows, row.start, row.end);
    } catch {
      return false;
    }
  }
  return true;
}


function invalidBatchTargets(root, rows, state) {
  const raw = new Set();
  const reuse = new Set();
  for (const batch of Object.values(state.batches)) {
    const pendingChild = Boolean(batch.parent) && batch.status === "planned";
    if (
      !pendingChild &&
      ((batch.status !== "completed" && batch.status !== "success") || completedBatch(root, batch, rows))
    ) {
      continue;
    }
    const target = batch.input_kind === "raw-original" ? raw : batch.input_kind === "existing-results" ? reuse : null;
    if (target) {
      for (let ch = batch.start; ch <= batch.end; ch += 1) target.add(ch);
    }
  }
  return [raw, reuse];
}


function isDir(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}


function listBatchCaches(root) {
  const cacheDir = path.join(root, "_analysis_cache");
  if (!isDir(cacheDir)) return [];
  return listMdFiles(cacheDir, false).filter((p) => path.basename(p).startsWith("批次-"));
}


function parseChapterWindow(value) {
  if (!value) return null;
  const match = /^(\d+)(?:-(\d+))?$/.exec(value.trim());
  if (!match) {
    throw new RunError("invalid_chapter_window", value);
  }
  const start = parseInt(match[1], 10);
  const end = match[2] ? parseInt(match[2], 10) : start;
  if (start < 1 || end < start) {
    throw new RunError("invalid_chapter_window", value);
  }
  return [start, end];
}


function planCommand(args) {
  const root = requireRoot(args.root);
  const report = inspect(root, args.expectedChapters);
  const [state] = loadState(path.join(root, "_progress.md"));
  let indexRows = null;
  const indexPath = args.index ? resolveReal(args.index) : path.join(root, "chapter_index.csv");
  if (isFile(indexPath)) {
    indexRows = readIndex(root, indexPath);
  }
  const [recoverableCaches, cacheCovered] = addRecoverableCaches(root, state, indexRows);
  const expected = report.expected_chapters || (indexRows ? indexRows.length : null);
  if (!expected) {
    throw new RunError("expected_chapters_unknown", "build the chapter index or pass --expected-chapters");
  }
  const semantic = new Set(report.completed_semantic_chapters);
  const summaries = new Set(report.completed_summary_chapters);
  const allChapters = new Set();
  for (let ch = 1; ch <= expected; ch += 1) allChapters.add(ch);
  const [invalidRaw, invalidReuse] = invalidBatchTargets(root, indexRows, state);

  const rawTargets = new Set();
  for (const ch of allChapters) {
    if (!semantic.has(ch)) rawTargets.add(ch);
  }
  for (const ch of invalidRaw) rawTargets.add(ch);

  const reuseTargets = new Set();
  if (args.intent === "enhance") {
    for (const ch of semantic) {
      if (!rawTargets.has(ch)) reuseTargets.add(ch);
    }
    for (const ch of invalidReuse) reuseTargets.add(ch);
  } else {
    for (const ch of semantic) {
      if (!summaries.has(ch) && !rawTargets.has(ch)) reuseTargets.add(ch);
    }
    for (const ch of invalidReuse) {
      if (!rawTargets.has(ch)) reuseTargets.add(ch);
    }
  }
  for (const ch of cacheCovered) {
    rawTargets.delete(ch);
    reuseTargets.delete(ch);
  }

  const window = parseChapterWindow(args.chapters);
  if (window) {
    if (window[0] > expected) {
      throw new RunError("invalid_chapter_window", `${window[0]}-${window[1]} beyond ${expected} chapters`);
    }
    for (const set of [rawTargets, reuseTargets]) {
      for (const ch of Array.from(set)) {
        if (ch < window[0] || ch > window[1]) set.delete(ch);
      }
    }
  }
  if (rawTargets.size && indexRows === null) {
    throw new RunError("chapter_index_required", "raw-original work remains");
  }
  if (indexRows !== null) {
    const indexedChapters = new Set(indexRows.map((row) => row.chapter));
    const absent = Array.from(rawTargets).filter((ch) => !indexedChapters.has(ch)).sort((a, b) => a - b);
    if (absent.length) {
      throw new RunError("range_not_in_index", absent.join(","));
    }
  }
  const mappingBlocked = new Set(report.chapter_mapping_blocked_chapters || []);
  let blockedHit = false;
  for (const ch of rawTargets) if (mappingBlocked.has(ch)) blockedHit = true;
  for (const ch of reuseTargets) if (mappingBlocked.has(ch)) blockedHit = true;
  if (blockedHit) {
    throw new RunError(
      "chapter_mapping_ambiguous",
      (report.chapter_mapping_conflicts || []).join("; ") || "legacy chapter identity is unresolved",
      report.chapter_mapping_author_message
    );
  }

  const selected = [];
  const indexByChapter = {};
  for (const row of indexRows || []) indexByChapter[row.chapter] = row;
  const preferredPaths = report.chapter_sources.preferred_paths;
  for (const [kind, targets] of [["raw-original", rawTargets], ["existing-results", reuseTargets]]) {
    for (const [rangeStart, rangeEnd] of compactRangesPairs(targets)) {
      for (const [start, end] of chunkRange(rangeStart, rangeEnd, kind === "raw-original" ? indexByChapter : null)) {
        selected.push({ input_kind: kind, start, end });
      }
    }
  }

  const splitChildren = Object.values(state.batches).filter((row) => row.parent && row.status !== "superseded");
  for (const child of splitChildren) {
    for (let i = 0; i < selected.length; i += 1) {
      const item = selected[i];
      if (item.input_kind === child.input_kind && item.start <= child.start && child.end <= item.end) {
        selected.splice(i, 1);
        if (item.start < child.start) {
          selected.push({ input_kind: item.input_kind, start: item.start, end: child.start - 1 });
        }
        selected.push({ input_kind: child.input_kind, start: child.start, end: child.end });
        if (child.end < item.end) {
          selected.push({ input_kind: item.input_kind, start: child.end + 1, end: item.end });
        }
        break;
      }
    }
  }

  const committed = Object.values(state.batches).filter((row) => completedBatch(root, row, indexRows));
  const handoffCache = (start) => {
    const before = committed.filter((row) => row.end < start);
    if (!before.length) return null;
    before.sort((a, b) => (a.end !== b.end ? b.end - a.end : b.start - a.start));
    const row = before[0];
    return row.cache || relPosix(root, cachePath(root, row.batch_id));
  };

  selected.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.end !== b.end) return a.end - b.end;
    return a.input_kind < b.input_kind ? -1 : a.input_kind > b.input_kind ? 1 : 0;
  });

  const batches = [];
  let rawReads = 0;
  let resultReads = 0;
  for (const item of selected) {
    const prefix = item.input_kind === "raw-original" ? "RAW" : "REUSE";
    const batchId = `${prefix}-${item.start}-${item.end}`;
    const currentRangeHash =
      item.input_kind === "raw-original" ? rangeMd5(indexRows, item.start, item.end) : "existing-results";
    const prior = state.batches[batchId];
    if (prior && completedBatch(root, prior, indexRows)) {
      continue;
    }
    let sources;
    if (item.input_kind === "raw-original") {
      sources = [];
      for (let ch = item.start; ch <= item.end; ch += 1) {
        sources.push(indexByChapter[ch].source_locator);
      }
      rawReads += sources.length;
    } else {
      const sourceSet = new Set();
      for (let ch = item.start; ch <= item.end; ch += 1) {
        const p = preferredPaths[String(ch)];
        if (p) sourceSet.add(p);
      }
      sources = Array.from(sourceSet).sort();
      resultReads += sources.length;
    }
    const chapterChars = [];
    if (item.input_kind === "raw-original") {
      for (let ch = item.start; ch <= item.end; ch += 1) {
        chapterChars.push(indexByChapter[ch].char_count);
      }
    }
    const minPoints = chapterChars.length
      ? chapterChars.map((c) => minPlotPoints(c))
      : Array(item.end - item.start + 1).fill(1);
    batches.push({
      batch_id: batchId,
      chapter_range: [item.start, item.end],
      input_kind: item.input_kind,
      range_md5: currentRangeHash,
      source_files: sources,
      cache: `_analysis_cache/批次-${batchId}.md`,
      chapter_chars: chapterChars,
      min_plot_points: minPoints,
      input_file: `_analysis_cache/输入-${batchId}.md`,
      handoff_cache: handoffCache(item.start),
    });
  }

  let requiredStages = [...(report.stage_repairs || [])];
  if (batches.length || recoverableCaches.length) {
    requiredStages = Array.from(new Set([...requiredStages, "stage2"])).sort();
  }
  const summaryGaps = Array.from(allChapters).filter((ch) => !summaries.has(ch)).sort((a, b) => a - b);
  const payload = {
    ok: true,
    root: String(root),
    intent: args.intent,
    classification: report.classification,
    recommended_path: report.recommended_path,
    mixed_sources: report.mixed_sources,
    batches,
    remaining_batches: batches.length,
    recoverable_caches: recoverableCaches,
    summary_gaps: summaryGaps,
    read_counts: { raw_chapters: rawReads, existing_result_files: resultReads },
    required_stages: requiredStages,
    state_written: false,
  };
  if (window) {
    payload.chapter_window = [window[0], window[1]];
  }
  if (args.next !== null && args.next !== undefined) {
    if (args.next < 0) {
      throw new RunError("invalid_next", String(args.next));
    }
    payload.batches = batches.slice(0, args.next);
    payload.summary_gaps = compactRangesPairs(summaryGaps).map(([a, b]) => (a === b ? String(a) : `${a}-${b}`));
  }
  return payload;
}


function relPosix(root, targetPath) {
  return toPosix(path.relative(root, targetPath));
}


function requireRoot(rootArg) {
  const root = resolveReal(rootArg);
  if (!existsPath(root)) {
    throw new RunError("root_not_found", String(root));
  }
  if (!isDir(root)) {
    throw new RunError("root_is_not_directory", String(root));
  }
  try {
    fs.readdirSync(root);
  } catch (err) {
    throw new RunError("root_unreadable", String(err.message || err));
  }
  return root;
}


function summaryPath(root, chapter) {
  return path.join(decon(root).dir("chapters"), `第${chapter}章_摘要.md`);
}

module.exports = { MAX_CHAPTERS, MAX_CHARS, addRecoverableCaches, cacheComplete, cachePath, charsByChapter, chunkRange, compactRangesPairs, completedBatch, invalidBatchTargets, isDir, listBatchCaches, parseChapterWindow, planCommand, relPosix, requireRoot, summaryPath };
